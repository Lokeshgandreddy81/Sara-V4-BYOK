# Decisions

Audit: [2026-12-28-debug-ui.md](../../docs/audits/2026-12-28-debug-ui.md)

| Finding | Verdict | Rationale |
|---|---|---|
| **D1** — Hardcoded light-only colors | `ACT NOW (P0)` | Replace with Sara OKLCH tokens (`--sara-emerald-*`, `--sara-amber-*`, `--sara-rose-*`, `--text-strong`, `--surface-base`, `--theme-code-bg`). |
| **D2** — Open-canvas redesign | `ACT NOW (P1)` | Quote-rail symptom & root cause, soft borderless monospace patch editor, hairline hypothesis input, quiet inline Hints toggle, unboxed test-case rows, rounded-full `Run & grade` CTA. |
| **D3** — Icon, inline `debug \|` prefix & clean titles | `ACT NOW (P1)` | Add `Bug` icon, `.goal-inline-prefix`, `Debug` user bubble badge, strip `/debug ` in `deriveInitialConversationTitle`. |
