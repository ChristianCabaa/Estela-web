# Estela — Nuvio Runtime Lab

This is the first portable runtime experiment for the Nuvio integration. It is intentionally separate from the GitHub Pages application.

## Current scope

- Node.js reference host using `quickjs-emscripten` 0.32.0.
- One isolated QuickJS runtime per provider execution.
- Versioned request contract for movie and TV metadata.
- Asynchronous `getStreams(tmdbId, mediaType, season, episode)` invocation.
- CPU interruption, memory and stack ceilings.
- Controlled fetch bridge with an exact server-side hostname allowlist, HTTPS-only destinations, safe methods/headers, redirect revalidation, and response-size limits.
- Normalized HTTPS stream/subtitle output; sensitive headers such as cookies and authorization are not forwarded.
- Harmless fixture provider and automated tests.

## Run locally

Requires Node.js 20 or later.

```bash
cd runtime
npm install
npm test
npm run benchmark
```

The benchmark reports a **local Node.js baseline only**. It does not represent a Cloudflare Workers, Google Cloud Run, or AWS Lambda measurement.

## Security boundary

The provider source is passed to QuickJS, never to the page's JavaScript engine. Provider code does not receive Node.js globals, filesystem APIs, process access, cloud bindings, credentials, or unrestricted network access.

The fetch bridge is disabled unless the host supplies a fetch implementation and a server-controlled hostname allowlist. The browser/client must never be allowed to choose that allowlist or submit arbitrary source code to a production runtime.

The current allowlist checks exact hostnames and revalidates every redirect. Production adapters must additionally enforce DNS/IP egress protections at the platform boundary to prevent a permitted hostname from resolving to private, link-local, or metadata-service addresses.

## Deliberate limitations

- This is a laboratory/reference host, not a deployed service.
- There are no Cloudflare, Cloud Run, or Lambda deployment adapters yet.
- There is no production provider registry or repository-source integrity pipeline yet.
- The fixture uses a mocked network response; no real provider host is contacted.
- No Nuvio production scraper is executed.
- No service is provisioned, and no billing is enabled.

## Next acceptance gates

1. Run tests and benchmark in CI.
2. Add Cloudflare-specific WASM bundling/initialization and verify it in the Workers test environment.
3. Package the same runtime contract into a Cloud Run container.
4. Package the Node.js adapter for AWS Lambda.
5. Run identical compatibility and security suites on all three platforms.
6. Only after passing these gates, test one real provider against its explicitly reviewed host list.
