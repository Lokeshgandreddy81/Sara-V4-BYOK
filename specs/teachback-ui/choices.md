# Decisions

Audit: [2026-12-28-teachback-ui.md](../../docs/audits/2026-12-28-teachback-ui.md)

| Finding | Verdict | Rationale |
|---|---|---|
| **TB1** — Hardcoded light-only colors in dark mode | `ACT NOW (P0)` | Replace all `indigo-100`/`emerald-50`/`amber-50`/`rose-100` classes with Sara OKLCH tokens (`--sara-emerald-*`, `--sara-amber-*`, `--sara-rose-*`). |
| **TB2** — Nested box-inside-box clutter | `ACT NOW (P1)` | Redesign `TeachbackScorecard` in open-canvas style: `p-5/p-6`, quote-rail misconception callout, unboxed invariant rows, borderless two-column Strengths/Gaps, clean inline Next Step, and step dots on active turn. |
| **TB3** — Inline `teachback \|` prefix + clean bubble & title | `ACT NOW (P1)` | Reuse `.goal-inline-prefix`, add `Teach-back` user bubble label, and strip `/teachback ` in `deriveInitialConversationTitle`. |
| **TB4** — Slash-menu icon + concise picker subtitle | `ACT NOW (P1)` | Add `MessageSquareText` icon case in `ComposerAutocompleteMenu.tsx` and tighten subtitle. |
| **TB5** — FSRS coupling in verdict card | `SCALE-GATED (DEFER)` | Out of scope for this UI polish pass. |
| **TB6** — Fullscreen blurting canvas | `REJECT / KILL` | Breaks conversational flow. |
