import test from "node:test";
import assert from "node:assert/strict";
import { createRuntimeApi } from "../src/api.js";

const token = "test-router-token";
const requestBody = JSON.stringify({
  version: 1,
  requestId: "api-test-0001",
  providerId: "fixture.catalog",
  media: { tmdbId: "777", mediaType: "movie", season: null, episode: null }
});

function api(overrides = {}) {
  return createRuntimeApi({
    registry: new Map([["fixture.catalog", {
      source: "fixture source",
      allowedHosts: ["api.estela.example"],
      limits: { timeoutMs: 500 }
    }]]),
    authToken: token,
    allowedOrigin: "https://christiancabaa.github.io",
    runner: async (args) => ({
      ok: true,
      requestId: args.request.requestId,
      providerId: args.request.providerId,
      streams: [{ url: "https://cdn.estela.example/video.mp4" }]
    }),
    ...overrides
  });
}

test("health endpoint exposes only basic service status", async () => {
  const response = await api()({ method: "GET", path: "/health", headers: {}, body: "" });
  assert.equal(response.status, 200);
  assert.equal(JSON.parse(response.body).registeredProviders, 1);
});

test("execution endpoint fails closed without the router token", async () => {
  const response = await api()({
    method: "POST",
    path: "/v1/execute",
    headers: {},
    body: requestBody
  });
  assert.equal(response.status, 401);
});

test("execution resolves a provider only from the server-side registry", async () => {
  let called = false;
  const response = await api({
    runner: async (args) => {
      called = true;
      assert.equal(args.source, "fixture source");
      assert.deepEqual(args.allowedHosts, ["api.estela.example"]);
      return { ok: true, requestId: args.request.requestId, providerId: args.request.providerId, streams: [] };
    }
  })({
    method: "POST",
    path: "/v1/execute",
    headers: { authorization: `Bearer ${token}` },
    body: requestBody
  });
  assert.equal(called, true);
  assert.equal(response.status, 200);
});

test("execution rejects arbitrary provider IDs", async () => {
  const body = JSON.parse(requestBody);
  body.providerId = "client.supplied.code";
  const response = await api()({
    method: "POST",
    path: "/v1/execute",
    headers: { authorization: `Bearer ${token}` },
    body: JSON.stringify(body)
  });
  assert.equal(response.status, 404);
  assert.equal(JSON.parse(response.body).error.code, "PROVIDER_NOT_REGISTERED");
});

test("browser origins outside the configured Pages origin are rejected", async () => {
  const response = await api()({
    method: "POST",
    path: "/v1/execute",
    headers: { origin: "https://attacker.example", authorization: `Bearer ${token}` },
    body: requestBody
  });
  assert.equal(response.status, 403);
});


test("marks a retryable admission rejection as pre-execution", async () => {
  const handler = api({
    admissionCheck: async () => ({
      allowed: false,
      retryable: true,
      status: 429,
      code: "ENGINE_QUOTA_EXHAUSTED",
      message: "Engine quota exhausted."
    })
  });
  const response = await handler({
    method: "POST",
    path: "/v1/execute",
    headers: { authorization: `Bearer ${token}` },
    body: requestBody
  });
  assert.equal(response.status, 429);
  assert.equal(response.headers["x-estela-execution-started"], "false");
  assert.equal(response.headers["x-estela-retryable"], "true");
  assert.equal(JSON.parse(response.body).error.code, "ENGINE_QUOTA_EXHAUSTED");
});
