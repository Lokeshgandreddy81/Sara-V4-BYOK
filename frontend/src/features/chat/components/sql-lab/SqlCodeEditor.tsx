import React, { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  closeCompletion,
  completionKeymap,
  completionStatus,
  startCompletion,
} from "@codemirror/autocomplete";
import {
  defaultKeymap,
  history,
  historyKeymap,
  redo,
  redoDepth,
  undo,
  undoDepth,
} from "@codemirror/commands";
import { sql, SQLite, type SQLConfig } from "@codemirror/lang-sql";
import {
  HighlightStyle,
  bracketMatching,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
} from "@codemirror/language";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import {
  EditorView,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import type { SanitizedSqlChallenge } from "@charan-interiors/contracts";

type SqlTables = SanitizedSqlChallenge["tables"];

export interface SqlCodeEditorHandle {
  focus: () => void;
  undo: () => void;
  redo: () => void;
  format: () => void;
}

export interface SqlCodeEditorProps {
  value: string;
  onChange: (next: string) => void;
  tables: SqlTables;
  autocomplete?: boolean;
  disabled?: boolean;
  editorId?: string;
  ariaLabel?: string;
  workspacePresentation?: boolean;
  onRunShortcut?: () => void;
  onHistoryChange?: (state: { canUndo: boolean; canRedo: boolean }) => void;
  onCursorChange?: (pos: { line: number; col: number }) => void;
}

const DARK_SQL_HIGHLIGHT = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.bool, t.null, t.atom], color: "#569cd6" },
  { tag: [t.function(t.variableName), t.standard(t.variableName)], color: "#dcdcaa" },
  { tag: [t.typeName, t.className], color: "#4ec9b0" },
  { tag: [t.number, t.integer, t.float], color: "#b5cea8" },
  { tag: [t.string, t.special(t.string)], color: "#ce9178" },
  { tag: [t.comment, t.lineComment, t.blockComment], color: "#6a9955", fontStyle: "italic" },
  { tag: [t.operator, t.punctuation, t.bracket, t.separator], color: "#d4d4d4" },
  { tag: [t.variableName, t.propertyName, t.name], color: "#9cdcfe" },
]);

const LIGHT_SQL_HIGHLIGHT = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.bool, t.null, t.atom], color: "#0000ff" },
  { tag: [t.function(t.variableName), t.standard(t.variableName)], color: "#795e26" },
  { tag: [t.typeName, t.className], color: "#267f99" },
  { tag: [t.number, t.integer, t.float], color: "#098658" },
  { tag: [t.string, t.special(t.string)], color: "#a31515" },
  { tag: [t.comment, t.lineComment, t.blockComment], color: "#008000", fontStyle: "italic" },
  { tag: [t.operator, t.punctuation, t.bracket, t.separator], color: "#1f2328" },
  { tag: [t.variableName, t.propertyName, t.name], color: "#001080" },
]);

function readIsDarkScheme(): boolean {
  if (typeof document === "undefined") return false;
  return document.documentElement.getAttribute("data-color-scheme") === "dark";
}

function buildSqlSchemaConfig(tables: SqlTables): SQLConfig {
  const schema: Record<string, string[]> = {};
  for (const table of tables) {
    schema[table.name] = table.columns.map((c) => c.name);
  }
  return {
    dialect: SQLite,
    schema,
    upperCaseKeywords: true,
    defaultTable: tables.length === 1 ? tables[0]?.name : undefined,
  };
}

/** Lightweight SQL formatter putting major clauses on clean lines without external parsers. */
export function formatBasicSql(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return input;
  const clauses = [
    "LEFT OUTER JOIN",
    "RIGHT OUTER JOIN",
    "LEFT JOIN",
    "RIGHT JOIN",
    "INNER JOIN",
    "CROSS JOIN",
    "ORDER BY",
    "GROUP BY",
    "UNION ALL",
    "SELECT",
    "FROM",
    "WHERE",
    "HAVING",
    "LIMIT",
    "OFFSET",
    "UNION",
    "JOIN",
    "WITH",
  ];
  let out = trimmed.replace(/\s+/g, " ");
  for (const clause of clauses) {
    const re = new RegExp(`\\s+(${clause.replace(/ /g, "\\s+")})\\b`, "gi");
    out = out.replace(re, `\n${clause}`);
  }
  return out.replace(/\n{2,}/g, "\n").trim();
}

