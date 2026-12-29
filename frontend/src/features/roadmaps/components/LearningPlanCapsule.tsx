import React, { useEffect, useRef, useState } from "react";
import { ChevronRight, ChevronUp } from "lucide-react";
import type { LearningPlanProgressOverview } from "../services/learningPlanProgress";
import { formatRoadmapPercent } from "./RoadmapStickyHeader";

export interface LearningPlanCapsuleProps {
  overview: LearningPlanProgressOverview;
  onJumpToTopic: (roadmapId: string, nodeId: string) => void;
  onOpenPlan: () => void;
}

export const LearningPlanCapsule: React.FC<LearningPlanCapsuleProps> = ({
  overview,
  onJumpToTopic,
  onOpenPlan,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) {
        setIsOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [isOpen]);

  if (overview.totalTracks === 0) return null;

  const primaryTrack = overview.tracks.find((track) => track.category === "role");
  const effectiveTopics = Math.max(0, overview.totalTopics - overview.skippedTopics);
  const ratio = effectiveTopics > 0 ? Math.min(1, overview.completedTopics / effectiveTopics) : 0;
  const circumference = 2 * Math.PI * 5.5;
  const dashOffset = circumference * (1 - ratio);

  return (
    <div
      data-component="session-activity-chips"
      data-testid="learning-plan-capsule"
      className="fixed bottom-5 right-5 z-30 flex justify-end"
    >
      <div ref={rootRef} className="relative inline-flex max-w-full">
        {isOpen && (
          <div
            role="dialog"
            aria-label="Next up in your learning plan"
            data-testid="learning-plan-capsule-popover"
            data-component="session-activity-panel"
            className="absolute bottom-full right-0 z-30 mb-2 w-max min-w-[290px] max-w-[min(400px,calc(100vw-32px))] rounded-[10px] border-0 bg-white p-1.5 shadow-[0_6px_20px_rgba(0,0,0,0.10),0_1px_3px_rgba(0,0,0,0.06)] animate-in fade-in slide-in-from-bottom-1 duration-150"
          >
            <div className="flex items-center justify-between px-2 py-1.5">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-neutral-500">
                Next up · {overview.totalTracks} {overview.totalTracks === 1 ? "track" : "tracks"}
              </span>
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  onOpenPlan();
                }}
                className="cursor-pointer rounded px-1.5 py-0.5 text-[11px] font-medium text-neutral-600 transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-neutral-950"
              >
                View plan
              </button>
            </div>

            {overview.nextUpQueue.length > 0 ? (
              <ul className="space-y-0.5">
                {overview.nextUpQueue.map((item) => (
                  <li key={`${item.roadmapId}::${item.nodeId}`}>
                    <button
                      type="button"
                      data-testid="learning-plan-next-up-row"
                      onClick={() => {
                        setIsOpen(false);
                        onJumpToTopic(item.roadmapId, item.nodeId);
                      }}
                      className="group flex min-h-8 w-full min-w-0 cursor-pointer items-center gap-3 rounded-[6px] px-2 py-1.5 text-left transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] focus-visible:bg-[var(--surface-inset,#f2f2f2)] focus-visible:outline-none [@media(hover:none)]:min-h-11"
                    >
                      <span
                        aria-hidden="true"
                        className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border ${
                          item.status === "in_progress"
                            ? "border-neutral-900"
                            : "border-neutral-300"
                        }`}
                      >
                        {item.status === "in_progress" && (
                          <span className="h-1.5 w-1.5 rounded-full bg-neutral-900" />
                        )}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[13px] font-[530] leading-5 tracking-[-0.04px] text-[var(--text-strong,#161616)]">
                        {item.title}
                      </span>
                      <span className="max-w-[38%] shrink-0 truncate text-[12px] font-[440] leading-5 tracking-[-0.04px] text-[var(--text-weak,#5c5c5c)]">
                        {item.roadmapTitle}
                      </span>
                      <span className="-translate-x-1 flex w-0 shrink-0 items-center justify-center overflow-hidden text-[var(--text-muted,#808080)] opacity-0 transition-[width,margin,opacity,transform] duration-150 group-hover:w-3.5 group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:w-3.5 group-focus-visible:translate-x-0 group-focus-visible:opacity-100 [@media(hover:none)]:w-3.5 [@media(hover:none)]:translate-x-0 [@media(hover:none)]:opacity-100">
                        <ChevronRight size={13} aria-hidden="true" />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-2 py-2 text-[12.5px] text-neutral-600">
                All topics in your selected plan are complete.
              </p>
            )}
          </div>
        )}

        <button
          ref={triggerRef}
          type="button"
          aria-expanded={isOpen}
          aria-haspopup="dialog"
          data-testid="learning-plan-capsule-trigger"
          onClick={() => setIsOpen((prev) => !prev)}
          className="inline-flex h-8 max-w-full cursor-pointer items-center gap-2 rounded-[8px] border-0 bg-[var(--surface-inset,#f2f2f2)] px-2.5 text-[13px] font-[530] leading-5 tracking-[-0.04px] text-[var(--text-strong,#161616)] shadow-[0_2px_10px_rgba(0,0,0,0.06)] transition-colors hover:bg-[var(--surface-raised,#eaeaea)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 16 16"
            aria-hidden="true"
            className="shrink-0 -rotate-90"
          >
            <circle cx="8" cy="8" r="5.5" fill="none" stroke="var(--border-weak, #d4d4d4)" strokeWidth="1.75" />
            <circle
              cx="8"
              cy="8"
              r="5.5"
              fill="none"
              stroke="var(--text-strong, #161616)"
              strokeWidth="1.75"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              strokeLinecap="round"
            />
          </svg>
          <span className="truncate">{primaryTrack ? primaryTrack.title : "My plan"}</span>
          <span className="shrink-0 text-[12px] font-[440] text-[var(--text-weak,#5c5c5c)] tabular-nums">
            {overview.completedTopics}/{effectiveTopics} ·{" "}
            {formatRoadmapPercent(overview.completedTopics, overview.percent)}
          </span>
          <ChevronUp
            size={13}
            aria-hidden="true"
            className={`shrink-0 text-[var(--text-weak,#5c5c5c)] transition-transform duration-150 ${
              isOpen ? "rotate-180" : ""
            }`}
          />
        </button>
      </div>
    </div>
  );
};
