# `/learn` UI Upgrade

Audit: [2026-12-28-learn-command-ui.md](../../docs/audits/2026-12-28-learn-command-ui.md)  
Choices: [choices.md](choices.md)  
Resolves: `L1`, `L2`, `L3`, `L4`, `L5`, `L6`.

## Goal

Bring `/learn` to the same open-canvas polish as `/grill-me` (Iteration 4): clean inline `learn |` composer prefix, zero leaked boilerplate, clean thread titles, and an interactive `LearnDraftCard` that lets users edit, choose **Custom instructions** vs **Personal skill**, inspect approximate token cost, and save directly via existing APIs.

## Atomic Tasks

| ID | Write Scope | Depends On | Status |
|---|---|---|---|
| **T1** — Contracts & backend | `packages/contracts/src/schemas/index.ts`, `backend/src/domains/chat/application/chat.service.ts` | — | done |
| **T2** — Parser, card & tests | `frontend/src/features/chat/components/learn/learnParser.ts`, `learnParser.test.ts`, `LearnDraftCard.tsx` | T1 | done |
| **T3** — Composer, picker & titles | `frontend/src/features/chat/components/composerAutocomplete.ts`, `composerAutocomplete.test.ts`, `KeyboardShortcutsModal.tsx`, `ChatInput.tsx`, `frontend/src/features/chat/state/chatRunExecutor.ts` | T1 | done |
| **T4** — Wiring & E2E verification | `frontend/src/features/chat/components/ChatMessages.tsx`, `ChatWindow.tsx`, `frontend/src/features/skills/publicApi.ts`, `frontend/e2e/slash-commands.spec.ts`, `frontend/e2e/learn-ui.spec.ts` | T2, T3 | done |

## Iteration 2 — Compact editorial note redesign

- Replaced the stacked gray rule slab and two full-width radio rows in `LearnDraftCard.tsx` with a quote-rail rule directly on the card canvas, quiet top-right `Edit` / `Copy` ghost controls, and a single compact segmented `Instructions · Skill` toggle (with a subtle emerald dot on the recommended target) beside a rounded-full `Save` button.
- Cut vertical height by ~35% while keeping inline edit, token estimate, copy, error handling, and real save flows intact.
- Verified: `npm run typecheck` PASS (0 errors); frontend Vite build PASS (`1.97s`); Playwright E2E (`learn-ui.spec.ts` + `slash-commands.spec.ts`, Chromium) PASS (10/10).

## Verification

- `npm run typecheck` — PASS (0 errors across `contracts`, `backend`, `frontend`).
- `npm run build` — PASS (all workspaces built; frontend `2.88s`).
- `npm run check:feature-boundaries` — PASS.
- `npm run check:backend-domain-boundaries` — PASS.
- `npm run audit:secrets` — PASS (0 leaks).
- Focused unit tests (`learnParser`, `grillMeParser`, `composerAutocomplete`, `slashCommandDirectives`) — PASS (36/36).
- Playwright E2E (`learn-ui.spec.ts`, `grill-me-ui.spec.ts`, `slash-commands.spec.ts`, Chromium) — PASS (12/12).
- Visual verification (`dark-modern` & `total-default`) — verified open-canvas card, inline `learn |` prefix, clean `Learn` user badge, clean thread titles, `~N tok` readout, inline edit, and `Save to instructions` flow.