function buildSqlTheme(isDark: boolean, workspacePresentation: boolean): Extension {
  const baseBg = workspacePresentation
    ? "var(--surface-base, #141414)"
    : "var(--theme-code-bg, var(--surface-raised, #f7f7f8))";
  const fg = `var(--text-strong, ${isDark ? "#d4d4d4" : "#1f2328"})`;
  const gutterFg = `var(--text-muted, ${isDark ? "rgba(235, 237, 240, 0.50)" : "rgba(31, 35, 40, 0.46)"})`;
  const activeLineBg = "color-mix(in srgb, var(--text-strong) 4.2%, transparent)";
  const selectionBg = isDark
    ? "color-mix(in srgb, var(--accent-brand, #3794ff) 32%, transparent)"
    : "color-mix(in srgb, var(--accent-brand, #3b5cf6) 18%, transparent)";
  const tooltipBg = `var(--surface-raised, ${isDark ? "#252528" : "#ffffff"})`;
  const tooltipBorder = `var(--border-weak, ${isDark ? "rgba(255, 255, 255, 0.14)" : "rgba(0, 0, 0, 0.12)"})`;
  const tooltipSelectedBg = isDark
    ? "color-mix(in srgb, var(--accent-brand, #3794ff) 24%, var(--surface-inset, #2b2b2b))"
    : "color-mix(in srgb, var(--text-strong) 7%, transparent)";

  return [
    EditorView.theme(
      {
        "&": {
          color: fg,
          backgroundColor: baseBg,
          fontSize: "13px",
          fontFamily:
            '"JetBrains Mono", "Geist Mono", Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
          fontFeatureSettings: '"liga" 0',
          height: "100%",
          minHeight: workspacePresentation ? "180px" : "150px",
          maxHeight: workspacePresentation ? "none" : "340px",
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
          minHeight: workspacePresentation ? "100%" : "130px",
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
          minWidth: "2.8rem",
          fontVariantNumeric: "tabular-nums",
          userSelect: "none",
        },
        ".cm-lineNumbers .cm-gutterElement": {
          padding: "0 8px 0 10px",
          textAlign: "right",
          minWidth: "1.9rem",
        },
        ".cm-activeLine": {
          backgroundColor: activeLineBg,
        },
        ".cm-activeLineGutter": {
          backgroundColor: "transparent",
          color: fg,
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
            '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
          fontSize: "12px",
          padding: "6px",
          maxHeight: "220px",
          minWidth: "200px",
        },
        ".cm-tooltip-autocomplete ul li": {
          borderRadius: "6px",
          padding: "4px 8px",
          color: fg,
        },
        ".cm-tooltip-autocomplete ul li[aria-selected]": {
          backgroundColor: tooltipSelectedBg,
          color: fg,
        },
      },
      { dark: isDark }
    ),
    syntaxHighlighting(isDark ? DARK_SQL_HIGHLIGHT : LIGHT_SQL_HIGHLIGHT),
  ];
}

