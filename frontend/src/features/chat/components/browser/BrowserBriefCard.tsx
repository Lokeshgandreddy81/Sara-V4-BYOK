import React, { useMemo, useState } from "react";
import { ArrowRight, ArrowUpRight, Check, ChevronDown, ChevronRight, Copy, Globe } from "lucide-react";
import { ExerciseText } from "../TextWithCodeBlocks";
import {
  formatBrowserMarkdown,
  type BrowserBriefPayload,
  type BrowserRunStatus,
} from "./browserParser";

export interface BrowserBriefCardProps {
  brief: BrowserBriefPayload;
  onAskFollowUp?: (prompt: string) => void;
}

const STATUS_META: Record<BrowserRunStatus, { label: string; dot: string; text: string; rail: string }> = {
  completed: {
    label: "Completed",
    dot: "bg-[var(--sara-emerald-text,#059669)]",
    text: "text-[var(--sara-emerald-text,#047857)]",
    rail: "border-[var(--sara-emerald-stroke,rgba(5,150,105,0.48))]",
  },
  partial: {
    label: "Partial",
    dot: "bg-[var(--sara-amber-text,#d97706)]",
    text: "text-[var(--sara-amber-text,#b45309)]",
    rail: "border-[var(--sara-amber-stroke,rgba(217,119,6,0.48))]",
  },
  blocked: {
    label: "Blocked",
    dot: "bg-[var(--sara-rose-text,#e11d48)]",
    text: "text-[var(--sara-rose-text,#be123c)]",
    rail: "border-[var(--sara-rose-stroke,rgba(225,29,72,0.45))]",
  },
};

/**
 * Calm, open-canvas `/browser` run & research summary card (Iteration 2).
 * Removes redundant row gridlines, disambiguates same-host source paths,
 * connects actions with a subtle timeline rail (auto-collapsed past 3 steps),
 * and softens inline code pills for harmonious dark/light readability.
 */
