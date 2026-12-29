import React, { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import {
  Compartment,
  EditorSelection,
  EditorState,
  Prec,
  RangeSetBuilder,
  StateEffect,
  StateField,
  countColumn,
  type Extension,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  type DecorationSet,
  type Panel,
  type ViewUpdate,
} from "@codemirror/view";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentLess,
  indentMore,
  redo,
  redoDepth,
  undo,
  undoDepth,
} from "@codemirror/commands";
import {
  HighlightStyle,
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
} from "@codemirror/language";
import {
  SearchQuery,
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  highlightSelectionMatches,
  openSearchPanel,
  replaceAll,
  replaceNext,
  search,
  searchKeymap,
  searchPanelOpen,
  selectMatches,
  setSearchQuery,
} from "@codemirror/search";
import {
  acceptCompletion,
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  closeCompletion,
  completionKeymap,
  completionStatus,
  snippetCompletion,
  startCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from "@codemirror/autocomplete";
import { tags as t } from "@lezer/highlight";
import { javascript } from "@codemirror/lang-javascript";
import { python } from "@codemirror/lang-python";
import { cpp } from "@codemirror/lang-cpp";
import { java } from "@codemirror/lang-java";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import {
  autoIndentCode,
  extractBufferIdentifiers,
  getLanguageCompletions,
} from "./codingEditorLanguages";
import {
  DEFAULT_CODING_EDITOR_SETTINGS,
  resolveEffectiveTabSize,
  type CodingEditorSettings,
} from "./codingEditorSettings";

export interface CodingEditorDiagnostic {
  line: number;
  column?: number;
  severity: "error" | "warning" | string;
  message: string;
}

export interface CodingCodeEditorHandle {
  undo: () => void;
  redo: () => void;
  openSearch: () => void;
  format: () => "formatted" | "unchanged";
  focus: () => void;
}

export interface CodingCodeEditorProps {
  editorId: string;
  ariaLabel: string;
  describedById: string;
  language: string;
  value: string;
  onChange: (next: string) => void;
  keyboardMode: "indentation" | "focus-navigation";
  onToggleKeyboardMode: () => void;
  diagnostics?: readonly CodingEditorDiagnostic[] | undefined;
  disabled?: boolean | undefined;
  workspacePresentation?: boolean | undefined;
  settings?: CodingEditorSettings | undefined;
  onCursorChange?: ((position: { line: number; col: number }) => void) | undefined;
  onHistoryChange?: ((state: { canUndo: boolean; canRedo: boolean }) => void) | undefined;
  onRunShortcut?: (() => void) | undefined;
}

/** Pure 1px vertical indent guide lines (Monaco/LeetCode feel, zero extra DOM nodes). */
function buildIndentGuideDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const tabSize = Math.max(2, view.state.tabSize);
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to;) {
      const line = view.state.doc.lineAt(pos);
      const leading = /^([ \t]+)/.exec(line.text)?.[1] ?? "";
      if (leading.length > 0) {
        let cols = 0;
        for (const ch of leading) cols += ch === "\t" ? tabSize : 1;
        const levels = Math.min(Math.floor(cols / tabSize), 40);
        if (levels > 0) {
          const stops = Array.from({ length: levels }, (_, idx) => {
            const x = `calc(8px + ${idx * tabSize}ch)`;
            return `linear-gradient(to right, transparent ${x}, var(--cm-indent-guide) ${x}, var(--cm-indent-guide) calc(${x} + 1px), transparent calc(${x} + 1px))`;
          }).join(", ");
          builder.add(
            line.from,
            line.from,
            Decoration.line({ attributes: { style: `background-image: ${stops};` } })
          );
        }
      }
      pos = line.to + 1;
    }
  }
  return builder.finish();
}

const indentGuidesPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildIndentGuideDecorations(view);
    }
    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.viewportChanged ||
        update.startState.tabSize !== update.state.tabSize
      ) {
        this.decorations = buildIndentGuideDecorations(update.view);
      }
    }
  },
  { decorations: (plugin) => plugin.decorations }
);

const setDiagnosticsEffect = StateEffect.define<readonly CodingEditorDiagnostic[]>();

const diagnosticsField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none;
  },
  update(decorations, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setDiagnosticsEffect)) {
        const builder = new RangeSetBuilder<Decoration>();
        const sorted = [...effect.value]
          .filter((d) => Number.isFinite(d.line) && d.line >= 1 && d.line <= tr.state.doc.lines)
          .sort((a, b) => a.line - b.line);
        const seenLines = new Set<number>();
        for (const diag of sorted) {
          if (seenLines.has(diag.line)) continue;
          seenLines.add(diag.line);
          const line = tr.state.doc.line(diag.line);
          const isWarn = diag.severity === "warning";
          builder.add(
            line.from,
            line.from,
            Decoration.line({
              class: isWarn ? "cm-coding-diag-warning" : "cm-coding-diag-error",
              attributes: { title: diag.message },
            })
          );
        }
        return builder.finish();
      }
    }
    return decorations.map(tr.changes);
  },
  provide: (field) => EditorView.decorations.from(field),
});

// VS Code / LeetCode Dark+ syntax palette
const DARK_HIGHLIGHT_STYLE = HighlightStyle.define([
  { tag: [t.controlKeyword], color: "#c586c0" },
  {
    tag: [
      t.keyword,
      t.operatorKeyword,
      t.definitionKeyword,
      t.moduleKeyword,
      t.bool,
      t.null,
      t.atom,
    ],
    color: "#569cd6",
  },
  {
    tag: [
      t.function(t.variableName),
      t.function(t.propertyName),
      t.definition(t.function(t.variableName)),
    ],
    color: "#dcdcaa",
  },
  { tag: [t.className, t.typeName, t.namespace, t.standard(t.typeName)], color: "#4ec9b0" },
  { tag: [t.number, t.integer, t.float], color: "#b5cea8" },
  { tag: [t.string, t.special(t.string), t.regexp], color: "#ce9178" },
  {
    tag: [t.comment, t.lineComment, t.blockComment, t.docComment],
    color: "#6a9955",
    fontStyle: "italic",
  },
  { tag: [t.propertyName, t.attributeName], color: "#9cdcfe" },
  {
    tag: [t.variableName, t.definition(t.variableName), t.local(t.variableName)],
    color: "#9cdcfe",
  },
  { tag: [t.tagName], color: "#569cd6" },
  { tag: [t.operator, t.punctuation, t.bracket, t.separator], color: "#d4d4d4" },
  { tag: [t.meta, t.annotation], color: "#dcdcaa" },
]);

