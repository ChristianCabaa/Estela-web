import { createRuntimeApi } from "../../src/api.js";
import { loadLabProviderRegistry } from "../../src/provider-registry.js";

let apiPromise;

function getApi() {
  apiPromise ??= loadLabProviderRegistry().then((registry) => createRuntimeApi({
    registry,
    authToken: process.env.ESTELA_ROUTER_TOKEN,
    allowedOrigin: process.env.ESTELA_ALLOWED_ORIGIN,
    fetchImpl: globalThis.fetch
  }));
  return apiPromise;
}

/**
 * AWS Lambda handler for API Gateway HTTP API payload format 2.0.
 * No provider source, host allowlist, or execution limits are accepted from the event.
 */
export async function handler(event) {
  const api = await getApi();
  let body = event.body || "";
  if (event.isBase64Encoded && typeof body === "string") {
    body = Buffer.from(body, "base64").toString("utf8");
  }

  const request = {
    method: event.requestContext?.http?.method || event.httpMethod || "GET",
    path: event.rawPath || event.path || "/",
    headers: event.headers || {},
    body
  };
  const result = await api(request);

  return {
    statusCode: result.status,
    headers: result.headers,
    body: result.body,
    isBase64Encoded: false
  };
}
