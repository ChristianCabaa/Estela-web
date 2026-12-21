import { timingSafeEqual } from "node:crypto";
import { validateExecutionRequest } from "./contracts.js";
import { executeProvider } from "./quickjs-runner.js";

const MAX_BODY_BYTES = 16_384;

function json(status, payload, headers = {}) {
  return {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...headers
    },
    body: JSON.stringify(payload)
  };
}

function bearerMatches(header, expectedToken) {
  if (!expectedToken || typeof header !== "string" || !header.startsWith("Bearer ")) {
    return false;
  }
  const supplied = Buffer.from(header.slice(7));
  const expected = Buffer.from(expectedToken);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export function createRuntimeApi({
  registry,
  authToken,
  allowedOrigin,
  fetchImpl = globalThis.fetch,
  runner = executeProvider,
  admissionCheck = async () => ({ allowed: true })
}) {
  if (!(registry instanceof Map)) throw new TypeError("registry must be a Map.");

  return async function handleRuntimeRequest(request) {
    const method = String(request.method || "GET").toUpperCase();
    const path = String(request.path || "/").split("?")[0];
    const origin = request.headers?.origin;
    const corsHeaders = {};

    if (origin) {
      if (!allowedOrigin || origin !== allowedOrigin) {
        return json(403, { ok: false, error: { code: "ORIGIN_NOT_ALLOWED" } });
      }
      corsHeaders["access-control-allow-origin"] = origin;
      corsHeaders["vary"] = "Origin";
    }

    if (method === "OPTIONS") {
      return {
        status: 204,
        headers: {
          ...corsHeaders,
          "access-control-allow-methods": "GET,POST,OPTIONS",
          "access-control-allow-headers": "authorization,content-type",
          "access-control-max-age": "600"
        },
        body: ""
      };
    }

    if (method === "GET" && path === "/health") {
      return json(200, {
        ok: true,
        service: "estela-nuvio-runtime",
        runtime: "quickjs-emscripten",
        registeredProviders: registry.size
      }, corsHeaders);
    }

    if (method !== "POST" || path !== "/v1/execute") {
      return json(404, { ok: false, error: { code: "NOT_FOUND" } }, corsHeaders);
    }

    if (!bearerMatches(request.headers?.authorization, authToken)) {
      return json(401, { ok: false, error: { code: "UNAUTHORIZED" } }, corsHeaders);
    }

    const body = typeof request.body === "string" ? request.body : "";
    if (Buffer.byteLength(body, "utf8") > MAX_BODY_BYTES) {
      return json(413, { ok: false, error: { code: "REQUEST_TOO_LARGE" } }, corsHeaders);
    }

    let input;
    try {
      input = validateExecutionRequest(JSON.parse(body));
    } catch (error) {
      return json(400, {
        ok: false,
        error: { code: error.code || "INVALID_REQUEST", message: String(error.message || error).slice(0, 250) }
      }, corsHeaders);
    }

    const provider = registry.get(input.providerId);
    if (!provider) {
      return json(404, { ok: false, requestId: input.requestId, error: { code: "PROVIDER_NOT_REGISTERED" } }, corsHeaders);
    }

    let admission;
    try {
      admission = await admissionCheck({
        requestId: input.requestId,
        providerId: input.providerId
      });
    } catch {
      admission = {
        allowed: false,
        retryable: true,
        status: 503,
        code: "ADMISSION_CHECK_UNAVAILABLE",
        message: "Engine admission control is temporarily unavailable."
      };
    }

    if (admission?.allowed === false) {
      const status = [429, 503].includes(admission.status) ? admission.status : 503;
      const headers = {
        ...corsHeaders,
        "x-estela-execution-started": "false"
      };
      if (admission.retryable === true) headers["x-estela-retryable"] = "true";
      return json(status, {
        ok: false,
        requestId: input.requestId,
        error: {
          code: admission.code || "ENGINE_ADMISSION_REJECTED",
          message: admission.message || "Engine rejected the request before execution."
        }
      }, headers);
    }

    const result = await runner({
      source: provider.source,
      request: input,
      allowedHosts: [...provider.allowedHosts],
      fetchImpl,
      limits: provider.limits
    });

    const executionHeaders = {
      ...corsHeaders,
      "x-estela-execution-started": "true"
    };
    if (result.ok) return json(200, result, executionHeaders);
    const status = result.error?.code === "EXECUTION_TIMEOUT" ? 504 : 502;
    return json(status, result, executionHeaders);
  };
}
