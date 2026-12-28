import React, { useMemo, useState } from "react";
import { ArrowRight, Check, ChevronDown, ChevronRight, Copy } from "lucide-react";
import { ExerciseText } from "../TextWithCodeBlocks";
import {
  countFindingsBySeverity,
  formatFindingFixPrompt,
  formatFixBlockingPrompt,
  formatFixRemainingPrompt,
  formatReportMarkdown,
  type ReviewFinding,
  type ReviewReportPayload,
  type ReviewSeverity,
  type ReviewVerdict,
} from "./reviewParser";

export interface ReviewReportCardProps {
  report: ReviewReportPayload;
  onAskFollowUp?: (prompt: string) => void;
}

type SeverityFilter = "all" | ReviewSeverity;

const VERDICT_META: Record<ReviewVerdict, { label: string; dot: string; text: string }> = {
  approve: {
    label: "Approve",
    dot: "bg-[var(--sara-emerald-text,#059669)]",
    text: "text-[var(--sara-emerald-text,#047857)]",
  },
  approve_with_notes: {
    label: "Approve with notes",
    dot: "bg-[var(--sara-amber-text,#d97706)]",
    text: "text-[var(--sara-amber-text,#b45309)]",
  },
  changes_requested: {
    label: "Changes requested",
    dot: "bg-[var(--sara-rose-text,#e11d48)]",
    text: "text-[var(--sara-rose-text,#be123c)]",
  },
};

const SEVERITY_META: Record<ReviewSeverity, { label: string; ring: string }> = {
  blocking: {
    label: "Blocking",
    ring: "border-[var(--sara-rose-text,#e11d48)] hover:bg-[color-mix(in_srgb,var(--sara-rose-text,#e11d48)_12%,transparent)]",
  },
  warning: {
    label: "Warning",
    ring: "border-[var(--sara-amber-text,#d97706)] hover:bg-[color-mix(in_srgb,var(--sara-amber-text,#d97706)_12%,transparent)]",
  },
  nit: {
    label: "Nit",
    ring: "border-[color-mix(in_srgb,var(--text-muted,#666c75)_52%,transparent)] hover:border-[var(--text-strong,#161616)]",
  },
};

/**
 * Open-canvas, theme-safe `/review` findings card (Iteration 2).
 * Uses Linear-style severity-colored triage rings (zero duplicate dot column),
 * live verdict progression once blocking issues are resolved, expandable/collapsible
 * bulk toggle, clickable copy-on-location chips, and checklist-aware markdown export.
 */
