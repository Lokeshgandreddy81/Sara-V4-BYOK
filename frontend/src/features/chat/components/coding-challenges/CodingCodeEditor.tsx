import React, { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import {
  Compartment,
  EditorState,
  Prec,
  RangeSetBuilder,
  StateEffect,
  StateField,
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
  type ViewUpdate,
} from "@codemirror/view";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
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
  syntaxTree,
} from "@codemirror/language";
import {
  closeSearchPanel,
  highlightSelectionMatches,
  openSearchPanel,
  search,
  searchKeymap,
  searchPanelOpen,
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
  format: () => void;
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

const syntaxErrorMark = Decoration.mark({ class: "cm-coding-syntax-error" });

function collectSyntaxErrorDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const docLen = view.state.doc.length;
  if (docLen === 0) return Decoration.none;
  const cursor = syntaxTree(view.state).cursor();
  let count = 0;
  let lastTo = -1;
  do {
    if (cursor.type.isError) {
      const from = Math.max(0, Math.min(cursor.from, docLen - 1));
      const to = Math.max(
        from + 1,
        Math.min(cursor.to > cursor.from ? cursor.to : from + 1, docLen)
      );
      if (from >= lastTo) {
        builder.add(from, to, syntaxErrorMark);
        lastTo = to;
        count += 1;
        if (count >= 12) break;
      }
    }
  } while (cursor.next());
  return builder.finish();
}

