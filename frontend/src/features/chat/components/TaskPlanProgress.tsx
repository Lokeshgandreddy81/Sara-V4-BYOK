import React, { useEffect, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import type { ChatProgressTask } from "@charan-interiors/contracts";

interface TaskPlanProgressProps {
  tasks: readonly ChatProgressTask[];
  elapsedSeconds: number;
  isArchived?: boolean;
  defaultExpanded?: boolean;
  collapseAfterResponse?: boolean;
}

export function TaskPlanProgress({
  tasks,
  elapsedSeconds,
  isArchived = false,
  defaultExpanded = false,
  collapseAfterResponse = false,
}: TaskPlanProgressProps) {
  const [isExpanded, setIsExpanded] = useState(defaultExpanded);
  useEffect(() => {
    if (collapseAfterResponse) setIsExpanded(false);
  }, [collapseAfterResponse]);
  const displaySeconds = Math.floor(elapsedSeconds);
  const elapsed = `${String(Math.floor(displaySeconds / 60)).padStart(2, "0")}:${String(
    displaySeconds % 60
  ).padStart(2, "0")}`;

  const completedCount = tasks.filter((t) => t.status === "completed").length;
  const totalCount = tasks.length;
  const progressPercent = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
  const activeTask = tasks.find((task) => task.status === "in_progress") ?? tasks[completedCount];

  return (
    <section
      aria-label={isArchived ? "Task plan" : "Task progress"}
      data-testid="chat-task-progress"
      className={`w-full bg-transparent p-4 select-text sm:p-5 ${
        isArchived ? "" : "transition-all duration-200 animate-in fade-in slide-in-from-bottom-2"
      }`}
    >
      {/* Header */}
      <header className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="shrink-0 text-sm font-semibold text-neutral-950">
              {isArchived ? "Task plan" : "Tasks"}
            </span>
            {activeTask && !isArchived && (
              <>
                <span className="text-neutral-300">·</span>
                <span className="truncate text-[12px] text-neutral-500 font-normal">
                  {activeTask.title}
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="inline-flex items-center gap-1 rounded-full border-0 bg-[var(--surface-inset,#f2f2f2)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-weak,#5c5c5c)] tabular-nums">
            <span className="font-semibold text-[var(--text-strong,#161616)]">
              {completedCount}
            </span>
            <span className="text-[var(--text-muted,#808080)]">of</span>
            <span>{totalCount} steps</span>
          </span>
          {!isArchived && (
            <span
              role="timer"
              aria-label={`Elapsed time ${Math.floor(displaySeconds / 60)} minutes ${displaySeconds % 60} seconds`}
              className="font-mono text-[11px] tabular-nums text-[var(--text-muted,#808080)]"
            >
              {elapsed}
            </span>
          )}
          <button
            type="button"
            onClick={() => setIsExpanded((prev) => !prev)}
            className="flex h-8 w-8 items-center justify-center rounded-full border-0 bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-weak,#5c5c5c)] transition-colors hover:bg-[var(--surface-raised,#e8e8e8)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 cursor-pointer"
            aria-expanded={isExpanded}
            aria-label={isExpanded ? "Collapse tasks" : "Expand tasks"}
            title={isExpanded ? "Collapse tasks" : "Expand tasks"}
          >
            <ChevronDown
              size={13}
              aria-hidden="true"
              className={`transition-transform duration-200 motion-reduce:transition-none ${isExpanded ? "rotate-180" : ""}`}
            />
          </button>
        </div>
      </header>

      {/* Micro Progress Bar */}
      <div
        role="progressbar"
        aria-label="Task completion progress"
        aria-valuenow={progressPercent}
        aria-valuemin={0}
        aria-valuemax={100}
        className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-neutral-100"
      >
        <div
          className="h-full rounded-full bg-neutral-900 transition-all duration-300 ease-out motion-reduce:transition-none"
          style={{ width: `${progressPercent}%` }}
        />
      </div>

      {/* Task List */}
      <div className="chat-activity-collapse" data-open={isExpanded} aria-hidden={!isExpanded}>
        <div>
          <ol
            className="mt-3 max-h-[min(44dvh,24rem)] space-y-1.5 overflow-y-auto pr-1"
            aria-live={isArchived ? "off" : "polite"}
          >
            {tasks.map((task, index) => {
              const isCurrent = task.status === "in_progress";
              const isDone = task.status === "completed";

              return (
                <li
                  key={task.id}
                  aria-current={isCurrent ? "step" : undefined}
                  className={`flex min-h-9 items-center gap-3 border-b border-[var(--border-weak)] px-2 py-1.5 transition-colors ${
                    isCurrent
                      ? "border-l-2 border-l-[var(--text-strong)] text-[var(--text-strong,#161616)] font-[530]"
                      : isDone
                        ? "text-[var(--text-muted,#808080)] font-[440]"
                        : "text-[var(--text-weak,#5c5c5c)] font-[440]"
                  }`}
                >
                  {/* Status Indicator Icon */}
                  <div className="flex h-4 w-4 shrink-0 items-center justify-center">
                    {isDone ? (
                      <span className="flex h-5 w-5 items-center justify-center rounded-full border-0 bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-strong,#161616)]">
                        <Check size={11} strokeWidth={2.5} />
                      </span>
                    ) : isCurrent ? (
                      <span
                        className="h-2 w-2 rounded-full bg-[var(--accent-brand)]"
                        aria-label="In progress"
                      />
                    ) : (
                      <span className="flex h-3.5 w-3.5 items-center justify-center rounded-full border-0 bg-[var(--surface-inset,#f2f2f2)] text-[9px] font-mono text-[var(--text-muted,#808080)] tabular-nums">
                        {index + 1}
                      </span>
                    )}
                  </div>

                  <span
                    className={`min-w-0 flex-1 text-[13px] leading-5 tracking-[-0.04px] ${
                      isDone
                        ? "line-through text-[var(--text-muted,#808080)] decoration-[var(--text-muted)]"
                        : ""
                    }`}
                  >
                    {task.title}
                  </span>

                  {isCurrent && (
                    <span className="shrink-0 rounded-[5px] border border-[var(--border-weak)] bg-[var(--surface-raised,#fafafa)] px-2 py-0.5 text-[11px] font-[440] text-[var(--text-weak,#5c5c5c)]">
                      In progress
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    </section>
  );
}