// VS Code / LeetCode Light+ syntax palette
const LIGHT_HIGHLIGHT_STYLE = HighlightStyle.define([
  { tag: [t.controlKeyword], color: "#af00db" },
  {
    tag: [
      t.keyword,
      t.operatorKeyword,
      t.definitionKeyword,
      t.moduleKeyword,
      t.bool,
      t.null,
      t.atom,
    ],
    color: "#0000ff",
  },
  {
    tag: [
      t.function(t.variableName),
      t.function(t.propertyName),
      t.definition(t.function(t.variableName)),
    ],
    color: "#795e26",
  },
  { tag: [t.className, t.typeName, t.namespace, t.standard(t.typeName)], color: "#267f99" },
  { tag: [t.number, t.integer, t.float], color: "#098658" },
  { tag: [t.string, t.special(t.string), t.regexp], color: "#a31515" },
  {
    tag: [t.comment, t.lineComment, t.blockComment, t.docComment],
    color: "#008000",
    fontStyle: "italic",
  },
  { tag: [t.propertyName, t.attributeName], color: "#001080" },
  {
    tag: [t.variableName, t.definition(t.variableName), t.local(t.variableName)],
    color: "#001080",
  },
  { tag: [t.tagName], color: "#800000" },
  { tag: [t.operator, t.punctuation, t.bracket, t.separator], color: "#1f2328" },
  { tag: [t.meta, t.annotation], color: "#795e26" },
]);

function buildActiveThemeHighlightStyle(isDark: boolean): HighlightStyle {
  if (typeof document === "undefined" || !document.body) {
    return isDark ? DARK_HIGHLIGHT_STYLE : LIGHT_HIGHLIGHT_STYLE;
  }
  const probe = document.createElement("pre");
  probe.className = "assistant-code-block";
  probe.style.cssText = "position:fixed;left:-9999px;top:-9999px;visibility:hidden;pointer-events:none;";
  const read = (cls: string, fallback: string): string => {
    const el = document.createElement("span");
    el.className = `token ${cls}`;
    probe.appendChild(el);
    const color = getComputedStyle(el).color;
    return color && color !== "rgba(0, 0, 0, 0)" ? color : fallback;
  };
  document.body.appendChild(probe);
  try {
    const base = getComputedStyle(document.documentElement).getPropertyValue("--theme-fg-default").trim() || (isDark ? "#d4d4d4" : "#1f2328");
    const d = isDark
      ? { kw: "#569cd6", ctrl: "#c586c0", fn: "#dcdcaa", cls: "#4ec9b0", num: "#b5cea8", str: "#ce9178", cmt: "#6a9955", prop: "#9cdcfe", tag: "#569cd6", op: "#d4d4d4" }
      : { kw: "#0000ff", ctrl: "#af00db", fn: "#795e26", cls: "#267f99", num: "#098658", str: "#a31515", cmt: "#008000", prop: "#001080", tag: "#800000", op: "#1f2328" };
    const keyword = read("keyword", d.kw);
    const control = read("atrule", keyword || d.ctrl);
    const fn = read("function", d.fn);
    const cls = read("class-name", d.cls);
    const num = read("number", d.num);
    const str = read("string", d.str);
    const comment = read("comment", d.cmt);
    const prop = read("property", base || d.prop);
    const variable = read("variable", prop);
    const tag = read("tag", d.tag);
    const op = read("operator", base || d.op);
    const punct = read("punctuation", op);
    return HighlightStyle.define([
      { tag: [t.controlKeyword], color: control },
      { tag: [t.keyword, t.operatorKeyword, t.definitionKeyword, t.moduleKeyword, t.bool, t.null, t.atom], color: keyword },
      { tag: [t.function(t.variableName), t.function(t.propertyName), t.definition(t.function(t.variableName))], color: fn },
      { tag: [t.className, t.typeName, t.namespace, t.standard(t.typeName)], color: cls },
      { tag: [t.number, t.integer, t.float], color: num },
      { tag: [t.string, t.special(t.string), t.regexp], color: str },
      { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: comment, fontStyle: "italic" },
      { tag: [t.propertyName, t.attributeName], color: prop },
      { tag: [t.variableName, t.definition(t.variableName), t.local(t.variableName)], color: variable },
      { tag: [t.tagName], color: tag },
      { tag: [t.operator], color: op },
      { tag: [t.punctuation, t.bracket, t.separator], color: punct },
      { tag: [t.meta, t.annotation], color: fn },
    ]);
  } finally {
    probe.remove();
  }
}

