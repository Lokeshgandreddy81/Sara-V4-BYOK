# Decisions

Audit: [2026-12-28-practice-ui.md](../../docs/audits/2026-12-28-practice-ui.md)

| Finding | Verdict | Rationale |
|---|---|---|
| **P1** — Hardcoded `bg-neutral-900` CTA | `ACT NOW (P0)` | Switch to theme-safe `bg-[var(--text-strong)] text-[var(--surface-base)]`. |
| **P2** — Open-canvas card redesign | `ACT NOW (P1)` | Apply `rounded-[16px] p-5/p-6`, quiet dot-separated meta, clean `ExerciseText` hierarchy, hairline/quote-rail committed solution, semantic outcome tone, and rounded-full CTAs. |
| **P3** — Inline `practice \|` prefix + clean bubble & titles | `ACT NOW (P1)` | Reuse `.goal-inline-prefix`, add `Practice` user badge, strip `/practice ` in `deriveInitialConversationTitle`. |
| **P4** — Concise picker subtitle | `ACT NOW (P1)` | Tighten to `"Deliberate practice with committed solutions"`. |
