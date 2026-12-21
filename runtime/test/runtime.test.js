import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { executeProvider } from "../src/quickjs-runner.js";
import { performSafeFetch } from "../src/fetch-bridge.js";
import { validateExecutionRequest, validateStreams } from "../src/contracts.js";
import { performSafeFetch } from "../src/fetch-bridge.js";

const fixture = await readFile(new URL("../fixtures/test-provider.js", import.meta.url), "utf8");
const request = {
  version: 1,
  requestId: "test-run-0001",
  providerId: "fixture.catalog",
  media: { tmdbId: "12345", mediaType: "movie", season: null, episode: null }
};

function mockFetch(body = { title: "Película de prueba" }) {
  return async (url, options) => ({
    ok: true,
    status: 200,
    headers: { get: (name) => name.toLowerCase() === "content-type" ? "application/json" : null },
    text: async () => JSON.stringify(body),
    requestUrl: url,
    requestOptions: options
  });
}

test("validates the versioned Nuvio execution request", () => {
  assert.equal(validateExecutionRequest(request).media.tmdbId, "12345");
  assert.throws(
    () => validateExecutionRequest({ ...request, version: 99 }),
    /Unsupported request contract version/
  );
  assert.throws(
    () => validateExecutionRequest({ ...request, media: { tmdbId: "x", mediaType: "other" } }),
    /mediaType must be movie or tv/
  );
});

test("executes an asynchronous provider in an isolated QuickJS runtime", async () => {
  const result = await executeProvider({
    source: fixture,
    request,
    allowedHosts: ["api.estela.example"],
    fetchImpl: mockFetch()
  });

  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.streams.length, 1);
  assert.equal(result.streams[0].quality, "1080p");
  assert.match(result.streams[0].title, /Película de prueba/);
  assert.equal(result.streams[0].subtitles[0].lang, "spa");
});

test("rejects provider fetches outside the server-side host allowlist", async () => {
  const malicious = `
    module.exports = {
      async getStreams() {
        await fetch("https://not-allowed.example/data");
        return [];
      }
    };
  `;
  const result = await executeProvider({
    source: malicious,
    request,
    allowedHosts: ["api.estela.example"],
    fetchImpl: mockFetch()
  });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "PROVIDER_EXECUTION_FAILED");
  assert.match(result.error.message, /Fetch destination is not allowed/);
});

test("interrupts an infinite guest loop", async () => {
  const infinite = `
    module.exports = { getStreams() { while (true) {} } };
  `;
  const result = await executeProvider({
    source: infinite,
    request,
    limits: { timeoutMs: 100 }
  });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "EXECUTION_TIMEOUT");
});

test("validates stream output and strips sensitive headers", () => {
  const streams = validateStreams([{
    url: "https://cdn.estela.example/video.mp4",
    headers: {
      "user-agent": "EstelaTest/1.0",
      "authorization": "must-not-leak",
      "cookie": "must-not-leak"
    }
  }]);
  assert.deepEqual(streams[0].headers, { "user-agent": "EstelaTest/1.0" });
  assert.deepEqual(validateStreams([{ url: "http://cdn.estela.example/video.mp4" }]), []);
});

test("blocks redirects outside the configured allowlist", async () => {
  const redirectFetch = async () => ({
    ok: false,
    status: 302,
    headers: { get: (name) => name.toLowerCase() === "location"
      ? "https://outside.estela.example/steal" : null },
    text: async () => ""
  });
  await assert.rejects(
    performSafeFetch("https://api.estela.example/start", {}, {
      allowedHosts: ["api.estela.example"],
      fetchImpl: redirectFetch
    }),
    /Fetch destination is not allowed/
  );
});


test("provides an inert console for providers that call console.log", async () => {
  const source = `
    console.log("provider diagnostic may contain sensitive values");
    module.exports = {
      async getStreams() {
        return [{ url: "https://cdn.estela.example/console-fixture.mp4", quality: "720p" }];
      }
    };
  `;
  const result = await executeProvider({ source, request });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.streams.length, 1);
});

test("drops an unsafe HTTP stream while preserving valid HTTPS sources", () => {
  const streams = validateStreams([
    { url: "http://legacy-cdn.example/video.mp4", quality: "480p" },
    { url: "https://cdn.estela.example/video.mp4", quality: "1080p" }
  ]);
  assert.equal(streams.length, 1);
  assert.equal(streams[0].quality, "1080p");
});


test("enforces the wall-clock deadline for providers that never settle", async () => {
  const source = `
    module.exports = { getStreams() { return new Promise(() => {}); } };
  `;
  const started = Date.now();
  const result = await executeProvider({
    source,
    request,
    limits: { timeoutMs: 75 }
  });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "EXECUTION_TIMEOUT");
  assert.ok(Date.now() - started < 1_000, "provider timeout should not leave the request hanging");
});


test("cancels oversized network responses while streaming", async () => {
  const oversizedFetch = async () => new Response("x".repeat(1_000_001), {
    status: 200,
    headers: { "content-type": "text/plain" }
  });
  await assert.rejects(
    performSafeFetch("https://api.estela.example/large", {}, {
      allowedHosts: ["api.estela.example"],
      fetchImpl: oversizedFetch
    }),
    /Fetch response is too large/
  );
});
