# Web Access Audit: Codex vs. Antigravity vs. OpenCode vs. Sara V4

**Date:** 2026-12-27  
**Scope:** `web_search` and `web_fetch` tool contracts, domain filtering, provider error handling, and rate-limit resilience in Sara V4 BYOK.  
**Governs:** `backend/src/domains/chat/application/webTools.ts`, `backend/src/domains/credentials/application/webSearchClient.ts`, `backend/src/domains/chat/application/presentationDelivery.ts`.

## External SOTA Comparison

| Product | Search Tool | Fetch Tool | Domain Filtering | Provider Model | Rate-Limit / Failure Behavior |
| --- | --- | --- | --- | --- | --- |
| **OpenAI Codex CLI** | `web_search` (`cached`, `live`, `indexed`, `disabled`) | None built-in (snippets only; MCP for full pages) | `allowed_domains` config list | First-party OpenAI index | Default `cached` avoids live latency/cost & prompt-injection exposure |
| **Google Antigravity** | `search_web({ query, domain? })` | `read_url_content({ url })` | Explicit optional `domain` argument | Managed platform tool + MCP extensibility | Clean separation between query text and domain constraint |
| **OpenCode** | `websearch` | `webfetch` (Markdown/text/HTML, up to 120s timeout) | Provider query / config | Pluggable BYOK keys (Exa, Tavily, Firecrawl, Parallel, TinyFish) or disabled | Tool stripped when disabled |
| **Sara V4 (before)** | `web_search({ query, maxResults? })` | `web_fetch({ url })` (SSRF-safe HTML/text/PDF + `isKnownLink` guard) | None — models emit fragile inline `site:host/path` | BYOK keys (Tavily, Brave, Serper) | `failOnError` dropped error body; zero `429` retry; Tavily returned HTTP 400 on bare `site:github.com/...` |

## Primary Findings & Sources

- **Tavily Search API:** Expects bare hostnames in `include_domains` (JSON array, no scheme/path) and rejects empty or bare `site:`-only queries with HTTP 400.
- **Brave Search API:** Free/base tiers commonly enforce `1 QPS`; parallel `web_search` calls return HTTP `429` with `Retry-After`.
- **Serper API:** Direct Google SERP wrapper; supports inline `site:<host>` operator natively inside `q`.
- **Markdown tables vs. structured visual validation:** `COMPARE_IN_TABLE_RE` in `packages/contracts/src/utils/visualValidation.ts` classified plain `"summarize the comparison in a short table"` requests as `intent: "visual"`, triggering false-positive `"Visual could not be rendered"` notices when models replied with valid Markdown tables and no `sara-ui:table` fence.

## Anti-Bloat Triage

| ID | Finding | Verdict | Rationale |
| --- | --- | --- | --- |
| **W1** | Add optional `domain` param to `web_search` (Antigravity / Codex pattern) + normalize inline `site:` operators for Tavily | **ACT NOW (P0)** | Eliminates the live Tavily HTTP 400 confirmed in production (`site:github.com/vercel/next.js/releases`). Zero new deps or UI bloat. |
| **W2** | Surface sanitized JSON error body (`detail`/`error`/`message`) in `webSearchClient.ts` | **ACT NOW (P0)** | Turns opaque `(HTTP 400).` into actionable diagnostics inside the tool disclosure row. |
| **W3** | Retry HTTP `429` once (respecting `Retry-After` capped at `2s`, honoring `AbortSignal`) | **ACT NOW (P1)** | Fixes parallel `web_search` bursts hitting Brave's 1 QPS limit without stalling interactive runs. |
| **W4** | Short-circuit plain Markdown comparison tables in `presentationDelivery.ts` | **ACT NOW (P0)** | Eliminates false-positive `"Visual could not be rendered"` errors and 2 wasted repair calls on valid Markdown tables. |
| **W5** | Add `Exa` / `Firecrawl` BYOK search providers | **SCALE-GATED (DEFER)** | Valid OpenCode parity item; defer until users request a provider beyond Tavily/Brave/Serper, because it spans contracts, vault, controller, and Connectors UI. |
| **W6** | First-party cached search index (Codex `cached` mode) | **REJECT / KILL** | Contradicts Sara's strict zero-platform-search-cost BYOK invariant. |
| **W7** | Replace `web_fetch` SSRF/HTML/PDF reader | **REJECT / KILL** | `webPageReader.ts` already enforces `safeFetchExternal`, manual redirects, `https` upgrade, PDF extraction, SPA hints, and `isKnownLink` exfiltration protection. |
| **W8** | In-run short-TTL `web_search` dedup cache (identical `(query, domain, maxResults)`) | **SCALE-GATED (DEFER)** | Useful only if telemetry shows repeated identical queries within a single turn inflating BYOK search billing. |
