# Spec: P0 Prompt Caching & Sub-Daily Cron (`p0-prompt-caching-and-cron`)

**Governing Audit (Rule 12):** [docs/audits/2026-12-20-sara-v4-brutal-audit.md](../../docs/audits/2026-12-20-sara-v4-brutal-audit.md)  
**Triage & Decisions:** [choices.md](./choices.md)  
**Findings Resolved:** `F-COST-01` (Deterministic `PromptCachePlanner`), `F-INFRA-01` (Sub-daily production cron).

---

## Atomic Task Breakdown (Moat 1)

| Task | Scope & Objective | Allowed Write Scope | Definition of Done |
| :--- | :--- | :--- | :--- |
| **T1** | **Build `PromptCachePlanner` & Wire into Anthropic Providers** — Create `promptCachePlanner.ts` with deterministic `cache_control: { type: "ephemeral" }` placement across `tools`, `system`, and `messages` (strict <= 3 breakpoints); wire into `llm.service.ts` (streaming + non-streaming) and `anthropicSwarmToolAdapter.ts`. | `backend/src/domains/chat/providers/promptCachePlanner.ts`, `promptCachePlanner.test.ts`, `llm.service.ts`, `anthropicSwarmToolAdapter.ts` | Unit tests verify breakpoint placement, <= 4 cap, short-prompt passthrough, and swarm tool-loop prefix caching; all provider tests + `tsc --noEmit` green. |
| **T2** | **Sub-Daily Cron Workflow & Telemetry** — Add secret-gated `.github/workflows/scheduled-tasks-cron.yml` (`*/10 * * * *`) and emit structured `logEvent` telemetry on `handleScheduledTasksCron` completion. | `.github/workflows/scheduled-tasks-cron.yml`, `backend/src/platform/cron/cron.routes.ts`, `backend/src/platform/cron/cron.test.ts` | Cron unit tests pass, workflow YAML is valid, and `tsc --noEmit` is 0 errors. |
