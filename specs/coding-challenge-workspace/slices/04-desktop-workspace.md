# T4 — Desktop three-pane workspace

- **Owner:** `workspace_plan_risk_first`
- **Branch / worktree:** `agent/coding-challenge-workspace` / `/private/tmp/sara-coding-challenge-workspace`
- **Status:** `complete`
- **Depends on:** T3
- **Allowed write scope:** `frontend/src/features/chat/components/ChatWindow.tsx`, `frontend/src/features/chat/components/ChatMessages.tsx`, `frontend/src/features/chat/components/RightWorkspacePanel.tsx`, `frontend/src/features/chat/components/workspace-panels/DockedLabPanel.tsx`, `frontend/src/features/chat/components/coding-challenges/CodingChallengeCard.tsx`, `frontend/src/index.css`, and focused tests/e2e fixture for this surface
- **Audit findings:** W-01, W-02, W-06

## Contract

When the user opens a coding challenge workspace and the available content width supports all three regions, show Problem at left, Code in the center, and the same Sara conversation/composer at right. Keep normal chat unchanged outside this challenge-specific state. Do not duplicate the chat or composer.

## Definition of done

- [x] The coding challenge action opens the workspace and selected challenge by exact ID.
- [x] Challenge prompt/hints, editor, and Sara conversation are visible in the intended left-to-right order on wide screens.
- [x] The central editor receives the largest usable canvas and preserves existing submit/grade/reveal behavior.
- [x] Non-coding dock modes and ordinary chat retain their current layout.
- [x] Named pane regions and independent vertical scrolling work without clipping focus.

## Verification

Use a deterministic browser fixture with an active challenge and visible chat transcript; assert that the docked panel targets that exact challenge ID. Capture a wide PNG at the approved 2560×1440 reference framing and inspect it against the light reference.

## Evidence

- `node --import tsx --import ./frontend/src/testSupport/ignoreStyles.mjs --test frontend/src/features/chat/components/coding-challenges/codingChallengeCard.test.ts frontend/src/features/chat/components/workspace-panels/DockedLabPanel.test.ts` — 12 passed.
- `npm run test:e2e --workspace=@charan-interiors/frontend -- --project=chromium frontend/e2e/coding-challenge-workspace.spec.ts` — passed; the fixture asserts exact target panel, Problem → Code → Sara geometry, one mounted editor, accessible compact code label, and a full-canvas editor at 2560×1440.
- The same focused Playwright spec passed on WebKit; screenshot output is normalized to 2560×1440 CSS pixels.
- `npm run typecheck` — contracts, backend, and frontend passed.
- Targeted Prettier check and `git diff --check` passed.
- Captured and inspected [`three-pane-wide-light.png`](../assets/three-pane-wide-light.png); root coordinator's independent critique confirmed pane order and legibility, with residual whitespace noted as non-blocking.

## Delegated decisions

Use the existing workspace shell where it does not distort the target layout. Pane widths may be adjusted from the mockup based on actual rendered text and editor space; pane order and chat identity are fixed.

## Chosen composition

The active coding workspace keeps one `ChatWindow` conversation/composer. At wide split-container widths, CSS Grid assigns three columns: the existing `RightWorkspacePanel` spans the first two columns, and the existing `chat-preview-main` occupies the rightmost column. The coding panel renders one `CodingChallengeSession` through T3's four-region `renderSections` seam; Problem/hints go left and Code/editor/results go center. Below the wide threshold, retain the current side-panel path for T5 to refine. Other panel kinds are not restyled.
