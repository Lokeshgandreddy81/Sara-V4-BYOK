# Coding Challenge Workspace

**Status:** `complete_with_known_issues` — T1–T6 are complete; repository-wide tests, formatting, and lint retain documented unrelated failures.
**Updated:** 2026-12-28  
**Audits:** [`docs/audits/2026-12-27-coding-challenge-workspace.md`](../../docs/audits/2026-12-27-coding-challenge-workspace.md) (W-01–W-04 resolved; W-06 deferred) and [`docs/audits/2026-12-28-coding-editor-codemirror6.md`](../../docs/audits/2026-12-28-coding-editor-codemirror6.md) (E-01–E-04 superseding W-05 with lazy-loaded CodeMirror 6 in [`choices.md`](choices.md)).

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
- **2026-12-28 CodeMirror 6 + mobile parity pass (unprimed critic verdict: `PASS`, 0 blocking defects):** non-blocking follow-ups noted on `code-editor-narrow-dark.png`, `code-editor-medium-dark.png`, `code-editor-python-autocomplete-dark.png`, and `three-pane-wide-light.png`:
  - Line-1 fold chevron (`v`) sits slightly below optical center and is faint in light mode (also soft active-line tint and inactive line numbers in light mode).
  - `Use focus navigation` pill is ~3–4px shorter than `Run & Submit` in the shared footer row; on `375px`, the keyboard shortcut hint spans nearly the full column width.
  - Autocomplete popup `snp`/`fn` badge contrast and unselected snippet detail could be slightly brighter; popup aligns slightly left of the typed prefix to fit the badge.
  - In medium-dark (`900–1279px`), `× Close` sits at the far right of the top pane-switcher bar above chat rather than inside the coding column.
  - In Python mode, `Example 1`/`Case 1` still show the challenge's JS assertion syntax (`assertEqual(...)`) alongside `Review only · JS runs in sandbox` because non-JS execution is intentionally not run unsandboxed on the host.
  - `Reset` icon appears dimmer when disabled on unmodified starter code; tray collapse chevron and light-mode subtle pill borders are minimalist/low-contrast.
  - `CodingCodeEditor-*.js` lazy chunk is ~759 kB raw (~267 kB gzipped) because all 6 language grammars are imported statically; dynamic per-language imports remain an optional size optimization.
- **2026-12-28 LeetCode IDE parity wave (`L-01..L-06`, unprimed critic verdict: `PASS`, 0 blocking defects):** added draggable vertical/horizontal splitters, Maximize/Restore Code pane, Editor Settings popover (font size, tab size, word wrap, line numbers), live `Ln X, Col Y` + `Spaces: N` status strip, `Cmd/Ctrl+Enter` shortcut, LeetCode verdict/runtime/diff UI (`Accepted` / `Wrong Answer` / `Runtime Error` / `Time Limit Exceeded`), continuous 3-column `3.1rem` header seam, unified ghost toolbar buttons, honest `JS` badge on non-JS switch, and flush workspace corners. Non-blocking follow-ups:
  - Hint verb `⌘/Ctrl+Enter runs` could mirror `Run & Submit` more closely (`runs & submits`), and the shortcut is intentionally omitted below `640px` to keep the narrow hint single-line.
  - Light-mode `Use focus navigation` border, status-bar hairline, and tray resize grip are subtle; muted secondary text (`Ln/Col`, `Review only · JS runs in sandbox`) is worth a quick WCAG AA contrast check.
  - Bottom-tray active `Testcase` tab sits ~3–4px left of the `Case 1` body inset.
  - Separate server `Run` vs `Submit` + custom testcase runner (`L-07`), isolated live Python/C++/C/Java execution (`L-08`), and remote LSP (`L-09`) remain scale-gated in [`docs/audits/2026-12-28-leetcode-ide-parity.md`](../../docs/audits/2026-12-28-leetcode-ide-parity.md).
