import React, { useCallback, useMemo } from "react";
import { ArrowRight } from "lucide-react";
import { useNavigate } from "react-router-dom";
import {
  useRoadmapCompactPanel,
  useRoadmapProgressController,
} from "../../../components/RoadmapIdContext";
import { RoadmapPathLensBar, useRoadmapPathLens } from "../../../components/RoadmapPathLensBar";
import { RoadmapSplitLayout } from "../../../components/RoadmapSplitLayout";
import { useRoadmapOutline } from "../../../components/RoadmapStageJumpControl";
import { RoadmapStickyHeader } from "../../../components/RoadmapStickyHeader";
import {
  buildInspectorProps,
  getCatalogNodeDimClass,
  getCatalogNodeStateClasses,
  RoadmapCheckpointButton,
  RoadmapLinkedNodeButton,
  RoadmapMarkerLegend,
  RoadmapNodeProgressMark,
  RoadmapNoteBanner,
  RoadmapRelatedLinksSection,
  RoadmapSectionHeading,
} from "../../../components/roadmapNodePresentation";
import {
  flattenTreeSectionsToTopics,
  type RoadmapTopicStatus,
} from "../../../services/roadmapProgressStore";
import type {
  RoleRoadmapGroup,
  RoleRoadmapLink,
  RoleRoadmapMarker,
  RoleRoadmapNode,
  RoleRoadmapSection,
  RoleRoadmapStage,
} from "./roleRoadmapTypes";

export interface RoleRoadmapPageProps {
  roadmapId?: string;
  title: string;
  sections: readonly RoleRoadmapSection[];
  markers: readonly RoleRoadmapMarker[];
  relatedRoadmaps: readonly RoleRoadmapLink[];
  continueLearning: readonly RoleRoadmapLink[];
  onBack?: () => void;
  backLabel?: string;
  onSelectRoadmap?: (roadmapId: string) => void;
}

interface InteractiveNodeProps {
  getStatus: (id: string) => RoadmapTopicStatus;
  isNodeDimmed: (id: string) => boolean;
  selectedTopicId: string | null;
  onInspectNode: (id: string) => void;
  onSelectRoadmap: (roadmapId: string) => void;
}

const NodeTile: React.FC<InteractiveNodeProps & { node: RoleRoadmapNode }> = ({
  node,
  getStatus,
  isNodeDimmed,
  selectedTopicId,
  onInspectNode,
  onSelectRoadmap,
}) => {
  const status = getStatus(node.id);
  const isSelected = selectedTopicId === node.id;
  const dimmed = isNodeDimmed(node.id);

  const containerClasses = [
    "inline-flex max-w-full items-center border transition-colors shadow-2xs",
    getCatalogNodeDimClass(dimmed),
    node.projectIdea
      ? "border-dashed border-neutral-300 bg-neutral-50 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-neutral-700"
      : getCatalogNodeStateClasses(status, isSelected, "light"),
    node.projectIdea && isSelected ? "border-neutral-900 ring-1 ring-neutral-900" : "",
  ].join(" ");

  return (
    <div className={containerClasses} data-roadmap-dimmed={dimmed ? "true" : "false"}>
      <button
        type="button"
        data-roadmap-node-id={node.id}
        aria-pressed={isSelected}
        onClick={() => onInspectNode(node.id)}
        className="inline-flex min-w-0 flex-1 cursor-pointer items-center gap-2 px-3 py-2 text-left text-[12px] leading-snug focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500"
      >
        <RoadmapNodeProgressMark status={status} importance={node.status} variant="light" />
        <span
          className={[
            node.projectIdea ? "" : "truncate",
            status === "completed" ? "line-through decoration-neutral-400" : "",
          ].join(" ")}
        >
          {node.title}
        </span>
      </button>
      {node.roadmapId && (
        <RoadmapLinkedNodeButton
          title={node.title}
          onOpen={() => onSelectRoadmap(node.roadmapId!)}
        />
      )}
    </div>
  );
};

const BranchGroup: React.FC<
  InteractiveNodeProps & {
    group: RoleRoadmapGroup;
    side: "left" | "right";
  }
