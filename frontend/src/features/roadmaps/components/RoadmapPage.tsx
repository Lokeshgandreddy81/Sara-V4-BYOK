import React, { useMemo } from "react";
import { ArrowLeft } from "lucide-react";
import { RoadmapCanvas } from "./RoadmapCanvas";
import { useRoadmapEmbedded } from "./RoadmapIdContext";
import { getCatalogRoadmapChapters } from "../data/catalogRoadmaps";

export interface RoadmapPageRoadmap {
  id: string;
  title: string;
}

interface RoadmapPageProps {
  roadmap: RoadmapPageRoadmap;
  onBack: () => void;
  backLabel?: string;
}

export const RoadmapPage: React.FC<RoadmapPageProps> = ({
  roadmap,
  onBack,
  backLabel = "Back to roadmaps",
}) => {
  const isEmbedded = useRoadmapEmbedded();
  const chapters = useMemo(
    () => getCatalogRoadmapChapters(roadmap.id, roadmap.title),
    [roadmap.id, roadmap.title]
  );

  return (
    <div
      className={`${
        isEmbedded ? "relative h-full w-full flex-1" : "fixed inset-0 z-[60]"
      } explore-screen bg-[var(--surface-base)] font-sans text-[var(--text-strong)] animate-in fade-in duration-150 flex flex-col`}
    >
      {/* Top Navigation Bar with Breadcrumb */}
      <div className="sticky top-0 z-20 flex items-center justify-between pl-15 pr-6 md:pl-9 max-md:py-1.5 py-2.5 bg-[var(--surface-base)]/95 backdrop-blur-xs select-none border-b border-[var(--border-weak)]">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            data-roadmap-inline-back="true"
            onClick={onBack}
            aria-label={backLabel}
            title={backLabel}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-[var(--text-strong)] hover:bg-[var(--surface-raised)] transition-colors cursor-pointer border-0"
          >
            <ArrowLeft size={15} strokeWidth={1.8} />
          </button>
        </div>
        <span className="text-[11px] font-mono text-neutral-400 tabular-nums shrink-0">
          Interactive Map
        </span>
      </div>

      {/* Embedded Native RoadmapCanvas with Full Node System */}
      <div className="flex-1 w-full h-[calc(100dvh-48px)] overflow-hidden">
        <RoadmapCanvas
          isOpen={true}
          onClose={onBack}
          chapters={chapters}
          docTitle={`${roadmap.title} Roadmap`}
          mode="docked"
          showExploreButton={false}
        />
      </div>
    </div>
  );
};

export default RoadmapPage;
