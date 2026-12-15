import React from "react";
import { ArrowRight, Check, CheckCircle2, Link2, Minus } from "lucide-react";
import { checkpointTopicId } from "../services/roadmapProgressStore";
import type { RoadmapProgressController } from "./RoadmapIdContext";
import type { RoadmapTopicInspectorProps } from "./RoadmapTopicInspector";
import type { RoadmapTopicStatus } from "../services/roadmapProgressStore";

export const RoadmapNodeProgressMark: React.FC<{
  status: RoadmapTopicStatus;
  importance?: "personal" | "alternative" | "optional";
  variant?: "light" | "dark";
}> = ({ status, importance, variant = "light" }) => {
  if (status === "completed") {
    return (
      <span
        aria-hidden="true"
        className={`inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center ${
          variant === "dark" ? "bg-white text-neutral-900" : "bg-neutral-900 text-white"
        }`}
      >
        <Check size={10} strokeWidth={2.5} />
      </span>
    );
  }

  if (status === "in_progress") {
    return (
      <span
        aria-hidden="true"
        className={`inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center border-[1.5px] ${
          variant === "dark" ? "border-white" : "border-neutral-900"
        }`}
      >
        <span className={`h-1.5 w-1.5 ${variant === "dark" ? "bg-white" : "bg-neutral-900"}`} />
      </span>
    );
  }

  if (status === "skipped") {
    return (
      <span
        aria-hidden="true"
        className={`inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center ${
          variant === "dark" ? "text-white/60" : "text-neutral-400"
        }`}
      >
        <Minus size={11} strokeWidth={2} />
      </span>
    );
  }

  if (!importance) return null;

  if (importance === "optional") {
    return (
      <span
        aria-hidden="true"
        className="h-2 w-2 shrink-0 border border-dashed border-neutral-400 bg-transparent"
      />
    );
  }

  if (importance === "personal") {
    return (
      <span
        aria-hidden="true"
        className={`h-2 w-2 shrink-0 ${variant === "dark" ? "bg-white" : "bg-neutral-900"}`}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`h-2 w-2 shrink-0 border bg-transparent ${
        variant === "dark" ? "border-white" : "border-neutral-900"
      }`}
    />
  );
};

export function getCatalogNodeStateClasses(
  status: RoadmapTopicStatus,
  isSelected: boolean,
  variant: "light" | "dark" = "light"
): string {
  if (variant === "dark") {
    const selectedRing = isSelected ? "ring-2 ring-neutral-950 ring-offset-2" : "";
    if (status === "completed") return `bg-neutral-800 text-white/80 ${selectedRing}`;
    if (status === "in_progress")
      return `bg-neutral-900 text-white ring-1 ring-neutral-400 ${selectedRing}`;
    if (status === "skipped") return `bg-neutral-600 text-white/75 ${selectedRing}`;
    return `bg-neutral-900 text-white hover:bg-neutral-800 ${selectedRing}`;
  }

  const selectedRing = isSelected
    ? "border-neutral-950 ring-1 ring-neutral-950"
    : "hover:border-neutral-400";

  if (status === "completed") {
    return `border-neutral-200 bg-neutral-50 text-neutral-500 ${selectedRing}`;
  }
  if (status === "in_progress") {
    return `border-neutral-400 bg-[var(--surface-inset,#f2f2f2)] text-neutral-950 ${selectedRing}`;
  }
  if (status === "skipped") {
    return `border-dashed border-neutral-300 bg-white text-neutral-400 opacity-70 ${selectedRing}`;
  }
  return `border-neutral-200 bg-white text-neutral-900 hover:bg-neutral-50/80 ${selectedRing}`;
}

export function getCatalogNodeDimClass(isDimmed?: boolean): string {
  return isDimmed
    ? "opacity-25 transition-opacity duration-150"
    : "opacity-100 transition-opacity duration-150";
}

