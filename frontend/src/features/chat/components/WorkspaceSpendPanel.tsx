import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { WorkspaceSpendDashboard, WorkspaceSpendEntry } from "@charan-interiors/contracts";
import {
  formatSpendDestination,
  formatSpendEntryAmount,
  formatSpendTokens,
  formatSpendUsd,
} from "../state/workspaceSpend";

export interface WorkspaceSpendPanelProps {
  spend: WorkspaceSpendDashboard;
  onOpenRun?: (entry: WorkspaceSpendEntry) => void;
  defaultOpen?: boolean;
}

function formatCompactTokens(tokens: number): string {
  if (tokens >= 1_000_000 && tokens % 1_000_000 === 0) {
    return `${tokens / 1_000_000}M tok`;
  }
  if (tokens >= 1000 && tokens % 1000 === 0) {
    return `${tokens / 1000}k tok`;
  }
  return `${tokens.toLocaleString()} tok`;
}

/**
 * Compact sidebar spend trigger with a centered modal for recorded token usage,
 * estimated/billed USD, run limits, and recent run breakdown.
 */
export const WorkspaceSpendPanel: React.FC<WorkspaceSpendPanelProps> = ({
  spend,
  onOpenRun,
  defaultOpen = false,
}) => {
  const [open, setOpen] = useState(defaultOpen);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [open]);

  if (spend.totals.runsCount === 0) return null;
  if (
    !defaultOpen &&
    spend.totals.billedCostUsd === undefined &&
    spend.totals.estimatedCostUsd !== undefined &&
    spend.totals.estimatedCostUsd < 0.01
  ) {
    return null;
  }

  const { totals, bounds } = spend;
  const summaryLabel =
    totals.billedCostUsd !== undefined
      ? `${formatSpendUsd(totals.billedCostUsd)} billed`
      : totals.estimatedCostUsd !== undefined
        ? `~${formatSpendUsd(totals.estimatedCostUsd)}`
        : "Unpriced";

  const isConfiguredBounds =
    bounds?.costSource === "configured" || bounds?.tokensSource === "configured";

  const modalContent = open ? (
    <div
      data-chat-surface="opencode"
      role="dialog"
      aria-modal="true"
      aria-label="Workspace spend"
      data-testid="workspace-spend-modal"
      onClick={() => setOpen(false)}
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/25 p-4 backdrop-blur-[1px]"
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-[480px] flex-col overflow-hidden rounded-[8px] bg-[var(--surface-base,#ffffff)] shadow-[0_0_0_0.5px_rgba(0,0,0,0.14),0_20px_50px_rgba(0,0,0,0.18)]"
      >
        <div className="flex items-center justify-between border-b border-[var(--border-weak,rgba(0,0,0,0.08))] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <h2 className="text-[14.5px] font-semibold text-[var(--text-strong,#161616)]">
              Workspace Spend
            </h2>
            <span
              data-testid="workspace-spend-modal-badge"
              className="rounded-full bg-[var(--surface-inset,#ededed)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--text-strong,#171717)] tabular-nums"
            >
              {summaryLabel}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close spend modal"
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-muted,#808080)] hover:bg-neutral-100 hover:text-[var(--text-strong,#161616)]"
          >
            ✕
          </button>
        </div>

        <div className="space-y-3.5 overflow-y-auto px-5 py-4 text-[12px]">
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-3 py-2.5">
              <div className="text-[11px] text-[var(--text-muted,#808080)]">Tokens</div>
              <div
                data-testid="workspace-spend-total-tokens"
                className="mt-0.5 text-[14.5px] font-semibold text-[var(--text-strong,#171717)] tabular-nums"
              >
                {formatSpendTokens(totals.totalTokens)}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-3 py-2.5">
              <div className="text-[11px] text-[var(--text-muted,#808080)]">Estimated</div>
              <div
                data-testid="workspace-spend-estimated-usd"
                className="mt-0.5 text-[14.5px] font-semibold text-[var(--text-strong,#171717)] tabular-nums"
              >
                {totals.estimatedCostUsd !== undefined
                  ? formatSpendUsd(totals.estimatedCostUsd)
                  : "Unpriced"}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-3 py-2.5">
              <div className="text-[11px] text-[var(--text-muted,#808080)]">Billed</div>
              {totals.billedCostUsd !== undefined ? (
                <div
                  data-testid="workspace-spend-billed-usd"
                  className="mt-0.5 text-[14.5px] font-semibold text-[var(--text-strong,#171717)] tabular-nums"
                >
                  {formatSpendUsd(totals.billedCostUsd)}
                </div>
              ) : (
                <div className="mt-0.5 text-[14.5px] font-semibold text-[var(--text-muted,#808080)] tabular-nums">
                  —
                </div>
              )}
            </div>
          </div>

          {(totals.unpricedTokens > 0 || totals.unpricedRunsCount > 0) && (
            <div className="flex items-center justify-between rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-3 py-2 text-[11.5px]">
              <span className="font-medium text-[var(--text-muted,#808080)]">Unpriced usage</span>
              <span
                data-testid="workspace-spend-unpriced"
                className="font-medium text-[var(--text-weak,#5c5c5c)] tabular-nums"
              >
                {totals.unpricedTokens > 0
                  ? formatSpendTokens(totals.unpricedTokens)
                  : `${totals.unpricedRunsCount} ${totals.unpricedRunsCount === 1 ? "run" : "runs"}`}
              </span>
            </div>
          )}

          {bounds && (
            <div
              data-testid="workspace-spend-bounds"
              className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-3 py-2 text-[11.5px]"
            >
              <div className="flex items-center gap-2">
                <span className="font-medium text-[var(--text-muted,#808080)]">Limits</span>
                <span className="font-medium text-[var(--text-strong,#171717)] tabular-nums">
                  ${bounds.maxRunCostUsd.toFixed(2)} / run ·{" "}
                  {formatCompactTokens(bounds.maxRunTokens)} / run
                  {bounds.maxUnpricedRunTokens &&
                    ` · ${formatCompactTokens(bounds.maxUnpricedRunTokens)} / run unpriced`}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {bounds.hardDollarMode && (
                  <span className="rounded-full bg-[var(--surface-inset,#ededed)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-strong,#171717)]">
                    Hard-dollar
                  </span>
                )}
                <span className="rounded-full bg-[var(--surface-inset,#ededed)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-weak,#5c5c5c)]">
                  {isConfiguredBounds ? "Configured" : "Default"}
                </span>
              </div>
            </div>
          )}

          {spend.entries.length > 0 && (
            <div>
              <div className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted,#808080)]">
                Recent runs
              </div>
              <ol
                aria-label="Recent run spend"
                className="divide-y divide-[var(--border-weak,rgba(0,0,0,0.06))] overflow-hidden rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.08))]"
              >
                {spend.entries.slice(0, 8).map((entry) => (
                  <li
                    key={entry.id}
                    className="flex items-center justify-between gap-2 bg-[var(--surface-base,#ffffff)] px-3 py-2 text-[11.5px]"
                  >
                    <a
                      href={entry.deepLink}
                      onClick={(event) => {
                        if (!onOpenRun) return;
                        event.preventDefault();
                        setOpen(false);
                        onOpenRun(entry);
                      }}
                      className="min-w-0 flex-1 truncate font-medium text-[var(--text-strong,#171717)] hover:underline"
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
            </div>
          )}
        </div>
      </div>
    </div>
  ) : null;

  return (
    <section aria-label="Workspace spend" className="mb-2.5" data-testid="workspace-spend-panel">
      <button
        type="button"
        onClick={() => setOpen((previous) => !previous)}
        aria-expanded={open}
        data-testid="workspace-spend-toggle"
        className="flex w-full cursor-pointer items-center justify-between border-0 bg-transparent px-2 py-1 text-[11px] font-medium uppercase tracking-[0.04em] text-[var(--text-muted,#808080)] hover:text-[var(--text-strong,#161616)]"
      >
        <span className="inline-flex items-center gap-1.5">
          <span>Spend</span>
          <span
            data-testid="workspace-spend-summary-badge"
            className="rounded-full bg-[var(--surface-inset,#ededed)] px-1.5 py-0.2 text-[10px] font-semibold text-[var(--text-strong,#171717)] tabular-nums normal-case"
          >
            {summaryLabel}
          </span>
        </span>
        <span>{open ? "−" : "+"}</span>
      </button>
      {modalContent &&
        (typeof document !== "undefined"
          ? createPortal(modalContent, document.body)
          : modalContent)}
    </section>
  );
};