> = ({ group, side, getStatus, isNodeDimmed, selectedTopicId, onInspectNode, onSelectRoadmap }) => (
  <div className={side === "left" ? "w-full min-w-0 md:text-right" : "w-full min-w-0"}>
    {group.parent ? (
      <div
        className={[
          "relative z-10 mb-2 flex items-center justify-center gap-2 md:justify-start",
          side === "left" ? "md:flex-row-reverse" : "",
        ].join(" ")}
      >
        <span className="hidden h-px w-5 shrink-0 bg-neutral-300 md:block" />
        <div
          data-roadmap-dimmed={isNodeDimmed(group.parent.id) ? "true" : "false"}
          className={[
            "inline-flex max-w-full items-center border shadow-2xs transition-colors",
            getCatalogNodeDimClass(isNodeDimmed(group.parent.id)),
            getCatalogNodeStateClasses(
              getStatus(group.parent.id),
              selectedTopicId === group.parent.id,
              "light"
            ),
          ].join(" ")}
        >
          <button
            type="button"
            data-roadmap-node-id={group.parent.id}
            aria-pressed={selectedTopicId === group.parent.id}
            onClick={() => onInspectNode(group.parent!.id)}
            className="inline-flex min-w-0 flex-1 cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-[12px] font-semibold leading-snug focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500"
          >
            <RoadmapNodeProgressMark
              status={getStatus(group.parent.id)}
              importance={group.parent.status}
              variant="light"
            />
            <span
              className={
                getStatus(group.parent.id) === "completed"
                  ? "line-through decoration-neutral-400"
                  : ""
              }
            >
              {group.parent.title}
            </span>
          </button>
          {group.parent.roadmapId && (
            <RoadmapLinkedNodeButton
              title={group.parent.title}
              size="sm"
              onOpen={() => onSelectRoadmap(group.parent!.roadmapId!)}
            />
          )}
        </div>
      </div>
    ) : null}

    {group.items.length > 0 ? (
      <ul className="flex min-w-0 max-w-full flex-col gap-2">
        {group.items.map((item) => (
          <li
            key={item.id}
            className={[
              "relative z-10 flex min-w-0 max-w-full items-center justify-center gap-2 md:justify-start",
              side === "left" ? "md:flex-row-reverse" : "",
            ].join(" ")}
          >
            <span className="hidden h-px w-5 shrink-0 bg-neutral-300 md:block" />
            <NodeTile
              node={item}
              getStatus={getStatus}
              isNodeDimmed={isNodeDimmed}
              selectedTopicId={selectedTopicId}
              onInspectNode={onInspectNode}
              onSelectRoadmap={onSelectRoadmap}
            />
          </li>
        ))}
      </ul>
    ) : null}
  </div>
);

const BranchColumn: React.FC<
  InteractiveNodeProps & {
    groups?: RoleRoadmapGroup[];
    side: "left" | "right";
  }
> = ({ groups, side, ...interactiveProps }) => {
  if (!groups?.length) return null;

  return (
    <div
      className={[
        "relative flex flex-col items-center gap-5",
        side === "left" ? "md:items-end" : "md:items-start",
      ].join(" ")}
    >
      <span
        aria-hidden="true"
        className={[
          "pointer-events-none absolute top-[18px] bottom-[18px] hidden w-px bg-neutral-300 md:block",
          side === "left" ? "right-0" : "left-0",
        ].join(" ")}
      />
      {groups.map((group) => (
        <BranchGroup key={group.id} group={group} side={side} {...interactiveProps} />
      ))}
    </div>
  );
};

