# `/browser` Command UI Upgrade

Audit: [2026-12-29-browser-command-ui.md](../../docs/audits/2026-12-29-browser-command-ui.md)  
Choices: [choices.md](choices.md)  
Resolves: `W1`, `W2`, `W3`, `W4`, `W5`.

## Atomic Tasks

| ID | Write Scope | Status |
|---|---|---|
| **T1** — Audit & spec | `docs/audits/2026-12-29-browser-command-ui.md`, `specs/browser-command/*` | done |
| **T2** — Contracts & backend browser mode | `packages/contracts/src/schemas/index.ts`, `backend/src/domains/chat/application/chat.service.ts` | done |
| **T3** — `browserParser` & `BrowserBriefCard` | `frontend/src/features/chat/components/browser/*` | done |
| **T4** — Composer prefix, alias, badge & titles | `ChatInput.tsx`, `ChatMessages.tsx`, `chatRunExecutor.ts` | done |
| **T5** — E2E, full gates & visual review | `frontend/e2e/browser-ui.spec.ts`, `frontend/e2e/slash-commands.spec.ts` | done |

## Verification

- `npm run typecheck` — PASS (0 errors across `contracts`, `backend`, `frontend`)
- `npm run build --workspace=@charan-interiors/frontend` — PASS (`2.34s`)
- `npm run check:feature-boundaries` — PASS
- Unit tests (`browserParser.test.ts`, `composerAutocomplete.test.ts`) — PASS (`19/19`, incl. `javascript:`/`data:` URL sanitization)
- Playwright E2E (`frontend/e2e/browser-ui.spec.ts`) — PASS (`2/2`, `11.4s`)
- Playwright E2E (`frontend/e2e/slash-commands.spec.ts`, prior run) — PASS (`8/8`)
- Visual screenshot review — PASS across Iteration 1 & Iteration 2 (`dark-modern` & `total-default`). Iteration 2 removed nested horizontal dividers, added subtle source hover surfaces with disambiguated same-host paths (`displayUrl`), turned `Actions taken` into a collapsible connected timeline (auto-collapsed past 3 steps), and softened inline code pill font weights via `font-normal!`.
