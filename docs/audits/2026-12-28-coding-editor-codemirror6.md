# Brutal Audit: LeetCode-Grade Coding Editor (CodeMirror 6 vs. Enhanced Textarea vs. Monaco)

**Date:** 2026-12-28  
**Scope:** Upgrading Sara's coding challenge editor (`CodingChallengeCard` / coding workspace) with multi-language smart indentation (including Python 4-space block indentation), auto-closing pairs, syntax highlighting, line numbers, and LeetCode-style autocomplete.  
**Supersedes:** W-05 deferral in [`2026-12-27-coding-challenge-workspace.md`](2026-12-27-coding-challenge-workspace.md) following explicit user demand for LeetCode-like autocomplete and multi-language indentation.

## Verdict

Replace the raw `<textarea>` editor path with a **lazy-loaded CodeMirror 6** editor while keeping an SSR/suspense `<textarea>` fallback and preserving every existing submission, grading, draft, and keyboard-escape contract.

- **REJECT / KILL Monaco Editor:** 2–3+ MB minified (5–10 MB uncompressed with language workers), poor mobile/touch virtual-keyboard behavior, and heavy memory cost across inline multi-challenge threads.
- **REJECT / KILL custom `<textarea>` autocomplete/bracket engine:** Reinventing caret-positioned popovers, IME composition handling, undo/redo stacks, syntax coloring, AST-aware indentation (Python `:`, `elif`/`else`/`except`/`finally`, C++/Java/JS `{}`), and ARIA combobox semantics on top of a plain `<textarea>` is classic Not-Invented-Here sediment that breaks on mobile and fails WCAG expectations.
- **ACT NOW (P1) CodeMirror 6 (lazy-loaded):** ~50–60 KB gzipped core plus lazy per-language packs, zero initial-load impact on ordinary chat, mobile-first touch selection, native undo/redo, Lezer parse-tree highlighting and indentation, `closeBrackets()`, `autocompletion()`, and built-in ARIA accessibility (used in production by Replit and Chrome DevTools).

## Evidence Comparison

| Option | Gzipped Cost | Mobile / Touch | Python & Multi-Lang Indent | Autocomplete & Auto-Close | Accessibility |
| --- | --- | --- | --- | --- | --- |
| Raw `<textarea>` + custom shims | ~0 KB | Native typing, fragile custom popovers | Brittle regex only; fails on strings/comments/braces | Custom caret math & IME bugs; poor undo stack | Manual ARIA combobox & live-region burden |
| **CodeMirror 6 (lazy-loaded)** | **~50–60 KB core + lazy lang packs** | **Built mobile-first; native touch selection** | **Lezer AST indent (Python `:` 4-space, C/C++/Java 4-space, JS/TS/HTML/CSS 2-space)** | **`closeBrackets()` + `autocompletion()` + custom stdlib/keyword/snippet sources** | **Built-in screen-reader & keyboard model; supports `Escape` tab-escape toggle** |
| Monaco Editor | ~500 KB–1+ MB+ (workers 5–10 MB raw) | Poor on phones/tablets | Full VS Code indent | Heavy IntelliSense (overkill for single-file practice) | Strong desktop, weak mobile |

## Findings & Triage

- **E-01 (`ACT NOW - P1`):** Multi-language smart indentation (Python 4-space after `:`, dedent on `elif`/`else`/`except`/`finally`; Java/C++/C 4-space brace blocks; JS/TS/HTML/CSS 2-space). Handled by CodeMirror 6 language grammars + `indentUnit` + `indentOnInput()`.
- **E-02 (`ACT NOW - P1`):** LeetCode-style autocomplete & auto-closing brackets/quotes (`()`, `{}`, `[]`, `""`, `''`, `` `` ``, skip-over, pair backspace, smart Enter inside braces). Handled by `@codemirror/autocomplete` (`closeBrackets()`, `autocompletion()`) with curated per-language keyword, builtin, method, and snippet completions layered over Lezer local-identifier completion.
- **E-03 (`ACT NOW - P1`):** Visual parity with Sara's new seamless code block palette (soft pastel dark theme `#2b2b2e`/`#1f1f1f`, calm light `#f7f7f8`), borderless line numbers, active-line highlight, bracket matching, and LeetCode-concise status copy (`4 spaces`, `Autocomplete · Esc toggles Tab`).
- **E-04 (`ACT NOW - P1`):** Keyboard-trap compliance (WCAG 2.1.2). When an autocomplete popup is open, `Escape` dismisses the popup first. When no popup is open, `Escape` toggles Tab between code indentation and native focus navigation, keeping the explicit mode toggle button in place.
- **E-05 (`SCALE-GATED - DEFER`):** Full backend LSP / remote semantic type-checking across Python/C++/Java. Trigger: strong user demand beyond single-file algorithmic challenges or paid IDE tier.
- **E-06 (`REJECT / KILL`):** Monaco Editor and cloud multi-file project sync.

## Exact Scope Boundary

- Install minimal `@codemirror/*` + `@lezer/highlight` packages in `frontend/package.json`.
- Lazy-load the CodeMirror component (`React.lazy`) in a dedicated `CodingCodeEditor.tsx` + `codingEditorLanguages.ts` seam inside `frontend/src/features/chat/components/coding-challenges/`.
- Keep the existing `<textarea>` as SSR/suspense fallback and preserve all `CodingChallengeDraftStore`, submission, reveal, grading, and workspace layout contracts.
- Zero backend/API/schema changes.

## Sources

- [CodeMirror 6 Documentation](https://codemirror.net/docs/)
- [CodeMirror `@codemirror/autocomplete` Reference](https://codemirror.net/docs/ref/#autocomplete)
- [LeetCode Support — Start your Coding Practice](https://support.leetcode.com/hc/en-us/articles/360012016874-Start-your-Coding-Practice)
- [WCAG 2.2 — No Keyboard Trap (2.1.2)](https://www.w3.org/TR/WCAG22/#no-keyboard-trap)
