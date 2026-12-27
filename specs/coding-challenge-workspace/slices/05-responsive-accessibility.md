# T5 — Responsive panes and keyboard access

- **Owner:** `workspace_t5_responsive`
- **Branch / worktree:** `agent/coding-challenge-workspace` / `/private/tmp/sara-coding-challenge-workspace`
- **Status:** `complete`
- **Depends on:** T4
- **Allowed write scope:** `frontend/src/features/chat/components/ChatWindow.tsx`, new coding-workspace layout/controls component if needed, `frontend/src/features/chat/components/RightWorkspacePanel.tsx`, `frontend/src/features/chat/components/workspace-panels/DockedLabPanel.tsx` (to give the existing Problem/Code regions focus targets), `frontend/src/features/chat/components/coding-challenges/CodingChallengeCard.tsx`, `frontend/src/index.css`, and focused tests/e2e fixture for this surface
- **Audit findings:** W-03, W-04

## Contract

Use the measured available workspace width to select a three-pane, two-pane, or one-pane presentation. Never squeeze the three panes below readable minima or introduce page-level horizontal scrolling. Every pane remains available through explicit, keyboard-operable controls.

## Chosen interaction model

- At wide container width, preserve the T4 three-column Problem / Code / Sara layout and hide redundant pane controls.
- At medium container width, retain Sara on the right. Show either Problem or Code in the left coding pane with compact Problem / Code buttons; the omitted coding surface remains one button away.
- At narrow container width, show exactly one of Problem / Code / Sara at a time, selected with three named buttons in a short strip above the content.
- Store the selected pane in `ChatWindow`, reset to Problem when the challenge target changes, and focus the selected named region after switching. Buttons use `aria-pressed` and `aria-controls`; Problem/Code regions receive stable refs/tab stops in `DockedLabPanel`.
- Use the named `coding-workspace` container on ChatWindow's canvas so decisions reflect available content width. Keep horizontal overflow inside the Code editor.

## Definition of done

- [x] Wide content shows Problem / Code / Sara together.
- [x] Medium content preserves two useful panes and exposes the third with an explicit control.
- [x] Narrow content presents one pane at a time with clearly named Problem / Code / Sara controls.
- [x] Focus order follows the visible pane order; switching panes moves focus into the selected region; close/back returns focus to the invoking control.
- [x] Pane resize or collapse does not discard the code draft or hide the focused control.
- [x] Editor Tab indentation and the separate editor focus-navigation mode continue to work.
- [x] At 320 CSS px and 200%/400% reflow widths, only the code surface may scroll horizontally.

## Verification

Exercise 320, 375, 640, 768, 1024, 1280, and 1440 CSS px widths in Chromium and WebKit. The fixture measures the Chat canvas and checks pane behavior against its actual width, keyboard activation, focus movement, exact trigger focus return, and page horizontal overflow. The 640/320 CSS-pixel cases cover the 200%/400% reflow widths for a 1280px physical viewport. Candidate captures: `assets/three-pane-wide-light.png`, `assets/two-pane-medium-light.png`, and `assets/single-pane-narrow-light.png`.

Focused component tests pass 15/15 and root `npm run typecheck` passes. Targeted Prettier passes; repo-wide `npm run format:check` remains blocked by seven unrelated pre-existing files (`docs/audits/2026-12-27-web-access-audit.md`, `docs/audits/2026-12-27-workspace-trust.md`, `frontend/src/features/chat/components/FeedbackScreen.tsx`, `frontend/src/features/customize/components/MemoryManagerPanel.tsx`, `frontend/src/features/customize/components/UsageBudgetPanel.tsx`, `specs/workspace-trust/choices.md`, and `specs/workspace-trust/README.md`). Screenshot critique and integrated gates remain T6 work.

## Delegated decisions

The exact width thresholds are tunable after measuring the rendered app shell. Pane order, accessibility behavior, and no-overflow contract are fixed.

## T5 seam decision

The Problem and Code regions are rendered by the existing `DockedLabPanel` session. T5 may add stable refs/tab stops there so the responsive controls can move focus into those regions after a pane switch. This is a scoped addition required by the existing focus DoD; it does not change challenge execution or session ownership.
