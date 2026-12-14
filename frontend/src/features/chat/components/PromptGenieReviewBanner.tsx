import React from "react";
import { AlertCircle, X } from "lucide-react";

export interface PromptGenieReviewBannerProps {
  visible: boolean;
  error: string | null;
  presetLabel: string | null;
  notes: readonly string[];
  originalDraft: string | null;
  showingOriginalPreview: boolean;
  isUpgrading: boolean;
  onToggleOriginalPreview: () => void;
  onReroll: () => void;
  onRevertToOriginal: () => void;
  onDismiss: () => void;
  onOpenProviders?: () => void;
}

export const PromptGenieReviewBanner: React.FC<PromptGenieReviewBannerProps> = ({
  visible,
  error,
  presetLabel,
  notes,
  originalDraft,
  showingOriginalPreview,
  isUpgrading,
  onToggleOriginalPreview,
  onReroll,
  onRevertToOriginal,
  onDismiss,
  onOpenProviders,
}) => {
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
          <AlertCircle size={13} strokeWidth={1.9} className="shrink-0 text-red-600" />
          <span className="truncate">{error}</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {looksLikeKeyError && onOpenProviders && (
            <button
              type="button"
              onClick={onOpenProviders}
              className="rounded-[3px] border border-red-200 bg-white px-2 py-0.5 text-[11px] font-medium text-red-900 hover:bg-red-50 transition-colors cursor-pointer"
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
      className="mx-3 mt-2.5 mb-1 rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-3 py-2 text-[11.5px] text-[var(--text-weak,#5c5c5c)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 font-medium text-[var(--text-strong,#161616)]">
            Prompt upgraded
          </span>
          {presetLabel && (
            <span className="shrink-0 rounded-full bg-[var(--surface-inset,#ededed)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-weak,#5c5c5c)]">
              {presetLabel}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {originalDraft !== null && (
            <button
              type="button"
              data-testid="prompt-genie-toggle-original"
              aria-pressed={showingOriginalPreview}
              onClick={onToggleOriginalPreview}
              className={`inline-flex h-6 cursor-pointer items-center rounded-full border-0 px-2 text-[11px] font-medium transition-colors ${
                showingOriginalPreview
                  ? "bg-[var(--surface-inset,#e8e8e8)] text-[var(--text-strong,#161616)]"
                  : "bg-transparent text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)]"
              }`}
            >
              Original
            </button>
          )}

          <button
            type="button"
            data-testid="prompt-genie-reroll"
            disabled={isUpgrading}
            onClick={onReroll}
            className="inline-flex h-6 cursor-pointer items-center rounded-full border-0 bg-transparent px-2 text-[11px] font-medium text-[var(--text-weak,#5c5c5c)] transition-colors hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)] disabled:opacity-40"
          >
            Re-roll
          </button>

          <button
            type="button"
            data-testid="prompt-genie-revert"
            onClick={onRevertToOriginal}
            className="inline-flex h-6 cursor-pointer items-center rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-base,#ffffff)] px-2.5 text-[11px] font-medium text-[var(--text-strong,#161616)] transition-colors hover:bg-[var(--surface-inset,#f2f2f2)]"
          >
            Revert
          </button>

          <button
            type="button"
            data-testid="prompt-genie-dismiss"
            aria-label="Dismiss upgrade banner"
            onClick={onDismiss}
            className="ml-0.5 flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-muted,#808080)] transition-colors hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)]"
          >
            <X size={12} strokeWidth={2} />
          </button>
        </div>
      </div>

      {notes.length > 0 && (
        <p className="mt-1 truncate text-[11px] leading-4 text-[var(--text-muted,#808080)]">
          {notes[0]}
        </p>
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