function buildEditorTheme(
  isDark: boolean,
  workspacePresentation: boolean,
  fontSize: number
): Extension {
  const baseBg = workspacePresentation
    ? "var(--surface-base, #141414)"
    : "var(--theme-code-bg, var(--surface-raised, #f7f7f8))";
  const fg = "var(--text-strong, " + (isDark ? "#d4d4d4" : "#1f2328") + ")";
  const gutterFg =
    "var(--text-muted, " + (isDark ? "rgba(235, 237, 240, 0.50)" : "rgba(31, 35, 40, 0.46)") + ")";
  const activeGutterFg = fg;
  const activeLineBg = "color-mix(in srgb, var(--text-strong) 4.2%, transparent)";
  const selectionBg = isDark
    ? "color-mix(in srgb, var(--accent-brand, #3794ff) 32%, transparent)"
    : "color-mix(in srgb, var(--accent-brand, #3b5cf6) 18%, transparent)";
  const bracketBg = "color-mix(in srgb, var(--accent-brand, #3b5cf6) 16%, transparent)";
  const bracketOutline = "color-mix(in srgb, var(--accent-brand, #3b5cf6) 42%, transparent)";
  const indentGuide = "color-mix(in srgb, var(--text-strong) 9%, transparent)";
  const tooltipBg = "var(--surface-raised, " + (isDark ? "#252528" : "#ffffff") + ")";
  const tooltipBorder =
    "var(--border-weak, " + (isDark ? "rgba(255, 255, 255, 0.14)" : "rgba(0, 0, 0, 0.12)") + ")";
  const tooltipSelectedBg = isDark
    ? "color-mix(in srgb, var(--accent-brand, #3794ff) 24%, var(--surface-inset, #2b2b2b))"
    : "color-mix(in srgb, var(--text-strong) 7%, transparent)";
  const tooltipMuted =
    "var(--text-weak, " + (isDark ? "rgba(235, 237, 240, 0.82)" : "rgba(31, 35, 40, 0.76)") + ")";

  return [
    EditorView.theme(
      {
        "&": {
          "--cm-indent-guide": indentGuide,
          color: fg,
          backgroundColor: baseBg,
          fontSize: `${fontSize}px`,
          fontFamily:
            '"JetBrains Mono", "Geist Mono", Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
          fontFeatureSettings: '"liga" 0',
          height: "100%",
          minHeight: workspacePresentation ? "220px" : "200px",
          maxHeight: workspacePresentation ? "none" : "420px",
          borderRadius: workspacePresentation ? "0" : "12px",
          WebkitFontSmoothing: "antialiased",
        },
        ".cm-scroller": {
          overflow: "auto",
          fontFamily: "inherit",
          lineHeight: "1.52",
          scrollbarWidth: "thin",
          scrollbarColor: isDark
            ? "rgba(255,255,255,0.16) transparent"
            : "rgba(0,0,0,0.16) transparent",
        },
        ".cm-content": {
          padding: "10px 0 18px",
          minHeight: workspacePresentation ? "100%" : "180px",
          caretColor: "transparent",
        },
        ".cm-line": {
          padding: "0 16px 0 8px",
        },
        ".cm-gutters": {
          backgroundColor: "transparent",
          borderRight: "none",
          color: gutterFg,
          paddingLeft: "4px",
          minWidth: "3.1rem",
          fontVariantNumeric: "tabular-nums",
          userSelect: "none",
        },
        ".cm-lineNumbers .cm-gutterElement": {
          padding: "0 8px 0 10px",
          textAlign: "right",
          minWidth: "2.1rem",
        },
        ".cm-activeLine": {
          backgroundColor: activeLineBg,
        },
        ".cm-activeLineGutter": {
          backgroundColor: "transparent",
          color: activeGutterFg,
        },
        "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": {
          backgroundColor: selectionBg,
        },
        ".cm-cursorLayer": {
          animation: "none !important",
        },
        "&.cm-focused .cm-cursor": {
          borderLeftColor: fg,
          borderLeftWidth: "1.5px",
        },
        "&.cm-focused": {
          outline: "none",
        },
        "&.cm-focused .cm-matchingBracket, &.cm-focused .cm-nonmatchingBracket": {
          backgroundColor: bracketBg,
          outline: `1px solid ${bracketOutline}`,
          borderRadius: "2px",
        },
        ".cm-tooltip": {
          backgroundColor: tooltipBg,
          border: `1px solid ${tooltipBorder}`,
          borderRadius: "10px",
          boxShadow: isDark ? "0 14px 36px rgba(0, 0, 0, 0.52)" : "0 10px 28px rgba(0, 0, 0, 0.14)",
          overflow: "hidden",
          zIndex: "140",
        },
        ".cm-tooltip.cm-tooltip-autocomplete > ul": {
          fontFamily:
            'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
          fontSize: "12.5px",
          padding: "6px",
          maxHeight: "240px",
          minWidth: "220px",
        },
        ".cm-tooltip-autocomplete ul li": {
          display: "flex",
          alignItems: "center",
          gap: "8px",
          borderRadius: "6px",
          padding: "4px 8px",
          color: fg,
        },
        ".cm-tooltip-autocomplete ul li[aria-selected]": {
          backgroundColor: tooltipSelectedBg,
          color: fg,
        },
        ".cm-completionLabel": {
          flex: "1 1 auto",
        },
        ".cm-completionDetail": {
          fontStyle: "normal",
          fontSize: "11px",
          color: tooltipMuted,
          marginLeft: "8px",
        },
        ".cm-completion-kind-badge": {
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          minWidth: "30px",
          flexShrink: "0",
          fontSize: "10px",
          fontWeight: "600",
          letterSpacing: "0.02em",
          borderRadius: "4px",
          padding: "1px 4px",
          color: tooltipMuted,
          backgroundColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.055)",
        },
        '.cm-completion-kind-badge[data-kind="keyword"]': {
          color: isDark ? "#f79cbc" : "#9320b5",
          backgroundColor: isDark ? "rgba(232, 126, 161, 0.18)" : "rgba(161, 38, 196, 0.1)",
        },
        '.cm-completion-kind-badge[data-kind="function"]': {
          color: isDark ? "#e6d8ff" : "#1d4ed8",
          backgroundColor: isDark ? "rgba(196, 167, 245, 0.28)" : "rgba(40, 100, 215, 0.1)",
        },
        '.cm-completion-kind-badge[data-kind="class"]': {
          color: isDark ? "#a5e6f2" : "#0e7490",
          backgroundColor: isDark ? "rgba(138, 210, 224, 0.18)" : "rgba(8, 124, 135, 0.1)",
        },
        '.cm-completion-kind-badge[data-kind="snippet"]': {
          color: isDark ? "#ffc399" : "#b45309",
          backgroundColor: isDark ? "rgba(242, 162, 114, 0.2)" : "rgba(180, 83, 9, 0.1)",
        },
        '.cm-completion-kind-badge[data-kind="property"]': {
          color: isDark ? "#f3df9b" : "#374151",
          backgroundColor: isDark ? "rgba(232, 208, 137, 0.18)" : "rgba(70, 84, 106, 0.1)",
        },
        ".cm-foldGutter .cm-gutterElement": {
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "0 2px",
          width: "14px",
          color: isDark ? "rgba(235, 237, 240, 0.52)" : "rgba(31, 35, 40, 0.52)",
          cursor: "pointer",
        },
        ".cm-foldGutter .cm-gutterElement span": {
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: "11px",
          lineHeight: "1",
          opacity: "0",
          transition: "opacity 120ms ease",
          transform: "translateY(-1px)",
        },
        ".cm-gutters:hover .cm-foldGutter .cm-gutterElement span, .cm-foldGutter .cm-gutterElement:focus span":
          {
            opacity: "1",
          },
        ".cm-foldGutter .cm-gutterElement:hover": {
          color: activeGutterFg,
        },
        ".cm-selectionMatch": {
          backgroundColor: isDark ? "rgba(168, 199, 250, 0.16)" : "rgba(59, 92, 246, 0.12)",
          borderRadius: "2px",
        },
        ".cm-coding-diag-error": {
          backgroundColor: isDark ? "rgba(248, 113, 113, 0.14)" : "rgba(225, 29, 72, 0.09)",
          boxShadow: isDark ? "inset 2px 0 #f87171" : "inset 2px 0 #e11d48",
        },
        ".cm-coding-diag-warning": {
          backgroundColor: isDark ? "rgba(251, 191, 36, 0.13)" : "rgba(217, 119, 6, 0.09)",
          boxShadow: isDark ? "inset 2px 0 #fbbf24" : "inset 2px 0 #d97706",
        },
        ".cm-panels": {
          backgroundColor: "var(--surface-raised, " + (isDark ? "#1c1c1e" : "#f4f4f5") + ")",
          color: fg,
          borderBottom: "1px solid var(--border-weak)",
        },
        ".cm-panels.cm-panels-top": {
          borderBottom: "1px solid var(--border-weak)",
        },
        ".cm-panel.cm-search": {
          fontFamily: 'ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
          fontSize: "12px",
          padding: "8px 12px",
          display: "flex",
          flexDirection: "column",
          gap: "6px",
        },
        ".cm-panel.cm-search input, .cm-panel.cm-search button, .cm-panel.cm-search label": {
          margin: "0",
        },
        ".cm-panel.cm-search [name=close]": {
          position: "static",
          top: "auto",
          right: "auto",
          margin: "0",
          padding: "0",
          width: "26px",
          height: "26px",
          backgroundColor: "transparent",
        },
        ".cm-panel.cm-search [name=close]:hover": {
          backgroundColor: isDark ? "rgba(255, 255, 255, 0.09)" : "rgba(0, 0, 0, 0.065)",
          color: fg,
        },
        ".cm-searchMatch": {
          backgroundColor: isDark ? "rgba(251, 191, 36, 0.24)" : "rgba(250, 204, 21, 0.35)",
          borderRadius: "2px",
        },
        ".cm-searchMatch.cm-searchMatch-selected": {
          backgroundColor: isDark ? "rgba(245, 158, 11, 0.44)" : "rgba(249, 115, 22, 0.35)",
          outline: isDark
            ? "1px solid rgba(251, 191, 36, 0.7)"
            : "1px solid rgba(234, 88, 12, 0.6)",
        },
        ".cm-sara-search-row": {
          display: "flex",
          alignItems: "center",
          gap: "8px",
          minWidth: "0",
        },
        ".cm-sara-search-field": {
          display: "flex",
          alignItems: "center",
          gap: "4px",
          flex: "1 1 auto",
          minWidth: "0",
          height: "28px",
          padding: "0 4px 0 10px",
          borderRadius: "6px",
          backgroundColor:
            "var(--surface-inset, " +
            (isDark ? "rgba(255, 255, 255, 0.065)" : "rgba(0, 0, 0, 0.045)") +
            ")",
          border: "1px solid transparent",
          transition: "border-color 120ms ease, background-color 120ms ease",
        },
        ".cm-sara-search-field:focus-within": {
          backgroundColor: "var(--surface-base)",
          borderColor: "var(--theme-focus-ring, #3b5cf6)",
        },
        ".cm-sara-search-field input": {
          flex: "1 1 auto",
          minWidth: "0",
          height: "100%",
          padding: "0",
          margin: "0",
          border: "0",
          backgroundColor: "transparent",
          color: fg,
          fontSize: "12px",
          lineHeight: "1.4",
          outline: "none",
          boxShadow: "none",
        },
        ".cm-sara-search-field input::placeholder": {
          color: isDark ? "rgba(235, 237, 240, 0.42)" : "rgba(31, 35, 40, 0.45)",
        },
        ".cm-sara-search-count": {
          flex: "0 0 auto",
          fontSize: "11px",
          fontVariantNumeric: "tabular-nums",
          padding: "0 4px",
          color: isDark ? "rgba(235, 237, 240, 0.56)" : "rgba(31, 35, 40, 0.54)",
          userSelect: "none",
        },
        ".cm-sara-search-count[data-error='true']": {
          color: isDark ? "#f87171" : "#dc2626",
        },
        ".cm-sara-search-toggles": {
          display: "flex",
          alignItems: "center",
          gap: "2px",
          flex: "0 0 auto",
        },
        ".cm-sara-search-toggle": {
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          height: "20px",
          minWidth: "22px",
          padding: "0 4px",
          border: "0",
          borderRadius: "4px",
          backgroundColor: "transparent",
          backgroundImage: "none",
          color: isDark ? "rgba(235, 237, 240, 0.58)" : "rgba(31, 35, 40, 0.56)",
          fontFamily:
            'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
          fontSize: "10.5px",
          fontWeight: "600",
          cursor: "pointer",
          transition: "background-color 120ms ease, color 120ms ease",
        },
        ".cm-sara-search-toggle:hover": {
          backgroundColor: isDark ? "rgba(255, 255, 255, 0.08)" : "rgba(0, 0, 0, 0.06)",
          color: fg,
        },
        ".cm-sara-search-toggle[aria-pressed='true']": {
          backgroundColor: "color-mix(in srgb, var(--accent-brand, #3b5cf6) 16%, transparent)",
          color: "var(--accent-brand, #1d4ed8)",
        },
        ".cm-sara-search-actions": {
          display: "flex",
          alignItems: "center",
          justifyContent: "flex-end",
          gap: "2px",
          flex: "0 0 116px",
          width: "116px",
        },
        ".cm-sara-search-btn": {
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          height: "26px",
          minWidth: "26px",
          padding: "0 7px",
          border: "0",
          borderRadius: "5px",
          backgroundColor: "transparent",
          backgroundImage: "none",
          color: tooltipMuted,
          fontSize: "11.5px",
          fontWeight: "500",
          whiteSpace: "nowrap",
          cursor: "pointer",
          transition: "background-color 120ms ease, color 120ms ease",
        },
        ".cm-sara-search-btn-icon": {
          padding: "0",
          width: "26px",
        },
        ".cm-sara-search-btn:hover": {
          backgroundColor: isDark ? "rgba(255, 255, 255, 0.09)" : "rgba(0, 0, 0, 0.065)",
          color: fg,
        },
        ".cm-sara-search-btn:focus-visible, .cm-sara-search-toggle:focus-visible": {
          outline: "1.5px solid var(--theme-focus-ring, #3b5cf6)",
          outlineOffset: "-1px",
        },
      },
      { dark: isDark }
    ),
    syntaxHighlighting(buildActiveThemeHighlightStyle(isDark)),
  ];
}