export const SqlCodeEditor = forwardRef<SqlCodeEditorHandle, SqlCodeEditorProps>(
  (
    {
      value,
      onChange,
      tables,
      autocomplete = true,
      disabled = false,
      editorId,
      ariaLabel = "SQL query editor",
      workspacePresentation = false,
      onRunShortcut,
      onHistoryChange,
      onCursorChange,
    },
    ref
  ) => {
    const hostRef = useRef<HTMLDivElement | null>(null);
    const viewRef = useRef<EditorView | null>(null);
    const lastValueRef = useRef(value);
    const onChangeRef = useRef(onChange);
    const onRunShortcutRef = useRef(onRunShortcut);
    const onHistoryChangeRef = useRef(onHistoryChange);
    const onCursorChangeRef = useRef(onCursorChange);
    const autocompleteRef = useRef(autocomplete);
    const compartmentsRef = useRef<{
      lang: Compartment;
      completion: Compartment;
      theme: Compartment;
      editable: Compartment;
    } | null>(null);

    onChangeRef.current = onChange;
    onRunShortcutRef.current = onRunShortcut;
    onHistoryChangeRef.current = onHistoryChange;
    onCursorChangeRef.current = onCursorChange;
    autocompleteRef.current = autocomplete;

    useImperativeHandle(ref, () => ({
      focus: () => viewRef.current?.focus(),
      undo: () => {
        if (viewRef.current) undo(viewRef.current);
      },
      redo: () => {
        if (viewRef.current) redo(viewRef.current);
      },
      format: () => {
        const view = viewRef.current;
        if (!view) return;
        const current = view.state.doc.toString();
        const formatted = formatBasicSql(current);
        if (formatted !== current) {
          view.dispatch({
            changes: { from: 0, to: current.length, insert: formatted },
          });
        }
      },
    }));

    useEffect(() => {
      const host = hostRef.current;
      if (!host) return;
      const compartments = {
        lang: new Compartment(),
        completion: new Compartment(),
        theme: new Compartment(),
        editable: new Compartment(),
      };
      compartmentsRef.current = compartments;

      const langExt = sql(buildSqlSchemaConfig(tables));

      const state = EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          history(),
          drawSelection({ cursorBlinkRate: 0 }),
          indentUnit.of("  "),
          EditorState.tabSize.of(2),
          indentOnInput(),
          bracketMatching(),
          closeBrackets(),
          highlightActiveLine(),
          highlightSelectionMatches(),
          compartments.lang.of(langExt),
          compartments.completion.of(autocomplete ? autocompletion() : []),
          compartments.theme.of(buildSqlTheme(readIsDarkScheme(), workspacePresentation)),
          compartments.editable.of(EditorView.editable.of(!disabled)),
          EditorView.contentAttributes.of({
            ...(editorId ? { id: editorId } : {}),
            "data-testid": "sql-editor-textarea",
            "aria-label": ariaLabel,
            spellcheck: "false",
            autocapitalize: "off",
            autocorrect: "off",
          }),
          keymap.of([
            {
              key: "Mod-Enter",
              run: () => {
                onRunShortcutRef.current?.();
                return true;
              },
            },
            {
              key: "Ctrl-Space",
              run: (view) => (autocompleteRef.current ? startCompletion(view) : false),
            },
            ...closeBracketsKeymap,
            ...completionKeymap,
            ...searchKeymap,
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
              onHistoryChangeRef.current({
                canUndo: undoDepth(update.state) > 0,
                canRedo: redoDepth(update.state) > 0,
              });
            }
          }),
        ],
      });

      const view = new EditorView({ state, parent: host });
      viewRef.current = view;

      const observer = new MutationObserver(() => {
        view.dispatch({
          effects: compartments.theme.reconfigure(
            buildSqlTheme(readIsDarkScheme(), workspacePresentation)
          ),
        });
      });
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-color-scheme", "data-color-theme"],
      });

      return () => {
        observer.disconnect();
        view.destroy();
        viewRef.current = null;
        compartmentsRef.current = null;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
      const view = viewRef.current;
      const c = compartmentsRef.current;
      if (!view || !c) return;
      if (!autocomplete && completionStatus(view.state) === "active") {
        closeCompletion(view);
      }
      view.dispatch({
        effects: [
          c.lang.reconfigure(sql(buildSqlSchemaConfig(tables))),
          c.completion.reconfigure(autocomplete ? autocompletion() : []),
        ],
      });
    }, [autocomplete, tables]);

    useEffect(() => {
      const view = viewRef.current;
      const c = compartmentsRef.current;
      if (!view || !c) return;
      view.dispatch({ effects: c.editable.reconfigure(EditorView.editable.of(!disabled)) });
    }, [disabled]);

    useEffect(() => {
      const view = viewRef.current;
      if (!view || value === lastValueRef.current) return;
      lastValueRef.current = value;
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: value },
      });
    }, [value]);

    return (
      <div
        data-sql-editor-engine="codemirror6"
        className={`coding-cm-shell ${workspacePresentation ? "coding-cm-shell-workspace" : ""}`}
      >
        <div ref={hostRef} className="min-h-0 flex-1" />
      </div>
    );
  }
);

SqlCodeEditor.displayName = "SqlCodeEditor";

export default SqlCodeEditor;
