# Decisions

Audit: [2026-12-29-boost-command-ui.md](../../docs/audits/2026-12-29-boost-command-ui.md)

| Finding | Verdict | Rationale |
|---|---|---|
| **B1** — Boilerplate leaked into composer & user bubble | `ACT NOW (P0)` | Add `boostMode?: boolean` on `ChatRequestSchema` while preserving legacy regex detection. |
| **B2** — Inline `boost \|` composer prefix & user badge | `ACT NOW (P0)` | Reuse `.goal-inline-prefix` / `.goal-inline-divider` + quiet `Boost` user badge matching all upgraded commands. |
| **B3** — Explicit `boostMode` contract flag | `ACT NOW (P1)` | Pass `boostMode: true` explicitly from `chatRunExecutor.ts` alongside `effort: "High"`. |
| **B4** — Open-canvas `BoostBriefCard` | `ACT NOW (P1)` | Parse optional fenced `sara-boost-brief` blocks into a calm verification card: verdict headline, confidence indicator, trade-off/assumption bullets, verification checks (`verified` / `caution` / `open`), and 1-click follow-up actions. |
| **B5** — Strip `/boost ` from auto thread titles | `ACT NOW (P1)` | Extends `deriveInitialConversationTitle`. |
| **B6** — Automatic 3x–5x consensus voting | `REJECT / KILL` | Hidden BYOK cost multiplier without explicit consent. |