function getLanguageExtension(language: string): Extension {
  switch (language) {
    case "python":
      return python();
    case "typescript":
      return javascript({ typescript: true, jsx: true });
    case "javascript":
      return javascript({ jsx: true });
    case "cpp":
    case "c":
      return cpp();
    case "java":
      return java();
    case "html":
      return html({ autoCloseTags: true, matchClosingTags: true });
    case "css":
      return css();
    default:
      return javascript({ jsx: true });
  }
}

const KIND_LABELS: Record<string, string> = {
  keyword: "kw",
  function: "fn",
  class: "cls",
  property: "mem",
  variable: "var",
  snippet: "snp",
};

function createCompletionSource(language: string) {
  const staticItems = getLanguageCompletions(language);
  const staticLabels = new Set(staticItems.map((item) => item.label));

  return (context: CompletionContext): CompletionResult | null => {
    const memberMatch = context.matchBefore(/\.[A-Za-z_0-9]*$/);
    const wordMatch = memberMatch ?? context.matchBefore(/[A-Za-z_][A-Za-z0-9_]*$/);

    if (!wordMatch && !context.explicit) return null;

    const isMemberAccess = Boolean(memberMatch);
    const from = isMemberAccess ? wordMatch!.from + 1 : (wordMatch?.from ?? context.pos);
    const typed = isMemberAccess ? wordMatch!.text.slice(1) : (wordMatch?.text ?? "");

    if (!context.explicit && !isMemberAccess && typed.length < 1) return null;

    const options: Completion[] = [];
    const curLine = context.state.doc.lineAt(context.pos);
    const beforeToken = curLine.text.slice(0, Math.max(0, from - curLine.from)).trimStart();
    for (const item of staticItems) {
      if (isMemberAccess && item.type !== "property" && item.type !== "function") continue;
      if (item.type === "snippet" && item.apply) {
        // Skip header snippets when the line already begins with a statement keyword (e.g. `for i, val in enume`).
        if (beforeToken.length > 0) continue;
        options.push(
          snippetCompletion(item.apply, {
            label: item.label,
            type: item.type,
            detail: item.detail,
            boost: item.boost ?? 1,
          })
        );
      } else {
        options.push({
          label: item.label,
          type: item.type,
          detail: item.detail,
          boost: item.boost ?? (item.type === "keyword" ? 1 : 0),
        });
      }
    }

    if (!isMemberAccess) {
      const docText = context.state.doc.toString();
      for (const identifier of extractBufferIdentifiers(docText, typed)) {
        if (staticLabels.has(identifier)) continue;
        options.push({
          label: identifier,
          type: "variable",
          detail: "local",
          boost: 2,
        });
      }
    }

    if (options.length === 0) return null;
    return {
      from,
      options,
      validFor: /^[A-Za-z_][A-Za-z0-9_]*$/,
    };
  };
}

