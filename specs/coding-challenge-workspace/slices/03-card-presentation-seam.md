# T3 — Separate Problem and Code presentation

- **Owner:** `workspace_plan_risk_first`
- **Branch / worktree:** `agent/coding-challenge-workspace` / `/private/tmp/sara-coding-challenge-workspace`
- **Status:** `complete`
- **Depends on:** T2
- **Allowed write scope:** `frontend/src/features/chat/components/coding-challenges/CodingChallengeCard.tsx`, `frontend/src/features/chat/components/coding-challenges/CodingChallengeSession.tsx`, and their focused tests
- **Audit findings:** W-01, W-05

## Contract

The card can present the existing challenge description/hints separately from the existing code editor/results, while its default inline composition remains visually and behaviorally intact. A single session owner supplies state and callbacks to both presentations.

## Definition of done

- [x] The optional renderer receives separate title, language controls, prompt/hints, and editor/results regions from one card instance.
- [x] Inline mode keeps the same card wrapper, single header wrapper, region order, and session behavior when no renderer is supplied.
- [x] `CodingChallengeSession` forwards the renderer while retaining ownership of the draft, grade, submit, and reveal callbacks.
- [x] No editor dependency, parser, formatter, or new execution behavior is introduced.

Workspace helper copy and pane arrangement remain in T4/T5. This seam enables that layout without rendering a second coding session.

## Verification

Focused card rendering checks cover default inline order and all four custom-renderer regions. The integrated workspace render and visual comparison are recorded in T6 because T3 does not create panes or a screenshot.

## Delegated decisions

## Chosen API

`CodingChallengeCard` and `CodingChallengeSession` accept an optional `renderSections` callback that receives `{ problemHeader, codeHeader, problemContent, codeContent }` React nodes. `problemHeader` and `problemContent` form the Problem/hints surface; `codeHeader` and `codeContent` form the Code/editor/results surface. With no callback, the card renders those parts in the current inline structure. T4 can arrange the nodes in panes through one session instance.

## Verification

Verified: `node --import tsx --import ./frontend/src/testSupport/ignoreStyles.mjs --test ./frontend/src/features/chat/components/coding-challenges/codingChallengeCard.test.ts` passed 10/10; Prettier `--check` passed for the T3 source, test, and spec files; `npm run typecheck` passed from the worktree root (contracts, backend, frontend). SSR checks set `globalThis.React` in the test file because the existing `TextWithCodeBlocks.tsx` uses classic JSX and does not import the React binding; production files were not changed for this harness issue. `git diff --check` passed. No workspace screenshot was produced in this seam-only slice.