const StageRow: React.FC<InteractiveNodeProps & { stage: RoleRoadmapStage }> = ({
  stage,
  getStatus,
  isNodeDimmed,
  selectedTopicId,
  onInspectNode,
  onSelectRoadmap,
}) => {
  const status = getStatus(stage.node.id);
  const isSelected = selectedTopicId === stage.node.id;
  const stageDimmed = isNodeDimmed(stage.node.id);

  return (
    <div className="roadmap-stage-row relative grid gap-5 md:grid-cols-[minmax(0,1fr)_240px_minmax(0,1fr)] md:items-center">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-0 bottom-0 z-0 w-px -translate-x-1/2 bg-neutral-300 md:hidden"
      />
      <div className="order-2 min-w-0 md:order-1">
        <BranchColumn
          groups={stage.left}
          side="left"
          getStatus={getStatus}
          isNodeDimmed={isNodeDimmed}
          selectedTopicId={selectedTopicId}
          onInspectNode={onInspectNode}
          onSelectRoadmap={onSelectRoadmap}
        />
      </div>

      <div className="relative z-10 order-1 flex justify-center md:order-2">
        <div
          data-roadmap-dimmed={stageDimmed ? "true" : "false"}
          className={[
            "relative flex w-full max-w-[280px] items-center shadow-sm transition-colors",
            getCatalogNodeDimClass(stageDimmed),
            getCatalogNodeStateClasses(status, isSelected, "dark"),
          ].join(" ")}
        >
          {stage.left?.length ? (
            <span className="absolute right-full top-1/2 hidden h-px w-5 -translate-y-1/2 bg-neutral-300 md:block" />
          ) : null}
          {stage.right?.length ? (
            <span className="absolute left-full top-1/2 hidden h-px w-5 -translate-y-1/2 bg-neutral-300 md:block" />
          ) : null}
          <button
            type="button"
            data-roadmap-node-id={stage.node.id}
            aria-pressed={isSelected}
            onClick={() => onInspectNode(stage.node.id)}
            className="flex min-w-0 flex-1 cursor-pointer items-center justify-center gap-2 px-5 py-3 text-center text-[13px] font-semibold leading-snug tracking-wide focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
          >
            <RoadmapNodeProgressMark
              status={status}
              importance={stage.node.status}
              variant="dark"
            />
            <span>{stage.node.title}</span>
          </button>
          {stage.node.roadmapId && (
            <button
              type="button"
              aria-label={`Open ${stage.node.title} roadmap`}
              title={`Open ${stage.node.title} roadmap`}
              onClick={(event) => {
                event.stopPropagation();
                onSelectRoadmap(stage.node.roadmapId!);
              }}
              className="inline-flex h-full cursor-pointer items-center border-l border-white/15 px-3 py-3 text-white/80 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
            >
              <ArrowRight size={12} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div className="order-3 min-w-0">
        <BranchColumn
          groups={stage.right}
          side="right"
          getStatus={getStatus}
          isNodeDimmed={isNodeDimmed}
          selectedTopicId={selectedTopicId}
          onInspectNode={onInspectNode}
          onSelectRoadmap={onSelectRoadmap}
        />
      </div>
    </div>
  );
};

export const RoleRoadmapPage: React.FC<RoleRoadmapPageProps> = ({
  roadmapId,
  title,
  sections,
  markers,
  relatedRoadmaps,
  continueLearning,
  onBack,
  backLabel = "Back to roadmaps",
  onSelectRoadmap,
}) => {
  const navigate = useNavigate();
  const isCompactPanel = useRoadmapCompactPanel();
  const topics = useMemo(() => flattenTreeSectionsToTopics(sections), [sections]);
  const controller = useRoadmapProgressController(roadmapId, title, topics);

  const handleBack = () => {
    if (onBack) {
      onBack();
    } else if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate("/roadmap");
    }
  };

  const handleSelectRoadmap = (nextRoadmapId: string) => {
    if (onSelectRoadmap) {
      onSelectRoadmap(nextRoadmapId);
    } else {
      navigate("/roadmap");
    }
  };

  const getStatus = useCallback(
    (nodeId: string): RoadmapTopicStatus => controller.progress[nodeId]?.status ?? "todo",
    [controller.progress]
  );

  const pathLens = useRoadmapPathLens(sections, getStatus);
  const outline = useRoadmapOutline(sections, controller.progress);

  const inspectorProps = buildInspectorProps(controller, title, topics.length, handleSelectRoadmap);

  return (
    <RoadmapSplitLayout inspector={inspectorProps} className="text-neutral-900">
      {!isCompactPanel && (
        <RoadmapStickyHeader
          title={title}
          backLabel={backLabel}
          onBack={handleBack}
          categoryLabel="Role"
          summary={controller.summary}
          outline={outline}
        />
      )}

      <div
        className={`mx-auto flex w-full max-w-[1120px] flex-1 flex-col px-6 ${
          isCompactPanel ? "pb-16 pt-3" : "pb-24 pt-10 sm:pt-14"
        }`}
      >
        {!isCompactPanel && (
          <>
            <div className="flex flex-col items-center justify-center gap-5">
              <h1 className="w-full text-center font-serif text-4xl font-medium leading-tight tracking-tight text-neutral-950 sm:text-5xl">
                {title}
              </h1>
              <RoadmapMarkerLegend markers={markers} />
            </div>

            <RoadmapRelatedLinksSection
              title="Related Roadmaps"
              links={relatedRoadmaps}
              onSelectRoadmap={handleSelectRoadmap}
              placement="header"
            />
          </>
        )}

        <RoadmapPathLensBar
          lens={pathLens.lens}
          onChangeLens={pathLens.setLens}
          treeQuery={pathLens.treeQuery}
          onChangeTreeQuery={pathLens.setTreeQuery}
          isFiltered={pathLens.isFiltered}
          directMatchCount={pathLens.directMatchCount}
          totalCount={pathLens.totalCount}
          onReset={pathLens.resetLens}
        />

        <section aria-label={`${title} roadmap`} className="relative mt-7">
          <div className="pointer-events-none absolute left-1/2 top-0 hidden h-full w-px -translate-x-1/2 bg-neutral-200 md:block" />
          <div className="relative space-y-8 md:space-y-10">
            {sections.map((section) => (
              <div
                key={section.id}
                data-roadmap-anchor-id={`section:${section.id}`}
                className="scroll-mt-16 space-y-8 md:space-y-10"
              >
                {section.title ? <RoadmapSectionHeading title={section.title} /> : null}
                {section.stages.map((stage) => (
                  <div
                    key={stage.id}
                    data-roadmap-anchor-id={`stage:${stage.id}`}
                    className="scroll-mt-16 space-y-5"
                  >
                    <StageRow
                      stage={stage}
                      getStatus={getStatus}
                      isNodeDimmed={pathLens.isNodeDimmed}
                      selectedTopicId={controller.selectedTopicId}
                      onInspectNode={controller.openTopic}
                      onSelectRoadmap={handleSelectRoadmap}
                    />
                    {stage.noteAfter ? (
                      <RoadmapNoteBanner>{stage.noteAfter}</RoadmapNoteBanner>
                    ) : null}
                    {stage.projectIdea ? (
                      <RoadmapCheckpointButton
                        stageId={stage.id}
                        label={stage.projectIdea}
                        variant="role"
                        controller={controller}
                      />
                    ) : null}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </section>

        <RoadmapRelatedLinksSection
          title="Continue Learning with following relevant tracks"
          links={continueLearning}
          onSelectRoadmap={handleSelectRoadmap}
          placement="footer"
        />
      </div>
    </RoadmapSplitLayout>
  );
};

export default RoleRoadmapPage;