function createAutocompleteExtension(language: string): Extension {
  const usesNativeLanguageSource = language === "html" || language === "css";
  const badgeRenderer = {
    render(completion: Completion) {
      const badge = document.createElement("span");
      badge.className = "cm-completion-kind-badge";
      if (completion.type) badge.dataset.kind = completion.type;
      badge.textContent = KIND_LABELS[completion.type ?? ""] ?? "id";
      return badge;
    },
    position: 20,
  };

  return autocompletion({
    activateOnTyping: true,
    closeOnBlur: true,
    // Fast typists and keyboard tests accept immediately after opening a popup.
    interactionDelay: 0,
    icons: false,
    maxRenderedOptions: 10,
    addToOptions: [badgeRenderer],
    ...(usesNativeLanguageSource ? {} : { override: [createCompletionSource(language)] }),
  });
}

function makeSearchIcon(pathD: string): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "13");
  svg.setAttribute("height", "13");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", pathD);
  svg.appendChild(path);
  return svg;
}

/** Custom borderless Find & Replace panel wired directly to CodeMirror's native SearchQuery state. */
function createSaraSearchPanel(view: EditorView): Panel {
  let stateQuery = getSearchQuery(view.state);
  let caseSensitive = stateQuery.caseSensitive;
  let wholeWord = stateQuery.wholeWord;
  let regexp = stateQuery.regexp;

  const dom = document.createElement("div");
  dom.className = "cm-search";
  dom.setAttribute("role", "search");
  dom.setAttribute("aria-label", "Find and replace");

  const findRow = document.createElement("div");
  findRow.className = "cm-sara-search-row";
  const findField = document.createElement("div");
  findField.className = "cm-sara-search-field";
  const searchInput = document.createElement("input");
  searchInput.type = "text";
  searchInput.name = "search";
  searchInput.value = stateQuery.search;
  searchInput.placeholder = "Find";
  searchInput.setAttribute("aria-label", "Find");
  searchInput.setAttribute("main-field", "true");
  searchInput.setAttribute("spellcheck", "false");
  searchInput.autocomplete = "off";

  const countLabel = document.createElement("span");
  countLabel.className = "cm-sara-search-count";
  countLabel.setAttribute("aria-live", "polite");

  const togglesWrap = document.createElement("div");
  togglesWrap.className = "cm-sara-search-toggles";
  const makeToggle = (label: string, title: string, initial: boolean, onToggle: () => void) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cm-sara-search-toggle";
    btn.textContent = label;
    btn.title = title;
    btn.setAttribute("aria-label", title);
    btn.setAttribute("aria-pressed", initial ? "true" : "false");
    btn.addEventListener("mousedown", (e) => e.preventDefault());
    btn.addEventListener("click", onToggle);
    return btn;
  };

  let replaceInput: HTMLInputElement | null = null;

  const updateCount = () => {
    const q = getSearchQuery(view.state);
    if (!q.search) {
      countLabel.textContent = "";
      delete countLabel.dataset.error;
      return;
    }
    if (!q.valid) {
      countLabel.textContent = "Invalid";
      countLabel.dataset.error = "true";
      return;
    }
    delete countLabel.dataset.error;
    const sel = view.state.selection.main;
    const cursor = q.getCursor(view.state.doc);
    let total = 0;
    let current = 0;
    let step = cursor.next();
    while (!step.done && total < 999) {
      total += 1;
      if (current === 0 && step.value.from === sel.from && step.value.to === sel.to) {
        current = total;
      }
      step = cursor.next();
    }
    if (total === 0) {
      countLabel.textContent = "No results";
    } else if (!step.done) {
      countLabel.textContent = current > 0 ? `${current}/999+` : "999+";
    } else {
      countLabel.textContent = current > 0 ? `${current}/${total}` : `${total}`;
    }
  };

  const commit = () => {
    const next = new SearchQuery({
      search: searchInput.value,
      replace: replaceInput?.value ?? stateQuery.replace,
      caseSensitive,
      wholeWord,
      regexp,
    });
    if (!next.eq(stateQuery)) {
      stateQuery = next;
      view.dispatch({ effects: setSearchQuery.of(next) });
    }
    updateCount();
  };

  const caseBtn = makeToggle("Aa", "Match case", caseSensitive, () => {
    caseSensitive = !caseSensitive;
    caseBtn.setAttribute("aria-pressed", caseSensitive ? "true" : "false");
    commit();
  });
  const wordBtn = makeToggle("ab", "Whole word", wholeWord, () => {
    wholeWord = !wholeWord;
    wordBtn.setAttribute("aria-pressed", wholeWord ? "true" : "false");
    commit();
  });
  const regexBtn = makeToggle(".*", "Regular expression", regexp, () => {
    regexp = !regexp;
    regexBtn.setAttribute("aria-pressed", regexp ? "true" : "false");
    commit();
  });

  togglesWrap.append(caseBtn, wordBtn, regexBtn);
  findField.append(searchInput, countLabel, togglesWrap);

  const makeActionBtn = (
    name: string,
    ariaLabel: string,
    title: string,
    content: string | SVGSVGElement,
    onClick: () => void,
    iconOnly = false
  ) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.name = name;
    btn.className = iconOnly ? "cm-sara-search-btn cm-sara-search-btn-icon" : "cm-sara-search-btn";
    btn.setAttribute("aria-label", ariaLabel);
    btn.title = title;
    if (typeof content === "string") btn.textContent = content;
    else btn.appendChild(content);
    btn.addEventListener("click", onClick);
    return btn;
  };

  const findActions = document.createElement("div");
  findActions.className = "cm-sara-search-actions";
  findActions.append(
    makeActionBtn(
      "prev",
      "Previous match",
      "Previous match (Shift+Enter)",
      makeSearchIcon("m18 15-6-6-6 6"),
      () => findPrevious(view),
      true
    ),
    makeActionBtn(
      "next",
      "Next match",
      "Next match (Enter)",
      makeSearchIcon("m6 9 6 6 6-6"),
      () => findNext(view),
      true
    ),
    makeActionBtn("select", "Select all matches", "Select all matches", "All", () =>
      selectMatches(view)
    ),
    makeActionBtn(
      "close",
      "Close find",
      "Close (Esc)",
      makeSearchIcon("M18 6 6 18M6 6l12 12"),
      () => {
        closeSearchPanel(view);
        view.focus();
      },
      true
    )
  );
  findRow.append(findField, findActions);
  dom.appendChild(findRow);

  if (!view.state.readOnly) {
    const replaceRow = document.createElement("div");
    replaceRow.className = "cm-sara-search-row";
    const replaceField = document.createElement("div");
    replaceField.className = "cm-sara-search-field";
    replaceInput = document.createElement("input");
    replaceInput.type = "text";
    replaceInput.name = "replace";
    replaceInput.value = stateQuery.replace;
    replaceInput.placeholder = "Replace";
    replaceInput.setAttribute("aria-label", "Replace");
    replaceInput.setAttribute("spellcheck", "false");
    replaceInput.autocomplete = "off";
    replaceField.appendChild(replaceInput);

    const replaceActions = document.createElement("div");
    replaceActions.className = "cm-sara-search-actions";
    replaceActions.append(
      makeActionBtn("replace", "Replace next", "Replace next (Enter)", "Replace", () =>
        replaceNext(view)
      ),
      makeActionBtn("replaceAll", "Replace all", "Replace all", "All", () => replaceAll(view))
    );
    replaceRow.append(replaceField, replaceActions);
    dom.appendChild(replaceRow);

    replaceInput.addEventListener("input", commit);
    replaceInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        if (e.shiftKey || e.metaKey || e.ctrlKey) replaceAll(view);
        else replaceNext(view);
      }
    });
  }

  searchInput.addEventListener("input", commit);
  searchInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (e.shiftKey) findPrevious(view);
      else findNext(view);
    }
  });

  dom.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeSearchPanel(view);
      view.focus();
    }
  });

  updateCount();

  return {
    dom,
    top: true,
    mount() {
      searchInput.focus();
      searchInput.select();
      updateCount();
    },
    update(update) {
      const latest = getSearchQuery(update.state);
      if (!latest.eq(stateQuery)) {
        stateQuery = latest;
        if (searchInput.value !== latest.search) searchInput.value = latest.search;
        if (replaceInput && replaceInput.value !== latest.replace) {
          replaceInput.value = latest.replace;
        }
        caseSensitive = latest.caseSensitive;
        wholeWord = latest.wholeWord;
        regexp = latest.regexp;
        caseBtn.setAttribute("aria-pressed", caseSensitive ? "true" : "false");
        wordBtn.setAttribute("aria-pressed", wholeWord ? "true" : "false");
        regexBtn.setAttribute("aria-pressed", regexp ? "true" : "false");
      }
      if (update.docChanged || update.selectionSet || !latest.eq(stateQuery)) {
        updateCount();
      }
    },
  };
}

