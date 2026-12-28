import React, { Suspense, useRef, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  Braces,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Database,
  Eye,
  FileText,
  Lightbulb,
  Loader2,
  Maximize2,
  Minimize2,
  Play,
  Redo2,
  RotateCcw,
  Table2,
  Undo2,
  XCircle,
} from "lucide-react";
import type {
  SanitizedSqlChallenge,
  SqlCellValue,
  SqlGradeResult,
} from "@charan-interiors/contracts";
import { ExerciseText } from "../TextWithCodeBlocks";
import type { SqlCodeEditorHandle } from "./SqlCodeEditor";

const LazySqlCodeEditor = React.lazy(() => import("./SqlCodeEditor"));

const SQL_DISPLAY_CLAUSES = [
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
] as const;

const SQL_KEYWORD_SET = new Set([
  "SELECT",
  "FROM",
  "WHERE",
  "ORDER",
  "BY",
  "GROUP",
  "HAVING",
  "JOIN",
  "INNER",
  "LEFT",
  "RIGHT",
  "OUTER",
  "CROSS",
  "ON",
  "AS",
  "AND",
  "OR",
  "NOT",
  "IN",
  "IS",
  "NULL",
  "DESC",
  "ASC",
  "LIMIT",
  "OFFSET",
  "DISTINCT",
  "WITH",
  "UNION",
  "ALL",
  "CASE",
  "WHEN",
  "THEN",
  "ELSE",
  "END",
  "LIKE",
  "BETWEEN",
  "EXISTS",
  "COUNT",
  "SUM",
  "AVG",
  "MIN",
  "MAX",
  "COALESCE",
]);

function formatDisplaySql(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return "";
  if (trimmed.includes("\n")) return trimmed;
  let out = trimmed.replace(/\s+/g, " ");
  for (const clause of SQL_DISPLAY_CLAUSES) {
    const re = new RegExp(`\\s+(${clause.replace(/ /g, "\\s+")})\\b`, "gi");
    out = out.replace(re, `\n${clause}`);
  }
  return out.replace(/\n{2,}/g, "\n").trim();
}

const SQL_TOKEN_RE = /(--[^\n]*|'(?:''|[^'])*'|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;

