import test from "node:test";
import assert from "node:assert/strict";

process.env.ESTELA_ROUTER_TOKEN = "lambda-local-fixture-token";
process.env.ESTELA_ALLOWED_ORIGIN = "https://christiancabaa.github.io";
const { handler } = await import("../adapters/aws-lambda/handler.js");

test("AWS Lambda adapter handles API Gateway v2 health requests", async () => {
  const result = await handler({
    rawPath: "/health",
    requestContext: { http: { method: "GET" } },
    headers: {}
  });
  assert.equal(result.statusCode, 200);
  assert.equal(JSON.parse(result.body).service, "estela-nuvio-runtime");
});

test("AWS Lambda adapter rejects execute requests without a bearer token", async () => {
  const result = await handler({
    rawPath: "/v1/execute",
    requestContext: { http: { method: "POST" } },
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      version: 1,
      requestId: "lambda-local-test-0001",
      providerId: "fixture.catalog",
      media: { tmdbId: "1", mediaType: "movie", season: null, episode: null }
    })
  });
  assert.equal(result.statusCode, 401);
  assert.equal(JSON.parse(result.body).error.code, "UNAUTHORIZED");
});
