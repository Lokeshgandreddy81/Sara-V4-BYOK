import React, { useEffect, useRef, useState } from "react";
import { formatGoalTokens, type GoalState, type GoalStatus } from "@charan-interiors/contracts";
import { AlertCircle, CheckCircle2, Pause, Pencil, Play, Timer, X } from "lucide-react";

export interface GoalStatusBarProps {
  goal?: GoalState | null | undefined;
  isDrafting?: boolean | undefined;
  notice?: string | null | undefined;
  disabled?: boolean | undefined;
  onCancelDraft?: (() => void) | undefined;
  onPause?: (() => void) | undefined;
  onResume?: (() => void) | undefined;
  onEdit?: ((objective: string) => void) | undefined;
  onClear?: (() => void) | undefined;
  onContinue?: (() => void) | undefined;
}

const STATUS_META: Record<GoalStatus, { label: string; dotClass: string; pillClass: string }> = {
  active: {
    label: "Active",
    dotClass: "bg-[var(--sara-emerald-text,#059669)]",
    pillClass:
      "bg-[var(--sara-emerald-bg,rgba(16,185,129,0.12))] text-[var(--sara-emerald-text,#047857)]",
  },
  paused: {
    label: "Paused",
    dotClass: "bg-[var(--sara-amber-text,#d97706)]",
    pillClass:
      "bg-[var(--sara-amber-bg,rgba(245,158,11,0.12))] text-[var(--sara-amber-text,#b45309)]",
  },
  complete: {
    label: "Complete",
    dotClass: "bg-[var(--sara-emerald-text,#059669)]",
    pillClass:
      "bg-[var(--sara-emerald-bg,rgba(16,185,129,0.14))] text-[var(--sara-emerald-text,#047857)]",
  },
  blocked: {
    label: "Blocked",
    dotClass: "bg-[var(--sara-rose-text,#e11d48)]",
    pillClass: "bg-[var(--sara-rose-bg,rgba(244,63,94,0.12))] text-[var(--sara-rose-text,#be123c)]",
  },
  budget_limited: {
    label: "Budget limit",
    dotClass: "bg-[var(--sara-amber-text,#d97706)]",
    pillClass:
      "bg-[var(--sara-amber-bg,rgba(245,158,11,0.14))] text-[var(--sara-amber-text,#b45309)]",
  },
};

/**
 * Codex-parity persistent thread `/goal` strip rendered above the chat composer.
 * Shows the durable objective, status pill, turn/token counters, and inline lifecycle controls.
 */
