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


## Multi-engine execution and automatic failover

Status: architecture decision for evaluation; no secondary provider is deployed or enabled yet.

### Provider order

The runtime router must be independent from the Estela UI and must use the same request/response contract across execution platforms.

1. **Primary — Cloudflare Workers.** Keep the original pilot target.
2. **Fallback 1 — Google Cloud Run.** First secondary platform to benchmark. Prefer region `northamerica-south1` (Mexico) when available for the deployed service and compatible with the required networking and pricing.
3. **Fallback 2 — AWS Lambda.** Second secondary platform to benchmark.
4. **Experimental — Vercel Functions.** Keep out of the production failover chain until it passes the same compatibility, security, and cost tests.
5. **VPS — explicitly out of scope for this phase.** Do not provision or budget a VPS.

The router must not imply that quotas are pooled or that the system is unlimited. Each provider has independent quotas, concurrency limits, regional availability, billing rules, and account-level restrictions. Failover improves resilience; it does not create guaranteed infinite capacity.

### Runtime portability

- Keep a shared runtime core based on QuickJS/WASM and a versioned request/response contract.
- Implement a thin platform adapter for each host. The adapter owns request parsing, runtime lifecycle, resource ceilings, mediated networking, response serialization, and platform telemetry.
- Do not give guest provider code direct access to platform SDKs, environment variables, filesystem, process APIs, credentials, or provider secrets.
- Expose only the explicitly approved compatibility globals and host bridge functions.
- Keep the same provider registry, source integrity/version policy, hostname policy, output validation, and security tests across all engines.
- Pin runtime/library versions and record the runtime build identifier in internal diagnostics.

### Failover policy

Fail over only on infrastructure-level conditions, such as provider quota/rate-limit responses, transient platform 5xx responses, connection failures, or platform timeouts. Use bounded retries, exponential backoff with jitter, per-engine circuit breakers, and a short health probe before returning a recovered engine to rotation.

Do not automatically retry or fail over for deterministic provider failures such as unsupported media, no results, invalid provider output, blocked destination, authentication failure, or a scraper exception. These conditions should be surfaced as provider-level outcomes; retrying them on another platform would not fix the underlying issue and could multiply outbound traffic.

Requests must carry a stable operation/request ID. The router must avoid duplicate execution where possible and must not return partial or unvalidated output. If every eligible engine is unavailable, return a clear temporary-unavailable response and allow a later retry. Never silently bypass provider policy or network restrictions during failover.

### Research snapshot — 21 December 2026

The following are documented platform capabilities, not measured Estela benchmark results:

| Platform | Relevant documented capability | Important qualification |
|---|---|---|
| Cloudflare Workers | Existing primary design target; platform-specific CPU, memory, and subrequest ceilings apply. | Recheck the selected plan and current per-invocation limits before deployment. |
| Google Cloud Run | Runs container images; request timeout defaults to 5 minutes and can be configured up to 60 minutes. A Mexico region, `northamerica-south1`, is listed. | Billing depends on region and CPU/memory/request configuration. The published free tier is subject to its terms and pricing basis; do not assume every region or workload is fully covered. |
| AWS Lambda | Up to 30 minutes per standard function invocation and up to 10,240 MB memory. Published free tier includes 1 million requests and 400,000 GB-seconds per month. | New accounts may have reduced concurrency/memory quotas. Compute duration and request charges apply beyond free allowances. |
| Vercel Functions | Hobby documents up to 2 GB memory and 300 seconds maximum duration; Node.js runtime is available. | Hobby is intended for personal/non-commercial use under Vercel's plan terms; verify eligibility and usage policy before considering it. Keep experimental. |

Official references:
- Cloud Run request timeout: https://docs.cloud.google.com/run/docs/configuring/request-timeout
- Cloud Run regions: https://docs.cloud.google.com/run/docs/setup
- Cloud Run pricing: https://cloud.google.com/run/pricing
- AWS Lambda quotas: https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html
- AWS Lambda pricing: https://aws.amazon.com/lambda/pricing/
- Vercel Functions limits: https://vercel.com/docs/functions/limitations
- QuickJS Emscripten runtime support: https://github.com/justjake/quickjs-emscripten

The QuickJS Emscripten project documents support for Node.js, Deno, Bun, and Cloudflare Workers. This is encouraging for portability but is not proof that the complete Nuvio compatibility layer, fetch bridge, WASM bundle, or every provider will work unchanged on each platform.

### Benchmark and acceptance plan

Run the same harmless test workload on each candidate before deploying provider code:

1. **Build/runtime smoke test:** instantiate QuickJS/WASM, execute a deterministic script, and dispose the runtime cleanly.
2. **Compatibility test:** exercise only the required guest APIs (Promise, JSON, Date, Math, encoding helpers, module exports, and the controlled fetch bridge).
3. **Security test:** verify CPU/time and memory ceilings, host allowlisting, redirect revalidation, private/link-local/metadata address rejection, response-size limits, and guest isolation.
4. **Failure test:** simulate quota/rate limit, 5xx, timeout, cold start, malformed output, and deterministic provider errors; confirm only infrastructure failures trigger failover.
5. **Performance test:** record cold and warm latency, CPU time, peak memory, external request count, concurrency behavior, and successful normalized outputs.
6. **Cost test:** estimate cost using observed request volume and execution measurements, including image/container storage, logging, networking, and any non-free supporting services.
7. **Regression test:** confirm Stremio still works and the visible Estela UI remains unchanged.

Start with a deterministic mock provider and stubbed network responses. Do not use the Max scraper or contact real provider hosts until the sandbox, network policy, and test harness pass review. Then run the Max pilot independently on the selected engine(s).

### Cost and deployment guardrails

- Do not create cloud projects, deploy services, enable paid plans, or attach billing as part of this design update.
- Do not provision a VPS in this phase.
- Prefer free allowances only for controlled evaluation, with budget alerts and hard spending controls where supported.
- A free allowance is not a promise of zero cost: verify billing requirements, eligibility, regional pricing, egress, logging, artifact storage, and overage behavior before any deployment.
- No secondary engine enters production failover until it passes the complete acceptance suite and its costs are understood.
