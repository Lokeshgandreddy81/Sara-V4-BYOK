# T1 — Exact challenge and conversation binding

- **Owner:** `workspace_plan_risk_first`
- **Branch / worktree:** `agent/coding-challenge-workspace` based on `e15ae23a` / `/private/tmp/sara-coding-challenge-workspace`
- **Status:** `complete`
- **Depends on:** Audit triage in `choices.md`
- **Allowed write scope:** `frontend/src/features/chat/components/ChatWindow.tsx`, `frontend/src/features/chat/state/codingChallengeWorkspace.ts`, and the matching `codingChallengeWorkspace.test.ts`
- **Audit findings:** W-02

## Contract

Opening a coding workspace resolves the exact `targetId` in the active conversation. It never silently falls back to the newest challenge. The workspace is bound to the conversation that opened it; a stale panel cannot retarget after the active conversation changes.

## Definition of done

- [x] A pure resolver returns the requested challenge/message for multiple challenges in one conversation.
- [x] Missing targets produce an unavailable state with no submit or reveal binding.
- [x] The active workspace records the originating conversation and is hidden or closed when that conversation is no longer active.
- [x] Existing non-coding workspace panel selection remains unchanged.
- [x] Owning tests and formatting pass.

## Verification

Test exact older-target selection, missing target, and target identity scoped to the current conversation. Do not change challenge APIs or submission semantics.

## Evidence

- `node --import tsx --test frontend/src/features/chat/state/codingChallengeWorkspace.test.ts` — 4 passed.
- `node_modules/.bin/prettier --check` on `ChatWindow.tsx` and the new resolver/test files — passed.
- `npm run typecheck` from the repository root — contracts, backend, and frontend passed. The worktree uses the primary workspace's `frontend/node_modules` through an untracked local symlink; no dependency or package files were changed.
- Missing targets resolve to `null`, so `RightWorkspacePanel` receives no coding submit/reveal session binding and renders its existing unavailable state.

## Delegated decisions

The helper name and exact unavailable-state copy are reversible implementation details. The no-fallback behavior and conversation binding are fixed.
