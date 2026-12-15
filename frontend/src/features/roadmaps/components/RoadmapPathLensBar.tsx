import React, { useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import { computeVisibleLensNodeIds, type RoadmapPathLensMode } from "../services/roadmapPathLens";
import type { RoadmapTopicStatus, RoadmapTreeSection } from "../services/roadmapProgressStore";

const LENS_OPTIONS: ReadonlyArray<{ id: RoadmapPathLensMode; label: string }> = [
  { id: "all", label: "All" },
  { id: "essential", label: "Essential" },
  { id: "remaining", label: "Remaining" },
  { id: "in_progress", label: "Active" },
  { id: "completed", label: "Done" },
];

export function useRoadmapPathLens(
  sections: readonly RoadmapTreeSection[],
  getStatus: (nodeId: string) => RoadmapTopicStatus
) {
  const [lens, setLens] = useState<RoadmapPathLensMode>("all");
  const [treeQuery, setTreeQuery] = useState("");

  const result = useMemo(
    () => computeVisibleLensNodeIds(sections, getStatus, lens, treeQuery),
    [sections, getStatus, lens, treeQuery]
  );

  const isNodeDimmed = (nodeId: string): boolean =>
    result.isFiltered && !result.visibleIds.has(nodeId);

  const resetLens = () => {
    setLens("all");
    setTreeQuery("");
  };

  return {
    lens,
    setLens,
    treeQuery,
    setTreeQuery,
    isFiltered: result.isFiltered,
    directMatchCount: result.directMatchCount,
    totalCount: result.totalCount,
    isNodeDimmed,
    resetLens,
  };
}

export interface RoadmapPathLensBarProps {
  lens: RoadmapPathLensMode;
  onChangeLens: (lens: RoadmapPathLensMode) => void;
  treeQuery: string;
  onChangeTreeQuery: (query: string) => void;
  isFiltered: boolean;
  directMatchCount: number;
  totalCount: number;
  onReset: () => void;
}

export const RoadmapPathLensBar: React.FC<RoadmapPathLensBarProps> = ({
  lens,
  onChangeLens,
  treeQuery,
  onChangeTreeQuery,
  isFiltered,
  directMatchCount,
  totalCount,
  onReset,
}) => (
  <div
    data-testid="roadmap-path-lens-bar"
    className="mt-6 flex flex-col gap-2.5 border-t border-neutral-100 pt-5 sm:flex-row sm:items-center sm:justify-between"
  >
    <div
      role="tablist"
      aria-label="Filter roadmap focus"
      className="inline-flex h-8 w-fit flex-wrap items-center gap-0.5 rounded-[8px] bg-[var(--surface-inset,#f2f2f2)] p-0.5"
    >
      {LENS_OPTIONS.map((option) => {
        const active = lens === option.id;
        return (
          <button
            key={option.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChangeLens(option.id)}
            className={`h-7 cursor-pointer rounded-[6px] px-2.5 text-[12px] leading-4 tracking-[-0.04px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500 ${
              active
                ? "bg-neutral-900 font-[530] text-white"
                : "font-[440] text-[var(--text-weak,#5c5c5c)] hover:text-[var(--text-strong,#161616)]"
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>

    <div className="flex items-center gap-2">
      {isFiltered && (
        <span
          data-testid="roadmap-lens-count"
          className={`font-mono text-[11px] tabular-nums ${
            directMatchCount === 0 ? "text-neutral-700" : "text-neutral-500"
          }`}
        >
          {directMatchCount === 0 ? "0 matches" : `${directMatchCount}/${totalCount}`}
        </span>
      )}
      <label className="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-[8px] bg-[var(--surface-inset,#f2f2f2)] px-2.5 text-neutral-500 transition-colors focus-within:bg-neutral-200/70 focus-within:text-neutral-950 sm:w-[210px] sm:flex-none">
        <Search size={13} aria-hidden="true" className="shrink-0" />
        <input
          type="search"
          value={treeQuery}
          onChange={(event) => onChangeTreeQuery(event.target.value)}
          placeholder="Filter topics in map"
          aria-label="Filter topics in map"
          className="min-w-0 flex-1 bg-transparent text-[12px] text-[var(--text-strong,#161616)] placeholder:text-neutral-400 focus:outline-none [&::-webkit-search-cancel-button]:hidden"
        />
        {treeQuery && (
          <button
            type="button"
            aria-label="Clear topic filter"
            onClick={() => onChangeTreeQuery("")}
            className="inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded text-neutral-400 hover:bg-white hover:text-neutral-900"
          >
            <X size={12} aria-hidden="true" />
          </button>
        )}
      </label>
      {isFiltered && (
        <button
          type="button"
          onClick={onReset}
          className={`h-8 cursor-pointer rounded-[8px] px-2.5 text-[12px] font-medium transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-neutral-950 ${
            directMatchCount === 0
              ? "text-neutral-900 underline underline-offset-2"
              : "text-neutral-600"
          }`}
        >
          Reset
        </button>
      )}
    </div>
  </div>
);
