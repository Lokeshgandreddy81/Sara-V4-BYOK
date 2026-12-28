# Antigravity-Parity `/plan` Composer

Audit: [2026-12-28-plan-mode-antigravity-parity.md](../../docs/audits/2026-12-28-plan-mode-antigravity-parity.md)  
Choices: [choices.md](choices.md)

## Tasks

- [x] T1: Add `isDraftingPlan` state & calm inline `[ListChecks] plan |` composer prefix in `ChatInput.tsx` matching `goal` prefix styling.
- [x] T2: Lift `/plan` slash selection, manual `/plan ` typing, bare `/plan` submit, and `Shift+Tab` into inline plan mode without boilerplate text; send clean task with `swarmMode: "plan"`.
- [x] T3: Verify typecheck, `slashCommandDirectives.test.ts`, frontend build, and Playwright dark/light screenshots.
