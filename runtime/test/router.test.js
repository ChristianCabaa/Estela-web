import test from "node:test";
import assert from "node:assert/strict";
import { EngineRouter, EngineUnavailableError, createHttpEngine } from "../src/engine-router.js";

const request = { requestId: "router-test-0001", providerId: "fixture.catalog" };
const success = (engine) => ({ ok: true, requestId: request.requestId, engineResult: engine, streams: [] });

test("uses the primary engine when it succeeds", async () => {
  const router = new EngineRouter([
    { id: "cloudflare", execute: async () => success("cloudflare") },
    { id: "cloud-run", execute: async () => success("cloud-run") }
  ]);
  const result = await router.execute(request);
  assert.equal(result.ok, true);
  assert.equal(result.engine, "cloudflare");
  assert.equal(result.attempts.length, 1);
});

test("fails over only after an explicit pre-execution infrastructure rejection", async () => {
  const router = new EngineRouter([
    { id: "cloudflare", execute: async () => {
      throw new EngineUnavailableError("Quota rejected before invocation.", {
        code: "QUOTA_EXHAUSTED", retryable: true, executionStarted: false, status: 429
      });
    }},
    { id: "cloud-run", execute: async () => success("cloud-run") }
  ]);
  const result = await router.execute(request);
  assert.equal(result.ok, true);
  assert.equal(result.engine, "cloud-run");
  assert.equal(result.attempts[0].outcome, "retryable_infrastructure_failure");
});

test("does not replay a provider error on another engine", async () => {
  let fallbackCalled = false;
  const router = new EngineRouter([
    { id: "cloudflare", execute: async () => ({
      ok: false, category: "provider",
      error: { code: "NO_SOURCES", message: "No sources found." }
    })},
    { id: "lambda", execute: async () => { fallbackCalled = true; return success("lambda"); }}
  ]);
  const result = await router.execute(request);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "NO_SOURCES");
  assert.equal(fallbackCalled, false);
});

test("does not replay an unknown transport outcome", async () => {
  let fallbackCalled = false;
  const router = new EngineRouter([
    { id: "cloudflare", execute: async () => {
      throw new Error("socket timed out after sending request");
    }},
    { id: "lambda", execute: async () => { fallbackCalled = true; return success("lambda"); }}
  ]);
  const result = await router.execute(request);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "ENGINE_OUTCOME_UNKNOWN");
  assert.equal(fallbackCalled, false);
});

test("opens a circuit after repeated safe infrastructure failures", async () => {
  let calls = 0;
  const router = new EngineRouter([
    { id: "cloudflare", execute: async () => {
      calls += 1;
      throw new EngineUnavailableError("Quota unavailable.", {
        code: "QUOTA_EXHAUSTED", retryable: true, executionStarted: false
      });
    }},
    { id: "lambda", execute: async () => success("lambda") }
  ], { failureThreshold: 2, cooldownMs: 30_000 });

  await router.execute(request);
  await router.execute(request);
  assert.equal(calls, 2);
  assert.equal(router.getStatus()[0].circuit, "open");

  const callsBefore = calls;
  await router.execute(request);
  assert.equal(calls, callsBefore);
});

test("HTTP adapter fails closed on transport timeouts", async () => {
  const engine = createHttpEngine({
    id: "cloud-run",
    url: "https://runtime.example/v1/execute",
    token: "secret-token",
    fetchImpl: async () => { throw new Error("network timeout"); }
  });
  await assert.rejects(
    engine.execute(request),
    (error) => error instanceof EngineUnavailableError &&
      error.retryable === false && error.executionStarted === "unknown"
  );
});

test("HTTP adapter requires explicit pre-execution retry headers", async () => {
  const engine = createHttpEngine({
    id: "cloud-run",
    url: "https://runtime.example/v1/execute",
    token: "secret-token",
    fetchImpl: async () => new Response(JSON.stringify({
      ok: false, error: { code: "QUOTA_EXHAUSTED", message: "Quota exhausted." }
    }), {
      status: 429,
      headers: {
        "x-estela-retryable": "true",
        "x-estela-execution-started": "false"
      }
    })
  });
  await assert.rejects(engine.execute(request), (error) => (
    error instanceof EngineUnavailableError &&
    error.retryable === true &&
    error.executionStarted === false
  ));
});


test("routes an explicitly pre-execution HTTP quota rejection to the next engine", async () => {
  const primary = createHttpEngine({
    id: "cloudflare",
    url: "https://cloudflare-runtime.example/v1/execute",
    token: "server-only-token",
    fetchImpl: async () => new Response(JSON.stringify({
      ok: false,
      error: { code: "QUOTA_EXHAUSTED", message: "Quota exhausted before execution." }
    }), {
      status: 429,
      headers: {
        "x-estela-retryable": "true",
        "x-estela-execution-started": "false"
      }
    })
  });
  const router = new EngineRouter([
    primary,
    { id: "cloud-run", execute: async () => success("cloud-run") }
  ]);
  const result = await router.execute(request);
  assert.equal(result.ok, true);
  assert.equal(result.engine, "cloud-run");
  assert.equal(result.attempts[0].code, "QUOTA_EXHAUSTED");
});

test("returns a clear unavailable result when every engine rejects before execution", async () => {
  const reject = (id) => ({
    id,
    execute: async () => {
      throw new EngineUnavailableError("Capacity exhausted.", {
        code: "CAPACITY_EXHAUSTED",
        retryable: true,
        executionStarted: false,
        status: 503
      });
    }
  });
  const router = new EngineRouter([reject("cloudflare"), reject("cloud-run")], {
    failureThreshold: 1,
    cooldownMs: 30_000
  });
  const result = await router.execute(request);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "NO_ENGINE_AVAILABLE");
  assert.equal(router.getStatus().every((engine) => engine.circuit === "open"), true);

  const next = await router.execute(request);
  assert.equal(next.error.code, "ALL_ENGINES_CIRCUIT_OPEN");
});
