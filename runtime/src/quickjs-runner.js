import { getQuickJS } from "quickjs-emscripten";
import { performSafeFetch } from "./fetch-bridge.js";
import {
  validateExecutionRequest,
  validateStreams,
  RuntimeContractError
} from "./contracts.js";

const DEFAULT_LIMITS = Object.freeze({
  timeoutMs: 2_500,
  memoryBytes: 16 * 1024 * 1024,
  stackBytes: 512 * 1024,
  sourceBytes: 128 * 1024,
  maxStreams: 20
});

let quickJsPromise;

function getEngine() {
  quickJsPromise ??= getQuickJS();
  return quickJsPromise;
}

function unwrap(context, result) {
  if (result.error) {
    const dumped = context.dump(result.error);
    const message = typeof dumped === "string"
      ? dumped
      : (dumped?.message || JSON.stringify(dumped) || "QuickJS execution failed.");
    result.error.dispose();
    throw new Error(message);
  }
  return result.value;
}

function evaluate(context, code) {
  const value = unwrap(context, context.evalCode(code));
  value.dispose();
}

export async function executeProvider({
  source,
  request,
  allowedHosts = [],
  fetchImpl,
  limits = {},
  quickJSModule
}) {
  const normalizedRequest = validateExecutionRequest(request);
  if (typeof source !== "string" || source.length === 0) {
    throw new RuntimeContractError("Provider source is empty.", "INVALID_SOURCE");
  }

  const config = { ...DEFAULT_LIMITS, ...limits };
  const sourceBytes = new TextEncoder().encode(source).byteLength;
  if (sourceBytes > config.sourceBytes) {
    throw new RuntimeContractError("Provider source exceeds the source size limit.", "SOURCE_LIMIT");
  }

  const QuickJS = quickJSModule || await getEngine();
  const runtime = QuickJS.newRuntime();
  const deadline = Date.now() + config.timeoutMs;
  const abortController = new AbortController();
  let rejectTimeout;
  const timeoutSignal = new Promise((_, reject) => { rejectTimeout = reject; });
  const timeout = setTimeout(() => {
    abortController.abort();
    rejectTimeout(new Error("Provider execution timeout."));
  }, config.timeoutMs);
  let closed = false;

  runtime.setMemoryLimit(config.memoryBytes);
  runtime.setMaxStackSize(config.stackBytes);
  runtime.setInterruptHandler(() => Date.now() > deadline);

  const context = runtime.newContext();
  try {
    const moduleHandle = context.newObject();
    const exportsHandle = context.newObject();
    context.setProp(moduleHandle, "exports", exportsHandle);
    context.setProp(context.global, "module", moduleHandle);
    context.setProp(context.global, "exports", exportsHandle);
    moduleHandle.dispose();
    exportsHandle.dispose();

    const requestHandle = context.newString(JSON.stringify(normalizedRequest));
    context.setProp(context.global, "__ESTELA_REQUEST_JSON__", requestHandle);
    requestHandle.dispose();

    const fetchBridge = context.newFunction("__estelaHostFetch", (urlHandle, optionsHandle) => {
      const url = context.getString(urlHandle);
      let options = {};
      try {
        options = optionsHandle ? JSON.parse(context.getString(optionsHandle)) : {};
      } catch {
        options = {};
      }

      const deferred = context.newPromise();
      performSafeFetch(url, options, {
        allowedHosts,
        fetchImpl,
        signal: abortController.signal
      }).then(
        (payload) => deferred.resolve(context.newString(JSON.stringify(payload))),
        (error) => deferred.resolve(context.newString(JSON.stringify({
          error: String(error?.message || "Network request failed.")
        })))
      );
      deferred.settled.then(() => {
        try { runtime.executePendingJobs(); } catch { /* runtime may already be closing */ }
      });
      return deferred.handle;
    });
    context.setProp(context.global, "__estelaHostFetch", fetchBridge);
    fetchBridge.dispose();

    evaluate(context, `
      // Provider console is intentionally inert: third-party logs may contain tokens or URLs.
      globalThis.console = Object.freeze({
        log: () => {}, info: () => {}, warn: () => {}, error: () => {}, debug: () => {}
      });
      globalThis.fetch = async (url, options = {}) => {
        const raw = await __estelaHostFetch(String(url), JSON.stringify(options || {}));
        const payload = JSON.parse(raw);
        if (payload.error) throw new Error(payload.error);
        return {
          ok: payload.ok,
          status: payload.status,
          headers: { get: (name) => payload.headers[String(name).toLowerCase()] || null },
          text: async () => payload.body,
          json: async () => JSON.parse(payload.body)
        };
      };
      globalThis.__ESTELA_REQUEST__ = JSON.parse(__ESTELA_REQUEST_JSON__);
    `);

    evaluate(context, source);

    const callCode = `
      (() => {
        const fn = module && module.exports && module.exports.getStreams;
        if (typeof fn !== "function") throw new Error("Provider must export getStreams().");
        const media = __ESTELA_REQUEST__.media;
        return fn(media.tmdbId, media.mediaType, media.season, media.episode);
      })()
    `;
    const invocationHandle = unwrap(context, context.evalCode(callCode));
    let rawOutput;
    try {
      // Attach the host-side promise listeners before draining QuickJS jobs.
      // resolvePromise() subscribes to the guest promise; QuickJS then needs
      // executePendingJobs() to settle it, even when the provider did no fetch.
      const hostPromise = context.resolvePromise(invocationHandle);
      runtime.executePendingJobs();
      const settled = await Promise.race([
        hostPromise,
        timeoutSignal
      ]);
      const outputHandle = unwrap(context, settled);
      rawOutput = context.dump(outputHandle);
      outputHandle.dispose();
    } finally {
      invocationHandle.dispose();
    }

    const streams = validateStreams(rawOutput, config.maxStreams);
    return {
      ok: true,
      requestId: normalizedRequest.requestId,
      providerId: normalizedRequest.providerId,
      streams
    };
  } catch (error) {
    const message = String(error?.message || error);
    const timedOut = Date.now() >= deadline || abortController.signal.aborted ||
      /interrupted|interruption|timeout/i.test(message);
    return {
      ok: false,
      requestId: normalizedRequest.requestId,
      providerId: normalizedRequest.providerId,
      error: {
        code: timedOut ? "EXECUTION_TIMEOUT" : (error.code || "PROVIDER_EXECUTION_FAILED"),
        message: timedOut ? "Provider execution exceeded its time limit." : message.slice(0, 500)
      }
    };
  } finally {
    closed = true;
    clearTimeout(timeout);
    abortController.abort();
    try { context.dispose(); } finally { runtime.dispose(); }
  }
}
