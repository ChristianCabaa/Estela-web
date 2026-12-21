import { readFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { executeProvider } from "../src/quickjs-runner.js";

const source = await readFile(new URL("../fixtures/test-provider.js", import.meta.url), "utf8");
const request = {
  version: 1,
  requestId: "benchmark-run-0001",
  providerId: "fixture.catalog",
  media: { tmdbId: "12345", mediaType: "movie", season: null, episode: null }
};
const fetchImpl = async () => ({
  ok: true,
  status: 200,
  headers: { get: () => "application/json" },
  text: async () => JSON.stringify({ title: "Benchmark" })
});

const started = performance.now();
const result = await executeProvider({
  source,
  request,
  allowedHosts: ["api.estela.example"],
  fetchImpl
});
const elapsedMs = performance.now() - started;

process.stdout.write(JSON.stringify({
  benchmark: "quickjs-provider-fixture",
  success: result.ok,
  elapsedMs: Number(elapsedMs.toFixed(2)),
  streamCount: result.streams?.length ?? 0,
  error: result.error ?? null,
  note: "Local Node.js baseline only; not a Cloudflare, Cloud Run, or Lambda measurement."
}, null, 2) + "\n");

if (!result.ok) process.exitCode = 1;