export const GoalStatusBar: React.FC<GoalStatusBarProps> = ({
  goal,
  isDrafting = false,
  notice,
  disabled = false,
  onCancelDraft,
  onPause,
  onResume,
  onEdit,
  onClear,
  onContinue,
}) => {
  const [editing, setEditing] = useState(false);
  const [draftObjective, setDraftObjective] = useState(goal?.objective ?? "");
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setDraftObjective(goal?.objective ?? "");
    setEditing(false);
  }, [goal?.id, goal?.objective]);

  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  if (isDrafting) {
    return (
      <div data-testid="goal-drafting-pill" className="flex items-center px-4 pt-3 pb-1">
        <button
          type="button"
          data-testid="goal-draft-cancel"
          onClick={onCancelDraft}
          aria-label="Cancel goal mode"
          title="Exit goal mode"
          className="goal-inline-prefix inline-flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-[13px] font-medium leading-[20px] transition-opacity hover:opacity-75"
        >
          <Timer size={14} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
          <span>goal</span>
          <span
            className="goal-inline-divider ml-0.5 h-[14px] w-[1px] shrink-0"
            aria-hidden="true"
          />
        </button>
      </div>
    );
  }

  if (!goal) return null;

  const statusMeta = STATUS_META[goal.status];
  const tokenSummary = goal.budgetTokens
    ? `${formatGoalTokens(goal.tokensUsed)} / ${formatGoalTokens(goal.budgetTokens)} tok`
    : `${formatGoalTokens(goal.tokensUsed)} tok`;
  const turnSummary = `${goal.turnsUsed} ${goal.turnsUsed === 1 ? "turn" : "turns"}`;

  const saveEdit = () => {
    const trimmed = draftObjective.trim();
    if (!trimmed) return;
    onEdit?.(trimmed);
    setEditing(false);
  };

  return (
    <div
      data-testid="goal-status-bar"
      data-goal-status={goal.status}
      className="mx-3 mt-2.5 rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-2"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span
          data-testid="goal-status-pill"
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ${statusMeta.pillClass}`}
        >
          {goal.status === "complete" ? (
            <CheckCircle2 size={11} strokeWidth={2.2} aria-hidden="true" />
          ) : goal.status === "blocked" ? (
            <AlertCircle size={11} strokeWidth={2.2} aria-hidden="true" />
          ) : (
            <span className={`size-1.5 rounded-full ${statusMeta.dotClass}`} aria-hidden="true" />
          )}
          <span>Goal · {statusMeta.label}</span>
        </span>

        {editing ? (
          <form
            className="flex min-w-[180px] flex-1 items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              saveEdit();
            }}
          >
            <input
              ref={inputRef}
              type="text"
              data-testid="goal-edit-input"
              value={draftObjective}
              onChange={(e) => setDraftObjective(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.stopPropagation();
                  setDraftObjective(goal.objective);
                  setEditing(false);
                }
              }}
              aria-label="Edit goal objective"
              className="h-6 min-w-0 flex-1 rounded-md border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-base,#ffffff)] px-2 text-[12px] text-[var(--text-strong,#161616)] outline-none focus:border-[var(--theme-focus-ring,#3b5cf6)]"
            />
            <button
              type="submit"
              data-testid="goal-edit-save"
              className="h-6 shrink-0 cursor-pointer rounded-md border-0 bg-[var(--text-strong,#161616)] px-2 text-[11px] font-medium text-[var(--surface-base,#ffffff)] hover:opacity-90"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => {
                setDraftObjective(goal.objective);
                setEditing(false);
              }}
              className="h-6 shrink-0 cursor-pointer rounded-md border-0 bg-transparent px-1.5 text-[11px] text-[var(--text-muted,#737373)] hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)]"
            >
              Cancel
            </button>
          </form>
        ) : (
          <span
            data-testid="goal-objective-text"
            title={goal.objective}
            className="min-w-0 flex-1 truncate text-[12px] font-medium text-[var(--text-strong,#161616)]"
          >
            {goal.objective}
          </span>
        )}

        <span
          data-testid="goal-counters"
          className="shrink-0 text-[11px] font-medium tabular-nums text-[var(--text-muted,#737373)]"
        >
          {turnSummary} · {tokenSummary}
        </span>

        {!editing && (
          <div className="flex shrink-0 items-center gap-0.5">
            {goal.status === "active" && onPause && (
              <button
                type="button"
                data-testid="goal-pause-button"
                disabled={disabled}
                onClick={onPause}
                title="Pause goal (/goal pause)"
                aria-label="Pause goal"
                className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-1.5 text-[11px] font-medium text-[var(--text-weak,#52525b)] transition-colors hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Pause size={11} strokeWidth={2.1} aria-hidden="true" />
                <span>Pause</span>
              </button>
            )}
            {(goal.status === "paused" ||
              goal.status === "blocked" ||
              goal.status === "budget_limited") &&
              (onContinue || onResume) && (
                <button
                  type="button"
                  data-testid="goal-resume-button"
                  disabled={disabled}
                  onClick={onContinue ?? onResume}
                  title="Resume goal (/goal resume)"
                  aria-label="Resume goal"
                  className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-1.5 text-[11px] font-medium text-[var(--text-strong,#161616)] transition-colors hover:bg-[var(--surface-inset,#ededed)] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Play size={11} strokeWidth={2.1} aria-hidden="true" />
                  <span>Resume</span>
                </button>
              )}
            {onEdit && (
              <button
                type="button"
                data-testid="goal-edit-button"
                disabled={disabled}
                onClick={() => setEditing(true)}
                title="Edit goal (/goal edit)"
                aria-label="Edit goal"
                className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-muted,#737373)] transition-colors hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Pencil size={11.5} strokeWidth={2} aria-hidden="true" />
              </button>
            )}
            {onClear && (
              <button
                type="button"
                data-testid="goal-clear-button"
                disabled={disabled}
                onClick={onClear}
                title="Clear goal (/goal clear)"
                aria-label="Clear goal"
                className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-muted,#737373)] transition-colors hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <X size={12} strokeWidth={2.1} aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </div>

      {(goal.lastNote || notice) && (
        <p
          data-testid="goal-note"
          className="m-0 mt-1 truncate pl-0.5 text-[11px] text-[var(--text-muted,#737373)]"
          title={notice ?? goal.lastNote}
        >
          {notice ?? goal.lastNote}
        </p>
      )}
    </div>
  );
};