export function buildInspectorProps(
  controller: RoadmapProgressController,
  roadmapTitle: string,
  totalTopics: number,
  onOpenLinkedRoadmap: (roadmapId: string) => void
): Omit<
  RoadmapTopicInspectorProps,
  | "onResizeStart"
  | "onResizeByKeyboard"
  | "inspectorWidth"
  | "inspectorMinWidth"
  | "inspectorMaxWidth"
> | null {
  const topic = controller.selectedTopic;
  if (!topic) return null;

  const entry = controller.progress[topic.id];
  return {
    topic,
    roadmapTitle,
    status: entry?.status ?? "todo",
    note: entry?.note ?? "",
    proofUrl: entry?.proofUrl ?? "",
    topicIndex: controller.selectedIndex,
    totalTopics,
    hasPrevious: controller.hasPreviousTopic,
    hasNext: controller.hasNextTopic,
    onSelectPrevious: controller.selectPreviousTopic,
    onSelectNext: controller.selectNextTopic,
    onChangeStatus: (nextStatus) => controller.updateStatus(topic.id, nextStatus),
    onChangeNote: (nextNote) => controller.updateNote(topic.id, nextNote),
    onChangeProofUrl: (nextProofUrl) => controller.updateProofUrl(topic.id, nextProofUrl),
    onOpenLinkedRoadmap,
    onClose: controller.closeTopic,
  };
}

export interface RoadmapCheckpointButtonProps {
  stageId: string;
  label: string;
  variant: "role" | "skill" | "best-practice";
  controller: RoadmapProgressController;
}

export const RoadmapCheckpointButton: React.FC<RoadmapCheckpointButtonProps> = ({
  stageId,
  label,
  variant,
  controller,
}) => {
  const topicId = checkpointTopicId(stageId);
  const entry = controller.progress[topicId];
  const status = entry?.status ?? "todo";
  const isSelected = controller.selectedTopicId === topicId;
  const hasProof = Boolean(entry?.proofUrl);

  if (variant === "best-practice") {
    return (
      <button
        type="button"
        data-roadmap-node-id={topicId}
        data-testid="roadmap-checkpoint-btn"
        aria-pressed={isSelected}
        onClick={() => controller.openTopic(topicId)}
        className={`mx-auto flex w-full max-w-[700px] cursor-pointer items-center justify-between gap-3 border border-dashed px-4 py-3 text-left text-[12px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500 ${
          isSelected
            ? "border-neutral-900 bg-neutral-50 ring-1 ring-neutral-900"
            : status === "completed"
              ? "border-neutral-300 bg-neutral-50 text-neutral-500"
              : "border-neutral-300 bg-white text-neutral-700 hover:border-neutral-400 hover:bg-neutral-50"
        }`}
      >
        <div className="flex items-center gap-2 font-mono text-[11px] font-medium uppercase tracking-wider text-neutral-500">
          {status === "completed" ? (
            <RoadmapNodeProgressMark status="completed" variant="light" />
          ) : (
            <CheckCircle2 size={13} className="text-neutral-400" />
          )}
          <span>Actionable Audit Checklist</span>
        </div>
        <span className="flex items-center gap-2 font-medium text-neutral-800">
          <span className={status === "completed" ? "line-through decoration-neutral-400" : ""}>
            {label}
          </span>
          {hasProof && (
            <Link2 size={12} className="shrink-0 text-neutral-500" aria-label="Proof attached" />
          )}
        </span>
      </button>
    );
  }

  return (
    <div className="relative z-10 flex justify-center px-2">
      <button
        type="button"
        data-roadmap-node-id={topicId}
        data-testid="roadmap-checkpoint-btn"
        aria-pressed={isSelected}
        onClick={() => controller.openTopic(topicId)}
        className={`inline-flex max-w-2xl cursor-pointer items-center gap-2 border border-dashed font-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500 ${
          variant === "role"
            ? "rounded-2xl px-4 py-2 text-left shadow-2xs"
            : "px-3.5 py-2 text-left"
        } ${
          isSelected
            ? "border-neutral-900 bg-neutral-50 text-neutral-950 ring-1 ring-neutral-900"
            : status === "completed"
              ? "border-neutral-300 bg-neutral-50 text-neutral-500"
              : "border-neutral-300 bg-white text-neutral-700 hover:border-neutral-400 hover:bg-neutral-50"
        }`}
      >
        {status === "todo" ? (
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-neutral-400" aria-hidden="true" />
        ) : (
          <RoadmapNodeProgressMark status={status} variant="light" />
        )}
        <span
          className={`min-w-0 leading-relaxed ${status === "completed" ? "line-through decoration-neutral-400" : ""}`}
        >
          {label}
        </span>
        {hasProof && (
          <Link2 size={12} className="shrink-0 text-neutral-500" aria-label="Proof attached" />
        )}
      </button>
    </div>
  );
};

