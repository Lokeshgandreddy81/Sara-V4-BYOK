# `/practice` UI Upgrade

Audit: [2026-12-28-practice-ui.md](../../docs/audits/2026-12-28-practice-ui.md)  
Choices: [choices.md](choices.md)  
Resolves: `P1`, `P2`, `P3`, `P4`.

## Atomic Tasks

| ID | Write Scope | Status |
|---|---|---|
| **T1** — Audit & spec | `docs/audits/2026-12-28-practice-ui.md`, `specs/practice-ui/*` | done |
| **T2** — Redesign cards | `PracticeProblemCard.tsx`, `ConcludeSolutionCard.tsx` | done |
| **T3** — Composer, bubble & titles | `composerAutocomplete.ts`, `ChatInput.tsx`, `ChatMessages.tsx`, `chatRunExecutor.ts` | done |
| **T4** — E2E & visual verification | `frontend/e2e/practice-ui.spec.ts` + full gates | done |

## Iteration 2 — Writing surface, inline code & 1-click Copy

- Replaced the bordered, resize-handled textarea in `PracticeProblemCard.tsx` with a soft borderless writing surface (`resize-none`), added a quiet `⌘↵` cue once ready to submit, and added a subtle check icon on locked `Attempt submitted.` cards.
- Added toned inline `<code>` sizing (`11.5px` / `12.5px` / `13px`) and generous `leading-[1.68]` inside `ConcludeSolutionCard.tsx` so expressions like `mid = lo + Math.floor((hi - lo) / 2)` stay crisp on one line, plus a 1-click `Copy` ghost button on `Committed model solution`.
- Verified: `npm run typecheck` PASS (0 errors); frontend Vite build PASS (`1.89s`); `teachingPracticeCards.test.ts` PASS (6/6); Playwright E2E `practice-ui.spec.ts` (Chromium) PASS (2/2).

## Verification

- `npm run typecheck` — PASS (0 errors across `contracts`, `backend`, `frontend`).
- `npm run build --workspace=@charan-interiors/frontend` — PASS (`2.31s`).
- `npm run check:feature-boundaries` — PASS.
- Unit tests (`teachingPracticeCards`, `composerAutocomplete`) — PASS (6/6 + 15/15).
- Playwright E2E (`practice-ui.spec.ts`, Chromium) — PASS (2/2).
- Visual verification (`dark-modern` & `total-default`) — fixed raw markdown backticks inside `ConcludeSolutionCard` via `<ExerciseText />`; verified crisp contrast on `Next Problem →`, clean quote-rail committed solution, inline `practice |` prefix, `Practice` user badge, and clean thread titles.