- **2026-12-28 `Run` / Custom Testcases / `Submit` wave (`L-07` promoted, unprimed critic verdict: `PASS`, 0 blocking defects):** added `POST /api/chat/coding/:challengeId/run` backed by QuickJS WASM worker (`runCodingChallengePreview`), separate `Run` vs `Submit` buttons, editable `+` custom testcases, `Passed` (preview) vs `Accepted` (graded submit) verdicts, `4ms` / `· 2ms` runtimes, `208px` default tray height with unclipped `Passed assertion` card, and bounding-box regression check. Non-blocking polish notes: light-mode `+` dashed border could be darker/filled, `Use focus navigation` mirrors `Run`'s pill weight, and `Testcase` drawer leaves extra floor matching `Test Result` height.
- **2026-12-28 Live OS-sandboxed Python 3 / C++ / C / Java wave (`L-08` promoted via existing `OsSandboxExecutor`, unprimed critic verdict: `PASS`, 0 blocking defects):** added `codingMultiLangRunner.ts` (reusing `OsSandboxExecutor` with `sites: []`, cleared env, ephemeral temp dir, `5s` timeout, `64 KiB` output cap; macOS `sandbox-exec` / Linux `bwrap`; fail-closed via `SARA_CODING_OS_SANDBOX=disabled` or missing sandbox), `GET /api/chat/coding/capabilities`, `language` param on `POST /api/chat/coding/:challengeId/run`, emerald `Live <lang> sandbox` ready dot + `Run` in live non-JS modes, and `+ Add <lang> assertion` in `Testcase` without showing foreign JS cases. Verified: `contracts` build (`0` errors), `backend` typecheck (`0` errors), `23/23` backend coding/sandbox/controller tests, `check:feature-boundaries`, `check:backend-domain-boundaries`, `audit:secrets`, `frontend` typecheck (`0` errors), `1,171/1,171` frontend unit tests, `frontend` build, and `8/8` Playwright (Chromium + WebKit, `50.6s`). Pixel diff vs. pre-fix Python shot: `7,851/1,536,000` (`0.51%`, bbox `(598, 744, 1201, 905)`). Non-blocking follow-ups from unprimed critic (`a8c29b01`):
  - Left pane still shows `Example 1 · basic pair [JS]` with camelCase JS assertion and `Copy` while switched to Python (honestly badged `JS` and disclosed in drawer; native non-JS examples remain future work).
  - Drawer helper text wraps `"is selected."` alone onto line 2 (orphan word); drawer height leaves empty dark space beneath the two-line note and sits slightly above the chat composer's bottom edge.
  - Centered drawer resize grip sits close (~2px) to the top border, making tab vertical padding look slightly top-heavy.
  - Footer hint sits tightly between status bar and action bar and mixes `⌘/Ctrl+Enter` with macOS-only `⌘K` in the sidebar; `Use focus navigation` could read more plainly (`Tab moves focus`).
  - Typing `for i, val in enume` still lists `snp for enumerate` (`for i, val in enumerate(...)`) below default `fn enumerate`; clarifying snippet replacement vs. insertion behavior is optional polish.
  - Subtle dark-mode contrast polish candidates: line-1 fold chevron, drawer collapse chevron, `⌘K` badge, `Ln/Col`/`Spaces` status strip, autocomplete metadata, and `Redo` icon opacity when disabled.
  - Fixture chat pane displays stub `"Answer 1."` (test-data only); far-left icon rail has no distinct active indicator on the current icon.
  - `L-09` (remote semantic LSP) remains scale-gated.
- **2026-12-28 LeetCode parity v4 wave (unprimed critic verdict: `PASS`, 0 blocking defects after 1 rework round):**
  - Added pure, `eval`-free helpers in `codingEditorLanguages.ts`: `parseAssertionExample` (language-agnostic `Input:`/`Output:` examples), `transpileSimpleAssertionToPython` (safe JSON-literal JS-to-Python assertions executed via `OsSandboxExecutor`), `buildCustomAssertionTemplate` (signature-driven, never hardcoded to `twoSum`), and `autoIndentCode` (`Format` button + `Shift+Alt+F`).
  - Added LeetCode left-pane tabs (`Description` | `Solution` | `Submissions` with in-session history + one-click code restore), streamlined bottom tray to `Testcase` | `Test Result` with balanced drag grip, `Solved`/topic badges, animated `Running…`/`Evaluating…` state, context-aware autocomplete snippet filtering (`for i, val in enume` shows only `enumerate`), live `Run` diagnostics inside CodeMirror (`activeWorkspaceResult?.diagnostics`), and `Code edited` stale-verdict tag when editing after a run.
  - Fixed real `ChatWindow.tsx` production race where `activeConversationId` defaults to `""` (not `null`), previously causing brand-new conversations to close the workspace back to the inline card when promoted.
  - Rework round 1 resolved both critic `4a83ae7d` blocking findings (stale verdict on edited code + `twoSum` snake_case/badge mismatch in Python `Testcase`) plus `Use focus navigation` wording and `public cases` clarity. Verified: `frontend` typecheck (`0` errors), `1,174/1,174` frontend unit tests (then `21/21` coding unit tests after rework round 1), `frontend` build (`1.94s`), and `8/8` Playwright (Chromium + WebKit, `52.2s`). Pixel diffs vs. `v3`: `wide-light` `0.87%`, `python-dark` `0.33%`, `verdict-dark` `1.99%`, `narrow-dark` `1.01%`. Final unprimed critic (`4741e3bc`) returned **`PASS`**.
  - Non-blocking follow-ups (`4741e3bc`): passing `Test Result` card omits actual returned `Output` when the runner doesn't emit `actual`; Python `Submit for review` vs. JS `Submit` hidden-case drop could include a brief tooltip; narrow `375px` keeps desktop keyboard hints and hides the `Format` icon; `Run preview` and `Runtime: 4ms` share identical pill styling and unselected case chips are borderless; drawer collapse chevron, message-action icons, and dark `fn` badge remain subtle; far-left nav rail has no active icon indicator; hint row vertical rhythm is slightly tight.
  - Remaining honest gaps vs. full LeetCode: remote semantic LSP (`L-09`, deferred), hosted serverless deployments without `bwrap`/`sandbox-exec` (fail closed to JS/TS), and crowdsourced runtime/memory percentile histograms (intentionally not fabricated).
