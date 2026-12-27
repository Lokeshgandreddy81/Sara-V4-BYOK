# Coding Challenge Workspace

**Status:** `complete_with_known_issues` — T1–T6 are complete; repository-wide tests, formatting, and lint retain documented unrelated failures.
**Updated:** 2026-12-27  
**Audit:** [`docs/audits/2026-12-27-coding-challenge-workspace.md`](../../docs/audits/2026-12-27-coding-challenge-workspace.md) — this work resolves W-01 through W-04; W-05 is rejected and W-06 is deferred in [`choices.md`](choices.md).

## Closeout

The coding workspace is implemented and integrated in the primary worktree. It opens from a specific challenge, preserves that challenge's in-session code and language draft, and shows Problem → Code → Sara on wide screens. Medium screens keep Sara beside a selected Problem or Code pane; narrow screens show one pane at a time. The existing inline challenge remains the default outside workspace mode.

- **Current status:** audit triage and T1–T6 implementation and verification are complete.
- **T6 status:** complete after one bounded accessibility rework; the independent verifier confirmed no remaining blocking findings.
- **Known repository gates:** `npm test`, `npm run format:check`, and `npm run lint` report existing failures outside this workspace's implementation. See [T6 evidence](slices/06-integration-verification.md).
- **Active blockers:** none. The root workspace has unrelated user edits; keep them intact.
- **Global TODO:**
  - [x] [T1](slices/01-target-binding.md) — exact challenge ID and originating conversation (`complete`).
  - [x] [T2](slices/02-draft-continuity.md) — one in-session draft owner (`complete`).
  - [x] [T3](slices/03-card-presentation-seam.md) — expose Problem and Code sections while preserving inline behavior.
  - [x] [T4](slices/04-desktop-workspace.md) — wide desktop Problem / Code / Sara workspace.
  - [x] [T5](slices/05-responsive-accessibility.md) — narrow layouts and keyboard pane controls.
  - [x] [T6](slices/06-integration-verification.md) — integrated gates, screenshots, and independent critique (`complete_with_known_issues`).

## Goal

When a learner opens a coding challenge workspace, show the problem on the left, a roomy code editor in the center, and the existing Sara conversation and composer on the right. Keep ordinary chat unchanged outside this challenge-specific workspace. Use short labels and controls; do not add another wall of helper copy.

The approved visual direction is captured in [light mode](assets/three-pane-light-reference.png) and [dark mode](assets/three-pane-dark-reference.png). These are layout references, not exact component or pixel contracts.

## Invariants

- `ChatWindow` owns the active conversation and selected challenge identity.
- `(conversationId, challengeId)` is the key for one in-memory draft. Switching between inline and workspace presentations must show the same code and selected language.
- The workspace uses the existing challenge session, submission, reveal, grading, language-routing, and Sara follow-up contracts. It does not create another conversation or composer.
- The normal inline challenge and non-coding workspace panels remain available outside coding workspace mode.
- On wide content areas, pane order is Problem → Code → Sara. At narrower sizes, the workspace switches to fewer visible panes with explicit pane controls; no page-level horizontal scroll is introduced.
- Keep the textarea and current indentation behavior. Do not add an editor dependency, backend/API change, new execution language, or cloud draft sync.
- Workspace-only copy stays concise while keyboard mode remains discoverable and focus can leave the editor.

## Slice graph

`T1 → T2 → T3 → T4 → T5 → T6`

The exact target and the single draft owner are correctness gates for any layout. Presentation extraction comes next so the existing card can be placed in Problem and Code regions without duplicated session behavior. Desktop composition depends on those seams; responsive pane controls and final visual verification follow.

## Task owners and allowed write scope

- **T1–T4 owner:** `workspace_plan_risk_first` subagent in `/private/tmp/sara-coding-challenge-workspace` on `agent/coding-challenge-workspace`; coordinator reviews and integrates task-specific diffs.
- **T5 owner:** `workspace_t5_responsive` subagent in the same task worktree/branch; coordinator reviews and integrates only the T5 diff.
- **T6 owner:** `editor_indent_verify` subagent, reviewing the exact integrated feature diff and gate results. It may not modify implementation files.
- Any cross-scope edit must be raised to the coordinator and recorded here before implementation.

## Verification map

- T1–T3: owning unit tests for exact target, conversation scoping, draft keying/continuity, and unchanged inline card rendering.
- T4–T5: a deterministic Playwright fixture exercises open, close, challenge targeting, pane selection, and layout at wide, medium, and narrow content widths. Capture candidate PNGs in `specs/coding-challenge-workspace/assets/`.
- T6: run root `npm run typecheck`, `npm test`, `npm run build`, and applicable format/lint/boundary checks. Record known unrelated workspace failures without fixing outside-scope files. Compare candidate screenshots to the approved reference, then run the unprimed `screenshot-critique` pass.

## Known issues

- Inline and docked paths still use separate view components, but now read/write the same T2 draft owner while the workspace is active.
- T1 resolves the dock payload's exact `targetId` in current messages and suppresses the coding panel when its opening conversation is no longer active; see [T1 evidence](slices/01-target-binding.md).
- T2 shares code and selected language through a per-window in-memory store keyed by saved conversation or temporary run plus challenge. Focused draft and editor tests and root typecheck pass; broader SSR-rendering tests hit the existing `TextWithCodeBlocks.tsx` Node/tsx `React is not defined` issue. See [T2 evidence](slices/02-draft-continuity.md).
- Root typecheck, build, tests, formatting, and lint have prior evidence of unrelated workspace failures recorded in `specs/coding-editor-indent/README.md`. Re-run the required gates and separate current failures from this feature's results.
- The integrated root `npm test` run exits 1 on the two previously recorded backend expectations in `chat.service.test.ts` and `credential.controller.test.ts`; the frontend suite reports 1,164/1,164 passed. The workspace-specific browser flow passes in Chromium and WebKit.
- Root formatting still flags seven unrelated files, and root lint still reports the existing `textInspector.ts:18:42` regex error. All coding-workspace files pass targeted Prettier and lint with zero errors.
- The PNG fixtures have sparse chat content and a short prompt, leaving expected open space beneath the problem. The independent visual critique found no overlap or clipping; small helper labels remain readable.

## Human review checkpoint

The workspace is a user-approved layout direction. After T4 and T5, share the candidate screenshots as a non-blocking review; if no feedback arrives, proceed based on the visual and accessibility evidence and record the decision here.

## Closeout

The implementation is complete. No dependency, schema, or backend execution changes were added.
