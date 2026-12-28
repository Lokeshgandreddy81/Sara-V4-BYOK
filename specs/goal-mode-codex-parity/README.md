# Spec — `/goal` Mode: OpenAI Codex Parity

Audit: [2026-12-28-goal-mode-codex-parity.md](../../docs/audits/2026-12-28-goal-mode-codex-parity.md)
Triage: [choices.md](choices.md)
Resolves: `G1`, `G2`, `G3`, `G4`, `G5`, `G6`.

## Atomic Tasks

| ID | Owner | Write Scope | Depends On | Status |
|---|---|---|---|---|
| **T1** | Contracts | `packages/contracts/src/types/goalMode.ts`, `packages/contracts/src/schemas/goalMode.ts`, `packages/contracts/src/utils/goalCommand.ts`, `packages/contracts/src/schemas/index.ts`, `packages/contracts/src/types/index.ts`, `packages/contracts/src/browser.ts`, `packages/contracts/src/utils/goalCommand.test.ts` | — | done |
| **T2** | Backend | `backend/src/domains/chat/application/goalMode.ts`, `backend/src/domains/chat/application/chat.service.ts`, `backend/src/domains/chat/application/goalMode.test.ts` | T1 | done |
| **T3** | Frontend | `frontend/src/features/chat/state/modeMetadata.ts`, `frontend/src/features/chat/components/GoalStatusBar.tsx`, `frontend/src/features/chat/components/ChatInput.tsx`, `frontend/src/features/chat/components/ChatWindow.tsx`, `frontend/src/features/chat/state/chatRunExecutor.ts`, `frontend/src/features/chat/components/GoalStatusBar.test.ts` | T1, T2 | done |
| **T4** | Verify | Build, typecheck, unit tests, boundary/secret gates, visual dark/light verification capture of `GoalStatusBar` | T3 | done |

## Invariants
1. Selecting `/goal` never dumps raw English system-prompt boilerplate into the user's textarea or chat bubble.
2. Lifecycle commands (`/goal`, `/goal status`, `/goal pause`, `/goal resume`, `/goal edit <text>`, `/goal clear`) execute deterministically client-side with zero LLM calls.
3. User owns create/edit/pause/resume/clear; the model may only transition `active → complete | blocked` with a short evidence note.
4. Legacy `goalMode?: boolean` requests continue to work unchanged.
5. Goal state stays strictly isolated per conversation thread and renders cleanly in both light and dark themes.