function renderHighlightedSql(sql: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  SQL_TOKEN_RE.lastIndex = 0;
  while ((match = SQL_TOKEN_RE.exec(sql)) !== null) {
    if (match.index > lastIndex) {
      parts.push(sql.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("--")) {
      parts.push(
        <span key={match.index} className="text-[var(--text-muted,#737373)] italic">
          {token}
        </span>
      );
    } else if (token.startsWith("'")) {
      parts.push(
        <span key={match.index} className="sql-ref-str">
          {token}
        </span>
      );
    } else if (/^\d/.test(token)) {
      parts.push(
        <span key={match.index} className="sql-ref-num">
          {token}
        </span>
      );
    } else if (SQL_KEYWORD_SET.has(token.toUpperCase())) {
      parts.push(
        <span key={match.index} className="sql-ref-kw">
          {token.toUpperCase()}
        </span>
      );
    } else {
      parts.push(token);
    }
    lastIndex = match.index + token.length;
  }
  if (lastIndex < sql.length) {
    parts.push(sql.slice(lastIndex));
  }
  return parts;
}

export function canSubmitSqlQuery(sql: string, isSubmitting = false): boolean {
  return !isSubmitting && sql.trim().length > 0;
}

export function canRevealSqlSolution(
  challenge: Pick<SanitizedSqlChallenge, "solutionRevealed">,
  grade?: Pick<SqlGradeResult, "passed" | "solutionRevealed"> | null
): boolean {
  return Boolean(challenge.solutionRevealed || grade?.passed || grade?.solutionRevealed);
}

export function formatSqlCell(value: SqlCellValue): string {
  if (value === null) return "NULL";
  if (typeof value === "boolean") return value ? "true" : "false";
  return String(value);
}

export interface SqlLabCardViewModel {
  title: string;
  prompt: string;
  tableCountLabel: string;
  orderLabel: string;
  solutionUnlocked: boolean;
  displayedReferenceSql: string | undefined;
  statusTone: "idle" | "pass" | "fail" | "error";
  statusLabel: string | null;
  resultSummary: string | null;
}

export function buildSqlLabCardViewModel(
  challenge: SanitizedSqlChallenge,
  grade?: SqlGradeResult | null
): SqlLabCardViewModel {
  const solutionUnlocked = canRevealSqlSolution(challenge, grade);
  const displayedReferenceSql = solutionUnlocked
    ? (grade?.referenceSql ?? challenge.referenceSql)
    : undefined;

  const tableCount = challenge.tables.length;
  const tableCountLabel = `${tableCount} ${tableCount === 1 ? "table" : "tables"}`;
  const orderLabel = challenge.orderSensitive ? "Order-sensitive" : "Order-insensitive";

  let statusTone: SqlLabCardViewModel["statusTone"] = "idle";
  let statusLabel: string | null = null;
  if (grade) {
    if (grade.passed) {
      statusTone = "pass";
      statusLabel = "Accepted";
    } else if (grade.error) {
      statusTone = "error";
      statusLabel = "Query Error";
    } else {
      statusTone = "fail";
      statusLabel = "Wrong Answer";
    }
  }

  let resultSummary: string | null = null;
  if (grade?.actualResult) {
    const { rowCount, truncated, durationMs } = grade.actualResult;
    const rowWord = rowCount === 1 ? "row" : "rows";
    resultSummary = `${rowCount} ${rowWord}${truncated ? " (capped)" : ""} · ${durationMs}ms`;
  }

  return {
    title: challenge.title,
    prompt: challenge.prompt,
    tableCountLabel,
    orderLabel,
    solutionUnlocked,
    displayedReferenceSql,
    statusTone,
    statusLabel,
    resultSummary,
  };
}

export interface SqlWorkspaceSections {
  problemHeader: React.ReactNode;
  codeHeader: React.ReactNode;
  problemContent: React.ReactNode;
  codeContent: React.ReactNode;
}

export interface SqlLabCardProps {
  challenge: SanitizedSqlChallenge;
  grade?: SqlGradeResult | null | undefined;
  isSubmitting?: boolean | undefined;
  onSubmitQuery?: ((sql: string) => void) | undefined;
  onRequestRevealSql?: (() => void) | undefined;
  workspacePresentation?: boolean | undefined;
  isCodeMaximized?: boolean | undefined;
  onToggleCodeMaximized?: (() => void) | undefined;
  renderSections?: ((sections: SqlWorkspaceSections) => React.ReactNode) | undefined;
}

function SqlSchemaTableCards({
  tables,
  singleColumn = false,
}: {
  tables: SanitizedSqlChallenge["tables"];
  singleColumn?: boolean;
}): React.ReactNode {
  return (
    <div className={singleColumn ? "grid gap-2.5 grid-cols-1" : "grid gap-2.5 sm:grid-cols-2"}>
      {tables.map((table) => (
        <div
          key={table.name}
          data-testid={`sql-schema-table-${table.name}`}
          className="coding-workspace-example-card rounded-lg px-3 py-2.5"
        >
          <div className="flex items-center justify-between gap-3 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] pb-1.5">
            <span className="inline-flex min-w-0 items-center gap-1.5 font-mono text-[12px] font-semibold text-[var(--text-strong,#161616)]">
              <Table2
                size={12}
                className="shrink-0 text-[var(--text-muted,#737373)]"
                aria-hidden="true"
              />
              <span className="truncate">{table.name}</span>
            </span>
            {table.sampleRowCount !== undefined && (
              <span className="shrink-0 whitespace-nowrap text-[10.5px] tabular-nums text-[var(--text-muted,#737373)]">
                {table.sampleRowCount} rows
              </span>
            )}
          </div>
          <ul className="mt-1.5 space-y-1 font-mono text-[11.5px] text-[var(--text-weak,#52525b)]">
            {table.columns.map((col) => (
              <li key={col.name} className="flex items-center justify-between gap-2">
                <span className="truncate text-[var(--text-strong,#161616)]">
                  {col.name}
                  {col.primaryKey && (
                    <span className="coding-lc-meta-pill ml-1.5 rounded px-1 py-0.5 text-[9.5px] font-semibold">
                      PK
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-[10.5px] text-[var(--text-muted,#737373)]">
                  {col.type}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function SqlResultTable({ result }: { result: NonNullable<SqlGradeResult["actualResult"]> }) {
  return (
    <div
      data-testid="sql-result-table-wrapper"
      className="coding-slim-scroll max-h-56 overflow-auto rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base,#ffffff)]"
    >
      <table className="w-full border-collapse text-left font-mono text-[11.5px] tabular-nums">
        <thead className="sticky top-0 bg-[var(--surface-inset,#f5f5f5)] text-[11px] text-[var(--text-weak,#525252)]">
          <tr>
            <th className="w-8 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] px-2 py-1.5 text-right font-normal text-[var(--text-muted,#737373)]">
              #
            </th>
            {result.columns.map((col, idx) => (
              <th
                key={`${col}-${idx}`}
                className="border-b border-[var(--border-weak,rgba(0,0,0,0.08))] px-2.5 py-1.5 font-semibold text-[var(--text-strong,#161616)]"
              >
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {result.rows.length === 0 ? (
            <tr>
              <td
                colSpan={result.columns.length + 1}
                className="px-2.5 py-3 text-center text-[var(--text-muted,#737373)]"
              >
                (0 rows returned)
              </td>
            </tr>
          ) : (
            result.rows.map((row, rowIdx) => (
              <tr
                key={rowIdx}
                className="border-b border-[var(--border-weak,rgba(0,0,0,0.06))] last:border-b-0"
              >
                <td className="px-2 py-1.5 text-right text-[10.5px] text-[var(--text-muted,#737373)]">
                  {rowIdx + 1}
                </td>
                {row.map((cell, cellIdx) => (
                  <td
                    key={cellIdx}
                    className={`px-2.5 py-1.5 ${
                      cell === null
                        ? "italic text-[var(--text-muted,#737373)]"
                        : "text-[var(--text-strong,#161616)]"
                    }`}
                  >
                    {formatSqlCell(cell)}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

const AUTO_STORAGE_KEY = "sara_sql_editor_auto_v1";

function loadSqlAutocomplete(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(AUTO_STORAGE_KEY) !== "false";
  } catch {
    return true;
  }
}

export const SqlLabCard: React.FC<SqlLabCardProps> = ({
  challenge,
  grade = null,
  isSubmitting = false,
  onSubmitQuery,
  onRequestRevealSql,
  workspacePresentation = false,
  isCodeMaximized = false,
  onToggleCodeMaximized,
  renderSections,
}) => {
  const [sql, setSql] = useState<string>(challenge.starterSql ?? "");
  const [schemaOpen, setSchemaOpen] = useState<boolean>(true);
  const [revealedHintCount, setRevealedHintCount] = useState<number>(0);
  const [confirmingReveal, setConfirmingReveal] = useState<boolean>(false);
  const [solutionOpen, setSolutionOpen] = useState<boolean>(true);
  const [problemTab, setProblemTab] = useState<"description" | "solution">("description");
  const [trayTab, setTrayTab] = useState<"schema" | "result">("schema");
  const [trayOpen, setTrayOpen] = useState<boolean>(true);
  const [autocomplete, setAutocomplete] = useState<boolean>(loadSqlAutocomplete);
  const [historyState, setHistoryState] = useState({ canUndo: false, canRedo: false });
  const [cursorPos, setCursorPos] = useState({ line: 1, col: 1 });
  const [copiedSolution, setCopiedSolution] = useState(false);
  const editorRef = useRef<SqlCodeEditorHandle | null>(null);

  const vm = buildSqlLabCardViewModel(challenge, grade);
  const ready = canSubmitSqlQuery(sql, isSubmitting);
  const hints = challenge.hints ?? [];

  const handleSubmit = () => {
    if (!ready) return;
    if (workspacePresentation) {
      setTrayTab("result");
      setTrayOpen(true);
    }
    onSubmitQuery?.(sql.trim());
  };

  const toggleAutocomplete = () => {
    setAutocomplete((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(AUTO_STORAGE_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const handleCopySolution = () => {
    if (!vm.displayedReferenceSql) return;
    void navigator.clipboard?.writeText(vm.displayedReferenceSql).catch(() => {});
    setCopiedSolution(true);
    window.setTimeout(() => setCopiedSolution(false), 1800);
  };

  const renderStatusPill = () =>
    grade && vm.statusLabel ? (
      <span
        data-testid="sql-result-badge"
        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
          vm.statusTone === "pass"
            ? "bg-[var(--sara-emerald-bg,rgba(16,185,129,0.14))] text-[var(--sara-emerald-text,#047857)]"
            : vm.statusTone === "fail"
              ? "bg-[var(--sara-rose-bg,rgba(244,63,94,0.12))] text-[var(--sara-rose-text,#be123c)]"
              : "bg-[var(--sara-amber-bg,rgba(245,158,11,0.14))] text-[var(--sara-amber-text,#b45309)]"
        }`}
      >
        {vm.statusTone === "pass" ? (
          <CheckCircle2 size={12} aria-hidden="true" />
        ) : vm.statusTone === "fail" ? (
          <XCircle size={12} aria-hidden="true" />
        ) : (
          <AlertTriangle size={12} aria-hidden="true" />
        )}
        <span>{vm.statusLabel}</span>
      </span>
    ) : null;

  const renderSolutionBody = () => {
    const formattedReferenceSql = vm.displayedReferenceSql
      ? formatDisplaySql(vm.displayedReferenceSql)
      : "";
    return vm.solutionUnlocked && formattedReferenceSql ? (
      <div className="coding-workspace-example-card overflow-hidden rounded-xl">
        <div className="flex items-center justify-between border-b border-[var(--border-weak,rgba(0,0,0,0.08))] px-4 py-2">
          <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-weak,#52525b)]">
            <Database size={12} className="opacity-70" aria-hidden="true" />
            <span>SQLite Reference Query</span>
          </span>
          <button
            type="button"
            onClick={handleCopySolution}
            className="coding-challenge-compact-btn inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-2 text-[11px] font-medium text-[var(--text-muted,#737373)] hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)]"
          >
            {copiedSolution ? <Check size={11} /> : <Copy size={11} />}
            <span>{copiedSolution ? "Copied" : "Copy"}</span>
          </button>
        </div>
        <div className="coding-slim-scroll overflow-x-auto px-4 py-3.5">
          <pre
            data-keep-theme="true"
            data-testid="sql-solution-body"
            className="m-0 whitespace-pre-wrap break-words font-mono text-[12.5px] leading-[1.65] text-[var(--text-strong,#161616)]"
          >
            <code>{renderHighlightedSql(formattedReferenceSql)}</code>
          </pre>
        </div>
      </div>
    ) : (
      <div className="coding-workspace-example-card flex flex-col items-start gap-3 rounded-xl p-4">
        <p className="m-0 text-[12.5px] leading-relaxed text-[var(--text-weak,#52525b)]">
          Reference SQL stays hidden until your query passes or you explicitly reveal it.
        </p>
        {onRequestRevealSql &&
          (confirmingReveal ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="sql-reveal-confirm"
                onClick={() => {
                  setConfirmingReveal(false);
                  onRequestRevealSql();
                }}
                className="coding-lc-submit-btn cursor-pointer rounded-md border-0 px-3 py-1 text-[11.5px] font-medium"
              >
                Confirm reveal
              </button>
              <button
                type="button"
                data-testid="sql-reveal-cancel"
                onClick={() => setConfirmingReveal(false)}
                className="coding-lc-run-btn cursor-pointer rounded-md border-0 px-2.5 py-1 text-[11.5px]"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              data-testid="sql-reveal-request"
              onClick={() => setConfirmingReveal(true)}
              className="coding-lc-run-btn inline-flex cursor-pointer items-center gap-1.5 rounded-md border-0 px-3 py-1.5 text-[12px] font-medium"
            >
              <Eye size={13} aria-hidden="true" />
              <span>Reveal SQL</span>
            </button>
          ))}
      </div>
    );
  };

  if (workspacePresentation) {
    const problemHeader = (
      <div className="flex min-w-0 items-center gap-1">
        <button
          type="button"
          onClick={() => setProblemTab("description")}
          className={`coding-challenge-compact-btn coding-lc-tab inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap px-2 text-[12.5px] transition-colors ${
            problemTab === "description" ? "coding-lc-tab-active" : "font-normal"
          }`}
        >
          <FileText
            size={13}
            className={problemTab === "description" ? "text-[#3b82f6]" : "opacity-75"}
            aria-hidden="true"
          />
          <span>Description</span>
        </button>
        <span className="coding-lc-tab-sep" aria-hidden="true" />
        <button
          type="button"
          onClick={() => setProblemTab("solution")}
          className={`coding-challenge-compact-btn coding-lc-tab inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap px-2 text-[12.5px] transition-colors ${
            problemTab === "solution" ? "coding-lc-tab-active" : "font-normal"
          }`}
        >
          <BookOpen
            size={13}
            className={problemTab === "solution" ? "text-[#3b82f6]" : "opacity-75"}
            aria-hidden="true"
          />
          <span>Solution</span>
        </button>
      </div>
    );

    const codeHeader = (
      <div className="flex items-center gap-1">
        {onToggleCodeMaximized && (
          <button
            type="button"
            aria-label={isCodeMaximized ? "Restore editor width" : "Maximize editor"}
            title={isCodeMaximized ? "Restore editor width" : "Maximize editor"}
            onClick={onToggleCodeMaximized}
            className="coding-challenge-compact-btn inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent text-[var(--text-muted,#737373)] hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)]"
          >
            {isCodeMaximized ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
        )}
      </div>
    );

    const problemContent =
      problemTab === "solution" ? (
        <div className="space-y-4 px-5 py-4" data-testid="sql-solution-panel">
          <h3 className="m-0 text-[15px] font-semibold text-[var(--text-strong,#161616)]">
            Solution
          </h3>
          {renderSolutionBody()}
        </div>
      ) : (
        <div className="coding-problem-prose space-y-5 px-5 py-4" data-testid="sql-lab-card">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="m-0 text-[22px] font-bold leading-tight tracking-[-0.015em] text-[var(--text-strong,#161616)]">
                {vm.title}
              </h2>
              {grade?.passed && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--sara-emerald-bg,rgba(16,185,129,0.14))] px-2 py-0.5 text-[11px] font-medium text-[var(--sara-emerald-text,#047857)]">
                  <CheckCircle2 size={11} aria-hidden="true" />
                  <span>Solved</span>
                </span>
              )}
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <span
                data-testid="sql-card-table-count"
                className="coding-lc-meta-pill inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[11.5px] font-medium tabular-nums"
              >
                <Table2 size={11} aria-hidden="true" />
                <span>{vm.tableCountLabel}</span>
              </span>
              <span
                data-testid="sql-card-order-mode"
                className="coding-lc-meta-pill inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-[11.5px] font-medium"
              >
                {vm.orderLabel}
              </span>
            </div>
          </div>

          <div
            data-testid="sql-prompt"
            className="whitespace-pre-wrap text-[13.5px] leading-[1.68]"
          >
            <ExerciseText text={vm.prompt} />
          </div>

          {challenge.tables.length > 0 && (
            <div data-testid="sql-schema-panel" className="space-y-2">
              <button
                type="button"
                data-testid="sql-schema-toggle"
                aria-expanded={schemaOpen}
                onClick={() => setSchemaOpen((prev) => !prev)}
                className="coding-challenge-compact-btn inline-flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-[13px] font-semibold text-[var(--text-strong,#161616)]"
              >
                {schemaOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                <span>Schema ({vm.tableCountLabel})</span>
              </button>
              {schemaOpen && <SqlSchemaTableCards tables={challenge.tables} singleColumn />}
            </div>
          )}

          {hints.length > 0 && (
            <div
              data-testid="sql-hints-section"
              className="border-t border-[var(--border-weak,rgba(0,0,0,0.08))] pt-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium tabular-nums text-[var(--text-weak,#52525b)]">
                  <Lightbulb size={13.5} aria-hidden="true" />
                  <span>
                    Hints ({revealedHintCount}/{hints.length})
                  </span>
                </span>
                {revealedHintCount < hints.length && (
                  <button
                    type="button"
                    data-testid="sql-hint-next-button"
                    onClick={() => setRevealedHintCount((c) => Math.min(hints.length, c + 1))}
                    className="coding-lc-meta-pill cursor-pointer rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                  >
                    {revealedHintCount === 0 ? "Show hint" : "Next hint"}
                  </button>
                )}
              </div>
              {revealedHintCount > 0 && (
                <ol className="mt-2.5 list-decimal space-y-1.5 pl-4 text-[13px] leading-relaxed text-[var(--text-weak,#52525b)]">
                  {hints.slice(0, revealedHintCount).map((hint, idx) => (
                    <li key={idx}>
                      <ExerciseText text={hint} />
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}
        </div>
      );

    const codeContent = (
      <div className="flex h-full min-h-0 flex-col">
        {/* Subtoolbar: dialect + Auto toggle + editor actions */}
        <div className="coding-lc-subtoolbar flex h-9 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] px-3">
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-strong,#161616)]">
              <Database
                size={12.5}
                className="text-[var(--text-muted,#737373)]"
                aria-hidden="true"
              />
              <span>SQLite</span>
            </span>
            <span
              className="h-3 w-[1px] shrink-0 bg-[var(--border-weak,rgba(0,0,0,0.12))]"
              aria-hidden="true"
            />
            <button
              type="button"
              data-testid="sql-auto-toggle"
              aria-pressed={autocomplete}
              title={
                autocomplete
                  ? "Schema autocomplete: On — click to disable"
                  : "Schema autocomplete: Off — click to enable"
              }
              onClick={toggleAutocomplete}
              className={`coding-challenge-compact-btn inline-flex h-6 shrink-0 cursor-pointer items-center whitespace-nowrap rounded-[5px] border-0 bg-transparent px-1.5 text-[11.5px] font-medium transition-colors hover:bg-[var(--surface-inset,#ededed)] ${
                autocomplete
                  ? "text-[var(--text-strong,#161616)]"
                  : "text-[var(--text-muted,#737373)] line-through opacity-65 hover:opacity-100"
              }`}
            >
              Auto
            </button>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              aria-label="Undo"
              title="Undo"
              disabled={!historyState.canUndo}
              onClick={() => editorRef.current?.undo()}
              className="coding-challenge-compact-btn inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] border-0 bg-transparent text-[var(--text-muted,#737373)] hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)] disabled:opacity-35"
            >
              <Undo2 size={13} />
            </button>
            <button
              type="button"
              aria-label="Redo"
              title="Redo"
              disabled={!historyState.canRedo}
              onClick={() => editorRef.current?.redo()}
              className="coding-challenge-compact-btn inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] border-0 bg-transparent text-[var(--text-muted,#737373)] hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)] disabled:opacity-35"
            >
              <Redo2 size={13} />
            </button>
            <button
              type="button"
              aria-label="Format SQL"
              title="Format SQL"
              onClick={() => editorRef.current?.format()}
              className="coding-challenge-compact-btn inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] border-0 bg-transparent text-[var(--text-muted,#737373)] hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)]"
            >
              <Braces size={13} />
            </button>
            <button
              type="button"
              aria-label="Reset query"
              title="Reset to starter query"
              onClick={() => setSql(challenge.starterSql ?? "")}
              className="coding-challenge-compact-btn inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] border-0 bg-transparent text-[var(--text-muted,#737373)] hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)]"
            >
              <RotateCcw size={13} />
            </button>
          </div>
        </div>

        {/* Full-height CodeMirror 6 SQLite editor */}
        <div className="coding-cm-frame flex min-h-0 flex-1 flex-col">
          <Suspense
            fallback={
              <div className="flex flex-1 items-center justify-center gap-2 text-[12px] text-[var(--text-muted,#737373)]">
                <Loader2 size={14} className="animate-spin" />
                <span>Loading SQL editor…</span>
              </div>
            }
          >
            <LazySqlCodeEditor
              ref={editorRef}
              value={sql}
              onChange={setSql}
              tables={challenge.tables}
              autocomplete={autocomplete}
              disabled={isSubmitting}
              editorId={`sql-editor-${challenge.id}`}
              workspacePresentation
              onRunShortcut={handleSubmit}
              onHistoryChange={setHistoryState}
              onCursorChange={setCursorPos}
            />
          </Suspense>
        </div>

        {/* Status bar */}
        <div className="coding-editor-statusbar flex h-6 shrink-0 items-center justify-between border-t border-[var(--border-weak,rgba(0,0,0,0.08))] px-3 text-[11px] tabular-nums text-[var(--text-muted,#737373)]">
          <span>Sandboxed SQLite · 200-row cap</span>
          <span>
            Ln {cursorPos.line}, Col {cursorPos.col}
          </span>
        </div>

        {/* Action bar */}
        <div className="coding-lc-actionbar flex shrink-0 items-center justify-between gap-2 border-t border-[var(--border-weak,rgba(0,0,0,0.08))] px-3 py-1.5">
          <span className="text-[11px] tabular-nums text-[var(--text-muted,#737373)]">
            {grade ? `Attempt ${grade.attemptNumber}` : "⌘/Ctrl+Enter runs"}
          </span>
          <button
            type="button"
            data-testid="sql-submit-button"
            disabled={!ready}
            onClick={handleSubmit}
            className="coding-challenge-compact-btn coding-lc-submit-btn inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border-0 px-3.5 text-[12px] font-medium transition-colors disabled:cursor-not-allowed"
          >
            {isSubmitting ? <Loader2 size={12} className="animate-spin" /> : <Play size={12} />}
            <span>{isSubmitting ? "Running…" : "Run"}</span>
          </button>
        </div>

        {/* Bottom Tray: Schema | Test Result */}
        <div className="coding-bottom-tray flex shrink-0 flex-col border-t border-[var(--border-weak,rgba(0,0,0,0.08))]">
          <div className="flex h-9 shrink-0 items-center justify-between px-3">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setTrayTab("schema");
                  setTrayOpen(true);
                }}
                className={`coding-challenge-compact-btn coding-lc-tab inline-flex h-7 cursor-pointer items-center gap-1.5 px-2 text-[12px] ${
                  trayTab === "schema" ? "coding-lc-tab-active" : ""
                }`}
              >
                <Table2 size={12.5} aria-hidden="true" />
                <span>Schema</span>
              </button>
              <span className="coding-lc-tab-sep" aria-hidden="true" />
              <button
                type="button"
                onClick={() => {
                  setTrayTab("result");
                  setTrayOpen(true);
                }}
                className={`coding-challenge-compact-btn coding-lc-tab inline-flex h-7 cursor-pointer items-center gap-1.5 px-2 text-[12px] ${
                  trayTab === "result" ? "coding-lc-tab-active" : ""
                }`}
              >
                <CheckCircle2 size={12.5} aria-hidden="true" />
                <span>Test Result</span>
              </button>
            </div>
            <button
              type="button"
              aria-label={trayOpen ? "Collapse tray" : "Expand tray"}
              onClick={() => setTrayOpen((prev) => !prev)}
              className="coding-challenge-compact-btn inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-[var(--text-muted,#737373)] hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)]"
            >
              {trayOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </button>
          </div>
          {trayOpen && (
            <div className="coding-slim-scroll max-h-60 overflow-y-auto px-3 pt-1 pb-3.5">
              {trayTab === "schema" ? (
                <SqlSchemaTableCards tables={challenge.tables} />
              ) : grade ? (
                <div
                  data-testid="sql-result-panel"
                  data-status={vm.statusTone}
                  className="space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {renderStatusPill()}
                    {vm.resultSummary && (
                      <span
                        data-testid="sql-result-summary"
                        className="text-[11.5px] font-medium tabular-nums text-[var(--text-muted,#737373)]"
                      >
                        {vm.resultSummary}
                      </span>
                    )}
                  </div>
                  {grade.error && (
                    <pre
                      data-keep-theme="true"
                      data-testid="sql-error-banner"
                      className="m-0 overflow-x-auto whitespace-pre-wrap rounded-lg border border-[var(--sara-amber-stroke,#fde68a)] bg-[var(--sara-amber-bg,#fffbeb)] px-2.5 py-1.5 font-mono text-[11.5px] text-[var(--sara-amber-text,#78350f)]"
                    >
                      {grade.error}
                    </pre>
                  )}
                  {grade.diffSummary && !grade.passed && (
                    <p
                      data-testid="sql-diff-summary"
                      className="m-0 rounded-lg border border-[var(--sara-rose-stroke,#fecdd3)] bg-[var(--sara-rose-bg,#fff1f2)] px-2.5 py-1.5 text-[12px] text-[var(--sara-rose-text,#be123c)]"
                    >
                      {grade.diffSummary}
                    </p>
                  )}
                  {grade.actualResult && grade.actualResult.columns.length > 0 && (
                    <SqlResultTable result={grade.actualResult} />
                  )}
                </div>
              ) : (
                <p className="m-0 py-3 text-[12px] text-[var(--text-muted,#737373)]">
                  Run your SQL query to inspect results and verification status.
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    );

    if (renderSections) {
      return <>{renderSections({ problemHeader, codeHeader, problemContent, codeContent })}</>;
    }
    return (
      <div className="flex h-full min-h-0 flex-col">
        {problemContent}
        {codeContent}
      </div>
    );
  }

  // Inline chat card (theme-consistent fallback when workspace is closed)
  return (
    <section
      data-testid="sql-lab-card"
      data-challenge-id={challenge.id}
      className="my-2 rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.10))] bg-[var(--surface-base,#ffffff)] p-4 text-[13px] text-[var(--text-strong,#161616)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] pb-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="coding-lc-meta-pill inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full">
            <Database size={14} strokeWidth={1.9} aria-hidden="true" />
          </span>
          <h3 className="m-0 truncate font-serif text-[15px] font-semibold tracking-tight text-[var(--text-strong,#161616)]">
            {vm.title}
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            data-testid="sql-card-table-count"
            className="coding-lc-meta-pill inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium tabular-nums"
          >
            <Table2 size={11} aria-hidden="true" />
            <span>{vm.tableCountLabel}</span>
          </span>
          <span
            data-testid="sql-card-order-mode"
            className="coding-lc-meta-pill inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px]"
          >
            {vm.orderLabel}
          </span>
        </div>
      </div>

      <div
        data-testid="sql-prompt"
        className="mt-3 whitespace-pre-wrap text-[12.5px] leading-relaxed text-[var(--text-strong,#161616)]"
      >
        <ExerciseText text={vm.prompt} />
      </div>

      {challenge.tables.length > 0 && (
        <div data-testid="sql-schema-panel" className="mt-3 space-y-2">
          <button
            type="button"
            data-testid="sql-schema-toggle"
            aria-expanded={schemaOpen}
            onClick={() => setSchemaOpen((prev) => !prev)}
            className="inline-flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-[12px] font-medium text-[var(--text-weak,#52525b)] hover:text-[var(--text-strong,#161616)]"
          >
            {schemaOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            <span>Schema ({vm.tableCountLabel})</span>
          </button>
          {schemaOpen && <SqlSchemaTableCards tables={challenge.tables} />}
        </div>
      )}

      <div className="mt-3">
        <Suspense fallback={<div className="h-[150px] rounded-xl bg-[var(--surface-raised)]" />}>
          <LazySqlCodeEditor
            value={sql}
            onChange={setSql}
            tables={challenge.tables}
            autocomplete={autocomplete}
            disabled={isSubmitting}
            editorId={`sql-editor-${challenge.id}`}
            onRunShortcut={handleSubmit}
          />
        </Suspense>
        <div className="mt-2 flex items-center justify-between gap-2">
          <span className="text-[11px] tabular-nums text-[var(--text-muted,#737373)]">
            {grade ? `Attempt ${grade.attemptNumber}` : "Sandboxed in-memory SQLite · 200-row cap"}
          </span>
          <button
            type="button"
            data-testid="sql-submit-button"
            disabled={!ready}
            onClick={handleSubmit}
            className="coding-lc-submit-btn inline-flex cursor-pointer items-center gap-1.5 rounded-full border-0 px-3.5 py-1.5 text-[12px] font-medium transition-colors disabled:cursor-not-allowed"
          >
            <Play size={12} strokeWidth={2.2} aria-hidden="true" />
            <span>{isSubmitting ? "Running query…" : "Run & Grade Query"}</span>
          </button>
        </div>
      </div>

      {grade && vm.statusLabel && (
        <div
          data-testid="sql-result-panel"
          data-status={vm.statusTone}
          className="coding-workspace-example-card mt-4 space-y-2 rounded-xl p-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            {renderStatusPill()}
            {vm.resultSummary && (
              <span
                data-testid="sql-result-summary"
                className="text-[11.5px] font-medium tabular-nums text-[var(--text-muted,#737373)]"
              >
                {vm.resultSummary}
              </span>
            )}
          </div>
          {grade.error && (
            <pre
              data-keep-theme="true"
              data-testid="sql-error-banner"
              className="m-0 overflow-x-auto whitespace-pre-wrap rounded-lg border border-[var(--sara-amber-stroke,#fde68a)] bg-[var(--sara-amber-bg,#fffbeb)] px-2.5 py-1.5 font-mono text-[11.5px] text-[var(--sara-amber-text,#78350f)]"
            >
              {grade.error}
            </pre>
          )}
          {grade.diffSummary && !grade.passed && (
            <p
              data-testid="sql-diff-summary"
              className="m-0 rounded-lg border border-[var(--sara-rose-stroke,#fecdd3)] bg-[var(--sara-rose-bg,#fff1f2)] px-2.5 py-1.5 text-[12px] text-[var(--sara-rose-text,#be123c)]"
            >
              {grade.diffSummary}
            </p>
          )}
          {grade.actualResult && grade.actualResult.columns.length > 0 && (
            <SqlResultTable result={grade.actualResult} />
          )}
        </div>
      )}

      <div
        data-testid="sql-solution-panel"
        className="mt-3 border-t border-[var(--border-weak,rgba(0,0,0,0.08))] pt-2.5"
      >
        {vm.solutionUnlocked && vm.displayedReferenceSql ? (
          <div>
            <button
              type="button"
              data-testid="sql-solution-toggle"
              aria-expanded={solutionOpen}
              onClick={() => setSolutionOpen((prev) => !prev)}
              className="inline-flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-[12px] font-medium text-[var(--text-weak,#52525b)] hover:text-[var(--text-strong,#161616)]"
            >
              {solutionOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              <Eye size={13} aria-hidden="true" />
              <span>Reference SQL</span>
            </button>
            {solutionOpen && <div className="mt-2">{renderSolutionBody()}</div>}
          </div>
        ) : (
          renderSolutionBody()
        )}
      </div>
    </section>
  );
};
