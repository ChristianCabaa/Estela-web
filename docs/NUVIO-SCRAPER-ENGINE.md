# Estela — Nuvio Scraper Engine

Status: design / implementation plan  
Branch: `feature/nuvio-scraper-engine`

## Goal

Extend Estela without breaking its existing Stremio addon support. Estela should support two separate source types:

1. Stremio-compatible addons: remote HTTP resources (`manifest.json`, `catalog`, `meta`, `stream`, `subtitles`).
2. Nuvio plugin repositories: a repository manifest listing JavaScript scraper files. Each enabled scraper exposes a `getStreams(tmdbId, mediaType, seasonNum, episodeNum)` Promise contract and returns stream metadata.

These are not interchangeable protocols. A Nuvio plugin repository URL must not be treated as a Stremio addon manifest.

## First Nuvio repository to support

- Name: **Nuvio Repack Latam**
- Manifest: `https://raw.githubusercontent.com/pirs02/Nuvio-Repack-Latam/main/manifest.json`
- Upstream repository: `https://github.com/pirs02/Nuvio-Repack-Latam`
- Manifest version inspected: `0.3.0`
- Declares 82 providers, including Spanish-language providers for movies, series, anime and Asian dramas.
- Provider metadata includes IDs, supported media types, source filenames, enabled state, language and author.
- The repository README states that some adult-content providers are enabled by default. Estela's future provider manager should make provider-level enable/disable controls explicit and should default to a conservative selection rather than blindly enabling every provider.

This is a Nuvio plugin repository, **not** a Stremio addon. Do not add this URL to the current Stremio Addons list or attempt to call it using `/catalog`, `/meta`, or `/stream` HTTP routes.

## Proposed architecture

- **Repository adapter:** fetch and validate a Nuvio plugin repository manifest; resolve provider script URLs relative to the manifest; preserve provider metadata (id, name, language, supported types, filename, settings).
- **Provider manager:** allow repositories to be added/removed and individual providers to be enabled/disabled. Persist configuration separately from the existing `estela:addons` list.
- **Execution adapter:** run provider code in an isolated QuickJS-compatible runtime, never with `eval` or unrestricted page context. Give each invocation a bounded lifetime, memory/network limits, and a narrow compatibility API.
- **Stream normalizer:** convert returned provider streams to Estela's existing source model while preserving headers, subtitles, quality, size, provider name, and any required playback metadata.
- **UI:** separate “Addons Stremio” and “Scrapers Nuvio” sections, plus source grouping in the existing source picker.

## Important constraints

- GitHub Pages is static hosting; it cannot execute scraper code server-side.
- Browser-native JavaScript execution is not a safe substitute for Nuvio's sandbox. Do not execute downloaded provider source with `eval`, `new Function`, or the page's global context.
- A remote execution service is a possible fallback, but it changes the trust boundary: provider code and requests would run on a server, not on the user's device. It needs explicit user choice, strict isolation, allowlisted provider IDs, outbound-request controls, timeouts, response limits, and transparent disclosure.
- Some Nuvio providers depend on runtime-specific globals or request extensions. Compatibility must be tested provider-by-provider; do not promise that every scraper will work.
- Do not proxy or redistribute media. Estela should only display source metadata and pass the selected URL/headers to a compatible player.
- Keep the existing Stremio addon flow intact.

## Implementation sequence

1. Add Nuvio repository detection and manifest validation, without executing scripts.
2. Add provider list management and persistence.
3. Prototype the runtime against one user-selected, open-source provider and document compatibility gaps.
4. Add execution only after sandbox and network boundaries are validated.
5. Normalize and merge scraper results with Stremio streams.
6. Test movies, episodic content, language labels, headers, subtitles, failure isolation, and iOS Safari behavior.

## Acceptance criteria

- Stremio addons continue to install and return streams as before.
- Nuvio repository manifests are recognized as repositories, not rejected as invalid Stremio manifests.
- Providers can be enabled individually.
- One compatible test provider returns a normalized source without exposing the app's page context.
- Failed providers do not prevent other providers or Stremio addons from returning results.
- No untrusted provider source executes in the main browser context.
