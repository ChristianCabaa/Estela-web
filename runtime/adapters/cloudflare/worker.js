import { newQuickJSWASMModule, RELEASE_SYNC, newVariant } from "quickjs-emscripten";
import wasmModule from "./quickjs-release.wasm";
import fixtureSource from "./test-provider.js.txt";
import { executeProvider } from "../../src/quickjs-runner.js";
import { validateExecutionRequest } from "../../src/contracts.js";

const cloudflareVariant = newVariant(RELEASE_SYNC, { wasmModule });
let quickJsModulePromise;

function getCloudflareQuickJS() {
  quickJsModulePromise ??= newQuickJSWASMModule(cloudflareVariant);
  return quickJsModulePromise;
}

function json(status, payload, headers = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...headers
    }
  });
}

async function readLimitedBody(request, maxBytes) {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new Error("REQUEST_TOO_LARGE");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const joined = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(joined);
}

/**
 * Test-only Cloudflare adapter. It runs one bundled fixture and a mocked HTTP
 * response; it is not the production provider endpoint and is not deployed.
 *
 * The test token is a server-side Wrangler secret, never part of Estela's UI.
 */
export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    if (origin && (!env.ESTELA_ALLOWED_ORIGIN || origin !== env.ESTELA_ALLOWED_ORIGIN)) {
      return json(403, { ok: false, error: { code: "ORIGIN_NOT_ALLOWED" } });
    }

    const corsHeaders = origin ? {
      "access-control-allow-origin": origin,
      "access-control-allow-methods": "GET,POST,OPTIONS",
      "access-control-allow-headers": "authorization,content-type",
      "vary": "Origin"
    } : {};

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") {
      return json(200, {
        ok: true,
        service: "estela-nuvio-runtime-cloudflare-lab",
        runtime: "quickjs-emscripten",
        mode: "fixture-only"
      }, corsHeaders);
    }

    if (request.method !== "POST" || url.pathname !== "/v1/test-execute") {
      return json(404, { ok: false, error: { code: "NOT_FOUND" } }, corsHeaders);
    }

    if (!env.ESTELA_RUNTIME_TEST_TOKEN) {
      return json(503, { ok: false, error: { code: "TEST_TOKEN_NOT_CONFIGURED" } }, corsHeaders);
    }
    if (request.headers.get("Authorization") !== `Bearer ${env.ESTELA_RUNTIME_TEST_TOKEN}`) {
      return json(401, { ok: false, error: { code: "UNAUTHORIZED" } }, corsHeaders);
    }

    let input;
    try {
      const body = await readLimitedBody(request, 16_384);
      input = validateExecutionRequest(JSON.parse(body));
    } catch (error) {
      const tooLarge = error.message === "REQUEST_TOO_LARGE";
      return json(tooLarge ? 413 : 400, {
        ok: false,
        error: { code: tooLarge ? "REQUEST_TOO_LARGE" : "INVALID_REQUEST" }
      }, corsHeaders);
    }

    if (input.providerId !== "fixture.catalog") {
      return json(404, {
        ok: false,
        requestId: input.requestId,
        error: { code: "PROVIDER_NOT_REGISTERED" }
      }, corsHeaders);
    }

    try {
      const QuickJS = await getCloudflareQuickJS();
      const fixtureFetch = async () => new Response(
        JSON.stringify({ title: "Cloudflare fixture movie" }),
        { status: 200, headers: { "content-type": "application/json" } }
      );

      const result = await executeProvider({
        source: fixtureSource,
        request: input,
        allowedHosts: ["api.estela.example"],
        fetchImpl: fixtureFetch,
        quickJSModule: QuickJS
      });
      const status = result.ok ? 200 : (result.error?.code === "EXECUTION_TIMEOUT" ? 504 : 502);
      return json(status, result, corsHeaders);
    } catch {
      return json(500, {
        ok: false,
        requestId: input.requestId,
        providerId: input.providerId,
        error: { code: "RUNTIME_INITIALIZATION_FAILED" }
      }, corsHeaders);
    }
  }
};
