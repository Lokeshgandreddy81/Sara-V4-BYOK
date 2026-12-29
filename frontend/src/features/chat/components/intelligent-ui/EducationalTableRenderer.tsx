import React, { useState } from "react";
import type {
  ComparisonTablePayload,
  ComparisonTableColumn,
  ComparisonTableRow,
} from "@charan-interiors/contracts";
import { comparisonCellText } from "../../comparison-workspace/comparisonCellText.js";

interface EducationalTableRendererProps {
  data: ComparisonTablePayload;
}

function renderTableCell(value: string): React.ReactNode {
  const cleanValue = comparisonCellText(value);
  if (!cleanValue) return "—";
  if (/<br\s*\/?>/i.test(cleanValue)) {
    const parts = cleanValue.split(/<br\s*\/?>/i);
    return parts.map((part, idx) => (
      <React.Fragment key={idx}>
        {idx > 0 && <br />}
        {part.trim()}
      </React.Fragment>
    ));
  }
  return cleanValue;
}

export const EducationalTableRenderer: React.FC<EducationalTableRendererProps> = ({ data }) => {
  const { title = "Technical Comparison Matrix", columns, rows, takeaway } = data;

  const [viewMode, setViewMode] = useState<"table" | "cards">("table");

  return (
    <section className="@container my-5 w-full rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-transparent p-5 sm:p-6 shadow-2xs space-y-4 text-[var(--text-strong,#161616)] assistant-educational-table">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <h3 className="font-serif text-base font-normal tracking-tight text-[var(--text-strong,#161616)]">
          {typeof title === "string" && title.trim() ? title : "Comparison table"}
        </h3>

        <div
          className="flex items-center rounded-full bg-[var(--surface-inset,#f2f2f2)] p-0.5 text-[11px] font-medium text-[var(--text-weak,#5c5c5c)] shrink-0 border-0"
          role="group"
          aria-label="View mode"
        >
          <button
            type="button"
            onClick={() => setViewMode("table")}
            aria-pressed={viewMode === "table"}
            className={`rounded-full px-3 py-1 text-[11px] transition-all cursor-pointer border-0 ${
              viewMode === "table"
                ? "bg-[var(--text-strong,#171717)] text-[var(--surface-base,#ffffff)] font-medium shadow-none"
                : "text-[var(--text-muted,#808080)] hover:text-[var(--text-strong,#161616)]"
            }`}
          >
            Table
          </button>
          <button
            type="button"
            onClick={() => setViewMode("cards")}
            aria-pressed={viewMode === "cards"}
            className={`rounded-full px-3 py-1 text-[11px] transition-all cursor-pointer border-0 ${
              viewMode === "cards"
                ? "bg-[var(--text-strong,#171717)] text-[var(--surface-base,#ffffff)] font-medium shadow-none"
                : "text-[var(--text-muted,#808080)] hover:text-[var(--text-strong,#161616)]"
            }`}
          >
            Cards
          </button>
        </div>
      </header>

      {viewMode === "table" ? (
        <>
          <div
            className="assistant-table-region assistant-markdown-table"
            role="region"
            aria-label={typeof title === "string" && title.trim() ? title : "Comparison table"}
            tabIndex={0}
          >
            <table
              className="w-full border-collapse text-left text-sm"
              style={{
                tableLayout: columns.length >= 4 ? "auto" : "fixed",
              }}
            >
              <colgroup>
                <col style={{ width: "22%" }} />
                {columns.map((col) => (
                  <col key={col.key} style={{ width: `${78 / columns.length}%` }} />
                ))}
              </colgroup>
              <thead>
                <tr className="text-xs font-semibold text-neutral-500">
                  <th className="w-[22%] pb-2.5 pr-4 font-semibold uppercase tracking-wide text-[10px]">
                    Criterion
                  </th>
                  {columns.map((col: ComparisonTableColumn) => (
                    <th key={col.key} className="px-3 pb-2.5 font-semibold text-neutral-700">
                      {col.header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="text-[13px] text-neutral-700 tabular-nums">
                {rows.map((row: ComparisonTableRow, idx: number) => (
                  <tr key={idx} className="align-top">
                    <th
                      scope="row"
                      className="py-2.5 pr-4 text-left font-semibold text-neutral-900"
                    >
                      {row.criterion}
                    </th>
                    {columns.map((col: ComparisonTableColumn) => {
                      const val = String(row[col.key] ?? row[col.header] ?? "");
                      return (
                        <td
                          key={col.key}
                          className={`px-3 py-2.5 leading-relaxed ${col.isPrimary ? "font-medium text-neutral-900" : ""}`}
                        >
                          {renderTableCell(val)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="assistant-educational-table-cards space-y-5">
            {rows.map((row: ComparisonTableRow, rowIndex) => (
              <section key={rowIndex} aria-label={String(row.criterion)}>
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-500">
                  {row.criterion}
                </h4>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
                  {columns.map((col: ComparisonTableColumn) => (
                    <div key={col.key}>
                      <dt className="text-[11px] font-semibold text-neutral-700">{col.header}</dt>
                      <dd className="mt-0.5 text-[13px] leading-relaxed text-neutral-700">
                        {renderTableCell(String(row[col.key] ?? row[col.header] ?? ""))}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        </>
      ) : (
        <div className="grid grid-cols-1 gap-x-8 gap-y-7 md:grid-cols-2 xl:grid-cols-3">
          {columns.map((col: ComparisonTableColumn) => (
            <section key={col.key} className="min-w-0">
              <h4 className="mb-3 text-sm font-semibold text-neutral-700">{col.header}</h4>
              <dl className="space-y-4">
                {rows.map((row: ComparisonTableRow, idx: number) => (
                  <div key={idx}>
                    <dt className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">
                      {row.criterion}
                    </dt>
                    <dd className="mt-1 text-[13px] leading-relaxed text-neutral-700">
                      {renderTableCell(String(row[col.key] ?? row[col.header] ?? ""))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      )}

      {takeaway && (
        <p className="text-[13px] leading-relaxed text-neutral-700">
          <span className="mr-2 font-semibold text-neutral-800">Key takeaway</span>
          {takeaway}
        </p>
      )}
    </section>
  );
};