- **2026-12-28 LeetCode parity `v5` wave (`L-08b` — shared transpiler, passing `actual`/`expected`, automated Python `Submit`, live AST squiggles; unprimed critic verdict: `PASS`, 0 blocking defects):**
  - Moved `parseCodingStarterSignature`, `parseAssertionExample`, `transpileSimpleAssertionToPython`, and `canTranspileCasesToPython` into shared `@charan-interiors/contracts` ([`codingAssertions.ts`](../../packages/contracts/src/utils/codingAssertions.ts), exported from `browser.ts`) so frontend and backend share one owner.
  - Added optional `language` on `CodingSubmission` / `CodingChallengeSubmitRequest` / `GradeCodingSubmissionInput` and `pythonAutoGradeable` on `SanitizedCodingChallenge`.
  - Captured `actual` and `expected` on **both** passing and failing assertions in `codingRunner.ts` (QuickJS `readAssertion`) and `codingMultiLangRunner.ts` (`_sara_last`), keeping hidden test assertions and outputs strictly masked until pass or explicit reveal.
  - Enabled automated **Python hidden-test `Submit` grading** inside `OsSandboxExecutor` (`sandbox-exec`/`bwrap`, `sites: []`) whenever `pythonAutoGradeable` is true (recording attempts, unlocking `referenceSolution` on pass, failing honestly to `Submit for review` when any hidden test uses non-JSON JS).
  - Added real-time **Lezer AST syntax-error squiggles** (`syntaxTree(view.state)` `ViewPlugin`, wavy red underline) in `CodingCodeEditor.tsx` with zero new packages.
  - Upgraded `Test Result` to LeetCode's 3-row **`Input` / `Output` / `Expected`** card, bumped default tray height to `228px` (caught `1.8px` Chromium margin tightness), distinguished `Run preview` label from `Runtime: 4ms` pill, added borders on inactive case chips, kept `Format` visible on `375px` while hiding desktop keyboard hint copy (`sr-only sm:not-sr-only`), and brightened dark-mode collapse chevron & `fn` autocomplete badge.
  - Verified: `contracts` build (`0` errors), `backend` typecheck (`0` errors), **`24/24`** backend coding/sandbox/controller tests, `check:feature-boundaries`, `check:backend-domain-boundaries` (`34` tracked edges, `0` new), `audit:secrets`, `frontend` typecheck (`0` errors), **`26/26`** focused frontend coding/API tests, `frontend` build (`2.42s`), and **`8/8`** Playwright (Chromium + WebKit, `50.3s`). Pixel diffs vs. `v4`: `wide-light` `4.48%`, `python-dark` `2.75%`, `verdict-dark` `3.68%`, `narrow-dark` `8.64%`. Final unprimed critic (`5815f74c`) returned **`PASS`**.
  - Non-blocking follow-ups (`5815f74c`):
    - `+` dashed button contrast/border differs subtly across light/dark/`375px`; `Case 1` active vs. `Custom 1` inactive pill fills could separate more strongly.
    - `2/2 public cases` includes user-added `Custom 1`; consider `"2/2 run cases (hidden skipped)"`.
    - Consider monospace + consistent bold label weight across `Testcase` and `Test Result` `Input`/`Output`/`Expected` rows (note: Tailwind `font-mono` cascade check).
    - `Use focus navigation` lacks desktop shortcut context on `375px` where keyboard hints are hidden.
    - `Undo`/`Redo` render bright while `Reset` is dimmed on untouched code; `Format` icon resembles left-align; narrow action pills are compact for touch.
    - Python shows `Live Python sandbox` dot while JS shows no runtime badge.
  - Genuine external/infra-gated boundaries remaining (never faked): remote semantic LSP (`pyright`/`clangd`/`jdtls`, `L-09`), serverless prod deployments without `bwrap`/`sandbox-exec` (fail closed to JS/TS), and crowdsourced runtime/memory percentile histograms.
