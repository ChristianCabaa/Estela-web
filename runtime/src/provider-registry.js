import { readFile } from "node:fs/promises";

const fixtureSourcePromise = readFile(
  new URL("../fixtures/test-provider.js", import.meta.url),
  "utf8"
);

/**
 * The registry is server-controlled. The request body may select a provider ID,
 * but it can never supply source code, a manifest URL, or network permissions.
 */
export async function loadLabProviderRegistry() {
  const fixtureSource = await fixtureSourcePromise;
  return new Map([
    ["fixture.catalog", Object.freeze({
      id: "fixture.catalog",
      source: fixtureSource,
      allowedHosts: Object.freeze(["api.estela.example"]),
      limits: Object.freeze({
        timeoutMs: 2_500,
        memoryBytes: 16 * 1024 * 1024,
        stackBytes: 512 * 1024,
        sourceBytes: 128 * 1024,
        maxStreams: 20
      })
    })]
  ]);
}
