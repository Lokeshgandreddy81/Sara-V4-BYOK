# T6 — Integrated verification and visual review

- **Owner:** `editor_indent_verify` (independent verifier); coordinator owns final gate aggregation
- **Branch / worktree:** Verify `agent/coding-challenge-workspace` and the exact integrated diff in the primary workspace.
- **Status:** `complete_with_known_issues`
- **Depends on:** T1–T5
- **Allowed write scope:** Read-only review; the verifier must report findings, not modify source files. The coordinator may fix blocking issues only within the approved scope and bounded rework rules.
- **Audit findings:** W-01 through W-04

## Contract

Verify exact challenge targeting, in-session draft continuity, unchanged grading/chat behavior, responsive pane composition, keyboard focus behavior, and visual readability against the approved mockup.

## Definition of done

- [x] Focused tests pass for target resolver, draft continuity, coding card/session, panel layout, and browser flow.
- [x] Root `npm run typecheck` passes; root `npm run build` passes. Root `npm test` exits 1 only on the two previously recorded backend expectations below; frontend reports 1,164/1,164 passed.
- [x] Applicable `format:check`, `lint`, boundary, and secrets gates are run; unrelated baseline failures are distinguished.
- [x] Candidate screenshots are stored in `assets/`, inspected directly against the approved reference, and reviewed by an unprimed screenshot critique.
- [x] One blocking keyboard-order finding was fixed in Round 1 and confirmed closed by the independent verifier; no blocking findings remain.

## Verification evidence

- `npm run typecheck`: **passed, 0 errors**.
- `npm run build`: **passed** after the final keyboard-order fix.
- `npm test`: **exit 1** because the root workspace retains the two existing backend failures documented in [`specs/coding-editor-indent/README.md`](../../coding-editor-indent/README.md): `chat.service.test.ts` expects skill keys without `files`, while the active result includes `files`; `credential.controller.test.ts` expects `openai/gpt-oss-120b`, while the active controller returns `llama-3.3-70b-versatile`. The frontend suite reports **1,164/1,164 passed**.
- `npm run format:check`: **exit 1** on seven unrelated files: `docs/audits/2026-12-27-web-access-audit.md`, `docs/audits/2026-12-27-workspace-trust.md`, `frontend/src/features/chat/components/FeedbackScreen.tsx`, `frontend/src/features/customize/components/MemoryManagerPanel.tsx`, `frontend/src/features/customize/components/UsageBudgetPanel.tsx`, `specs/workspace-trust/choices.md`, and `specs/workspace-trust/README.md`. Workspace files pass targeted Prettier.
- `npm run lint`: **exit 1** on existing `backend/src/platform/security/textInspector.ts:18:42` (`no-misleading-character-class`; 1 error, 243 warnings). The changed workspace files have **0 lint errors**.
- `npm run check:feature-boundaries`, `npm run check:backend-domain-boundaries`, and `npm run audit:secrets`: **passed**.
- Workspace browser flow after the keyboard-order fix: **4/4 passed** in Chromium and WebKit; responsive assertions cover 320, 375, 640, 768, 1024, 1280, and 1440px. The T5 pane-control suite passed **15/15**.
- The Round 1 verifier found that DOM order put Sara before Problem/Code at wide and medium widths. The coordinator moved the coding `RightWorkspacePanel` before Sara in coding-workspace mode only and added forward/reverse Tab assertions at wide and 1024px medium widths. Round 2 confirmed the finding closed with **no remaining blocking issue**.
- The unprimed visual critique found the intended pane order, substantial editor canvas, and no clipping or overlap. It noted open space beneath the short fixture prompt and small but readable helper labels; both are non-blocking.
- PNGs: [`three-pane-wide-light.png`](../assets/three-pane-wide-light.png), [`two-pane-medium-light.png`](../assets/two-pane-medium-light.png), and [`single-pane-narrow-light.png`](../assets/single-pane-narrow-light.png).