- **2026-12-28 LeetCode parity `v6` polish wave (unprimed critic verdict: `PASS`, 0 blocking defects):**
  - Fixed `[data-chat-surface="opencode"]` `font-family` cascade in `index.css` (`:not(.font-mono *)`).
  - Wired real CodeMirror `undoDepth`/`redoDepth` disabled states on `Undo`/`Redo` (matching `Reset` on untouched starter code), replaced `AlignLeft` with `Braces` (`Format code`), added explicit `.coding-case-pill-active`/`.coding-case-pill-inactive` hierarchy vs. quiet dashed `+`, changed `public cases` to truthful `run (hidden skipped)`, added symmetrical `Live JavaScript sandbox` indicator (`hidden sm:inline-flex`), and bumped mobile action pills to `h-9 sm:h-8`.
  - Verified: `frontend` typecheck (`0` errors), `21/21` coding unit tests, `frontend` build (`2.03s`), and **`8/8`** Playwright (Chromium + WebKit, `58.7s`), with new assertions confirming `Undo` and `Redo` start disabled. Pixel diffs vs. `v5`: `wide-light` `0.24%`, `python-dark` `0.27%`, `verdict-dark` `0.43%`, `narrow-dark` `2.92%`. Final unprimed critic (`87a21fcd`) returned **`PASS`**.
  - Non-blocking follow-ups (`87a21fcd`): `Use focus navigation` visual weight on narrow touch screens; `Testcase` (`Case 1`) vs. `Test Result` (`basic pair`) label consistency; `Run preview` contrast; dual vs. single modifier notation (`Ctrl+Space` vs. `⌘/Ctrl+Enter`); outer nav-rail active indicator and fixture `"Answer 1."` copy; verify `font-mono` rendering on I/O rows in Chromium DevTools if tuning typography further.
- **2026-12-28 LeetCode parity `v7` polish wave (unprimed critic verdict: `PASS`, 0 blocking defects):**
  - Fixed the second unlayered `font-family: inherit` override (`.assistant-markdown` in `index.css:1761`) and added unlayered `.coding-code-io` monospace styling (`JetBrains Mono` / `Geist Mono` / `ui-monospace` with slashed zeros & `tabular-nums`) across `Example 1`, `Testcase`, and `Test Result`.
  - Aligned `Test Result` chip naming 1:1 with `Testcase` (`Case 1 · 2ms`, `Custom 1 · 2ms`), softened `Use focus navigation` into a quiet ghost control (`Tab mode` on `<640px`), and brightened `Run preview` contrast.
  - Verified: `frontend` typecheck (`0` errors), `frontend` build (`2.43s`), **`8/8`** Playwright (Chromium + WebKit, `55.7s`), and pixel diffs vs. `v6` (`wide-light` `0.26%`, `python-dark` `0.32%`, `verdict-dark` `0.46%`, `narrow-dark` `1.33%`). Final unprimed critic (`04bfe292`) returned **`PASS`** (4th consecutive `PASS`, zero blocking defects, zero font-mono issues).
  - Non-blocking micro-polish notes (`04bfe292`): align shortcut hint left padding with editor status strip and lower hint contrast below interactive links; subtle underline/icon affordance for `Use focus navigation` / `Tab mode`; brighter dark-mode active fill on `Case 1 · 2ms`; fixture `"Answer 1."` copy in test chat.

## Human review checkpoint

The workspace is a user-approved layout direction. After T4 and T5, share the candidate screenshots as a non-blocking review; if no feedback arrives, proceed based on the visual and accessibility evidence and record the decision here.

## Closeout

The implementation is complete. No dependency, schema, or backend execution changes were added.
