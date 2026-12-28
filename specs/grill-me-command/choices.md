# Decisions

- **2026-12-28 — Prior T1 command-picker copy:** `ACT NOW (P1)` as a scoped copy/UI polish within the existing slash-command pattern. Integrated `fad5c441`; verification passed. Fresh visual critique noted the subtitle remained slightly dense at 382px (`N1`).

## 2026-12-28 — Full `/grill-me` UI Upgrade (Audit Triage)

Audit: [2026-12-28-grill-me-workspace.md](../../docs/audits/2026-12-28-grill-me-workspace.md)

| Finding | Verdict | Rationale |
|---|---|---|
| **G1** — Boilerplate leaked in composer & user bubble | `ACT NOW (P0)` | Add `grillMeMode?: boolean` on `ChatRequestSchema` so selecting `/grill-me` sends clean user text + structured flag while keeping legacy regex detection intact. |
| **G2** — Inline `grill-me \|` composer prefix | `ACT NOW (P0)` | Reuse `.goal-inline-prefix` / `.goal-inline-divider` styling from `/plan`, `/goal`, and `/flashcards`. Lift typed `/grill-me ` and support `Backspace` exit. |
| **G3** — Interactive one-question decision card | `ACT NOW (P1)` | Parse optional fenced `sara-grill-question` JSON blocks into an embedded T16 card (`Newsreader` serif prompt, `1–3` option rows, `Recommended` badge, keyboard accept, custom escape hatch) with plain-markdown fallback. Zero DB migration. |
| **G4** — Persistent `GrillMeStatusBar` | `ACT NOW (P1)` | Mirror `GoalStatusBar` above the composer: status pill, topic, `N decided · Qk/~M`, `Draft /plan`, `End`. |
| **G5** — Embedded `Alignment Brief` handoff card | `ACT NOW (P1)` | Parse optional fenced `sara-grill-brief` JSON blocks into an embedded brief card with `Copy md`, per-decision `Edit` (re-open), collapsed assumptions/deferred disclosure, `Ask 1 more`, and one-click `Proceed to /plan →`. |
| **G6** — Tighter picker & shortcuts copy | `ACT NOW (P1)` | Resolves `N1`: picker subtitle `"Align one question at a time before planning"`, shortcuts row `"One-by-one alignment interview"`. |
| **G7** — Right-side live Decision Brief dock | `SCALE-GATED (DEFER)` | Defer behind measurable `/grill-me` completion and mid-session re-open usage. |
| **G8** — Depth preset tables / cross-thread persistence | `SCALE-GATED (DEFER)` | Avoid schema bloat before retention validates it. |
| **G9** — Full-screen wizard / multi-question form dump | `REJECT / KILL` | Violates one-question-at-a-time UX and breaks conversational context. |
