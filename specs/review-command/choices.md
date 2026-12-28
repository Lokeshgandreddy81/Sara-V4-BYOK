# Decisions

Audit: [2026-12-28-review-command-ui.md](../../docs/audits/2026-12-28-review-command-ui.md)

| Finding | Verdict | Rationale |
|---|---|---|
| **R1** — Boilerplate leaked into composer & user bubble | `ACT NOW (P0)` | Add `reviewMode?: boolean` on `ChatRequestSchema` while keeping legacy regex detection intact. |
| **R2** — Inline `review \|` composer prefix | `ACT NOW (P0)` | Reuse `.goal-inline-prefix` / `.goal-inline-divider` matching all upgraded slash commands. |
| **R3** — Open-canvas `ReviewReportCard` | `ACT NOW (P1)` | Parse optional fenced `sara-review-report` blocks into an airy verdict + findings card using Sara OKLCH tokens. |
| **R4** — Severity filter tabs & triage checkboxes | `ACT NOW (P1)` | Inline `All · Blocking · Warning · Nit` filter (counts in `tabular-nums`) + local resolved/dismissed state + thin proportional resolved meter. |
| **R5** — 1-click *"Fix this"* / *"Fix all blocking"* handoff | `ACT NOW (P1)` | Dispatches a clean follow-up prompt into chat via existing `onSendMessage` / `onSubmit` flow. |
| **R6** — Strip `/review ` from auto thread titles | `ACT NOW (P1)` | Extends `deriveInitialConversationTitle` in `chatRunExecutor.ts`. |
| **R7** — GitHub/GitLab PR webhook bot | `SCALE-GATED (DEFER)` | Out of scope for BYOK single-user chat wedge right now. |
| **R8** — Always-on background review swarm | `REJECT / KILL` | Hidden token cost multiplier for BYOK users; keep `/review` explicit. |
