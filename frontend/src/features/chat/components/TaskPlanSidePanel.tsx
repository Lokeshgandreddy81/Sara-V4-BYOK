import { ListChecks, PanelRightClose, X } from "lucide-react";
import type { ChatProgressTask } from "@charan-interiors/contracts";
import { TaskPlanStatusIcon } from "./TaskPlanProgress";
import { formatTaskElapsed } from "./taskPlanLayout";

export interface TaskPlanSidePanelProps {
  tasks: readonly ChatProgressTask[];
  elapsedSeconds: number;
  isArchived?: boolean | undefined;
  onMoveInline?: (() => void) | undefined;
  onClose: () => void;
}

/**
 * Antigravity-style docked right-side Tasks panel (Option B).
 * Desktop (>= lg): sleek 300px split column beside chat.
 * Narrow screens: full-height slide-over drawer when manually opened.
 */
export function TaskPlanSidePanel({
  tasks,
  elapsedSeconds,
  isArchived = false,
  onMoveInline,
  onClose,
}: TaskPlanSidePanelProps) {
  const completedCount = tasks.filter((t) => t.status === "completed").length;
  const totalCount = tasks.length;
  const progressPercent = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
  const allCompleted = totalCount > 0 && completedCount === totalCount;
  const elapsed = formatTaskElapsed(elapsedSeconds);

  return (
    <aside
      role="region"
      aria-label="Tasks panel"
      data-testid="task-plan-side-panel"
      className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[320px] flex-col border-l border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] text-[var(--text-strong,#161616)] shadow-[0_12px_40px_-12px_rgba(0,0,0,0.12)] lg:static lg:z-auto lg:w-[296px] lg:max-w-none lg:shrink-0 lg:shadow-none"
    >
      <header className="flex shrink-0 items-center justify-between gap-2 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <ListChecks
            size={14}
            strokeWidth={1.8}
            aria-hidden="true"
            className="shrink-0 text-[var(--text-muted,#5c616a)]"
          />
          <h2 className="m-0 text-[13px] font-medium tracking-[-0.01em] text-[var(--text-strong,#161616)]">
            Tasks
          </h2>
          <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted,#5c616a)]">
            {completedCount}/{totalCount}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {onMoveInline && (
            <button
              type="button"
              onClick={onMoveInline}
              aria-label="Show tasks inline"
              title="Show inline in chat"
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent text-[var(--text-muted,#5c616a)] transition-colors hover:bg-[color-mix(in_srgb,var(--text-strong,#161616)_5%,transparent)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring)]"
            >
              <PanelRightClose size={13.5} strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close tasks panel"
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent text-[var(--text-muted,#5c616a)] transition-colors hover:bg-[color-mix(in_srgb,var(--text-strong,#161616)_5%,transparent)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring)]"
          >
            <X size={14} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div
        role="progressbar"
        aria-label="Task completion progress"
        aria-valuenow={progressPercent}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-[2px] w-full shrink-0 bg-[color-mix(in_srgb,var(--text-muted,#5c616a)_18%,transparent)]"
      >
        <div
          className="h-full bg-[color-mix(in_srgb,var(--text-strong,#161616)_72%,var(--surface-base,#ffffff))] transition-[width] duration-300 ease-out motion-reduce:transition-none"
          style={{ width: `${progressPercent}%` }}
        />
      </div>

      <ol
        aria-live={isArchived ? "off" : "polite"}
        className="m-0 min-h-0 flex-1 list-none space-y-2 overflow-y-auto px-4 py-3.5 cool-scrollbar"
      >
        {tasks.map((task) => {
          const isCurrent = task.status === "in_progress" && !isArchived;
          const isDone = task.status === "completed";
          const displayStatus =
            isArchived && task.status === "in_progress" ? "pending" : task.status;
          return (
            <li
              key={task.id}
              aria-current={isCurrent ? "step" : undefined}
              className="flex min-w-0 items-start gap-2.5 text-[12.5px] leading-[1.45]"
            >
              <span className="mt-[2px] shrink-0">
                <TaskPlanStatusIcon status={displayStatus} />
              </span>
              <span
                className={`min-w-0 flex-1 break-words ${
                  isCurrent
                    ? "font-medium text-[var(--text-strong,#161616)]"
                    : isDone
                      ? "font-normal text-[var(--text-muted,#5c616a)]"
                      : "font-normal text-[color-mix(in_srgb,var(--text-muted,#5c616a)_82%,var(--surface-base,#ffffff))]"
                }`}
              >
                {task.title}
              </span>
            </li>
          );
        })}
      </ol>

      <footer className="flex shrink-0 items-center justify-between border-t border-[var(--border-weak,rgba(0,0,0,0.08))] px-4 py-2.5 text-[11px] text-[var(--text-muted,#5c616a)] tabular-nums">
        <span>{allCompleted ? "Completed" : isArchived ? "Ended" : "Elapsed"}</span>
        <span className="font-mono">
          {allCompleted || isArchived ? `${completedCount} of ${totalCount}` : elapsed}
        </span>
      </footer>
    </aside>
  );
}
