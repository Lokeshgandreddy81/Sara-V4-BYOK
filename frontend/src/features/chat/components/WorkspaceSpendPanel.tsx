import React, { useState } from "react";
import type { WorkspaceSpendDashboard, WorkspaceSpendEntry } from "@charan-interiors/contracts";
import {
  formatSpendBounds,
  formatSpendDestination,
  formatSpendEntryAmount,
  formatSpendTokens,
  formatSpendUsd,
} from "../state/workspaceSpend";

export interface WorkspaceSpendPanelProps {
  spend: WorkspaceSpendDashboard;
  onOpenRun?: (entry: WorkspaceSpendEntry) => void;
}

/**
 * Compact sidebar budget & spend dashboard displaying recorded token usage,
 * estimated/billed USD, unpriced counters, and operator-configured bounds.
 */
export const WorkspaceSpendPanel: React.FC<WorkspaceSpendPanelProps> = ({ spend, onOpenRun }) => {
  const [expanded, setExpanded] = useState(false);

  if (spend.totals.runsCount === 0) return null;

  const boundsLabel = formatSpendBounds(spend.bounds);
  const { totals } = spend;

  return (
    <section aria-label="Workspace spend" className="mb-2.5" data-testid="workspace-spend-panel">
      <button
        type="button"
        onClick={() => setExpanded((previous) => !previous)}
        aria-expanded={expanded}
        className="flex w-full cursor-pointer items-center justify-between border-0 bg-transparent px-2 py-1 text-[11px] font-medium uppercase tracking-[0.04em] text-[var(--text-muted,#808080)] hover:text-[var(--text-strong,#161616)]"
      >
        <span className="inline-flex items-center gap-1.5">
          <span>Spend</span>
          <span
            data-testid="workspace-spend-summary-badge"
            className="rounded-full bg-[var(--surface-inset,#ededed)] px-1.5 py-0.2 text-[10px] font-semibold text-[var(--text-strong,#171717)] tabular-nums normal-case"
          >
            {totals.billedCostUsd !== undefined
              ? `${formatSpendUsd(totals.billedCostUsd)} billed`
              : totals.estimatedCostUsd !== undefined
                ? `~${formatSpendUsd(totals.estimatedCostUsd)}`
                : "Unpriced"}
          </span>
        </span>
        <span>{expanded ? "−" : "+"}</span>
      </button>

      <div className="mx-1 rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-2 text-[11px]">
        <div className="grid grid-cols-2 gap-x-2 gap-y-1">
          <div>
            <div className="text-[10px] text-[var(--text-muted,#808080)]">Tokens</div>
            <div
              data-testid="workspace-spend-total-tokens"
              className="font-medium text-[var(--text-strong,#171717)] tabular-nums"
            >
              {formatSpendTokens(totals.totalTokens)}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-[var(--text-muted,#808080)]">Estimated</div>
            <div
              data-testid="workspace-spend-estimated-usd"
              className="font-medium text-[var(--text-strong,#171717)] tabular-nums"
            >
              {totals.estimatedCostUsd !== undefined
                ? formatSpendUsd(totals.estimatedCostUsd)
                : "Unpriced"}
            </div>
          </div>
          {totals.billedCostUsd !== undefined && (
            <div>
              <div className="text-[10px] text-[var(--text-muted,#808080)]">Billed</div>
              <div
                data-testid="workspace-spend-billed-usd"
                className="font-medium text-[var(--text-strong,#171717)] tabular-nums"
              >
                {formatSpendUsd(totals.billedCostUsd)}
              </div>
            </div>
          )}
          {(totals.unpricedTokens > 0 || totals.unpricedRunsCount > 0) && (
            <div>
              <div className="text-[10px] text-[var(--text-muted,#808080)]">Unpriced</div>
              <div
                data-testid="workspace-spend-unpriced"
                className="font-medium text-[var(--text-weak,#5c5c5c)] tabular-nums"
              >
                {totals.unpricedTokens > 0
                  ? formatSpendTokens(totals.unpricedTokens)
                  : `${totals.unpricedRunsCount} ${totals.unpricedRunsCount === 1 ? "run" : "runs"}`}
              </div>
            </div>
          )}
        </div>

        {boundsLabel && (
          <div
            data-testid="workspace-spend-bounds"
            className="mt-1.5 border-t border-[var(--border-weak,rgba(0,0,0,0.06))] pt-1 text-[10px] text-[var(--text-weak,#5c5c5c)] tabular-nums"
          >
            <div>Bounds: {boundsLabel}</div>
            <div
              data-testid="workspace-spend-bounds-note"
              className="mt-0.5 text-[9.5px] text-[var(--text-muted,#808080)]"
            >
              Workspace defaults; individual runs (e.g., scheduled tasks) can override.
            </div>
          </div>
        )}

        {expanded && spend.entries.length > 0 && (
          <ol
            aria-label="Recent run spend"
            className="mt-2 space-y-1 border-t border-[var(--border-weak,rgba(0,0,0,0.06))] pt-1.5"
          >
            {spend.entries.slice(0, 8).map((entry) => (
              <li
                key={entry.id}
                className="flex items-center justify-between gap-1.5 text-[10.5px]"
              >
                <a
                  href={entry.deepLink}
                  onClick={(event) => {
                    if (!onOpenRun) return;
                    event.preventDefault();
                    onOpenRun(entry);
                  }}
                  className="min-w-0 flex-1 truncate text-[var(--text-strong,#171717)] hover:underline"
                  title={`${entry.role} · ${entry.conversationTitle} (${formatSpendDestination(entry)})`}
                >
                  {entry.role} · {entry.conversationTitle}
                </a>
                <span className="shrink-0 text-[var(--text-muted,#808080)] tabular-nums">
                  {formatSpendEntryAmount(entry)}
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
};
