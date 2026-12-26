import React, { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Database,
  Eye,
  Lightbulb,
  Play,
  Table2,
  XCircle,
} from "lucide-react";
import type {
  SanitizedSqlChallenge,
  SqlCellValue,
  SqlGradeResult,
} from "@charan-interiors/contracts";
import { ExerciseText } from "../TextWithCodeBlocks";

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
      statusLabel = "Query passed · result set matches";
    } else if (grade.error) {
      statusTone = "error";
      statusLabel = "Query error";
    } else {
      statusTone = "fail";
      statusLabel = "Result mismatch";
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

export interface SqlLabCardProps {
  challenge: SanitizedSqlChallenge;
  grade?: SqlGradeResult | null | undefined;
  isSubmitting?: boolean | undefined;
  onSubmitQuery?: ((sql: string) => void) | undefined;
  onRequestRevealSql?: (() => void) | undefined;
}

export const SqlLabCard: React.FC<SqlLabCardProps> = ({
  challenge,
  grade = null,
  isSubmitting = false,
  onSubmitQuery,
  onRequestRevealSql,
}) => {
  const [sql, setSql] = useState<string>(challenge.starterSql ?? "");
  const [schemaOpen, setSchemaOpen] = useState<boolean>(true);
  const [revealedHintCount, setRevealedHintCount] = useState<number>(0);
  const [confirmingReveal, setConfirmingReveal] = useState<boolean>(false);
  const [solutionOpen, setSolutionOpen] = useState<boolean>(true);

  const vm = buildSqlLabCardViewModel(challenge, grade);
  const ready = canSubmitSqlQuery(sql, isSubmitting);
  const hints = challenge.hints ?? [];

  const handleSubmit = () => {
    if (!ready) return;
    onSubmitQuery?.(sql.trim());
  };

  return (
    <section
      data-testid="sql-lab-card"
      data-challenge-id={challenge.id}
      className="my-2 rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.10))] bg-[var(--surface-base,#ffffff)] p-4 text-[13px] text-[var(--text-strong,#161616)] shadow-sm"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] pb-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-sky-100 text-sky-800">
            <Database size={14} strokeWidth={2} aria-hidden="true" />
          </span>
          <h3 className="truncate font-serif text-[15px] font-semibold tracking-tight text-[var(--text-strong,#161616)]">
            {vm.title}
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            data-testid="sql-card-table-count"
            className="inline-flex items-center gap-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-inset,#f5f5f5)] px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-[var(--text-weak,#525252)]"
          >
            <Table2 size={11} aria-hidden="true" />
            <span>{vm.tableCountLabel}</span>
          </span>
          <span
            data-testid="sql-card-order-mode"
            className="inline-flex items-center rounded-full border border-[var(--border-weak,rgba(0,0,0,0.10))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-0.5 text-[11px] text-[var(--text-muted,#737373)]"
          >
            {vm.orderLabel}
          </span>
        </div>
      </div>

      {/* Prompt */}
      <div
        data-testid="sql-prompt"
        className="mt-3 whitespace-pre-wrap text-[12.5px] leading-relaxed text-[var(--text-strong,#161616)]"
      >
        <ExerciseText text={vm.prompt} />
      </div>

      {/* Schema Explorer */}
      {challenge.tables.length > 0 && (
        <div
          data-testid="sql-schema-panel"
          className="mt-3 rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-3 py-2"
        >
          <button
            type="button"
            data-testid="sql-schema-toggle"
            aria-expanded={schemaOpen}
            onClick={() => setSchemaOpen((prev) => !prev)}
            className="inline-flex cursor-pointer items-center gap-1.5 text-[12px] font-medium text-[var(--text-weak,#525252)] hover:text-[var(--text-strong,#161616)]"
          >
            {schemaOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            <span>Schema ({vm.tableCountLabel})</span>
          </button>
          {schemaOpen && (
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {challenge.tables.map((table) => (
                <div
                  key={table.name}
                  data-testid={`sql-schema-table-${table.name}`}
                  className="rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base,#ffffff)] px-2.5 py-2"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-[var(--border-weak,rgba(0,0,0,0.06))] pb-1">
                    <span className="font-mono text-[11.5px] font-semibold text-[var(--text-strong,#161616)]">
                      {table.name}
                    </span>
                    {table.sampleRowCount !== undefined && (
                      <span className="text-[10.5px] tabular-nums text-[var(--text-muted,#737373)]">
                        {table.sampleRowCount} rows
                      </span>
                    )}
                  </div>
                  <ul className="mt-1.5 space-y-0.5 font-mono text-[11px] text-[var(--text-weak,#525252)]">
                    {table.columns.map((col) => (
                      <li key={col.name} className="flex items-center justify-between gap-2">
                        <span className="truncate">
                          {col.name}
                          {col.primaryKey && (
                            <span className="ml-1 rounded bg-sky-100 px-1 py-0.2 text-[9.5px] font-semibold text-sky-800">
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
          )}
        </div>
      )}

      {/* Hints */}
      {hints.length > 0 && (
        <div
          data-testid="sql-hints-section"
          className="mt-3 rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-3 py-2"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[12px] font-medium tabular-nums text-[var(--text-weak,#525252)]">
              <Lightbulb size={13} strokeWidth={2} aria-hidden="true" />
              <span>
                Hints ({revealedHintCount}/{hints.length})
              </span>
            </span>
            {revealedHintCount < hints.length && (
              <button
                type="button"
                data-testid="sql-hint-next-button"
                onClick={() => setRevealedHintCount((c) => Math.min(hints.length, c + 1))}
                className="cursor-pointer rounded-full border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-base,#ffffff)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-strong,#161616)] hover:bg-neutral-100"
              >
                {revealedHintCount === 0 ? "Show hint" : "Next hint"}
              </button>
            )}
          </div>
          {revealedHintCount > 0 && (
            <ol className="mt-2 list-decimal space-y-1 pl-4 text-[12px] text-[var(--text-weak,#404040)]">
              {hints.slice(0, revealedHintCount).map((hint, idx) => (
                <li key={idx}>
                  <ExerciseText text={hint} />
                </li>
              ))}
            </ol>
          )}
        </div>
      )}

      {/* SQL Editor */}
      <div className="mt-3">
        <label
          htmlFor={`sql-editor-${challenge.id}`}
          className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted,#737373)]"
        >
          Read-only SQLite query (SELECT / WITH)
        </label>
        <textarea
          id={`sql-editor-${challenge.id}`}
          data-testid="sql-editor-textarea"
          value={sql}
          onChange={(e) => setSql(e.target.value)}
          spellCheck={false}
          rows={6}
          placeholder="SELECT ..."
          className="w-full rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-raised,#fafafa)] p-3 font-mono text-[12px] leading-relaxed text-[var(--text-strong,#161616)] focus:border-neutral-400 focus:outline-none"
        />
        <div className="mt-2 flex items-center justify-between gap-2">
          <span className="text-[11px] tabular-nums text-[var(--text-muted,#737373)]">
            {grade ? `Attempt ${grade.attemptNumber}` : "Sandboxed in-memory SQLite · 200-row cap"}
          </span>
          <button
            type="button"
            data-testid="sql-submit-button"
            disabled={!ready}
            onClick={handleSubmit}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-neutral-900 px-3.5 py-1.5 text-[12px] font-medium text-white transition-colors hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Play size={12} strokeWidth={2.2} aria-hidden="true" />
            <span>{isSubmitting ? "Running query…" : "Run & Grade Query"}</span>
          </button>
        </div>
      </div>

      {/* Grading & Result Table Preview */}
      {grade && vm.statusLabel && (
        <div
          data-testid="sql-result-panel"
          data-status={vm.statusTone}
          className="mt-4 rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.10))] bg-[var(--surface-raised,#fafafa)] p-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {vm.statusTone === "pass" ? (
                <CheckCircle2 size={15} className="text-emerald-700" aria-hidden="true" />
              ) : vm.statusTone === "fail" ? (
                <XCircle size={15} className="text-rose-700" aria-hidden="true" />
              ) : (
                <AlertTriangle size={15} className="text-amber-700" aria-hidden="true" />
              )}
              <span
                data-testid="sql-result-badge"
                className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  vm.statusTone === "pass"
                    ? "bg-emerald-100 text-emerald-800"
                    : vm.statusTone === "fail"
                      ? "bg-rose-100 text-rose-800"
                      : "bg-amber-100 text-amber-800"
                }`}
              >
                {vm.statusLabel}
              </span>
            </div>
            {vm.resultSummary && (
              <span
                data-testid="sql-result-summary"
                className="text-[11.5px] font-medium tabular-nums text-[var(--text-weak,#525252)]"
              >
                {vm.resultSummary}
              </span>
            )}
          </div>

          {grade.error && (
            <p
              data-testid="sql-error-banner"
              className="mt-2 rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 font-mono text-[11.5px] text-amber-950"
            >
              {grade.error}
            </p>
          )}

          {grade.diffSummary && !grade.passed && (
            <p
              data-testid="sql-diff-summary"
              className="mt-2 rounded-lg border border-rose-200 bg-rose-50/70 px-2.5 py-1.5 text-[12px] text-rose-900"
            >
              {grade.diffSummary}
            </p>
          )}

          {grade.actualResult && grade.actualResult.columns.length > 0 && (
            <div
              data-testid="sql-result-table-wrapper"
              className="mt-2.5 max-h-60 overflow-auto rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base,#ffffff)]"
            >
              <table className="w-full border-collapse text-left font-mono text-[11.5px] tabular-nums">
                <thead className="sticky top-0 bg-[var(--surface-inset,#f5f5f5)] text-[11px] text-[var(--text-weak,#525252)]">
                  <tr>
                    {grade.actualResult.columns.map((col, idx) => (
                      <th
                        key={`${col}-${idx}`}
                        className="border-b border-[var(--border-weak,rgba(0,0,0,0.08))] px-2.5 py-1.5 font-semibold"
                      >
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {grade.actualResult.rows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={grade.actualResult.columns.length}
                        className="px-2.5 py-3 text-center text-[var(--text-muted,#737373)]"
                      >
                        (0 rows returned)
                      </td>
                    </tr>
                  ) : (
                    grade.actualResult.rows.map((row, rowIdx) => (
                      <tr
                        key={rowIdx}
                        className="border-b border-[var(--border-weak,rgba(0,0,0,0.05))] last:border-b-0"
                      >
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
          )}
        </div>
      )}

      {/* Reference SQL Reveal Panel */}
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
              className="inline-flex cursor-pointer items-center gap-1.5 text-[12px] font-medium text-[var(--text-weak,#525252)] hover:text-[var(--text-strong,#161616)]"
            >
              {solutionOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              <Eye size={13} aria-hidden="true" />
              <span>Reference SQL</span>
            </button>
            {solutionOpen && (
              <pre
                data-testid="sql-solution-body"
                className="mt-2 overflow-auto rounded-xl bg-neutral-900 p-3 font-mono text-[12px] text-neutral-100"
              >
                {vm.displayedReferenceSql}
              </pre>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11.5px] text-[var(--text-muted,#737373)]">
              Reference SQL stays hidden until your query passes or you reveal it.
            </span>
            {onRequestRevealSql &&
              (confirmingReveal ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="sql-reveal-confirm"
                    onClick={() => {
                      setConfirmingReveal(false);
                      onRequestRevealSql();
                    }}
                    className="cursor-pointer rounded-full bg-neutral-900 px-2.5 py-0.5 text-[11px] font-medium text-white hover:bg-neutral-800"
                  >
                    Confirm reveal
                  </button>
                  <button
                    type="button"
                    data-testid="sql-reveal-cancel"
                    onClick={() => setConfirmingReveal(false)}
                    className="cursor-pointer rounded-full border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-base,#ffffff)] px-2.5 py-0.5 text-[11px] text-[var(--text-weak,#525252)] hover:bg-neutral-100"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  data-testid="sql-reveal-request"
                  onClick={() => setConfirmingReveal(true)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-base,#ffffff)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-weak,#525252)] hover:bg-neutral-100 hover:text-[var(--text-strong,#161616)]"
                >
                  <Eye size={11} aria-hidden="true" />
                  <span>Reveal SQL</span>
                </button>
              ))}
          </div>
        )}
      </div>
    </section>
  );
};