/**
 * VS Code / LeetCode Tab behavior:
 * - Non-empty selection: indent selected lines by one `indentUnit` (`indentMore`).
 * - Collapsed caret: insert spaces to the next `tabSize` stop right at the cursor (never column 0).
 * - Shift+Tab: outdent current/selected lines to the previous `tabSize` stop (`indentLess`).
 */
const SMART_TAB_BINDING = {
  key: "Tab",
  run: (view: EditorView): boolean => {
    const { state } = view;
    if (state.readOnly) return false;
    if (state.selection.ranges.some((range) => !range.empty)) {
      return indentMore(view);
    }
    const tabSize = state.tabSize;
    view.dispatch(
      state.changeByRange((range) => {
        const line = state.doc.lineAt(range.from);
        const col = countColumn(line.text.slice(0, range.from - line.from), tabSize);
        const spaces = tabSize - (col % tabSize);
        const insert = " ".repeat(spaces);
        return {
          changes: { from: range.from, to: range.to, insert },
          range: EditorSelection.cursor(range.from + spaces),
        };
      }),
      { scrollIntoView: true, userEvent: "input.indent" }
    );
    return true;
  },
  shift: indentLess,
};

function readIsDarkScheme(): boolean {
  if (typeof document === "undefined") return false;
  return document.documentElement.getAttribute("data-color-scheme") === "dark";
}

