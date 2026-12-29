import React from "react";
import { Check } from "lucide-react";

interface OpenCodeQuestionCardProps {
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}

/**
 * Two-layer stacked OpenCode Question Dock container: raised white question card above a
 * seamlessly tucked #fafafa action footer (`dock-prompt[data-kind="question"]`).
 */
export const OpenCodeQuestionCard: React.FC<OpenCodeQuestionCardProps> = ({
  children,
  footer,
  className = "",
}) => {
  return (
    <div className={`isolate flex flex-col ${className}`} data-opencode-question-card="true">
      <div className="relative z-[1] flex min-h-0 flex-col gap-3 rounded-[10px] bg-[var(--surface-base,#ffffff)] px-3.5 py-2.5 pb-3 shadow-[0_0_0_0.5px_rgba(0,0,0,0.12),0_1px_2px_-1px_rgba(0,0,0,0.08),0_2px_4px_0_rgba(0,0,0,0.04)]">
        {children}
      </div>
      {footer ? (
        <div className="relative z-0 -mt-[9px] flex flex-wrap items-center justify-between gap-2 rounded-b-[10px] border-[0.5px] border-[var(--border-weak,rgba(0,0,0,0.10))] bg-[var(--surface-raised,#fafafa)] px-2 pt-[16px] pb-[8px]">
          {footer}
        </div>
      ) : null}
    </div>
  );
};

interface OpenCodeQuestionMarkProps {
  picked: boolean;
  multi?: boolean;
}

/**
 * 16px circular radio (or 4px-rounded checkbox) matching OpenCode's `--v2-blue-600` fill & inner dot.
 */
export const OpenCodeQuestionMark: React.FC<OpenCodeQuestionMarkProps> = ({
  picked,
  multi = false,
}) => {
  return (
    <span
      aria-hidden="true"
      className={`mt-[2px] inline-flex size-[16px] shrink-0 items-center justify-center transition-all ${
        multi ? "rounded-[4px]" : "rounded-full"
      } ${
        picked
          ? "bg-[var(--accent-brand,#3b5cf6)] shadow-none"
          : "bg-[var(--surface-base,#ffffff)] shadow-[inset_0_0_0_0.5px_var(--border-weak,rgba(0,0,0,0.20))]"
      }`}
    >
      {multi ? (
        picked ? (
          <Check size={11} strokeWidth={2.5} className="text-white" />
        ) : null
      ) : (
        <span
          className={`size-[6px] rounded-full bg-white shadow-[0_0.5px_1px_rgba(0,0,0,0.18)] transition-opacity ${
            picked ? "opacity-100" : "opacity-0"
          }`}
        />
      )}
    </span>
  );
};

interface OpenCodeQuestionOptionProps {
  label: string;
  description?: string;
  picked: boolean;
  multi?: boolean;
  shortcutNumber?: number;
  disabled?: boolean;
  onClick: () => void;
}

/**
 * Borderless-feel 0.5px-hairline OpenCode answer option row with left radio/checkbox mark,
 * 13px/440 Inter text, optional 12px muted description, and right keybind hint.
 */
export const OpenCodeQuestionOption: React.FC<OpenCodeQuestionOptionProps> = ({
  label,
  description,
  picked,
  multi = false,
  shortcutNumber,
  disabled = false,
  onClick,
}) => {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={picked}
      aria-keyshortcuts={shortcutNumber && shortcutNumber <= 9 ? String(shortcutNumber) : undefined}
      onClick={onClick}
      className={`group flex w-full items-start gap-2 rounded-[6px] border-0 p-[10px] text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#7698fd)] disabled:cursor-not-allowed disabled:opacity-50 ${
        picked
          ? "bg-[var(--surface-inset,#f2f2f2)] shadow-[0_0_0_0.5px_rgba(0,0,0,0.12),0_1px_2px_-1px_rgba(0,0,0,0.08),0_2px_4px_0_rgba(0,0,0,0.04)]"
          : "bg-[var(--surface-base,#ffffff)] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.10)] hover:bg-[var(--surface-raised,#fafafa)]"
      }`}
    >
      <OpenCodeQuestionMark picked={picked} multi={multi} />
      <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
        <span className="text-[13px] font-[440] leading-[1.4] tracking-[-0.04px] text-[var(--text-strong,#161616)] [overflow-wrap:anywhere]">
          <bdi>{label}</bdi>
        </span>
        {description ? (
          <span className="text-[12px] font-[440] leading-[1.35] tracking-[0.05px] text-[var(--text-weak,#5c5c5c)] [overflow-wrap:anywhere]">
            <bdi>{description}</bdi>
          </span>
        ) : null}
      </span>
      {shortcutNumber && shortcutNumber <= 9 ? (
        <span
          aria-hidden="true"
          className={`inline-flex h-[20px] min-w-[20px] shrink-0 items-center justify-center self-center rounded-[5px] px-1.5 text-[10px] font-[440] tabular-nums transition-colors ${
            picked
              ? "bg-[var(--surface-base,#ffffff)] text-[var(--text-weak,#5c5c5c)] shadow-[inset_0_0_0_0.5px_var(--border-weak,rgba(0,0,0,0.12))]"
              : "bg-[var(--surface-raised,#fafafa)] text-[var(--text-muted,#808080)] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.08)]"
          }`}
        >
          {shortcutNumber}
        </span>
      ) : null}
    </button>
  );
};

