# Decisions

Audit: [2026-12-29-browser-command-ui.md](../../docs/audits/2026-12-29-browser-command-ui.md)

| Finding | Verdict | Rationale |
|---|---|---|
| **W1** — Boilerplate leaked into composer & user bubble | `ACT NOW (P0)` | Add `browserMode?: boolean` on `ChatRequestSchema` while preserving legacy regex detection. |
| **W2** — Inline `browser \|` prefix, `/browse ` alias & badge | `ACT NOW (P0)` | Reuse `.goal-inline-prefix` / `.goal-inline-divider` + quiet `Browser` user badge; accept `/browse ` as a typed alias. |
| **W3** — Explicit `browserMode` contract flag | `ACT NOW (P1)` | Pass `browserMode: true` explicitly from `chatRunExecutor.ts`. |
| **W4** — Open-canvas `BrowserBriefCard` | `ACT NOW (P1)` | Parse optional fenced `sara-browser-brief` blocks with status, outcome summary, concise action trace, safe clickable sources, and copy/follow-up actions. |
| **W5** — Strip `/browser ` & `/browse ` from thread titles | `ACT NOW (P1)` | Extends `deriveInitialConversationTitle`. |
| **W6** — Embedded remote browser VM video stream | `SCALE-GATED (DEFER)` | Heavy infra & isolation overhead; defer until browser-task retention justifies it. |
