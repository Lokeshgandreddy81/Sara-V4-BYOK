# `/debug` Lab UI Upgrade

Audit: [2026-12-28-debug-ui.md](../../docs/audits/2026-12-28-debug-ui.md)  
Choices: [choices.md](choices.md)  
Resolves: `D1`, `D2`, `D3`.

## Atomic Tasks

| ID | Write Scope | Status |
|---|---|---|
| **T1** — Audit & spec | `docs/audits/2026-12-28-debug-ui.md`, `specs/debug-ui/*` | done |
| **T2** — Redesign `DebugLabCard` & `DebugLabSession` | `frontend/src/features/chat/components/debug-lab/*` | done |
| **T3** — Composer prefix, icon, bubble & titles | `ComposerAutocompleteMenu.tsx`, `composerAutocomplete.ts`, `ChatInput.tsx`, `ChatMessages.tsx`, `chatRunExecutor.ts` | done |
| **T4** — E2E & visual verification | `frontend/e2e/debug-ui.spec.ts` + full gates | done |

## Verification

- `npm run typecheck` — PASS (0 errors across `contracts`, `backend`, `frontend`)
- `npm run build --workspace=@charan-interiors/frontend` — PASS (`2.12s`)
- `npm run check:feature-boundaries` — PASS
- Unit tests (`debugLabCard.test.ts`, `composerAutocomplete.test.ts`) — PASS (`19/19`, incl. `computeLineDiff`)
- Playwright E2E (`frontend/e2e/debug-ui.spec.ts`, `dark-modern` & `total-default`) — PASS (`2/2`, `11.3s`, incl. `debug-diff-view`)
- Playwright E2E (`frontend/e2e/slash-commands.spec.ts`, prior run) — PASS (`8/8`)
- Visual screenshot review — PASS across Iteration 1 & Iteration 2 (open/passed cards & full-screen dark/light views). Iteration 2 added a locked line-number gutter with diagnostic highlights, `Tab` indent & `⌘↵` submit, 1-click `Reset` when edited, single merged open footer, quiet post-pass state (demoted `Re-run`, tucked empty hypothesis, hidden unused hints), proportional test meter, exact line count (no phantom trailing line), and a line-level `Diff` / `Fix` toggle with 1-click `Copy`.