export const RoadmapNoteBanner: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="relative z-10 mx-auto max-w-2xl rounded-lg border border-neutral-200 bg-neutral-50/80 px-4 py-3 text-center text-[12.5px] leading-relaxed text-neutral-600">
    {children}
  </p>
);

export const RoadmapSectionHeading: React.FC<{ title: string }> = ({ title }) => (
  <div className="relative z-10 flex items-center gap-4 bg-white py-2">
    <span className="h-px flex-1 bg-neutral-200" />
    <h2 className="text-center font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-neutral-500">
      {title}
    </h2>
    <span className="h-px flex-1 bg-neutral-200" />
  </div>
);

export const RoadmapLinkPill: React.FC<{
  label: string;
  onClick: () => void;
}> = ({ label, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-neutral-200 bg-white px-3 py-1 text-[12px] font-medium text-neutral-700 transition-colors hover:border-neutral-400 hover:bg-neutral-50"
  >
    <span>{label}</span>
    <ArrowRight size={11} className="shrink-0 text-neutral-400" aria-hidden="true" />
  </button>
);

export const RoadmapRelatedLinksSection: React.FC<{
  title: string;
  links: ReadonlyArray<{ roadmapId: string; label: string }>;
  onSelectRoadmap: (roadmapId: string) => void;
  placement?: "header" | "footer";
}> = ({ title, links, onSelectRoadmap, placement = "footer" }) => {
  if (!links.length) return null;
  const containerClass =
    placement === "header"
      ? "mt-9 border-t border-neutral-100 pt-5"
      : "mt-16 border-t border-neutral-100 pt-8";

  return (
    <section className={containerClass}>
      <h2 className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-neutral-500">
        {title}
      </h2>
      <div
        className={
          placement === "header" ? "mt-3 flex flex-wrap gap-2" : "mt-4 flex flex-wrap gap-2"
        }
      >
        {links.map((link) => (
          <RoadmapLinkPill
            key={link.roadmapId}
            label={link.label}
            onClick={() => onSelectRoadmap(link.roadmapId)}
          />
        ))}
      </div>
    </section>
  );
};

export const RoadmapMarkerLegend: React.FC<{
  markers: ReadonlyArray<{ status: "personal" | "alternative" | "optional"; label: string }>;
  className?: string;
}> = ({ markers, className = "" }) => (
  <div className={`flex w-full flex-wrap items-center justify-center gap-x-4 gap-y-2 ${className}`}>
    {markers.map((marker) => (
      <div key={marker.status} className="flex items-center gap-2">
        <RoadmapNodeProgressMark status="todo" importance={marker.status} variant="light" />
        <span className="text-[11px] font-medium uppercase tracking-[0.12em] text-neutral-500">
          {marker.label}
        </span>
      </div>
    ))}
  </div>
);

export const RoadmapLinkedNodeButton: React.FC<{
  title: string;
  onOpen: () => void;
  size?: "sm" | "md";
}> = ({ title, onOpen, size = "md" }) => (
  <button
    type="button"
    aria-label={`Open ${title} roadmap`}
    title={`Open ${title} roadmap`}
    onClick={(event) => {
      event.stopPropagation();
      onOpen();
    }}
    className={`inline-flex h-full cursor-pointer items-center border-l border-neutral-200 px-2 ${
      size === "sm" ? "py-1.5" : "py-2"
    } text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500`}
  >
    <ArrowRight size={11} aria-hidden="true" />
  </button>
);
