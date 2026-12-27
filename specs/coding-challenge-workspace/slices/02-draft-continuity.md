# T2 — One in-session draft owner

- **Owner:** `workspace_plan_risk_first`
- **Branch / worktree:** `agent/coding-challenge-workspace` based on `daa025d2` / `/private/tmp/sara-coding-challenge-workspace`
- **Status:** `complete`
- **Depends on:** T1
- **Allowed write scope:** `frontend/src/features/chat/components/ChatWindow.tsx`, `frontend/src/features/chat/components/ChatMessages.tsx`, `frontend/src/features/chat/components/RightWorkspacePanel.tsx` (review-approved provider seam), `frontend/src/features/chat/components/coding-challenges/CodingChallengeCard.tsx`, `frontend/src/features/chat/components/coding-challenges/CodingChallengeSession.tsx`, and the `codingChallengeDrafts` state module/test
- **Audit findings:** W-02

## Contract

The active conversation owns one in-memory coding draft per `(conversationId, challengeId)`. Inline and workspace presentations read and write the same code and selected language. There is no remote or cross-device persistence.

## Definition of done

- [x] Typing code or changing language in the inline view is reflected when opening the workspace.
- [x] Editing in the workspace is reflected when returning to inline chat.
- [x] Identically named challenge IDs in different conversations do not share drafts.
- [x] The selected challenge's grade, submission, reveal, and follow-up callbacks remain bound to the conversation that opened the workspace.
- [x] No second visible editor is mounted for the selected challenge while workspace mode is active.
- [x] Existing inline language dropdown, indentation keys, sandbox routing, and submission semantics stay intact.

## Verification

- Focused unit tests cover the saved-conversation and temporary-run keying, per-key draft updates/subscriptions, and suppression of the selected inline challenge.
- The inline → workspace → inline UI round-trip remains scheduled for the integrated T6 Playwright check; it was not browser-exercised in T2.

## Evidence

- `node --import tsx --test frontend/src/features/chat/state/codingChallengeDrafts.test.ts` — 4 passed (saved conversation isolation, temporary run identity, inline suppression, per-key updates/subscriptions).
- Focused existing `codingChallengeCard.test.ts` selection — 4 passed (line endings/readiness, result badge labels, editor indentation, native Tab navigation).
- `npm run typecheck` from the repository root — contracts, backend, and frontend passed.
- Prettier and `git diff --check` passed.
- The broader existing SSR-rendering card/ChatMessages tests hit `React is not defined` in unchanged `TextWithCodeBlocks.tsx` under the Node/tsx harness. No unrelated harness/source changes were made.

## Delegated decisions

The in-memory representation may be a typed map or record. It must have one owner in `ChatWindow` or an existing session boundary and must not use localStorage or backend state.
