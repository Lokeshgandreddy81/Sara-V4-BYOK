# `/boost` Command UI Upgrade

Audit: [2026-12-29-boost-command-ui.md](../../docs/audits/2026-12-29-boost-command-ui.md)  
Choices: [choices.md](choices.md)  
Resolves: `B1`, `B2`, `B3`, `B4`, `B5`.

## Atomic Tasks

| ID | Write Scope | Status |
|---|---|---|
| **T1** — Audit & spec | `docs/audits/2026-12-29-boost-command-ui.md`, `specs/boost-command/*` | done |
| **T2** — Contracts & backend boost mode | `packages/contracts/src/schemas/index.ts`, `backend/src/domains/chat/application/chat.service.ts` | done |
| **T3** — `boostParser` & `BoostBriefCard` | `frontend/src/features/chat/components/boost/*` | done |
| **T4** — Composer prefix, badge, message wiring & titles | `ChatInput.tsx`, `ChatMessages.tsx`, `chatRunExecutor.ts` | done |
| **T5** — E2E, full gates & visual review | `frontend/e2e/boost-ui.spec.ts`, `frontend/e2e/slash-commands.spec.ts` | done |

## Verification

- `npm run typecheck` — PASS (0 errors across `contracts`, `backend`, `frontend`)
- `npm run build --workspace=@charan-interiors/frontend` — PASS (`2.59s`)
- `npm run check:feature-boundaries` — PASS
- Unit tests (`boostParser.test.ts`, `composerAutocomplete.test.ts`) — PASS (`19/19`)
- Playwright E2E (`frontend/e2e/boost-ui.spec.ts` + `frontend/e2e/slash-commands.spec.ts`) — PASS (`10/10`, `37.8s`)
- Visual screenshot review — PASS across card & full-screen `dark-modern` and `total-default` views. Fixed `.exercise-text` font override so card title renders in `Newsreader` serif, and updated `slash-commands.spec.ts` to assert the clean inline `boost-drafting-pill` instead of legacy boilerplate.
