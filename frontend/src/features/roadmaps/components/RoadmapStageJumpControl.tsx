import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, List } from "lucide-react";
import type { RoadmapProgressMap, RoadmapTreeSection } from "../services/roadmapProgressStore";
import {
  buildRoadmapStageOutline,
  type RoadmapOutlineEntry,
} from "../services/roadmapStageOutline";

export function useRoadmapOutline(
  sections: readonly RoadmapTreeSection[],
  progress: RoadmapProgressMap
): RoadmapOutlineEntry[] {
  return useMemo(() => buildRoadmapStageOutline(sections, progress), [sections, progress]);
}

export function scrollToRoadmapAnchor(anchorId: string): void {
  if (typeof document === "undefined") return;
  const target = Array.from(
    document.querySelectorAll<HTMLElement>("[data-roadmap-anchor-id]")
  ).find((element) => element.dataset.roadmapAnchorId === anchorId);
  target?.scrollIntoView({ behavior: "smooth", block: "start" });
}

export interface RoadmapStageJumpControlProps {
  outline: readonly RoadmapOutlineEntry[];
}

export const RoadmapStageJumpControl: React.FC<RoadmapStageJumpControlProps> = ({ outline }) => {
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

  if (outline.length < 2) return null;

  return (
    <div ref={rootRef} className="relative inline-flex">
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        data-testid="roadmap-stage-jump-trigger"
        onClick={() => setIsOpen((prev) => !prev)}
        className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--surface-inset,#f2f2f2)] px-2.5 text-[12px] font-[530] leading-4 tracking-[-0.04px] text-[var(--text-strong,#161616)] transition-colors hover:bg-[var(--surface-raised,#eaeaea)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500"
      >
        <List size={13} aria-hidden="true" className="text-[var(--text-weak,#5c5c5c)]" />
        <span className="hidden sm:inline">Sections</span>
        <span className="text-[11px] font-[440] text-[var(--text-weak,#5c5c5c)] tabular-nums">
          {outline.length}
        </span>
        <ChevronDown
          size={12}
          aria-hidden="true"
          className={`text-[var(--text-weak,#5c5c5c)] transition-transform duration-150 ${
            isOpen ? "rotate-180" : ""
          }`}
        />
      </button>

      {isOpen && (
        <div
          role="dialog"
          aria-label="Jump to roadmap section"
          data-testid="roadmap-stage-jump-popover"
          className="absolute right-0 top-full z-50 mt-1.5 max-h-[min(380px,65vh)] w-[min(320px,calc(100vw-32px))] overflow-y-auto rounded-[10px] border-0 bg-white p-1.5 shadow-[0_6px_20px_rgba(0,0,0,0.10),0_1px_3px_rgba(0,0,0,0.06)] animate-in fade-in slide-in-from-top-1 duration-150"
        >
          <div className="px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-neutral-500">
            Jump to stage
          </div>
          <ul className="space-y-0.5">
            {outline.map((entry) => {
              const isComplete = entry.total > 0 && entry.completed === entry.total;
              return (
                <li key={entry.anchorId}>
                  <button
                    type="button"
                    data-testid="roadmap-stage-jump-item"
                    onClick={() => {
                      setIsOpen(false);
                      scrollToRoadmapAnchor(entry.anchorId);
                    }}
                    className="flex min-h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-[6px] px-2 py-1.5 text-left transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] focus-visible:bg-[var(--surface-inset,#f2f2f2)] focus-visible:outline-none [@media(hover:none)]:min-h-11"
                  >
                    <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[12.5px] font-[530] leading-5 tracking-[-0.04px] text-[var(--text-strong,#161616)]">
                      {isComplete && (
                        <Check size={12} strokeWidth={2.4} className="shrink-0 text-neutral-900" />
                      )}
                      <span className="truncate">{entry.label}</span>
                    </span>
                    <span className="shrink-0 text-[11px] font-[440] text-[var(--text-weak,#5c5c5c)] tabular-nums">
                      {entry.completed}/{entry.total}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
};
