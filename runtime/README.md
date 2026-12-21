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
- A server-controlled provider registry (fixture only).
- A shared HTTP API with `GET /health` and authenticated `POST /v1/execute`.
- Local smoke scripts for Cloud Run and AWS Lambda adapters; no cloud account is used.
- Cloud Run Docker image build and AWS Lambda ZIP packaging scripts for deployment-artifact validation only. The Lambda package includes both the QuickJS host library and its pinned release WASM package; GitHub Actions uploads the ZIP as a short-lived workflow artifact.
- Initial Node adapters for Google Cloud Run (container server) and AWS Lambda (API Gateway HTTP API v2 handler).
- Cloudflare fixture-only Worker adapter with separately imported QuickJS release WASM, Wrangler dry-run build, and a local `workerd` smoke test.
- The Cloudflare adapter is test-only: `GET /health` and authenticated `POST /v1/test-execute`; its network response is mocked and it runs only the fixture provider.
- A conservative multi-engine router with circuit breakers and explicit pre-execution retry signalling; unknown outcomes and provider errors are not replayed.
- An HTTPS server-to-server engine client; it must only run in trusted server environments and keeps tokens out of the browser.

## Run locally

Requires Node.js 22 or later.

```bash
cd runtime
npm install
npm test
npm run benchmark
npm run start:cloud-run
npm run build:cloudflare
npm run test:cloudflare
npm run test:cloud-run
npm run package:lambda
docker build --pull=false -f adapters/cloud-run/Dockerfile -t estela-nuvio-runtime:local .
```

The local server listens on port 8080 by default. Set `ESTELA_ROUTER_TOKEN` before calling `POST /v1/execute`; the endpoint intentionally fails closed without this server-side token. Set `ESTELA_ALLOWED_ORIGIN` only when a browser origin is explicitly approved.

The benchmark reports a **local Node.js baseline only**. It does not represent a Cloudflare Workers, Google Cloud Run, or AWS Lambda measurement.

## Security boundary

The provider source is passed to QuickJS, never to the page's JavaScript engine. Provider code does not receive Node.js globals, filesystem APIs, process access, cloud bindings, credentials, or unrestricted network access.

The fetch bridge is disabled unless the host supplies a fetch implementation and a server-controlled hostname allowlist. The browser/client must never be allowed to choose that allowlist or submit arbitrary source code to a production runtime.

The current allowlist checks exact hostnames and revalidates every redirect. Production adapters must additionally enforce DNS/IP egress protections at the platform boundary to prevent a permitted hostname from resolving to private, link-local, or metadata-service addresses.

## Deliberate limitations

- This is a laboratory/reference host, not a deployed service.
- Cloud Run and Lambda HTTP adapters exist, but neither has been deployed or tested in its provider environment.
- Cloudflare fixture Worker adapter has passed the Wrangler dry-run build and local Worker runtime smoke test.
- Cloud Run and Lambda artifacts are still lab builds; they have not been deployed to their providers.
- There is no production provider registry or repository-source integrity pipeline yet.
- The fixture uses a mocked network response; no real provider host is contacted.
- Cloudflare uses a separate Worker entrypoint and a test-only route; it is not production-connected.
- No Nuvio production scraper is executed.
- No service is provisioned, and no billing is enabled.
- The Lambda ZIP and Cloud Run image are generated validation artifacts only; they are not uploaded anywhere.
- The API has no distributed rate limiter yet. A production edge gateway must enforce quotas and abuse protection before exposing execution publicly. The static GitHub Pages client must never contain the router token.

## Next acceptance gates

1. Pin provider source versions and maintain a reviewed, server-side hostname registry.
2. Complete end-to-end router tests for pre-execution quota responses and all-engine unavailability.
3. Validate the Cloud Run image and Lambda ZIP in their platform-compatible packaging formats.
4. Define the public-client-to-router authentication and abuse-control model without embedding service tokens in Estela.
5. Add provider-specific compatibility suites on all three platforms.
6. Only after authorization and hostname review, test a real provider against an explicitly approved host list.