export const BrowserBriefCard: React.FC<BrowserBriefCardProps> = ({ brief, onAskFollowUp }) => {
  const [copied, setCopied] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(() => brief.actions.length <= 3);
  const meta = STATUS_META[brief.status];
  const hasSources = brief.sources.length > 0;
  const hasActions = brief.actions.length > 0;

  // Show path when multiple sources share the same hostname so rows stay distinguishable.
  const duplicateHostnames = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of brief.sources) {
      counts.set(s.hostname, (counts.get(s.hostname) ?? 0) + 1);
    }
    return new Set([...counts.entries()].filter(([, n]) => n > 1).map(([host]) => host));
  }, [brief.sources]);

  const handleCopy = () => {
    navigator.clipboard?.writeText(formatBrowserMarkdown(brief)).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  const countParts: string[] = [];
  if (hasSources) {
    countParts.push(`${brief.sources.length} ${brief.sources.length === 1 ? "source" : "sources"}`);
  }
  if (hasActions) {
    countParts.push(`${brief.actions.length} ${brief.actions.length === 1 ? "action" : "actions"}`);
  }

  return (
    <section
      role="region"
      aria-label={`Browser run: ${brief.title}`}
      data-testid="browser-brief-card"
      className="mt-2.5 rounded-[16px] border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[color-mix(in_srgb,var(--surface-raised,#f7f8fa)_52%,var(--theme-bg-canvas,#fbfcfe))] p-5 sm:p-6 [&_code]:font-normal!"
    >
      {/* Quiet top meta row */}
      <header className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[var(--text-muted,#666c75)]">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-weak,#52525b)]">
            <Globe size={12} strokeWidth={1.85} aria-hidden="true" />
            Browser
          </span>
          <span aria-hidden="true" className="opacity-35">
            ·
          </span>
          <span
            data-testid="browser-status-badge"
            className={`inline-flex items-center gap-1.5 font-medium ${meta.text}`}
          >
            <span className={`size-1.5 rounded-full ${meta.dot}`} aria-hidden="true" />
            {meta.label}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-3">
          {countParts.length > 0 && (
            <span className="tabular-nums text-[11px]">{countParts.join(" · ")}</span>
          )}
          <button
            type="button"
            data-testid="browser-copy-button"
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

      {/* Editorial serif title */}
      <h3 className="m-0 font-serif text-[21px] font-medium leading-[1.25] tracking-[-0.015em] text-[var(--text-strong,#161616)] [&_.exercise-text]:font-[inherit]">
        <ExerciseText text={brief.title} />
      </h3>

      {/* Outcome summary quote rail */}
      <div className={`mt-3.5 border-l-2 py-0.5 pl-3.5 ${meta.rail}`}>
        <div className="text-[13.5px] leading-[1.58] text-[var(--text-strong,#161616)]">
          <ExerciseText text={brief.summary} />
        </div>
      </div>

      {/* Visited sources — divider-free open rows with subtle hover surface */}
      {hasSources && (
        <div className="mt-5">
          <div className="mb-1.5 text-[11px] font-medium text-[var(--text-muted,#666c75)]">
            Sources
          </div>
          <ul
            className="m-0 list-none space-y-0.5 p-0"
            data-testid="browser-sources-list"
          >
            {brief.sources.map((source, idx) => {
              const label =
                duplicateHostnames.has(source.hostname) && source.displayUrl
                  ? source.displayUrl
                  : source.hostname;
              return (
                <li key={idx}>
                  <a
                    href={source.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={source.url}
                    className="group -mx-2 flex items-baseline justify-between gap-3 rounded-[9px] px-2 py-1.5 text-inherit no-underline transition-colors hover:bg-[color-mix(in_srgb,var(--text-strong,#161616)_4.5%,transparent)]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-strong,#161616)]">
                        <span className="truncate">{source.title}</span>
                        <ArrowUpRight
                          size={12}
                          className="shrink-0 opacity-40 transition-all group-hover:translate-x-[1px] group-hover:-translate-y-[1px] group-hover:opacity-85"
                          aria-hidden="true"
                        />
                      </div>
                      {source.note && (
                        <div className="mt-0.5 text-[12px] leading-[1.42] text-[var(--text-muted,#666c75)]">
                          <ExerciseText text={source.note} />
                        </div>
                      )}
                    </div>
                    <span className="max-w-[44%] shrink-0 truncate font-mono text-[11px] text-[var(--text-muted,#666c75)]">
                      {label}
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Key actions — calm connected timeline (collapsible) */}
      {hasActions && (
        <div className="mt-4 pt-1">
          <button
            type="button"
            aria-expanded={actionsOpen}
            onClick={() => setActionsOpen((prev) => !prev)}
            className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[11px] font-medium text-[var(--text-muted,#666c75)] transition-colors hover:text-[var(--text-strong,#161616)]"
          >
            {actionsOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            <span>
              {actionsOpen
                ? "Actions taken"
                : `${brief.actions.length} ${brief.actions.length === 1 ? "action" : "actions"} taken`}
            </span>
          </button>

          {actionsOpen && (
            <ol
              className="m-0 mt-2.5 list-none p-0 text-[12.5px] leading-[1.48] text-[var(--text-weak,#52525b)]"
              data-testid="browser-actions-list"
            >
              {brief.actions.map((action, idx) => {
                const isLast = idx === brief.actions.length - 1;
                return (
                  <li key={idx} className="relative flex items-start gap-2.5 pb-2 last:pb-0">
                    {!isLast && (
                      <span
                        aria-hidden="true"
                        className="absolute left-[7.5px] top-[18px] bottom-0 w-[1px] bg-[var(--border-weak,rgba(0,0,0,0.1))]"
                      />
                    )}
                    <span
                      aria-hidden="true"
                      className="relative z-10 mt-[2px] flex size-[16px] shrink-0 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--text-strong,#161616)_6.5%,transparent)] font-mono text-[10px] tabular-nums text-[var(--text-muted,#666c75)]"
                    >
                      {idx + 1}
                    </span>
                    <span className="min-w-0">
                      <ExerciseText text={action} />
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      )}

      {/* Single quiet footer */}
      {(brief.note || onAskFollowUp) && (
        <footer className="mt-4 flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--border-weak,rgba(0,0,0,0.065))] pt-3.5">
          <span className="min-w-0 flex-1 text-[12px] leading-[1.45] text-[var(--text-muted,#666c75)]">
            {brief.note ? (
              <ExerciseText text={brief.note} />
            ) : brief.status === "blocked" ? (
              "Share updated access or a direct URL to continue."
            ) : (
              "Need deeper verification on one of these pages?"
            )}
          </span>
          {onAskFollowUp && (
            <button
              type="button"
              data-testid="browser-followup-button"
              onClick={() =>
                onAskFollowUp(
                  brief.status === "blocked"
                    ? `Retry the browser check for "${brief.title}" and suggest an alternative public source if still blocked.`
                    : `Dig deeper into "${brief.title}" and double-check any edge cases or missing details on those pages.`
                )
              }
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-transparent px-3.5 py-1 text-[11.5px] font-medium text-[var(--text-weak,#52525b)] transition-colors hover:text-[var(--text-strong,#161616)]"
            >
              <span>{brief.status === "blocked" ? "Retry check" : "Dig deeper"}</span>
              <ArrowRight size={11.5} aria-hidden="true" />
            </button>
          )}
        </footer>
      )}
    </section>
  );
};
