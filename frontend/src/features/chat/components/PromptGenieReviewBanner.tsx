import React, { useMemo } from "react";
import { AlertCircle, X } from "lucide-react";
import type { PromptGenieClarificationChip, PromptGenieUsage } from "@charan-interiors/contracts";
import { computePromptDiff } from "../state/promptGenieDiff";

export interface PromptGenieReviewBannerProps {
  visible: boolean;
  error: string | null;
  presetLabel: string | null;
  notes: readonly string[];
  improvementTags?: readonly string[];
  clarifications?: readonly PromptGenieClarificationChip[];
  swarmStructured?: boolean;
  usage?: PromptGenieUsage | null;
  originalDraft: string | null;
  upgradedDraft?: string | null;
  showingOriginalPreview: boolean;
  showingDiffView?: boolean;
  isUpgrading: boolean;
  onToggleOriginalPreview: () => void;
  onToggleDiffView?: () => void;
  onApplyClarification?: (chip: PromptGenieClarificationChip) => void;
  onCompareOutputs?: () => void;
  onReroll: () => void;
  onRevertToOriginal: () => void;
  onDismiss: () => void;
  onOpenProviders?: () => void;
}

function formatUsageMeta(usage: PromptGenieUsage | null | undefined): string | null {
  if (!usage) return null;
  const parts: string[] = [];
  const totalTokens =
    usage.totalTokens ??
    (usage.inputTokens !== undefined || usage.outputTokens !== undefined
      ? (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0)
      : undefined);
  if (typeof totalTokens === "number" && totalTokens > 0) {
    parts.push(`${totalTokens.toLocaleString()} tok`);
  }
  if (typeof usage.latencyMs === "number" && usage.latencyMs >= 0) {
    parts.push(
      usage.latencyMs >= 1000
        ? `${(usage.latencyMs / 1000).toFixed(1)}s`
        : `${Math.round(usage.latencyMs)}ms`
    );
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

export const PromptGenieReviewBanner: React.FC<PromptGenieReviewBannerProps> = ({
  visible,
  error,
  presetLabel,
  notes,
  improvementTags = [],
  clarifications = [],
  swarmStructured = false,
  usage = null,
  originalDraft,
  upgradedDraft = null,
  showingOriginalPreview,
  showingDiffView = false,
  isUpgrading,
  onToggleOriginalPreview,
  onToggleDiffView,
  onApplyClarification,
  onCompareOutputs,
  onReroll,
  onRevertToOriginal,
  onDismiss,
  onOpenProviders,
}) => {
  const diffSegments = useMemo(() => {
    if (!showingDiffView || originalDraft === null || upgradedDraft === null) return [];
    return computePromptDiff(originalDraft, upgradedDraft);
  }, [showingDiffView, originalDraft, upgradedDraft]);

  const usageMeta = formatUsageMeta(usage);

  if (!visible && !error) return null;

  if (error) {
    const looksLikeKeyError = /api key|provider|byok|401|missing/i.test(error);
    return (
      <div
        role="alert"
        data-testid="prompt-genie-error-banner"
        className="mx-3 mt-2.5 mb-1 flex items-center justify-between gap-2 rounded-[4px] border border-red-200/80 bg-red-50/70 px-2.5 py-1.5 text-[11.5px] text-red-900"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <AlertCircle size={13} strokeWidth={1.9} className="shrink-0 text-red-700" />
          <span className="truncate">{error}</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {looksLikeKeyError && onOpenProviders && (
            <button
              type="button"
              onClick={onOpenProviders}
              className="rounded-[3px] border border-rose-500/30 bg-[var(--surface-base,#ffffff)] px-2 py-0.5 text-[11px] font-medium text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer"
            >
              Connect API key
            </button>
          )}
          <button
            type="button"
            aria-label="Dismiss Prompt Refine error"
            onClick={onDismiss}
            className="flex h-5 w-5 items-center justify-center rounded-[3px] border-0 bg-transparent text-red-700 hover:bg-red-100/70 cursor-pointer"
          >
            <X size={12} strokeWidth={2} />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="prompt-genie-review-banner"
      className="mx-3 mt-2 mb-0.5 rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.07))] bg-[var(--surface-inset,#f5f5f5)]/55 px-2.5 py-1.5 text-[11px] text-[var(--text-weak,#5c5c5c)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="shrink-0 font-medium text-[var(--text-strong,#161616)]">Refined</span>
          {presetLabel && (
            <span className="shrink-0 text-[10.5px] text-[var(--text-muted,#808080)]">
              {presetLabel}
            </span>
          )}
          {swarmStructured && (
            <span
              data-testid="prompt-genie-review-swarm-badge"
              className="shrink-0 text-[10.5px] font-medium text-[var(--text-weak,#5c5c5c)]"
            >
              · Swarm-structured
            </span>
          )}
          {usageMeta && (
            <span
              data-testid="prompt-genie-usage-meta"
              className="shrink-0 text-[10.5px] tabular-nums text-[var(--text-muted,#808080)]"
            >
              · {usageMeta}
            </span>
          )}
          {improvementTags.length > 0 && (
            <span className="hidden sm:inline-flex items-center gap-1 text-[10.5px] text-[var(--text-muted,#808080)]">
              <span>·</span>
              {improvementTags.slice(0, 3).map((tag, idx) => (
                <React.Fragment key={tag}>
                  {idx > 0 && <span aria-hidden="true">/</span>}
                  <span data-testid="prompt-genie-improvement-tag">{tag}</span>
                </React.Fragment>
              ))}
            </span>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-0.5">
          {originalDraft !== null && upgradedDraft !== null && onToggleDiffView && (
            <button
              type="button"
              data-testid="prompt-genie-toggle-diff"
              aria-pressed={showingDiffView}
              onClick={onToggleDiffView}
              className={`inline-flex h-5.5 cursor-pointer items-center rounded-md border-0 px-1.5 text-[10.5px] font-medium transition-colors ${
                showingDiffView
                  ? "bg-[var(--surface-base,#ffffff)] text-[var(--text-strong,#161616)]"
                  : "bg-transparent text-[var(--text-muted,#808080)] hover:text-[var(--text-strong,#161616)]"
              }`}
            >
              Diff
            </button>
          )}

          {originalDraft !== null && (
            <button
              type="button"
              data-testid="prompt-genie-toggle-original"
              aria-pressed={showingOriginalPreview}
              onClick={onToggleOriginalPreview}
              className={`inline-flex h-5.5 cursor-pointer items-center rounded-md border-0 px-1.5 text-[10.5px] font-medium transition-colors ${
                showingOriginalPreview
                  ? "bg-[var(--surface-base,#ffffff)] text-[var(--text-strong,#161616)]"
                  : "bg-transparent text-[var(--text-muted,#808080)] hover:text-[var(--text-strong,#161616)]"
              }`}
            >
              Original
            </button>
          )}

          {originalDraft !== null &&
            upgradedDraft !== null &&
            originalDraft.trim() !== upgradedDraft.trim() &&
            onCompareOutputs && (
              <button
                type="button"
                data-testid="prompt-genie-bakeoff"
                disabled={isUpgrading}
                title="Compare Original vs Upgraded outputs side-by-side"
                onClick={onCompareOutputs}
                className="inline-flex h-5.5 cursor-pointer items-center rounded-md border-0 bg-transparent px-1.5 text-[10.5px] font-medium text-[var(--text-muted,#808080)] transition-colors hover:text-[var(--text-strong,#161616)] disabled:opacity-40"
              >
                Bake-off
              </button>
            )}

          <button
            type="button"
            data-testid="prompt-genie-reroll"
            disabled={isUpgrading}
            onClick={onReroll}
            className="inline-flex h-5.5 cursor-pointer items-center rounded-md border-0 bg-transparent px-1.5 text-[10.5px] font-medium text-[var(--text-muted,#808080)] transition-colors hover:text-[var(--text-strong,#161616)] disabled:opacity-40"
          >
            Re-roll
          </button>

          <button
            type="button"
            data-testid="prompt-genie-revert"
            onClick={onRevertToOriginal}
            className="inline-flex h-5.5 cursor-pointer items-center rounded-md border-0 bg-transparent px-1.5 text-[10.5px] font-medium text-[var(--text-weak,#5c5c5c)] transition-colors hover:text-[var(--text-strong,#161616)]"
          >
            Revert
          </button>

          <button
            type="button"
            data-testid="prompt-genie-dismiss"
            aria-label="Dismiss upgrade banner"
            onClick={onDismiss}
            className="ml-0.5 flex h-5.5 w-5.5 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-muted,#808080)] transition-colors hover:text-[var(--text-strong,#161616)]"
          >
            <X size={11} strokeWidth={2} />
          </button>
        </div>
      </div>

      {notes.length > 0 && improvementTags.length === 0 && (
        <p className="mt-1 truncate text-[10.5px] leading-4 text-[var(--text-muted,#808080)]">
          {notes[0]}
        </p>
      )}

      {clarifications.length > 0 && onApplyClarification && (
        <div
          data-testid="prompt-genie-clarifications"
          className="mt-1.5 flex flex-wrap items-center gap-1"
        >
          {clarifications.slice(0, 3).map((chip) => (
            <button
              key={chip.id}
              type="button"
              disabled={isUpgrading}
              data-testid={`prompt-genie-clarification-chip-${chip.id}`}
              title={chip.suggestion}
              onClick={() => onApplyClarification(chip)}
              className="inline-flex h-5.5 cursor-pointer items-center rounded-md border-0 bg-[var(--surface-base,#ffffff)]/70 px-2 text-[10.5px] font-medium text-[var(--text-weak,#5c5c5c)] transition-colors hover:bg-[var(--surface-base,#ffffff)] hover:text-[var(--text-strong,#161616)] disabled:opacity-40"
            >
              {chip.label}
            </button>
          ))}
        </div>
      )}

      {showingDiffView && originalDraft !== null && upgradedDraft !== null && (
        <div
          data-testid="prompt-genie-diff-view"
          className="mt-2 rounded-md border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base,#ffffff)] px-2.5 py-1.5 text-[11.5px] leading-[18px] text-[var(--text-strong,#161616)] whitespace-pre-wrap max-h-40 overflow-y-auto select-text"
        >
          <div className="mb-1 text-[10px] font-medium uppercase tracking-[0.04em] text-[var(--text-muted,#808080)]">
            Original ↔ Upgraded diff
          </div>
          <div>
            {diffSegments.map((segment, index) => {
              if (segment.kind === "removed") {
                return (
                  <span
                    key={index}
                    data-diff-kind="removed"
                    className="rounded-[2px] bg-red-50 px-0.5 text-red-700 line-through decoration-red-400/80"
                  >
                    {segment.text}
                  </span>
                );
              }
              if (segment.kind === "added") {
                return (
                  <span
                    key={index}
                    data-diff-kind="added"
                    className="rounded-[2px] bg-emerald-50 px-0.5 text-emerald-800"
                  >
                    {segment.text}
                  </span>
                );
              }
              return <React.Fragment key={index}>{segment.text}</React.Fragment>;
            })}
          </div>
        </div>
      )}

      {showingOriginalPreview && originalDraft !== null && (
        <div
          data-testid="prompt-genie-original-preview"
          className="mt-2 rounded-md border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base,#ffffff)] px-2.5 py-1.5 text-[11.5px] leading-[17px] text-[var(--text-weak,#5c5c5c)] whitespace-pre-wrap max-h-28 overflow-y-auto select-text"
        >
          <div className="mb-0.5 text-[10px] font-medium uppercase tracking-[0.04em] text-[var(--text-muted,#808080)]">
            Original draft
          </div>
          {originalDraft}
        </div>
      )}
    </div>
  );
};