/** Lazy-loaded CodeMirror 6 editor providing LeetCode-style indentation, pairs, search, fold, diagnostics, and autocomplete. */
export const CodingCodeEditor = forwardRef<CodingCodeEditorHandle, CodingCodeEditorProps>(
  function CodingCodeEditor(
    {
      editorId,
      ariaLabel,
      describedById,
      language,
      value,
      onChange,
      keyboardMode,
      onToggleKeyboardMode,
      diagnostics,
      disabled = false,
      workspacePresentation = false,
      settings = DEFAULT_CODING_EDITOR_SETTINGS,
      onCursorChange,
      onHistoryChange,
      onRunShortcut,
    },
    ref
  ) {
    const hostRef = useRef<HTMLDivElement>(null);
    const viewRef = useRef<EditorView | null>(null);
    const onChangeRef = useRef(onChange);
    const onToggleKeyboardModeRef = useRef(onToggleKeyboardMode);
    const onCursorChangeRef = useRef(onCursorChange);
    const onHistoryChangeRef = useRef(onHistoryChange);
    const onRunShortcutRef = useRef(onRunShortcut);
    const lastHistoryRef = useRef<{ canUndo: boolean; canRedo: boolean }>({
      canUndo: false,
      canRedo: false,
    });
    const fontSizeRef = useRef(settings.fontSize);
    const languageRef = useRef(language);
    const tabSizePrefRef = useRef(settings.tabSize);
    const autocompleteRef = useRef(settings.autocomplete);
    const lastValueRef = useRef(value);
    const compartmentsRef = useRef<{
      language: Compartment;
      indent: Compartment;
      completion: Compartment;
      tabMode: Compartment;
      theme: Compartment;
      gutter: Compartment;
      wrap: Compartment;
      editable: Compartment;
      attrs: Compartment;
    } | null>(null);

    onChangeRef.current = onChange;
    onToggleKeyboardModeRef.current = onToggleKeyboardMode;
    onCursorChangeRef.current = onCursorChange;
    onHistoryChangeRef.current = onHistoryChange;
    onRunShortcutRef.current = onRunShortcut;
    fontSizeRef.current = settings.fontSize;
    languageRef.current = language;
    tabSizePrefRef.current = settings.tabSize;
    autocompleteRef.current = settings.autocomplete;

    const applyFormat = (view: EditorView): "formatted" | "unchanged" => {
      const current = view.state.doc.toString();
      const activeTabSize = resolveEffectiveTabSize(languageRef.current, tabSizePrefRef.current);
      const formatted = autoIndentCode(current, languageRef.current, activeTabSize);
      if (formatted === current) return "unchanged";
      view.dispatch({
        changes: { from: 0, to: current.length, insert: formatted },
        userEvent: "input.format",
      });
      return "formatted";
    };

    useImperativeHandle(
      ref,
      () => ({
        undo: () => {
          const view = viewRef.current;
          if (view) {
            undo(view);
            view.focus();
          }
        },
        redo: () => {
          const view = viewRef.current;
          if (view) {
            redo(view);
            view.focus();
          }
        },
        openSearch: () => {
          const view = viewRef.current;
          if (view) openSearchPanel(view);
        },
        format: () => {
          const view = viewRef.current;
          if (!view) return "unchanged";
          const outcome = applyFormat(view);
          view.focus();
          return outcome;
        },
        focus: () => {
          viewRef.current?.focus();
        },
      }),
      []
    );

    useEffect(() => {
      const host = hostRef.current;
      if (!host) return;

      const compartments = {
        language: new Compartment(),
        indent: new Compartment(),
        completion: new Compartment(),
        tabMode: new Compartment(),
        theme: new Compartment(),
        gutter: new Compartment(),
        wrap: new Compartment(),
        editable: new Compartment(),
        attrs: new Compartment(),
      };
      compartmentsRef.current = compartments;
      const effectiveTabSize = resolveEffectiveTabSize(language, settings.tabSize);

      const keyPriority = Prec.highest(
        keymap.of([
          {
            key: "Tab",
            run: acceptCompletion,
          },
          {
            key: "Mod-Enter",
            run: () => {
              if (!onRunShortcutRef.current) return false;
              onRunShortcutRef.current();
              return true;
            },
          },
          {
            key: "Mod-'",
            run: () => {
              if (!onRunShortcutRef.current) return false;
              onRunShortcutRef.current();
              return true;
            },
          },
          {
            key: "Escape",
            run: (view) => {
              if (completionStatus(view.state) === "active") {
                return closeCompletion(view);
              }
              if (searchPanelOpen(view.state)) {
                return closeSearchPanel(view);
              }
              onToggleKeyboardModeRef.current();
              return true;
            },
          },
          {
            key: "Ctrl-Space",
            run: (view) => (autocompleteRef.current ? startCompletion(view) : false),
          },
          {
            key: "Shift-Alt-f",
            run: (view) => {
              applyFormat(view);
              return true;
            },
          },
        ])
      );

      const state = EditorState.create({
        doc: value,
        extensions: [
          compartments.gutter.of(
            settings.lineNumbers ? [lineNumbers(), highlightActiveLineGutter(), foldGutter()] : []
          ),
          compartments.wrap.of(settings.wordWrap ? EditorView.lineWrapping : []),
          highlightSpecialChars(),
          history(),
          drawSelection({ cursorBlinkRate: 0 }),
          EditorState.allowMultipleSelections.of(false),
          indentOnInput(),
          bracketMatching(),
          closeBrackets(),
          highlightActiveLine(),
          highlightSelectionMatches(),
          search({ top: true, createPanel: createSaraSearchPanel }),
          indentGuidesPlugin,
          diagnosticsField,
          compartments.language.of(getLanguageExtension(language)),
          compartments.indent.of([
            indentUnit.of(" ".repeat(effectiveTabSize)),
            EditorState.tabSize.of(effectiveTabSize),
          ]),
          compartments.completion.of(
            settings.autocomplete ? createAutocompleteExtension(language) : []
          ),
          compartments.theme.of(
            buildEditorTheme(readIsDarkScheme(), workspacePresentation, settings.fontSize)
          ),
          compartments.editable.of(EditorView.editable.of(!disabled)),
          compartments.attrs.of(
            EditorView.contentAttributes.of({
              id: editorId,
              "data-testid": "coding-editor-textarea",
              "aria-label": ariaLabel,
              "aria-describedby": describedById,
              spellcheck: "false",
              autocapitalize: "off",
              autocorrect: "off",
            })
          ),
          keyPriority,
          compartments.tabMode.of(
            keyboardMode === "indentation" ? keymap.of([SMART_TAB_BINDING]) : []
          ),
          keymap.of([
            ...closeBracketsKeymap,
            ...completionKeymap,
            ...searchKeymap,
            ...foldKeymap,
            ...defaultKeymap,
            ...historyKeymap,
          ]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              const next = update.state.doc.toString();
              lastValueRef.current = next;
              onChangeRef.current(next);
            }
            if ((update.docChanged || update.selectionSet) && onCursorChangeRef.current) {
              const head = update.state.selection.main.head;
              const line = update.state.doc.lineAt(head);
              onCursorChangeRef.current({ line: line.number, col: head - line.from + 1 });
            }
            if (onHistoryChangeRef.current) {
              const canUndo = undoDepth(update.state) > 0;
              const canRedo = redoDepth(update.state) > 0;
              if (
                canUndo !== lastHistoryRef.current.canUndo ||
                canRedo !== lastHistoryRef.current.canRedo
              ) {
                lastHistoryRef.current = { canUndo, canRedo };
                onHistoryChangeRef.current({ canUndo, canRedo });
              }
            }
          }),
        ],
      });

      const view = new EditorView({ state, parent: host });
      viewRef.current = view;
      if (onCursorChangeRef.current) {
        const head = view.state.selection.main.head;
        const line = view.state.doc.lineAt(head);
        onCursorChangeRef.current({ line: line.number, col: head - line.from + 1 });
      }
      if (onHistoryChangeRef.current) {
        const nextHistory = {
          canUndo: undoDepth(view.state) > 0,
          canRedo: redoDepth(view.state) > 0,
        };
        lastHistoryRef.current = nextHistory;
        onHistoryChangeRef.current(nextHistory);
      }

      const schemeObserver = new MutationObserver(() => {
        view.dispatch({
          effects: compartments.theme.reconfigure(
            buildEditorTheme(readIsDarkScheme(), workspacePresentation, fontSizeRef.current)
          ),
        });
      });
      schemeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-color-scheme", "data-color-theme"],
      });

      return () => {
        schemeObserver.disconnect();
        view.destroy();
        viewRef.current = null;
        compartmentsRef.current = null;
      };
      // Initial mount sets up CodeMirror; subsequent prop updates reconfigure via compartments below.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
      const view = viewRef.current;
      const c = compartmentsRef.current;
      if (!view || !c) return;
      const effectiveTabSize = resolveEffectiveTabSize(language, settings.tabSize);
      if (!settings.autocomplete && completionStatus(view.state) === "active") {
        closeCompletion(view);
      }
      view.dispatch({
        effects: [
          c.language.reconfigure(getLanguageExtension(language)),
          c.indent.reconfigure([
            indentUnit.of(" ".repeat(effectiveTabSize)),
            EditorState.tabSize.of(effectiveTabSize),
          ]),
          c.completion.reconfigure(
            settings.autocomplete ? createAutocompleteExtension(language) : []
          ),
        ],
      });
    }, [language, settings.tabSize, settings.autocomplete]);

    useEffect(() => {
      const view = viewRef.current;
      const c = compartmentsRef.current;
      if (!view || !c) return;
      view.dispatch({
        effects: [
          c.theme.reconfigure(
            buildEditorTheme(readIsDarkScheme(), workspacePresentation, settings.fontSize)
          ),
          c.gutter.reconfigure(
            settings.lineNumbers ? [lineNumbers(), highlightActiveLineGutter(), foldGutter()] : []
          ),
          c.wrap.reconfigure(settings.wordWrap ? EditorView.lineWrapping : []),
        ],
      });
    }, [settings.fontSize, settings.lineNumbers, settings.wordWrap, workspacePresentation]);

    useEffect(() => {
      const view = viewRef.current;
      const c = compartmentsRef.current;
      if (!view || !c) return;
      view.dispatch({
        effects: c.tabMode.reconfigure(
          keyboardMode === "indentation" ? keymap.of([SMART_TAB_BINDING]) : []
        ),
      });
    }, [keyboardMode]);

    useEffect(() => {
      const view = viewRef.current;
      const c = compartmentsRef.current;
      if (!view || !c) return;
      view.dispatch({
        effects: c.editable.reconfigure(EditorView.editable.of(!disabled)),
      });
    }, [disabled]);

    useEffect(() => {
      const view = viewRef.current;
      const c = compartmentsRef.current;
      if (!view || !c) return;
      view.dispatch({
        effects: c.attrs.reconfigure(
          EditorView.contentAttributes.of({
            id: editorId,
            "data-testid": "coding-editor-textarea",
            "aria-label": ariaLabel,
            "aria-describedby": describedById,
            spellcheck: "false",
            autocapitalize: "off",
            autocorrect: "off",
          })
        ),
      });
    }, [ariaLabel, describedById, editorId]);

    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: setDiagnosticsEffect.of(diagnostics ?? []),
      });
    }, [diagnostics]);

    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      if (value === lastValueRef.current && view.state.doc.toString() === value) return;
      lastValueRef.current = value;
      const current = view.state.doc.toString();
      if (current === value) return;
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      });
    }, [value]);

    return (
      <div
        ref={hostRef}
        data-coding-editor-engine="codemirror6"
        data-coding-editor-language={language}
        className={`coding-cm-shell ${workspacePresentation ? "coding-cm-shell-workspace" : ""}`}
      />
    );
  }
);

export default CodingCodeEditor;
