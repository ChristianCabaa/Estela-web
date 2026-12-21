# Estela — Nuvio Worker Runtime

Status: design and implementation preparation
Branch: `feature/nuvio-worker-runtime`
Target: keep the existing GitHub Pages UI unchanged; add a remote execution adapter behind the existing Nuvio provider controls.

## User experience

The Worker is an implementation detail. The Estela interface must remain simple:
- Keep the current Stremio / Scrapers Nuvio tabs and provider switches.
- Do not expose Worker, QuickJS, deployment, or infrastructure controls in the normal UI.
- Show useful provider errors only when a request fails (for example, timeout, unsupported provider API, or no sources).
- Keep the service endpoint in one configuration constant. Do not ask users to configure it individually.
- If the service is not configured or unavailable, Stremio must continue working and Nuvio should show a concise unavailable status.

## Trust boundaries

1. GitHub Pages serves the Estela static client only.
2. A Cloudflare Worker accepts a narrow JSON request containing a known repository/provider identifier and media metadata (TMDB id, movie/TV, season, episode).
3. The Worker resolves the provider from a server-controlled repository registry. The browser must not submit arbitrary JavaScript source or an arbitrary provider script URL.
4. The Worker downloads provider source from the registered repository and executes it in a QuickJS/WebAssembly runtime with explicit resource limits.
5. The runtime receives only the compatibility globals and host functions needed by the selected provider. Network requests are mediated by the Worker host, not direct unrestricted access.
6. Results are validated, size-limited, normalized, and returned as JSON. The Worker does not fetch, proxy, cache, or relay the media bytes themselves.

## Security requirements

- Never use `eval`, `new Function`, or page-context execution for provider code.
- Do not accept source code, arbitrary URLs, or arbitrary module names from the client.
- Enforce HTTPS and a server-maintained hostname policy for provider network requests; reject localhost, private, link-local, and metadata-service destinations. Revalidate every redirect target.
- Apply per-invocation CPU/time, memory, request-count, response-size, and concurrency limits.
- Disable access to filesystem, process, environment secrets, Worker bindings, cookies, and browser globals inside the guest runtime.
- Do not expose API keys or secrets to provider code unless a specific provider contract requires a secret and the secret is authorized for that purpose.
- Use CORS allowlisting for the Estela Pages origin, validate request shape and media IDs, and add rate limiting / abuse controls.
- Treat provider output as untrusted. Validate URLs, headers, subtitles, strings, and array sizes before returning them.
- Do not store or log full media URLs, tokens, cookies, or personal data. Keep operational logs minimal.
- A provider timeout or exception must not prevent other selected providers from running.

## Compatibility contract

The first pilot is Nuvio Latam+ / Max. Its observed contract is:
`getStreams(tmdbId, mediaType, season, episode)`
where `mediaType` is `movie` or `tv`; the return value is an array of stream objects. Preserve safe fields such as title/name, URL, quality, headers, and subtitles where the player supports them.

The reference Nuvio implementation uses a broad compatibility environment (including fetch, Promise, JSON, Date, Math, URL encoding, module.exports, and provider-specific helpers). This does not mean every provider can run unchanged in a small sandbox. Build compatibility incrementally from observed requirements and test each provider independently. Do not copy the reference implementation's `new Function` execution strategy.

## Initial rollout

1. Confirm QuickJS/WASM can be bundled and instantiated in Cloudflare Workers with hard execution limits.
2. Implement a minimal Worker health endpoint and a provider registry for the pilot.
3. Implement the runtime adapter and a strict mediated fetch bridge.
4. Run a non-production test provider and verify timeout, memory, URL-policy, redirect, and malformed-output handling.
5. Add the Max provider pilot only after its external host requirements are enumerated and approved.
6. Connect the existing Estela provider selection to the Worker without changing the visible layout.
7. Test iOS Safari, Stremio regression, movie/TV identifiers, headers/subtitles, and failure isolation.
8. Deploy the Worker separately; only then configure the production endpoint in Estela.

## Deployment and privacy

The Worker is a companion service and does not need a visible screen in Estela. It will have its own deployment and operational limits. The service may receive TMDB identifiers and provider requests; the client must disclose this in a concise privacy note before enabling remote execution. Do not claim the service is free or unlimited: verify the selected Cloudflare plan and current limits before deployment.

## Out of scope for the pilot

- Running every provider from all three repositories.
- Arbitrary user-supplied scraper repositories in the remote runtime.
- Proxying, downloading, caching, or redistributing video/audio media.
- Bypassing provider authentication, subscriptions, paywalls, or access controls.
