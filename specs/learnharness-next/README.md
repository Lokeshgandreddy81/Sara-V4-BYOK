# LearnHarness Next — `/debug`, `/teachback`, and `/sql`

Goal: add three interactive learning modes to `Sara-V4-BYOK` (`/debug`, `/teachback`, and `/sql`) following the LearnHarness parity architecture (server-held answers/rubrics/tests, `.strict()` learner-safe contract schemas, single-render message cards, sticky mode pills, and roadmap grounding via `lookup_roadmap_node`).

## Task Decomposition (`T1`–`T5`)

| Task | Phase   | Owner       | Branch / Worktree                         | Dependencies     | Allowed Write Scope                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ---- | ------- | ----------- | ----------------------------------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `T1` | Phase 0 | Coordinator | `main`                                    | None             | `specs/learnharness-next/*`, `packages/contracts/src/types/{debugLab,teachback,sqlLab}.ts`, `packages/contracts/src/schemas/{debugLab,teachback,sqlLab}.ts`, `packages/contracts/src/schemas/{debugLab,teachback,sqlLab}.test.ts`, `packages/contracts/src/schemas/index.ts`, `packages/contracts/src/browser.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `T2` | Phase 1 | Worker A    | `feat/debug-lab` (`.worktrees/debug-lab`) | `T1`             | `backend/src/domains/chat/application/debugLabTools.ts`, `backend/src/domains/chat/application/debugLabTools.test.ts`, `frontend/src/features/chat/components/debug-lab/*`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `T3` | Phase 1 | Worker B    | `feat/teachback` (`.worktrees/teachback`) | `T1`             | `backend/src/domains/chat/application/teachbackTools.ts`, `backend/src/domains/chat/application/teachbackTools.test.ts`, `frontend/src/features/chat/components/teachback/*`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `T4` | Phase 1 | Worker C    | `feat/sql-lab` (`.worktrees/sql-lab`)     | `T1`             | `backend/src/domains/chat/application/sqlRunner.ts`, `backend/src/domains/chat/application/sqlRunner.test.ts`, `backend/src/domains/chat/application/sqlLabTools.ts`, `backend/src/domains/chat/application/sqlLabTools.test.ts`, `frontend/src/features/chat/components/sql-lab/*`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `T5` | Phase 2 | Coordinator | `main`                                    | `T2`, `T3`, `T4` | Merge `feat/debug-lab`, `feat/teachback`, `feat/sql-lab` into `main`, then wire shared hotspots: `backend/src/domains/chat/application/slashCommands.ts`, `backend/src/domains/chat/application/chat.service.ts`, `backend/src/domains/chat/http/chat.controller.ts`, `frontend/src/features/chat/components/composerAutocomplete.ts`, `frontend/src/features/chat/components/ChatInput.tsx`, `frontend/src/features/chat/state/modeMetadata.ts`, `frontend/src/features/chat/components/ChatMessages.tsx`, `frontend/src/features/chat/components/ChatWindow.tsx`, `frontend/src/features/chat/components/TeachingPracticeModePill.tsx`, `frontend/src/features/chat/components/chatTypes.ts`, `frontend/src/features/chat/state/chatRunExecutor.ts`, `frontend/src/features/chat/state/learningPersistence.ts` (+ corresponding unit tests) |

## Shared Hotspot Isolation Rule (Phase 1)

Workers A, B, and C **must never edit**:

- `backend/src/domains/chat/application/chat.service.ts`
- `backend/src/domains/chat/http/chat.controller.ts`
- `backend/src/domains/chat/application/slashCommands.ts`
- `frontend/src/features/chat/components/ChatInput.tsx`
- `frontend/src/features/chat/components/composerAutocomplete.ts`
- `frontend/src/features/chat/state/modeMetadata.ts`
- `frontend/src/features/chat/components/ChatWindow.tsx`
- `frontend/src/features/chat/components/ChatMessages.tsx`

## Security & Answer-Isolation Invariants

1. **`/debug`:** Hidden regression test assertions/expected outputs, `referenceFix`, and `rootCause` remain server-only until the learner passes all tests or explicitly clicks **Reveal**. `SanitizedDebugLabChallengeSchema` and `DebugLabGradeResultSchema` are `.strict()` Zod schemas.
2. **`/teachback`:** The server-held mastery rubric (`invariants` statements and `plantedMisconception`) never appears in `LearnerTeachbackStateSchema` or `TeachbackMetadataSchema` while the session is active. Only `invariantCount` is exposed before the structured `TeachbackVerdict` is emitted (up to 3 probe turns).
3. **`/sql`:** Learner queries execute in an isolated in-memory `better-sqlite3` database seeded per challenge, enforcing read-only mode (`PRAGMA query_only = ON` + statement allowlist), multi-statement rejection, row cap (`200` rows), and execution timeout. `referenceSql` and `expectedResult` stay server-only until pass or explicit **Reveal**.

## Definition of Done & Verification Gates

All Phase 3 gates must pass from the repository root:

- `npm run typecheck`
- `npm test`
- `npm run build`
- `npm run lint`
- `npm run check:feature-boundaries`
- `npm run check:backend-domain-boundaries`
- `npm run check:knowledge-grounding`
- `npm run audit:secrets`
- `npx prettier --check` on all created and modified files

## Known Issues

_None logged yet._