/** Real-time Lezer AST syntax squiggles while typing (zero server cost, zero extra packages). */
const syntaxErrorSquigglesPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = collectSyntaxErrorDecorations(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged || syntaxTree(update.startState) !== syntaxTree(update.state)) {
        this.decorations = collectSyntaxErrorDecorations(update.view);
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

const DARK_HIGHLIGHT_STYLE = HighlightStyle.define([
  {
    tag: [t.keyword, t.controlKeyword, t.operatorKeyword, t.definitionKeyword, t.moduleKeyword],
    color: "#e87ea1",
  },
  {
    tag: [
      t.function(t.variableName),
      t.function(t.propertyName),
      t.definition(t.function(t.variableName)),
    ],
    color: "#c4a7f5",
  },
  { tag: [t.className, t.typeName, t.namespace, t.standard(t.typeName)], color: "#8ad2e0" },
  { tag: [t.number, t.integer, t.float, t.bool, t.null, t.atom], color: "#f2a272" },
  { tag: [t.string, t.special(t.string), t.regexp], color: "#98d0a0" },
  {
    tag: [t.comment, t.lineComment, t.blockComment, t.docComment],
    color: "#8b9099",
    fontStyle: "italic",
  },
  { tag: [t.propertyName, t.attributeName], color: "#e8d089" },
  { tag: [t.variableName], color: "#e6e7ec" },
  { tag: [t.definition(t.variableName), t.local(t.variableName)], color: "#cab8f4" },
  { tag: [t.tagName], color: "#f08080" },
  { tag: [t.operator, t.punctuation, t.bracket, t.separator], color: "#d8dae0" },
  { tag: [t.meta, t.annotation], color: "#e8d089" },
]);

const LIGHT_HIGHLIGHT_STYLE = HighlightStyle.define([
  {
    tag: [t.keyword, t.controlKeyword, t.operatorKeyword, t.definitionKeyword, t.moduleKeyword],
    color: "#a126c4",
  },
  {
    tag: [
      t.function(t.variableName),
      t.function(t.propertyName),
      t.definition(t.function(t.variableName)),
    ],
    color: "#2864d7",
  },
  { tag: [t.className, t.typeName, t.namespace, t.standard(t.typeName)], color: "#087c87" },
  { tag: [t.number, t.integer, t.float, t.bool, t.null, t.atom], color: "#07858b" },
  { tag: [t.string, t.special(t.string), t.regexp], color: "#25813f" },
  {
    tag: [t.comment, t.lineComment, t.blockComment, t.docComment],
    color: "#6b7280",
    fontStyle: "italic",
  },
  { tag: [t.propertyName, t.attributeName], color: "#46546a" },
  { tag: [t.variableName], color: "#1f2328" },
  { tag: [t.definition(t.variableName), t.local(t.variableName)], color: "#2b394e" },
  { tag: [t.tagName], color: "#c13e66" },
  { tag: [t.operator, t.punctuation, t.bracket, t.separator], color: "#5f6877" },
  { tag: [t.meta, t.annotation], color: "#78618c" },
]);

function buildEditorTheme(
  isDark: boolean,
  workspacePresentation: boolean,
  fontSize: number
): Extension {
  const baseBg = isDark ? "var(--surface-raised, #1f1f1f)" : "#f7f7f8";
  const fg = isDark ? "#e6e7ec" : "#1f2328";
  const gutterFg = isDark ? "rgba(235, 237, 240, 0.52)" : "rgba(31, 35, 40, 0.54)";
  const activeGutterFg = isDark ? "rgba(235, 237, 240, 0.94)" : "rgba(31, 35, 40, 0.9)";
  const activeLineBg = isDark ? "rgba(255, 255, 255, 0.045)" : "rgba(59, 92, 246, 0.05)";
  const selectionBg = isDark ? "rgba(168, 199, 250, 0.24)" : "rgba(59, 92, 246, 0.16)";
  const bracketBg = isDark ? "rgba(196, 167, 245, 0.22)" : "rgba(59, 92, 246, 0.14)";
  const bracketOutline = isDark ? "rgba(196, 167, 245, 0.48)" : "rgba(59, 92, 246, 0.36)";
  const tooltipBg = isDark ? "#252528" : "#ffffff";
  const tooltipBorder = isDark ? "rgba(255, 255, 255, 0.14)" : "rgba(0, 0, 0, 0.12)";
  const tooltipSelectedBg = isDark ? "rgba(255, 255, 255, 0.1)" : "rgba(0, 0, 0, 0.06)";
  const tooltipMuted = isDark ? "rgba(235, 237, 240, 0.88)" : "rgba(31, 35, 40, 0.78)";

  return [
    EditorView.theme(
      {
        "&": {
          color: fg,
          backgroundColor: baseBg,
          fontSize: `${fontSize}px`,
          fontFamily:
            'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
          height: "100%",
          minHeight: workspacePresentation ? "220px" : "200px",
          maxHeight: workspacePresentation ? "none" : "420px",
          borderRadius: workspacePresentation ? "0" : "12px",
        },
        ".cm-scroller": {
          overflow: "auto",
          fontFamily: "inherit",
          lineHeight: "1.65",
        },
        ".cm-content": {
          padding: "12px 0",
          minHeight: workspacePresentation ? "100%" : "180px",
          caretColor: fg,
        },
        ".cm-line": {
          padding: "0 14px 0 8px",
        },
        ".cm-gutters": {
          backgroundColor: "transparent",
          borderRight: "none",
          color: gutterFg,
          paddingLeft: "6px",
          minWidth: "2.4rem",
          fontVariantNumeric: "tabular-nums",
          userSelect: "none",
        },
        ".cm-lineNumbers .cm-gutterElement": {
          padding: "0 8px 0 4px",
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
        "&.cm-focused .cm-cursor": {
          borderLeftColor: fg,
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
          color: isDark ? "#ffffff" : "#111827",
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
          padding: "0 4px 0 2px",
          color: isDark ? "rgba(235, 237, 240, 0.72)" : "rgba(31, 35, 40, 0.68)",
          cursor: "pointer",
        },
        ".cm-foldGutter .cm-gutterElement span": {
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: "12px",
          lineHeight: "1",
          transform: "translateY(-2px)",
        },
        ".cm-foldGutter .cm-gutterElement:hover": {
          color: activeGutterFg,
        },
        ".cm-selectionMatch": {
          backgroundColor: isDark ? "rgba(168, 199, 250, 0.16)" : "rgba(59, 92, 246, 0.12)",
          borderRadius: "2px",
        },
        ".cm-coding-syntax-error": {
          textDecoration: isDark ? "underline wavy #f87171 1.5px" : "underline wavy #dc2626 1.5px",
          textUnderlineOffset: "3px",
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
          backgroundColor: isDark ? "#232326" : "#f1f2f4",
          color: fg,
          borderBottom: `1px solid ${tooltipBorder}`,
        },
        ".cm-panels.cm-panels-top": {
          borderBottom: `1px solid ${tooltipBorder}`,
        },
        ".cm-search": {
          fontFamily: 'ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
          fontSize: "12px",
          padding: "6px 10px",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: "6px",
        },
        ".cm-search input, .cm-search button": {
          borderRadius: "6px",
          border: `1px solid ${tooltipBorder}`,
          backgroundColor: isDark ? "#1a1a1d" : "#ffffff",
          color: fg,
          fontSize: "12px",
          padding: "2px 8px",
        },
        ".cm-search button": {
          cursor: "pointer",
          backgroundImage: "none",
        },
        ".cm-search button[name=close]": {
          border: "none",
          backgroundColor: "transparent",
          marginLeft: "auto",
          color: tooltipMuted,
        },
      },
      { dark: isDark }
    ),
    syntaxHighlighting(isDark ? DARK_HIGHLIGHT_STYLE : LIGHT_HIGHLIGHT_STYLE),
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

    const applyFormat = (view: EditorView) => {
      const current = view.state.doc.toString();
      const formatted = autoIndentCode(current, languageRef.current);
      if (formatted === current) return;
      view.dispatch({
        changes: { from: 0, to: current.length, insert: formatted },
      });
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
          if (view) {
            applyFormat(view);
            view.focus();
          }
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
            run: startCompletion,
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
          drawSelection(),
          EditorState.allowMultipleSelections.of(false),
          indentOnInput(),
          bracketMatching(),
          closeBrackets(),
          highlightActiveLine(),
          highlightSelectionMatches(),
          search({ top: true }),
          syntaxErrorSquigglesPlugin,
          diagnosticsField,
          compartments.language.of(getLanguageExtension(language)),
          compartments.indent.of([
            indentUnit.of(" ".repeat(effectiveTabSize)),
            EditorState.tabSize.of(effectiveTabSize),
          ]),
          compartments.completion.of(createAutocompleteExtension(language)),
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
          compartments.tabMode.of(keyboardMode === "indentation" ? keymap.of([indentWithTab]) : []),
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
      view.dispatch({
        effects: [
          c.language.reconfigure(getLanguageExtension(language)),
          c.indent.reconfigure([
            indentUnit.of(" ".repeat(effectiveTabSize)),
            EditorState.tabSize.of(effectiveTabSize),
          ]),
          c.completion.reconfigure(createAutocompleteExtension(language)),
        ],
      });
    }, [language, settings.tabSize]);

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
          keyboardMode === "indentation" ? keymap.of([indentWithTab]) : []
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
