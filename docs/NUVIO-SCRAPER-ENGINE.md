# Estela — Nuvio Scraper Engine

Status: Phase 1 implemented — repository manifest manager; scraper execution not implemented  
Branch: `feature/nuvio-scraper-engine`

## Goal

Extend Estela without breaking its existing Stremio addon support. Estela should support two separate source types:

1. Stremio-compatible addons: remote HTTP resources (`manifest.json`, `catalog`, `meta`, `stream`, `subtitles`).
2. Nuvio plugin repositories: a repository manifest listing JavaScript scraper files. Each enabled scraper exposes a `getStreams(tmdbId, mediaType, seasonNum, episodeNum)` Promise contract and returns stream metadata.

These are not interchangeable protocols. A Nuvio plugin repository URL must not be treated as a Stremio addon manifest.

## Initial Nuvio repositories — all three are in scope

Estela is intended to support these three repositories together in the same Nuvio integration, not as separate manual tasks:

| Repository | Manifest URL | Purpose / notes |
|---|---|---|
| **Nuvio Latam+** | `https://streams.ticolibre.com/plugins/nuvio-latam/manifest.json` | Spanish-language provider collection previously selected for Estela. |
| **Nuvio K-dramas Latino** | `https://raw.githubusercontent.com/Kokuuuuuun/Nuvio-Kdramas-Providers-Latino/main/manifest.json` | Specialized Latino/Spanish K-drama providers. |
| **Nuvio Repack Latam** | `https://raw.githubusercontent.com/pirs02/Nuvio-Repack-Latam/main/manifest.json` | Version `0.3.0` inspected; declares 82 providers for Spanish-language movies, series, anime and Asian dramas. |

The first two URLs are taken from the user's previously shared sources and must be checked for availability and current manifest shape during implementation. The Repack manifest was inspected directly. Its provider metadata includes IDs, supported media types, source filenames, enabled state, language and author.

The Repack README states that some adult-content providers are enabled by default. Estela's provider manager must make provider-level enable/disable controls explicit and should default to a conservative selection rather than blindly enabling every provider.

All three are Nuvio plugin repositories, **not** Stremio addons. Do not add their URLs to the current Stremio Addons list or attempt to call them using `/catalog`, `/meta`, or `/stream` HTTP routes.

### Multiple-repository behavior

- Let the user add, remove, refresh, and enable/disable each repository independently.
- Show providers grouped by their repository of origin.
- Persist repositories and provider settings separately from the existing `estela:addons` Stremio configuration.
- Keep provider IDs scoped to their repository; do not assume IDs are globally unique.
- When merging stream results, preserve provider and repository attribution and suppress only genuine duplicate stream entries. Do not collapse different providers solely because their display names or URLs look similar.
- A failure in one repository or provider must not prevent the other repositories or Stremio addons from returning results.

## Current implementation status

- The Estela UI now has separate Stremio and Nuvio sections.
- The three selected Nuvio repositories are preconfigured and their manifests are fetched independently.
- Users can add, refresh, and remove repositories; provider selections are stored locally and default to off.
- Provider metadata is displayed when the manifest exposes a supported `providers` or `plugins` array.
- **No provider JavaScript is downloaded for execution or executed. Nuvio streams are not yet integrated into playback.** This is deliberate until a real isolated runtime and network boundary are available.

## Proposed architecture

- **Repository adapter:** fetch and validate a Nuvio plugin repository manifest; resolve provider script URLs relative to the manifest; preserve provider metadata (id, name, language, supported types, filename, settings).
- **Provider manager:** allow repositories to be added/removed and individual providers to be enabled/disabled. Persist configuration separately from the existing `estela:addons` list.
- **Execution adapter:** run provider code in an isolated QuickJS-compatible runtime, never with `eval` or unrestricted page context. Give each invocation a bounded lifetime, memory/network limits, and a narrow compatibility API.
- **Stream normalizer:** convert returned provider streams to Estela's existing source model while preserving headers, subtitles, quality, size, provider name, repository origin, and any required playback metadata.
- **UI:** separate “Addons Stremio” and “Scrapers Nuvio” sections, with repository cards, per-provider switches, and source grouping in the existing source picker.

## Important constraints

- GitHub Pages is static hosting; it cannot execute scraper code server-side.
- Browser-native JavaScript execution is not a safe substitute for Nuvio's sandbox. Do not execute downloaded provider source with `eval`, `new Function`, or the page's global context.
- A remote execution service is a possible fallback, but it changes the trust boundary: provider code and requests would run on a server, not on the user's device. It needs explicit user choice, strict isolation, allowlisted provider IDs, outbound-request controls, timeouts, response limits, and transparent disclosure.
- Some Nuvio providers depend on runtime-specific globals or request extensions. Compatibility must be tested provider-by-provider; do not promise that every scraper will work.
- Do not proxy or redistribute media. Estela should only display source metadata and pass the selected URL/headers to a compatible player.
- Keep the existing Stremio addon flow intact.

## Implementation sequence

1. Add Nuvio repository detection and validation for all three initial manifest URLs, without executing scripts.
2. Add repository/provider list management, refresh, independent enable/disable, and persistence.
3. Prototype the runtime against one user-selected, open-source provider and document compatibility gaps.
4. Add execution only after sandbox and network boundaries are validated.
5. Normalize and merge results from all three repositories with Stremio streams, retaining attribution.
6. Test movies, episodic content, language labels, headers, subtitles, duplicate handling, failure isolation, and iOS Safari behavior.

## Acceptance criteria

- Stremio addons continue to install and return streams as before.
- All three Nuvio manifests are recognized as repositories, not rejected as invalid Stremio manifests.
- Repositories can be managed independently and their providers enabled individually.
- One compatible test provider from the initial repository set returns a normalized source without exposing the app's page context.
- Failed repositories/providers do not prevent other repositories or Stremio addons from returning results.
- No untrusted provider source executes in the main browser context.
