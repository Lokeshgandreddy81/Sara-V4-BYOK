# Architecture & Triage Decisions — P0 Prompt Caching & Sub-Daily Cron (`specs/p0-prompt-caching-and-cron`)

**Governing Audit (Rule 12):** [docs/audits/2026-12-20-sara-v4-brutal-audit.md](../../docs/audits/2026-12-20-sara-v4-brutal-audit.md)  
**Date:** 2026-12-20  
**Status:** Active — Closing remaining P0 items (`F-COST-01`, `F-INFRA-01`).

---

## Codebase Verification vs. Audit Claims

| Audit Finding                                        | Verified Codebase Reality                                                                                                                                                                                                                                                                                                                                        | Triage Verdict                                                                                                                                                                                                                                                              |
| :--------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **F-COST-01: Missing `PromptCachePlanner`**          | **CONFIRMED:** `llm.service.ts` and `anthropicSwarmToolAdapter.ts` already parse `cache_read_input_tokens` and `cached_tokens`, **but zero Anthropic requests emit `cache_control: { type: "ephemeral" }` breakpoints**. Every multi-turn chat and every swarm tool-loop iteration pays 100% full input token cost on system prompts, tool schemas, and history. | **`ACT NOW (P0)`** — Build `PromptCachePlanner` (`promptCachePlanner.ts`) enforcing Anthropic's `tools → system → messages` cache hierarchy (max 3 ephemeral breakpoints) and wire it into `llm.service.ts` (streaming + non-streaming) and `anthropicSwarmToolAdapter.ts`. |
| **F-INFRA-01: Daily-only Vercel Cron (`0 2 * * *`)** | **CONFIRMED:** `cron.routes.ts` already supports authenticated `GET/POST /api/cron/scheduled-tasks` with constant-time `CRON_SECRET` verification and a 25s loop budget, while `vercel.json` is capped at once daily (`0 2 * * *`) on Hobby plans.                                                                                                               | **`ACT NOW (P0)`** — Add a fail-safe, secret-gated `.github/workflows/scheduled-tasks-cron.yml` (every 10 minutes, cleanly no-ops when `CRON_SECRET` is unset so forks/CI never fail) and add structured run telemetry to `cron.routes.ts`.                                 |

---

## Key Design Decisions

1. **Zero-regression threshold for `PromptCachePlanner`:** Only attach `cache_control: { type: "ephemeral" }` to `system` blocks at or above 512 characters (~128+ tokens) and to multi-turn `messages` (`length >= 2`), while always marking the final tool definition when `tools.length > 0`. Short single-turn prompts stay plain strings so existing lightweight calls and unit tests remain byte-for-byte compatible.
2. **Strict 4-breakpoint cap:** Anthropic enforces a maximum of 4 `cache_control` breakpoints per request. `PromptCachePlanner` emits at most 3 (last tool + system block + last block of penultimate message), leaving headroom and preventing `400 invalid_request_error`.
3. **Secret-gated sub-daily cron workflow:** `.github/workflows/scheduled-tasks-cron.yml` runs on `*/10 * * * *` and exits cleanly (`0`) if `CRON_SECRET` or `SARA_PRODUCTION_URL` is not configured, avoiding noisy CI failures on forks while giving production sub-daily execution out of the box.
