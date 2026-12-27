import { useEffect, useState } from "react";
import { Check, ChevronRight, Circle, PanelRightOpen } from "lucide-react";
import type { ChatProgressTask } from "@charan-interiors/contracts";
import { formatTaskElapsed, type TaskPlanPresentation } from "./taskPlanLayout";

export interface TaskPlanProgressProps {
  tasks: readonly ChatProgressTask[];
  elapsedSeconds: number;
  isArchived?: boolean | undefined;
  defaultExpanded?: boolean | undefined;
  collapseAfterResponse?: boolean | undefined;
  /** Autonomous or user-selected presentation: Codex-style `"inline"` vs Antigravity `"panel"`. */
  presentation?: TaskPlanPresentation | undefined;
  /** True while the docked side panel is currently visible for these tasks. */
  isSidePanelOpen?: boolean | undefined;
  /** Opens these tasks in the docked right-side panel. */
  onOpenInPanel?: (() => void) | undefined;
}

export function TaskPlanStatusIcon({ status }: { status: ChatProgressTask["status"] }) {
  if (status === "completed") {
    return (
      <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center text-[var(--text-muted,#5c616a)]">
        <Check size={12.5} strokeWidth={2.2} aria-hidden="true" />
      </span>
    );
  }
  if (status === "in_progress") {
    return (
      <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">
        <span
          aria-label="In progress"
          className="h-[11px] w-[11px] rounded-full border-[1.7px] border-[color-mix(in_srgb,var(--text-muted,#5c616a)_30%,transparent)] border-t-[color-mix(in_srgb,var(--text-strong,#161616)_84%,var(--surface-base,#ffffff))] motion-safe:animate-spin"
        />
      </span>
    );
  }
  return (
    <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center text-[var(--text-muted,#5c616a)] opacity-55">
      <Circle size={11.5} strokeWidth={1.8} aria-hidden="true" />
    </span>
  );
}

/**
 * Quiet task progress presentation matching Sara's thinking block grammar.
 * Supports both `"inline"` (Codex-style collapsible hairline checklist) and
 * `"panel"` (Antigravity-style minimal chat status row linked to the docked side panel).
 */
export function TaskPlanProgress({
  tasks,
  elapsedSeconds,
  isArchived = false,
  defaultExpanded = false,
  collapseAfterResponse = false,
  presentation = "inline",
  isSidePanelOpen = false,
  onOpenInPanel,
}: TaskPlanProgressProps) {
  const [isExpanded, setIsExpanded] = useState(defaultExpanded);
  useEffect(() => {
    if (collapseAfterResponse) setIsExpanded(false);
  }, [collapseAfterResponse]);

  const completedCount = tasks.filter((t) => t.status === "completed").length;
  const totalCount = tasks.length;
  const allCompleted = totalCount > 0 && completedCount === totalCount;
  const elapsed = formatTaskElapsed(elapsedSeconds);
  const displaySeconds = Math.floor(Math.max(0, elapsedSeconds));
  const activeTask = tasks.find((task) => task.status === "in_progress") ?? tasks[completedCount];

  const isDockedActive = presentation === "panel" && !isArchived;

  if (isDockedActive) {
    return (
      <section
        aria-label="Task progress"
        data-testid="chat-task-progress"
        data-presentation="panel"
        className="chat-work-block min-w-0"
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            disabled={!onOpenInPanel}
            onClick={onOpenInPanel}
            className="group -ml-1.5 inline-flex min-h-6 min-w-0 max-w-full items-center gap-1.5 rounded-[6px] border-0 bg-transparent px-1.5 py-0.5 text-left text-[13px] font-medium leading-5 tracking-[-0.005em] text-[color-mix(in_srgb,var(--text-strong,#161616)_74%,var(--surface-base,#ffffff))] transition-colors enabled:cursor-pointer enabled:hover:bg-[color-mix(in_srgb,var(--text-strong,#161616)_4.5%,transparent)] enabled:hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring)]"
          >
            <span className="shrink-0 opencode-text-shimmer">Working</span>
            {activeTask && (
              <span className="min-w-0 truncate font-normal text-[var(--text-muted,#5c616a)] before:mr-1.5 before:opacity-60 before:content-['·']">
                {activeTask.title}
              </span>
            )}
            <span className="shrink-0 font-normal tabular-nums text-[var(--text-muted,#5c616a)] before:mr-1.5 before:opacity-60 before:content-['·']">
              {completedCount}/{totalCount}
            </span>
            <span
              role="timer"
              aria-label={`Elapsed time ${Math.floor(displaySeconds / 60)} minutes ${displaySeconds % 60} seconds`}
              className="shrink-0 text-[12px] font-normal tabular-nums text-[var(--text-muted,#5c616a)] before:mr-1.5 before:opacity-60 before:content-['·']"
            >
              {elapsed}
            </span>
            {!isSidePanelOpen && onOpenInPanel && (
              <ChevronRight
                size={13}
                strokeWidth={1.75}
                aria-hidden="true"
                className="shrink-0 text-[var(--text-muted,#5c616a)] opacity-75 transition-opacity group-hover:opacity-100"
              />
            )}
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label={isArchived ? "Task plan" : "Task progress"}
      data-testid="chat-task-progress"
      data-presentation="inline"
      className="chat-work-block min-w-0"
    >
      <div className="group/taskrow flex min-w-0 items-center gap-1">
        <button
          type="button"
          onClick={() => setIsExpanded((prev) => !prev)}
          aria-expanded={isExpanded}
          aria-label={isExpanded ? "Collapse tasks" : "Expand tasks"}
          className="group -ml-1.5 inline-flex min-h-6 min-w-0 max-w-full items-center gap-1.5 rounded-[6px] border-0 bg-transparent px-1.5 py-0.5 text-left text-[13px] font-medium leading-5 tracking-[-0.005em] text-[color-mix(in_srgb,var(--text-strong,#161616)_74%,var(--surface-base,#ffffff))] transition-colors cursor-pointer hover:bg-[color-mix(in_srgb,var(--text-strong,#161616)_4.5%,transparent)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring)]"
        >
          {isArchived || allCompleted ? (
            <>
              <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center text-[var(--text-muted,#5c616a)]">
                <Check size={12.5} strokeWidth={2.1} aria-hidden="true" />
              </span>
              <span className="min-w-0 truncate tabular-nums">
                {completedCount} of {totalCount} {totalCount === 1 ? "task" : "tasks"} completed
              </span>
            </>
          ) : (
            <>
              <span className="shrink-0 opencode-text-shimmer">Tasks</span>
              {activeTask && (
                <span className="min-w-0 truncate font-normal text-[var(--text-muted,#5c616a)] before:mr-1.5 before:opacity-60 before:content-['·']">
                  {activeTask.title}
                </span>
              )}
              <span className="shrink-0 font-normal tabular-nums text-[var(--text-muted,#5c616a)] before:mr-1.5 before:opacity-60 before:content-['·']">
                {completedCount}/{totalCount}
              </span>
              <span
                role="timer"
                aria-label={`Elapsed time ${Math.floor(displaySeconds / 60)} minutes ${displaySeconds % 60} seconds`}
                className="shrink-0 text-[12px] font-normal tabular-nums text-[var(--text-muted,#5c616a)] before:mr-1.5 before:opacity-60 before:content-['·']"
              >
                {elapsed}
              </span>
            </>
          )}
          <ChevronRight
            size={13}
            strokeWidth={1.75}
            aria-hidden="true"
            className={`shrink-0 text-[var(--text-muted,#5c616a)] opacity-75 transition-[transform,opacity] duration-150 group-hover:opacity-100 motion-reduce:transition-none ${isExpanded ? "rotate-90" : ""}`}
          />
        </button>

        {onOpenInPanel && (
          <button
            type="button"
            onClick={onOpenInPanel}
            aria-label="Open tasks in side panel"
            title="Open in side panel"
            className="hidden h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent text-[var(--text-muted,#5c616a)] opacity-0 transition-[opacity,background-color,color] hover:bg-[color-mix(in_srgb,var(--text-strong,#161616)_4.5%,transparent)] hover:text-[var(--text-strong,#161616)] group-hover/taskrow:opacity-75 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring)] lg:inline-flex"
          >
            <PanelRightOpen size={13} strokeWidth={1.7} aria-hidden="true" />
          </button>
        )}
      </div>

      <div
        className="chat-activity-collapse"
        data-open={isExpanded}
        aria-hidden={!isExpanded}
        inert={!isExpanded}
      >
        <div>
          <ol
            aria-live={isArchived ? "off" : "polite"}
            className="ml-0 mt-1.5 max-h-[min(40dvh,22rem)] list-none space-y-1 overflow-y-auto border-l border-[color-mix(in_srgb,var(--text-muted,#5c616a)_26%,transparent)] py-0 pl-3.5 pr-1 cool-scrollbar"
          >
            {tasks.map((task) => {
              const isCurrent = task.status === "in_progress";
              const isDone = task.status === "completed";
              return (
                <li
                  key={task.id}
                  aria-current={isCurrent ? "step" : undefined}
                  className="flex min-w-0 items-center gap-2 py-0 text-[12.5px] leading-5"
                >
                  <TaskPlanStatusIcon status={task.status} />
                  <span
                    className={`min-w-0 flex-1 break-words ${
                      isCurrent
                        ? "font-medium text-[color-mix(in_srgb,var(--text-strong,#161616)_88%,var(--surface-base,#ffffff))]"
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
        </div>
      </div>
    </section>
  );
}
