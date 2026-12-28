# `/review` Command UI Upgrade

Audit: [2026-12-28-review-command-ui.md](../../docs/audits/2026-12-28-review-command-ui.md)  
Choices: [choices.md](choices.md)  
Resolves: `R1`, `R2`, `R3`, `R4`, `R5`, `R6`.

## Atomic Tasks

| ID | Write Scope | Status |
|---|---|---|
| **T1** — Audit & spec | `docs/audits/2026-12-28-review-command-ui.md`, `specs/review-command/*` | done |
| **T2** — Contracts & backend review mode | `packages/contracts/src/schemas/index.ts`, `backend/src/domains/chat/application/chat.service.ts` | done |
| **T3** — `reviewParser` & `ReviewReportCard` | `frontend/src/features/chat/components/review/*` | done |
| **T4** — Composer prefix, badge, message wiring & titles | `composerAutocomplete.ts`, `ChatInput.tsx`, `ChatMessages.tsx`, `chatRunExecutor.ts` | done |
| **T5** — E2E, full gates & visual review | `frontend/e2e/review-ui.spec.ts` + monorepo gates | done |

## Verification

- `npm run typecheck` — PASS (0 errors across `contracts`, `backend`, `frontend`)
- `npm run build --workspace=@charan-interiors/frontend` — PASS (`1.95s`)
- `npm run check:feature-boundaries` — PASS
- Unit tests (`reviewParser.test.ts`, `composerAutocomplete.test.ts`) — PASS (`19/19`)
- Playwright E2E (`frontend/e2e/review-ui.spec.ts`) — PASS (`2/2`, `11.5s`, `dark-modern` & `total-default`)
- Playwright E2E (`frontend/e2e/slash-commands.spec.ts`) — PASS (`8/8`)
- Visual screenshot review — PASS across Iteration 1 & Iteration 2 (open card, triaged state, and full-screen dark/light views). Iteration 2 replaced duplicate severity dots with Linear-style severity-colored triage rings, aligned expanded bodies pixel-flush under titles, added live verdict progression (`Blocking cleared` / `Ready to ship`), `Expand all` / `Collapse all`, clickable copy-on-location chips, secondary `Fix N warnings` handoff, and checklist-aware markdown copy (`- [x]` / `- [ ]`).
