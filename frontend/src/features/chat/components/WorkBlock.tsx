import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import { ActivityTimeline } from "./ActivityTimeline";
import { currentStep, finishedStep, formatSeconds } from "./answerTimeline";
import type { LiveChatActivity } from "./thinkingProgress";

/** A step that comes and goes faster than this would only flicker. */
const MIN_LABEL_MS = 700;
/** Between two tools there is often a moment with nothing to report, not worth a new line. */
const IDLE_BEFORE_THINKING_MS = 1_200;
/** Quick answers need no clock. */
const SHOW_CLOCK_AFTER_SECONDS = 3;

type Step = { label: string; target?: string | undefined };

/** Follows `current`, but keeps each step on screen long enough to read. */
function useSteadyStep(current: Step | null, idleLabel: string): Step & { isIdle: boolean } {
  const isIdle = current === null;
  const { label, target } = current ?? { label: idleLabel };
  const [shown, setShown] = useState({ label, target, isIdle });
  const changedAt = useRef(0);
  useEffect(() => {
    if (shown.label === label && shown.target === target) return;
    let wait = Math.max(0, changedAt.current + MIN_LABEL_MS - Date.now());
    if (isIdle && !shown.isIdle) wait = IDLE_BEFORE_THINKING_MS;
    // The same step, now with its details, is not a new one.
    if (shown.label === label) wait = 0;
    const timer = window.setTimeout(() => {
      changedAt.current = Date.now();
      setShown({ label, target, isIdle });
    }, wait);
    return () => window.clearTimeout(timer);
  }, [label, target, isIdle, shown]);
  return shown;
}

function Clock({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((now - since) / 1_000));
  if (seconds < SHOW_CLOCK_AFTER_SECONDS) return null;
  return (
    <span
      role="timer"
      className="shrink-0 text-[12px] font-normal tabular-nums text-[var(--text-muted,#5c616a)] before:mr-1.5 before:opacity-60 before:content-['·']"
    >
      {formatSeconds(seconds)}
    </span>
  );
}

/** Keeps the newest line of a thought in view while it is being written. */
function useFollowBottom(isFollowing: boolean) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = box.current;
    const content = node?.firstElementChild;
    if (!isFollowing || !node || !content || typeof ResizeObserver === "undefined") return;
    const follow = () => {
      node.dataset["overflowing"] = String(node.scrollHeight > node.clientHeight);
      node.scrollTop = node.scrollHeight;
    };
    follow();
    const observer = new ResizeObserver(follow);
    observer.observe(content);
    return () => observer.disconnect();
  }, [isFollowing]);
  return box;
}

export interface WorkBlockProps {
  activities: readonly LiveChatActivity[];
  /** Sara is still on this: nothing has been written after it, and the run is going. */
  isActive: boolean;
  /** The first stretch of work in the answer, which starts when the question is sent. */
  isFirst: boolean;
  /** Said when no step is under way, such as "Planning the lesson". */
  statusLabel?: string | undefined;
  runStartedAt?: number | undefined;
}

/**
 * One stretch of work inside an answer: thinking, tools, or both. While it goes on, a single line
 * says what is happening and the thinking shows below it; when it is over, it folds into that line.
 */
export function WorkBlock({
  activities,
  isActive,
  isFirst,
  statusLabel,
  runStartedAt,
}: WorkBlockProps) {
  const [choice, setChoice] = useState<boolean | null>(null);
  const live = useSteadyStep(currentStep(activities), statusLabel || "Thinking");
  const step = isActive ? live : finishedStep(activities, isFirst);

  const hasThoughtText = activities.some((activity) => Boolean(activity.text?.trim()));
  const hasDetails = activities.some((activity) => activity.input || activity.output);
  const toolCount = activities.filter((activity) => activity.kind === "tool").length;
  // The line above names one step, so the others are listed below it while the work goes on.
  const hasOtherSteps = isActive && toolCount > (live.isIdle ? 0 : 1);
  const hasBody = hasThoughtText || hasDetails || toolCount > 1 || hasOtherSteps;
  const isOpen = hasBody && (choice ?? (isActive && (hasThoughtText || hasOtherSteps)));
  // Until the reader opens it, only the last few lines show, also while it folds away.
  const isPreview = choice === null;
  const startedAfterMs = isFirst ? 0 : activities[0]?.startedAtMs;
  const startedAt =
    runStartedAt === undefined || startedAfterMs === undefined
      ? undefined
      : runStartedAt + startedAfterMs;
  const box = useFollowBottom(isPreview && isOpen);

  return (
    <section
      aria-label="Sara's work"
      data-testid="chat-work-block"
      data-state={isActive ? "active" : "done"}
      className="chat-work-block min-w-0"
    >
      <button
        type="button"
        disabled={!hasBody}
        onClick={() => setChoice(!isOpen)}
        {...(hasBody ? { "aria-expanded": isOpen } : {})}
        className="group -ml-1.5 inline-flex min-h-6 min-w-0 max-w-full items-center gap-1.5 rounded-[6px] border-0 bg-transparent px-1.5 py-0.5 text-left text-[13px] font-medium leading-5 tracking-[-0.005em] text-[color-mix(in_srgb,var(--text-strong,#161616)_74%,var(--surface-base,#ffffff))] transition-colors enabled:cursor-pointer enabled:hover:bg-[color-mix(in_srgb,var(--text-strong,#161616)_4.5%,transparent)] enabled:hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring)]"
      >
        <span
          className={`${step.target ? "shrink-0" : "min-w-0 truncate"} inline-flex items-center gap-2 ${isActive ? "opencode-text-shimmer" : ""}`}
        >
          {isActive && (
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--text-strong,#161616)] opacity-75 motion-safe:animate-pulse"
            />
          )}
          {step.label}
        </span>
        {step.target && (
          <span className="min-w-0 truncate font-normal text-[var(--text-muted,#5c616a)] before:mr-1.5 before:opacity-60 before:content-['·']">
            {step.target}
          </span>
        )}
        {isActive && startedAt !== undefined && <Clock since={startedAt} />}
        {hasBody && (
          <ChevronRight
            size={13}
            strokeWidth={1.75}
            aria-hidden="true"
            className={`shrink-0 text-[var(--text-muted,#5c616a)] opacity-75 transition-[transform,opacity] duration-150 group-hover:opacity-100 motion-reduce:transition-none ${isOpen ? "rotate-90" : ""}`}
          />
        )}
      </button>
      {hasBody && (
        <div
          className="chat-activity-collapse"
          data-open={isOpen}
          aria-hidden={!isOpen}
          inert={!isOpen}
        >
          <div>
            <div
              ref={box}
              className={`mt-1.5 cool-scrollbar ${isPreview ? "chat-work-preview" : "chat-work-expanded"}`}
              data-testid="chat-work-body"
            >
              <ActivityTimeline activities={activities} />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