export const ReviewReportCard: React.FC<ReviewReportCardProps> = ({ report, onAskFollowUp }) => {
  const [filter, setFilter] = useState<SeverityFilter>("all");
  const [resolvedIds, setResolvedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(
    () => new Set(report.findings.filter((f) => f.severity === "blocking").map((f) => f.id))
  );
  const [copied, setCopied] = useState(false);
  const [copiedLocId, setCopiedLocId] = useState<string | null>(null);

  const counts = useMemo(() => countFindingsBySeverity(report.findings), [report.findings]);
  const totalCount = report.findings.length;
  const resolvedCount = useMemo(
    () => report.findings.filter((f) => resolvedIds.has(f.id)).length,
    [report.findings, resolvedIds]
  );
  const unresolvedBlocking = useMemo(
    () => report.findings.filter((f) => f.severity === "blocking" && !resolvedIds.has(f.id)),
    [report.findings, resolvedIds]
  );
  const unresolvedWarnings = useMemo(
    () => report.findings.filter((f) => f.severity === "warning" && !resolvedIds.has(f.id)),
    [report.findings, resolvedIds]
  );
  const visibleFindings = useMemo(
    () => (filter === "all" ? report.findings : report.findings.filter((f) => f.severity === filter)),
    [filter, report.findings]
  );
  const expandableVisibleIds = useMemo(
    () => visibleFindings.filter((f) => f.detail || f.suggestion).map((f) => f.id),
    [visibleFindings]
  );
  const allVisibleExpanded =
    expandableVisibleIds.length > 0 && expandableVisibleIds.every((id) => expandedIds.has(id));

  const progressPct = totalCount > 0 ? Math.round((resolvedCount / totalCount) * 100) : 100;
  const allResolved = totalCount > 0 && resolvedCount === totalCount;
  const clearedBlocking =
    report.verdict === "changes_requested" && unresolvedBlocking.length === 0 && !allResolved;

  const displayVerdict = allResolved
    ? {
        label: "Ready to ship",
        dot: "bg-[var(--sara-emerald-text,#059669)]",
        text: "text-[var(--sara-emerald-text,#047857)]",
      }
    : clearedBlocking
      ? {
          label: "Blocking cleared",
          dot: "bg-[var(--sara-emerald-text,#059669)]",
          text: "text-[var(--sara-emerald-text,#047857)]",
        }
      : VERDICT_META[report.verdict];

  const toggleResolved = (id: string) => {
    setResolvedIds((prev) => {
      const next = new Set(prev);
      const markingResolved = !next.has(id);
      if (markingResolved) {
        next.add(id);
        setExpandedIds((open) => {
          if (!open.has(id)) return open;
          const trimmed = new Set(open);
          trimmed.delete(id);
          return trimmed;
        });
      } else {
        next.delete(id);
      }
      return next;
    });
  };

  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleExpandAllVisible = () => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleExpanded) {
        for (const id of expandableVisibleIds) next.delete(id);
      } else {
        for (const id of expandableVisibleIds) next.add(id);
      }
      return next;
    });
  };

  const handleCopy = () => {
    navigator.clipboard?.writeText(formatReportMarkdown(report, resolvedIds)).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  const handleCopyLocation = (id: string, location: string) => {
    navigator.clipboard?.writeText(location).catch(() => {});
    setCopiedLocId(id);
    window.setTimeout(() => setCopiedLocId((curr) => (curr === id ? null : curr)), 1200);
  };

  const filterTabs: Array<{ id: SeverityFilter; label: string; count: number }> = [
    { id: "all", label: "All", count: totalCount },
    ...(["blocking", "warning", "nit"] as const)
      .filter((s) => counts[s] > 0)
      .map((s) => ({ id: s, label: SEVERITY_META[s].label, count: counts[s] })),
  ];

  const handleFixSingle = (finding: ReviewFinding) => {
    onAskFollowUp?.(formatFindingFixPrompt(finding));
  };

  return (
    <section
      role="region"
      aria-label={`Code review: ${report.title}`}
      data-testid="review-report-card"
      className="mt-2.5 rounded-[16px] border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[color-mix(in_srgb,var(--surface-raised,#f7f8fa)_52%,var(--theme-bg-canvas,#fbfcfe))] p-5 sm:p-6"
    >
      {/* Quiet top meta row */}
      <header className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[var(--text-muted,#666c75)]">
        <div className="flex min-w-0 items-center gap-2">
          <span
            data-testid="review-verdict-badge"
            className={`inline-flex items-center gap-1.5 font-medium transition-colors ${displayVerdict.text}`}
          >
            <span
              className={`size-1.5 rounded-full transition-colors ${displayVerdict.dot}`}
              aria-hidden="true"
            />
            {displayVerdict.label}
          </span>
          {report.scope && (
            <>
              <span aria-hidden="true" className="opacity-35">
                ·
              </span>
              <span className="truncate font-mono text-[11px]">{report.scope}</span>
            </>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-3">
          {totalCount > 0 && (
            <span className="tabular-nums text-[11px]" data-testid="review-progress-text">
              {resolvedCount > 0
                ? `${resolvedCount}/${totalCount} addressed`
                : `${totalCount} ${totalCount === 1 ? "finding" : "findings"}`}
            </span>
          )}
          <button
            type="button"
            data-testid="review-copy-button"
            title="Copy review as markdown checklist"
            onClick={handleCopy}
            className={`inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[11.5px] font-medium transition-colors ${
              copied
                ? "text-[var(--sara-emerald-text,#047857)]"
                : "text-[var(--text-muted,#666c75)] hover:text-[var(--text-strong,#161616)]"
            }`}
          >
            {copied ? <Check size={11.5} strokeWidth={2.3} /> : <Copy size={11} strokeWidth={1.9} />}
            <span>{copied ? "Copied" : "Copy"}</span>
          </button>
        </div>
      </header>

      {/* Editorial serif title + concise summary */}
      <h3 className="m-0 font-serif text-[21px] font-medium leading-[1.25] tracking-[-0.015em] text-[var(--text-strong,#161616)]">
        {report.title}
      </h3>
      {report.summary && (
        <div className="m-0 mt-1.5 text-[13px] leading-[1.54] text-[var(--text-weak,#52525b)]">
          <ExerciseText text={report.summary} />
        </div>
      )}

      {/* Razor-thin resolved meter once triage begins */}
      {totalCount > 0 && resolvedCount > 0 && (
        <div
          className="mt-3.5 h-[2.5px] w-full overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--text-strong,#161616)_8%,transparent)]"
          aria-hidden="true"
        >
          <div
            className="h-full rounded-full bg-[var(--sara-emerald-text,#059669)] transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      )}

      {/* Severity filter strip + quiet Expand/Collapse toggle */}
      {totalCount > 0 && (filterTabs.length > 2 || expandableVisibleIds.length > 1) && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <div
            role="tablist"
            aria-label="Filter findings by severity"
            className="flex flex-wrap items-center gap-1"
          >
            {filterTabs.length > 2 &&
              filterTabs.map((tab) => {
                const active = filter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-testid={`review-filter-${tab.id}`}
                    onClick={() => setFilter(tab.id)}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border-0 px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                      active
                        ? "bg-[color-mix(in_srgb,var(--text-strong,#161616)_9%,transparent)] text-[var(--text-strong,#161616)]"
                        : "bg-transparent text-[var(--text-muted,#666c75)] hover:text-[var(--text-strong,#161616)]"
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span className="tabular-nums opacity-65">{tab.count}</span>
                  </button>
                );
              })}
          </div>

          {expandableVisibleIds.length > 1 && (
            <button
              type="button"
              data-testid="review-expand-all-toggle"
              onClick={toggleExpandAllVisible}
              className="cursor-pointer border-0 bg-transparent p-0 text-[11px] font-medium text-[var(--text-muted,#666c75)] transition-colors hover:text-[var(--text-strong,#161616)]"
            >
              {allVisibleExpanded ? "Collapse all" : "Expand all"}
            </button>
          )}
        </div>
      )}

      {/* Findings list — single severity-colored triage ring per row, pixel-aligned expanded body */}
      {totalCount === 0 ? (
        <p className="m-0 mt-4 border-t border-[var(--border-weak,rgba(0,0,0,0.065))] pt-3.5 text-[12.5px] text-[var(--sara-emerald-text,#047857)]">
          No issues found — looks clean to ship.
        </p>
      ) : (
        <ul
          className="m-0 mt-3 list-none divide-y divide-[var(--border-weak,rgba(0,0,0,0.065))] border-t border-[var(--border-weak,rgba(0,0,0,0.065))] p-0"
          data-testid="review-findings-list"
        >
          {visibleFindings.map((finding) => {
            const isResolved = resolvedIds.has(finding.id);
            const hasBody = Boolean(finding.detail || finding.suggestion);
            const isExpanded = expandedIds.has(finding.id) && hasBody;
            const sev = SEVERITY_META[finding.severity];
            const locCopied = copiedLocId === finding.id;

            return (
              <li
                key={finding.id}
                data-testid={`review-finding-${finding.id}`}
                data-severity={finding.severity}
                className="py-3"
              >
                <div className="flex items-start gap-3">
                  {/* Linear-style severity-colored triage ring */}
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={isResolved}
                    aria-label={
                      isResolved
                        ? `Reopen ${finding.severity} finding ${finding.title}`
                        : `Mark ${finding.severity} finding ${finding.title} addressed`
                    }
                    title={`${sev.label} — click to mark ${isResolved ? "open" : "addressed"}`}
                    data-testid={`review-toggle-resolved-${finding.id}`}
                    onClick={() => toggleResolved(finding.id)}
                    className={`mt-[2px] flex size-[16px] shrink-0 cursor-pointer items-center justify-center rounded-full border-[1.5px] transition-colors ${
                      isResolved
                        ? "border-[var(--sara-emerald-text,#059669)] bg-[var(--sara-emerald-text,#059669)] text-[var(--surface-base,#ffffff)]"
                        : `bg-transparent text-transparent ${sev.ring}`
                    }`}
                  >
                    <Check size={9.5} strokeWidth={3} aria-hidden="true" />
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={!hasBody}
                        aria-expanded={hasBody ? isExpanded : undefined}
                        onClick={() => hasBody && toggleExpanded(finding.id)}
                        className={`flex min-w-0 flex-1 items-center gap-2 border-0 bg-transparent p-0 text-left ${
                          hasBody ? "cursor-pointer" : "cursor-default"
                        }`}
                      >
                        <span
                          className={`text-[13px] font-medium leading-[1.4] transition-colors ${
                            isResolved
                              ? "text-[var(--text-muted,#666c75)] line-through"
                              : "text-[var(--text-strong,#161616)]"
                          }`}
                        >
                          <ExerciseText text={finding.title} />
                        </span>
                      </button>

                      <div className="flex shrink-0 items-center gap-2 text-[11px] text-[var(--text-muted,#666c75)]">
                        {finding.location && (
                          <button
                            type="button"
                            onClick={() => handleCopyLocation(finding.id, finding.location!)}
                            title={locCopied ? "Copied path" : `Copy ${finding.location}`}
                            className={`cursor-pointer border-0 bg-transparent p-0 font-mono text-[11px] transition-colors ${
                              locCopied
                                ? "text-[var(--sara-emerald-text,#047857)]"
                                : "text-[var(--text-muted,#666c75)] hover:text-[var(--text-strong,#161616)]"
                            }`}
                          >
                            {locCopied ? "Copied" : finding.location}
                          </button>
                        )}
                        {hasBody && (
                          <button
                            type="button"
                            aria-label={isExpanded ? "Collapse finding" : "Expand finding"}
                            onClick={() => toggleExpanded(finding.id)}
                            className="inline-flex cursor-pointer items-center border-0 bg-transparent p-0 text-[var(--text-muted,#666c75)] hover:text-[var(--text-strong,#161616)]"
                          >
                            {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Pixel-aligned directly under finding title */}
                    {isExpanded && (
                      <div className="mt-2 space-y-2">
                        {finding.detail && (
                          <div className="text-[12.5px] leading-[1.56] text-[var(--text-weak,#52525b)]">
                            <ExerciseText text={finding.detail} />
                          </div>
                        )}
                        {finding.suggestion && (
                          <div className="border-l-2 border-[var(--sara-emerald-stroke,rgba(5,150,105,0.45))] py-0.5 pl-3 text-[12px] leading-[1.52] text-[var(--text-weak,#52525b)]">
                            <span className="font-medium text-[var(--sara-emerald-text,#047857)]">
                              Suggested fix:{" "}
                            </span>
                            <ExerciseText text={finding.suggestion} />
                          </div>
                        )}
                        {onAskFollowUp && !isResolved && (
                          <button
                            type="button"
                            data-testid={`review-fix-${finding.id}`}
                            onClick={() => handleFixSingle(finding)}
                            className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[11.5px] font-medium text-[var(--text-weak,#52525b)] transition-colors hover:text-[var(--text-strong,#161616)]"
                          >
                            <span>Fix in chat</span>
                            <ArrowRight size={11} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Single calm open footer: blocking CTA -> secondary warnings handoff -> completion confirmation */}
      {totalCount > 0 && (unresolvedBlocking.length > 0 || unresolvedWarnings.length > 0 || allResolved) && (
        <footer className="mt-3.5 flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--border-weak,rgba(0,0,0,0.065))] pt-3.5">
          {allResolved ? (
            <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--sara-emerald-text,#047857)]">
              <Check size={13} strokeWidth={2.4} aria-hidden="true" />
              All {totalCount} {totalCount === 1 ? "finding" : "findings"} addressed
            </span>
          ) : unresolvedBlocking.length > 0 ? (
            <>
              <span className="text-[11.5px] tabular-nums text-[var(--text-muted,#666c75)]">
                {unresolvedBlocking.length} blocking{" "}
                {unresolvedBlocking.length === 1 ? "issue" : "issues"} remaining
              </span>
              {onAskFollowUp && (
                <button
                  type="button"
                  data-testid="review-fix-blocking-button"
                  onClick={() => onAskFollowUp(formatFixBlockingPrompt(unresolvedBlocking))}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border-0 bg-[var(--text-strong,#161616)] px-4 py-1.5 text-[12px] font-medium text-[var(--surface-base,#ffffff)] transition-opacity hover:opacity-88"
                >
                  <span>
                    Fix blocking
                    {unresolvedBlocking.length > 1 ? ` (${unresolvedBlocking.length})` : ""}
                  </span>
                  <ArrowRight size={12} aria-hidden="true" />
                </button>
              )}
            </>
          ) : (
            <>
              <span className="text-[11.5px] tabular-nums text-[var(--text-muted,#666c75)]">
                No blocking issues remaining
              </span>
              {onAskFollowUp && (
                <button
                  type="button"
                  data-testid="review-fix-warnings-button"
                  onClick={() => onAskFollowUp(formatFixRemainingPrompt(unresolvedWarnings))}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-transparent px-3.5 py-1 text-[11.5px] font-medium text-[var(--text-weak,#52525b)] transition-colors hover:text-[var(--text-strong,#161616)]"
                >
                  <span>
                    Fix {unresolvedWarnings.length}{" "}
                    {unresolvedWarnings.length === 1 ? "warning" : "warnings"}
                  </span>
                  <ArrowRight size={11.5} aria-hidden="true" />
                </button>
              )}
            </>
          )}
        </footer>
      )}
    </section>
  );
};
