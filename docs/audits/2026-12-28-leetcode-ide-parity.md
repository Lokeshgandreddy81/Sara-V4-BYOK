# Brutal Audit: Real LeetCode IDE Parity (Splitters, Settings, Verdict UX & Multi-Language Execution)

**Date:** 2026-12-28  
**Scope:** Closing remaining UX, layout, and feedback gaps between Sara's CodeMirror 6 coding workspace and LeetCode's split-pane IDE without introducing RCE vulnerabilities or mock execution.  
**Follows:** [`2026-12-27-coding-challenge-workspace.md`](2026-12-27-coding-challenge-workspace.md) and [`2026-12-28-coding-editor-codemirror6.md`](2026-12-28-coding-editor-codemirror6.md).

## Brutal Reality Check

Sara already executes learner JavaScript/TypeScript inside an isolated **QuickJS WebAssembly** Worker thread (`backend/src/domains/chat/application/codingRunner.ts`: 64 MB memory cap, 512 KB stack cap, interrupt timeout, real `durationMs`, `actual`/`expected`, `stdout`/`stderr`, line/col `diagnostics`) and renders a lazy-loaded CodeMirror 6 editor with multi-language indentation, auto-close pairs, folding, search, and autocomplete.

Compared against shipped LeetCode (split-pane IDE, draggable dividers, Run/Submit, runtime/verdict breakdown, editor settings gear, live cursor status line, focus maximize, unified toolbar), **six concrete UI/IDE gaps remain** — plus **two execution/backend gaps** that must be honestly scoped rather than faked.

## Findings & Triage

### `ACT NOW (P1)` — Ship Now (Zero New Dependencies, Zero Backend RCE)

- **L-01 — Draggable Resizable Panes & Tray:** Static column fractions and a fixed `164px` bottom tray fall short of LeetCode's core ergonomics. Add keyboard-accessible `role="separator"` vertical splitters (`Problem | Code`, `Code | Sara` on wide desktop) and a horizontal `Editor | Bottom Tray` resizer, persisted to `localStorage`.
- **L-02 — Maximize / Restore Code Pane:** Add a `Maximize2`/`Minimize2` control in the `Code` header so learners can focus full-width on code and restore the split in one click.
- **L-03 — Editor Settings Popover (`Settings` gear):** Font size (`12` / `13` / `14` / `16` px), Tab size (`Auto` / `2` / `4`), Word Wrap toggle, and Line Numbers toggle — reconfigured live via CodeMirror 6 compartments and persisted to `localStorage`.
- **L-04 — Live Editor Status Bar & Run Shortcut:** Add a quiet integrated bottom status strip inside the editor card (`Ln X, Col Y` · `Spaces: N` · `Wrap`) plus `Cmd/Ctrl + Enter` (and `Cmd/Ctrl + '`) run/submit shortcut straight from the editor.
- **L-05 — LeetCode Verdict, Runtime (`ms`), & Case Diff Breakdown:** Upgrade the workspace `Test Result` tab to show **`Accepted`**, **`Wrong Answer`**, **`Runtime Error`**, or **`Time Limit Exceeded`**, total `durationMs`, per-case `durationMs`, and structured **`Expected`** / **`Output`** / **`Error`** blocks using existing `CodingGradeResult` fields (keeping `"Tests passed"` / `"Tests failed"` / `"Could not run tests"` untouched in inline chat cards).
- **L-06 — Edge-to-Edge Seam, Unified Ghost Toolbar, & Critic Polish:**
  - Add a matching `3.1rem` subtle `Sara` header bar in wide mode so the header divider flows edge-to-edge across all three columns (no dead-end T-junction).
  - Unify `Code` header icon buttons (`Undo`, `Redo`, `Find`, `Settings`, `Reset`, `Maximize`, `×`) into matching `28px` borderless ghost buttons.
  - Move `Review only · JS runs in sandbox` beside `Submit for review` and tag `Example N` / `Case N` with a quiet `JS` label when switched to non-JS languages.
  - Equalize footer button heights (`h-8`), add a subtle divider between the mobile sidebar reopen button and pane tabs, brighten autocomplete `snp`/`fn` badges and light-mode active-line/border contrast, center/brighten line-1 fold chevron, and make the coding workspace flush (`md:rounded-none md:border-0`) so top-left and top-right corners match symmetrically.

### `ACT NOW (P1)` — Shipped Now (QuickJS WASM Sandbox, Zero Host RCE)

- **L-07 (Promoted) — Separate `Run` (Public + Custom Cases) vs. `Submit` (All Public + Hidden Cases):** Add `POST /api/chat/coding/:challengeId/run` backed by the existing isolated QuickJS WebAssembly worker (`runCodingTestCases`). Preview `Run` executes public cases plus learner-authored custom cases (up to 5/10 capped, 5s timeout) without incrementing `attemptNumber`, exposing hidden tests, unlocking `referenceSolution`, or spamming Sara chat. `Submit` keeps grading all public + hidden cases and handing off to Sara.
  - On non-JS switched languages (Python/C++/C/Java), keep honest `Submit for review` (`Review only · JS runs in sandbox`).

### `SCALE-GATED (DEFER)` — Park Behind Measurable Triggers

- **L-08 (Promoted via Existing `OsSandboxExecutor`) — Live Sandboxed Python 3, C++, C, & Java Execution:** Reuse Sara's existing kernel-enforced `OsSandboxExecutor` (`sandbox-exec` Seatbelt on macOS, `bwrap` bubblewrap on Linux with `sites: []`, cleared env, ephemeral temp dir, `5s` timeout, `64 KiB` output cap) instead of adding ~7–10 MB Pyodide WASM or loosening CSP to CDNs. Expose `GET /api/chat/coding/capabilities` probing actual sandbox + compiler availability (`python3`, `g++`, `gcc`, `javac`+`java`); fail closed to `["javascript", "typescript"]` on hosts without OS sandbox walls or when `SARA_CODING_OS_SANDBOX=disabled`.
- **L-09 — Remote Semantic LSP (`pyright` / `clangd` / `jdtls`):** Trigger: paid IDE tier or multi-file project support.

### `REJECT / KILL`

- **L-10 — Unsandboxed host `child_process` execution of untrusted Python/C++/Java:** Critical RCE vulnerability; never ship.
- **L-11 — Client-side main-thread `eval` / `new Function`:** XSS / UI-freeze vulnerability.
- **L-12 — Fake/mocked execution results for non-JS languages:** Dishonest to learners.

## Sources

- [LeetCode Help — Testcase & Console Execution](https://support.leetcode.com/hc/en-us/articles/360012016874-Start-your-Coding-Practice)
- [CodeMirror 6 `Compartment` & `EditorView` Reference](https://codemirror.net/docs/ref/#state.Compartment)
- [WAI-ARIA Window Splitter Pattern](https://www.w3.org/WAI/ARIA/apg/patterns/windowsplitter/)