interface OpenCodeQuestionProgressProps {
  total: number;
  currentIndex: number;
  isAnswered: (index: number) => boolean;
  onSelectStep: (index: number) => void;
  disabled?: boolean;
}

/**
 * Compact 14px x 2px OpenCode question progress bars in the top-right card header.
 */
export const OpenCodeQuestionProgress: React.FC<OpenCodeQuestionProgressProps> = ({
  total,
  currentIndex,
  isAnswered,
  onSelectStep,
  disabled = false,
}) => {
  if (total <= 1) return null;
  return (
    <div className="flex shrink-0 items-center gap-[2px]" role="group" aria-label="Question steps">
      {Array.from({ length: total }, (_, index) => {
        const active = index === currentIndex;
        const answered = isAnswered(index);
        return (
          <button
            key={index}
            type="button"
            disabled={disabled}
            onClick={() => onSelectStep(index)}
            aria-label={`Question ${index + 1}`}
            aria-current={active ? "step" : undefined}
            className="inline-flex size-[20px] shrink-0 items-center justify-center rounded-[4px] border-0 bg-transparent p-0 transition-colors hover:bg-black/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#7698fd)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <span
              aria-hidden="true"
              className={`h-[2px] w-[14px] transition-colors ${
                active
                  ? "bg-[var(--text-weak,#5c5c5c)]"
                  : answered
                    ? "bg-[var(--accent-brand,#3b5cf6)]"
                    : "bg-[var(--border-weak,#dbdbdb)]"
              }`}
            />
          </button>
        );
      })}
    </div>
  );
};

export const OPENCODE_QUESTION_GHOST_BTN =
  "inline-flex items-center justify-center rounded-[6px] border-0 bg-transparent px-2.5 py-1.5 text-[13px] font-[530] text-[var(--text-weak,#5c5c5c)] transition-colors hover:bg-black/[0.04] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#7698fd)] disabled:cursor-not-allowed disabled:opacity-45";

export const OPENCODE_QUESTION_NEUTRAL_BTN =
  "inline-flex items-center justify-center rounded-[6px] border-0 bg-[var(--surface-base,#ffffff)] px-3 py-1.5 text-[13px] font-[530] text-[var(--text-strong,#161616)] shadow-[0_0_0_0.5px_rgba(0,0,0,0.14),0_1px_1.5px_0_rgba(0,0,0,0.10)] transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#7698fd)] disabled:cursor-not-allowed disabled:bg-[var(--surface-inset,#f2f2f2)] disabled:text-[var(--text-muted,#808080)] disabled:shadow-none";

export const OPENCODE_QUESTION_CONTRAST_BTN =
  "inline-flex items-center justify-center rounded-[6px] border-0 bg-[var(--text-strong,#242424)] px-3 py-1.5 text-[13px] font-[530] text-[var(--surface-base,#ffffff)] shadow-[0_0_0_0.5px_rgba(0,0,0,0.14),0_1px_1.5px_0_rgba(0,0,0,0.10)] transition-colors hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#7698fd)] disabled:cursor-not-allowed disabled:bg-[var(--surface-inset,#f2f2f2)] disabled:text-[var(--text-muted,#808080)] disabled:shadow-none";
