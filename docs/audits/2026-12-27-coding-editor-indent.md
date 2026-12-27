# Brutal Audit: Coding Challenge Editor Indentation

**Date:** 2026-12-27  
**Scope:** Keyboard indentation and newline indentation in Sara's existing coding challenge textarea.  
**Audit mode:** External primary-source review plus local implementation inspection. This is a narrow baseline usability audit, not a proposal to replace the editor.

## Audit question

Does the current coding challenge editor give learners predictable indentation while entering code, and what is the smallest change that closes the gap without adding an editor subsystem?

## Local evidence

`frontend/src/features/chat/components/coding-challenges/CodingChallengeCard.tsx` currently renders a controlled, monospace `<textarea>` and updates its value on `onChange`. It has no `onKeyDown` behavior, no indentation control, and no editor model or formatter. The challenge supports multiple languages, so a language-aware formatter is not currently available in this UI.

The HTML Standard describes Tab as a sequential focus-navigation request (typically moving to the next control), with Shift+Tab moving backwards. Without an editor-specific key handler, pressing Tab in this text control does not provide the indentation operation users expect from a source editor. [HTML Standard: sequential focus navigation](https://html.spec.whatwg.org/multipage/interaction.html#sequential-focus-navigation)

## Findings

### E-01 — Tab and multi-line indentation are missing baseline code-entry behavior

**Evidence:** Shipped editors define indentation as a first-class editing action. VS Code documents spaces or tab stops for indentation and its default of four spaces per Tab; its accessibility docs say Tab in a source file inserts indentation and stays in the file by default. Monaco exposes `tabSize` and `insertSpaces`, and CodeMirror exposes `tabSize`, `indentUnit`, plus `indentMore` / `indentLess` commands for selected lines. [VS Code: Basic editing](https://code.visualstudio.com/docs/editing/codebasics#_indentation), [VS Code: Accessibility](https://code.visualstudio.com/docs/configure/accessibility/accessibility), [Monaco: editor options](https://microsoft.github.io/monaco-editor/typedoc/interfaces/editor_editor_api.editor.IGlobalEditorOptions.html), [CodeMirror: Core Extensions](https://codemirror.net/docs/extensions/), [CodeMirror changelog](https://codemirror.net/docs/changelog/)

**Concrete failure mode:** A learner presses Tab to indent a nested statement and instead focus leaves the editor. They can also not indent or outdent a selected block consistently, so nested code becomes visually flat or its whitespace needs to be edited manually. This is especially costly in Python, where indentation changes block structure.

**Triage:** `ACT NOW (P1)`. Intercept Tab and Shift+Tab in the existing textarea. Insert a stable space unit at the caret; indent/outdent selected lines as a block; keep the textarea focused. State the shortcut in a small helper hint so behavior is discoverable. A two-space unit is a compact, reasonable default for this embedded multi-language editor; the mainstream products show that tab width is a configurable convention rather than a universal value.

### E-02 — Enter does not preserve the current code block's indentation

**Evidence:** Monaco describes `autoIndent` as automatically adjusting indentation when users type, paste, move, or indent lines; its default is `advanced`. CodeMirror separately exposes `indentUnit` and language-aware `indentOnInput`. VS Code documents a configurable indentation model and uses language-specific formatter behavior where available. These systems treat indentation on newline as part of normal source editing, while the current textarea has no such behavior. [Monaco: editor options](https://microsoft.github.io/monaco-editor/typedoc/interfaces/editor_editor_api.editor.IEditorOptions.html#autoindent), [CodeMirror: Core Extensions](https://codemirror.net/docs/extensions/), [VS Code: Basic editing](https://code.visualstudio.com/docs/editing/codebasics#_indentation)

**Concrete failure mode:** After typing a nested line, the learner presses Enter and starts at column zero. They must retype whitespace on each line and can accidentally change Python block structure or make brace-delimited code hard to scan.

**Triage:** `ACT NOW (P1)` for the smallest predictable rule: carry the current line's leading whitespace onto a newly inserted line. Keep any extra indent-after-opener behavior deliberately small and covered by examples. This textarea has no parser, so do not claim full syntax-aware auto-indent across all seven language choices.

### E-03 — Parser-level formatting or a full editor replacement is not justified by this gap

**Evidence:** Monaco and CodeMirror expose language-aware indentation as part of a broader editor model; Monaco's `autoIndent` has several levels and supports language-specific behaviors. VS Code's docs point to language-specific formatter settings. The current feature is an embedded challenge answer box, not a general source workspace, and its current contract is a single textarea value submitted as code.

**Concrete failure mode:** Adding a full editor and language services solely to fix Tab and newline indentation expands package, bundle, accessibility, integration, and maintenance surface. In a multi-language challenge, a heuristic presented as formatter-equivalent can also mis-indent valid code when punctuation appears in strings or when language grammar differs.

**Triage:** `REJECT / KILL` for a Monaco/CodeMirror replacement or language-service dependency as part of this request. `SCALE-GATED (DEFER)` parser-aware formatting, auto-closing pairs, syntax highlighting, line numbers, and language-specific format-on-type until user evidence shows the textarea remains a meaningful learning bottleneck and the product has a concrete language-support plan.

## Recommended implementation boundary

1. Retain the existing textarea and submission contract.
2. Handle Tab as a two-space indent operation; handle Shift+Tab as outdent. Apply the operation to selected lines when text is selected and preserve selection/caret placement.
3. On Enter, carry the current line's leading spaces. Do not silently normalize pasted code or rewrite existing indentation.
4. Add a concise visible hint such as `Tab indent · Shift+Tab outdent` near the editor.
5. Test caret insertion, selection indentation/outdent, newline indentation, and unchanged non-editor keyboard behavior. Avoid promising parser-level formatting.

## Sources reviewed

- [HTML Standard — Sequential focus navigation](https://html.spec.whatwg.org/multipage/interaction.html#sequential-focus-navigation)
- [VS Code — Basic editing and indentation](https://code.visualstudio.com/docs/editing/codebasics#_indentation)
- [VS Code — Accessibility and Tab behavior in source files](https://code.visualstudio.com/docs/configure/accessibility/accessibility)
- [Monaco Editor API — Global editor options](https://microsoft.github.io/monaco-editor/typedoc/interfaces/editor_editor_api.editor.IGlobalEditorOptions.html)
- [Monaco Editor API — `autoIndent`](https://microsoft.github.io/monaco-editor/typedoc/interfaces/editor_editor_api.editor.IEditorOptions.html#autoindent)
- [CodeMirror — Core Extensions](https://codemirror.net/docs/extensions/)
- [CodeMirror — Changelog (`indentMore` / `indentLess`)](https://codemirror.net/docs/changelog/)
