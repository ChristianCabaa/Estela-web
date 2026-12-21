import test from "node:test";
import assert from "node:assert/strict";

process.env.ESTELA_ROUTER_TOKEN = "lambda-local-fixture-token";
process.env.ESTELA_ALLOWED_ORIGIN = "https://christiancabaa.github.io";
globalThis.fetch = async (input) => {
  const url = new URL(String(input));
  if (url.hostname !== "api.estela.example" || url.protocol !== "https:") {
    throw new Error("The Lambda adapter test blocks external network access.");
  }
  return new Response(JSON.stringify({ title: "Lambda fixture movie" }), {
    status: 200,
    headers: { "content-type": "application/json" }
  });
};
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


test("AWS Lambda adapter executes the fixture through the shared QuickJS runtime", async () => {
  const result = await handler({
    rawPath: "/v1/execute",
    requestContext: { http: { method: "POST" } },
    headers: {
      "content-type": "application/json",
      authorization: "Bearer lambda-local-fixture-token"
    },
    body: JSON.stringify({
      version: 1,
      requestId: "lambda-local-execute-0001",
      providerId: "fixture.catalog",
      media: { tmdbId: "444", mediaType: "movie", season: null, episode: null }
    })
  });
  assert.equal(result.statusCode, 200, result.body);
  const body = JSON.parse(result.body);
  assert.equal(body.ok, true);
  assert.equal(body.streams.length, 1);
  assert.match(body.streams[0].title, /Lambda fixture movie/);
});
