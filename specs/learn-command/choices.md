# Decisions

Audit: [2026-12-28-learn-command-ui.md](../../docs/audits/2026-12-28-learn-command-ui.md)

| Finding | Verdict | Rationale |
|---|---|---|
| **L1** — Boilerplate leaked into composer & user bubble | `ACT NOW (P0)` | Add `learnMode?: boolean` on `ChatRequestSchema` and keep legacy regex detection intact. |
| **L2** — Inline `learn \|` composer prefix | `ACT NOW (P0)` | Reuse `.goal-inline-prefix` / `.goal-inline-divider` matching `/plan`, `/goal`, `/flashcards`, `/grill-me`. |
| **L3** — Open-canvas `LearnDraftCard` with real save | `ACT NOW (P1)` | Parse optional fenced `sara-learn-draft` blocks into an airy, gridline-free review card wired to existing `saveChatPreferences` and `createSkillFromJson`. |
| **L4** — Target selector + token cost indicator | `ACT NOW (P1)` | Clean radio target picker (`Custom instructions` vs `Personal skill`) + subtle `~N tok` readout (`tabular-nums`). |
| **L5** — Inline Edit toggle before saving | `ACT NOW (P1)` | Lets users tighten the rule text inside the card before committing it to global context. |
| **L6** — Strip `/learn ` from auto thread titles | `ACT NOW (P1)` | Extends `deriveInitialConversationTitle` in `chatRunExecutor.ts`. |
| **L7** — Background implicit rule detection | `SCALE-GATED (DEFER)` | Wait for `/learn` usage metrics before adding passive suggestions. |
| **L8** — Marketplace / team catalog expansion | `REJECT / KILL` | Frozen surface per Rule 13. |
