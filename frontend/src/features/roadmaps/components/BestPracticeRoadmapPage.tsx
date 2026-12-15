import React, { useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { BestPracticeGraphEdges } from "../pages/catalog/bestPractices/BestPracticeGraphEdges";
import type {
  BestPracticeGroup,
  BestPracticeImpact,
  BestPracticeLink,
  BestPracticeMetric,
  BestPracticeNode,
  BestPracticeSection,
  BestPracticeStage,
  BestPracticeStatus,
} from "../pages/catalog/bestPractices/awsBestPracticeData";
import {
  flattenTreeSectionsToTopics,
  type RoadmapTopicStatus,
} from "../services/roadmapProgressStore";
import { useRoadmapProgressController } from "./RoadmapIdContext";
import { RoadmapPathLensBar, useRoadmapPathLens } from "./RoadmapPathLensBar";
import { RoadmapSplitLayout } from "./RoadmapSplitLayout";
import { useRoadmapOutline } from "./RoadmapStageJumpControl";
import { RoadmapStickyHeader } from "./RoadmapStickyHeader";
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
} from "./roadmapNodePresentation";

export interface BestPracticeMarker {
  status: BestPracticeStatus;
  label: string;
}

export interface BestPracticeRoadmapPageProps {
  roadmapId?: string;
  title: string;
  badgeIcon?: React.ReactNode;
  sections: readonly BestPracticeSection[];
  markers: readonly BestPracticeMarker[];
  metrics: readonly BestPracticeMetric[];
  relatedRoadmaps: readonly BestPracticeLink[];
  continueLearning: readonly BestPracticeLink[];
  onBack?: () => void;
  backLabel?: string;
  onSelectRoadmap?: (roadmapId: string) => void;
}

const ImpactBadge: React.FC<{ impact?: BestPracticeImpact }> = ({ impact }) => {
  if (!impact) return null;

  if (impact === "critical") {
    return (
      <span className="ml-auto shrink-0 rounded bg-red-100 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-red-700">
        Critical
      </span>
    );
  }
  if (impact === "high") {
    return (
      <span className="ml-auto shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-amber-800">
        High Impact
      </span>
    );
  }
  if (impact === "audit") {
    return (
      <span className="ml-auto shrink-0 rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-emerald-800">
        Audit
      </span>
    );
  }
  return (
    <span className="ml-auto shrink-0 rounded bg-blue-50 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-blue-700">
      Recommended
    </span>
  );
};

interface InteractiveNodeProps {
  getStatus: (id: string) => RoadmapTopicStatus;
  isNodeDimmed: (id: string) => boolean;
  selectedTopicId: string | null;
  onInspectNode: (id: string) => void;
  onSelectRoadmap: (roadmapId: string) => void;
}

const NodeTile: React.FC<InteractiveNodeProps & { node: BestPracticeNode }> = ({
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

  return (
    <div
      data-roadmap-dimmed={dimmed ? "true" : "false"}
      className={[
        "inline-flex max-w-full items-center border transition-colors shadow-2xs",
        getCatalogNodeDimClass(dimmed),
        getCatalogNodeStateClasses(status, isSelected, "light"),
      ].join(" ")}
    >
      <button
        type="button"
        data-roadmap-node-id={node.id}
        aria-pressed={isSelected}
        onClick={() => onInspectNode(node.id)}
        className="inline-flex min-w-0 flex-1 cursor-pointer items-center gap-2 px-3 py-2 text-left text-[12px] leading-snug focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500"
      >
        <RoadmapNodeProgressMark status={status} importance={node.status} variant="light" />
        <span className={status === "completed" ? "line-through decoration-neutral-400" : ""}>
          {node.title}
        </span>
        <ImpactBadge impact={node.impact} />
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

const NodeGroup: React.FC<
  InteractiveNodeProps & {
    group: BestPracticeGroup;
    align: "left" | "right";
    graphId: string;
    registerGraphNode: (id: string, node: HTMLElement | null) => void;
  }
> = ({
  group,
  align,
  graphId,
  registerGraphNode,
  getStatus,
  isNodeDimmed,
  selectedTopicId,
  onInspectNode,
  onSelectRoadmap,
}) => {
  const alignmentClass =
    align === "right"
      ? "items-center text-center md:items-start md:text-left"
      : "items-center text-center md:items-end md:text-right";

  return (
    <div className={`relative flex flex-col gap-2 ${alignmentClass}`}>
      {group.parent ? (
        <button
          type="button"
          ref={(node) => registerGraphNode(`${graphId}-parent`, node)}
          data-roadmap-node-id={group.parent.id}
          data-roadmap-dimmed={isNodeDimmed(group.parent.id) ? "true" : "false"}
          aria-pressed={selectedTopicId === group.parent.id}
          onClick={() => onInspectNode(group.parent!.id)}
          className={[
            "inline-flex cursor-pointer items-center gap-1.5 border px-2.5 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500",
            getCatalogNodeDimClass(isNodeDimmed(group.parent.id)),
            getCatalogNodeStateClasses(
              getStatus(group.parent.id),
              selectedTopicId === group.parent.id,
              "light"
            ),
          ].join(" ")}
        >
          <RoadmapNodeProgressMark status={getStatus(group.parent.id)} variant="light" />
          <span>{group.parent.title}</span>
        </button>
      ) : null}
      <div className={`relative flex flex-col gap-1.5 ${alignmentClass}`}>
        {group.items.map((item, index) => (
          <div key={item.id} ref={(node) => registerGraphNode(`${graphId}-item-${index}`, node)}>
            <NodeTile
              node={item}
              getStatus={getStatus}
              isNodeDimmed={isNodeDimmed}
              selectedTopicId={selectedTopicId}
              onInspectNode={onInspectNode}
              onSelectRoadmap={onSelectRoadmap}
            />
          </div>
        ))}
      </div>
    </div>
  );
};

const StageRow: React.FC<InteractiveNodeProps & { stage: BestPracticeStage }> = ({
  stage,
  getStatus,
  isNodeDimmed,
  selectedTopicId,
  onInspectNode,
  onSelectRoadmap,
}) => {
  const leftGroups = stage.left ?? [];
  const rightGroups = stage.right ?? [];
  const rootRef = React.useRef<HTMLDivElement>(null);
  const nodeRefs = React.useRef(new Map<string, HTMLElement>());
  const registerGraphNode = React.useCallback((id: string, node: HTMLElement | null) => {
    if (node) nodeRefs.current.set(id, node);
    else nodeRefs.current.delete(id);
  }, []);

  const connections = React.useMemo(() => {
    const edges: Array<readonly [string, string]> = [];
    leftGroups.forEach((group, groupIndex) => {
      const groupId = `left-${groupIndex}`;
      if (group.parent) {
        edges.push(["center", `${groupId}-parent`]);
        group.items.forEach((_, itemIndex) => {
          edges.push([`${groupId}-parent`, `${groupId}-item-${itemIndex}`]);
        });
      } else {
        group.items.forEach((_, itemIndex) => {
          edges.push(["center", `${groupId}-item-${itemIndex}`]);
        });
      }
    });
    rightGroups.forEach((group, groupIndex) => {
      const groupId = `right-${groupIndex}`;
      if (group.parent) {
        edges.push(["center", `${groupId}-parent`]);
        group.items.forEach((_, itemIndex) => {
          edges.push([`${groupId}-parent`, `${groupId}-item-${itemIndex}`]);
        });
      } else {
        group.items.forEach((_, itemIndex) => {
          edges.push(["center", `${groupId}-item-${itemIndex}`]);
        });
      }
    });
    return edges;
  }, [leftGroups, rightGroups]);

  const stageStatus = getStatus(stage.node.id);
  const stageSelected = selectedTopicId === stage.node.id;

  return (
    <div
      ref={rootRef}
      className="roadmap-stage-row relative grid gap-5 md:grid-cols-[minmax(0,1fr)_240px_minmax(0,1fr)] md:items-center"
    >
      <BestPracticeGraphEdges rootRef={rootRef} nodeRefs={nodeRefs} connections={connections} />
      <div className="relative z-10 order-2 flex min-w-0 flex-col gap-5 md:order-1 md:items-end">
        {leftGroups.map((group, groupIndex) => (
          <NodeGroup
            key={group.id}
            group={group}
            align="left"
            graphId={`left-${groupIndex}`}
            registerGraphNode={registerGraphNode}
            getStatus={getStatus}
            isNodeDimmed={isNodeDimmed}
            selectedTopicId={selectedTopicId}
            onInspectNode={onInspectNode}
            onSelectRoadmap={onSelectRoadmap}
          />
        ))}
      </div>

      <div className="relative z-10 order-1 flex justify-center md:order-2">
        <button
          type="button"
          ref={(node) => registerGraphNode("center", node)}
          data-roadmap-node-id={stage.node.id}
          data-roadmap-dimmed={isNodeDimmed(stage.node.id) ? "true" : "false"}
          aria-pressed={stageSelected}
          onClick={() => onInspectNode(stage.node.id)}
          className={[
            "relative w-full max-w-[280px] cursor-pointer px-5 py-3 text-center text-[13px] font-medium leading-snug tracking-wide transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500",
            getCatalogNodeDimClass(isNodeDimmed(stage.node.id)),
            getCatalogNodeStateClasses(stageStatus, stageSelected, "dark"),
          ].join(" ")}
        >
          <span className="inline-flex items-center justify-center gap-2">
            <RoadmapNodeProgressMark
              status={stageStatus}
              importance={stage.node.status}
              variant="dark"
            />
            <span>{stage.node.title}</span>
          </span>
        </button>
      </div>

      <div className="relative z-10 order-3 flex min-w-0 flex-col gap-5 md:items-start">
        {rightGroups.map((group, groupIndex) => (
          <NodeGroup
            key={group.id}
            group={group}
            align="right"
            graphId={`right-${groupIndex}`}
            registerGraphNode={registerGraphNode}
            getStatus={getStatus}
            isNodeDimmed={isNodeDimmed}
            selectedTopicId={selectedTopicId}
            onInspectNode={onInspectNode}
            onSelectRoadmap={onSelectRoadmap}
          />
        ))}
      </div>
    </div>
  );
};

export const BestPracticeRoadmapPage: React.FC<BestPracticeRoadmapPageProps> = ({
  roadmapId,
  title,
  badgeIcon,
  sections,
  markers,
  metrics,
  relatedRoadmaps,
  continueLearning,
  onBack,
  backLabel = "Back to roadmaps",
  onSelectRoadmap,
}) => {
  const navigate = useNavigate();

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
      <RoadmapStickyHeader
        title={title}
        backLabel={backLabel}
        onBack={handleBack}
        categoryLabel="Best Practice Guide"
        categoryIcon={badgeIcon}
        summary={controller.summary}
        outline={outline}
      />

      <div className="mx-auto flex w-full max-w-[1120px] flex-1 flex-col px-6 pb-24 pt-10 sm:pt-14">
        <div className="flex flex-col items-center gap-4">
          <h1 className="w-full text-center font-serif text-4xl font-medium leading-tight tracking-tight text-neutral-950 sm:text-5xl">
            {title}
          </h1>

          <RoadmapMarkerLegend markers={markers} />
        </div>

        {/* Audit Metrics Bar */}
        <div className="mt-8 grid grid-cols-2 gap-3 rounded-xl border border-neutral-200 bg-[var(--surface-raised,#fafafa)] p-4 md:grid-cols-4">
          {metrics.map((metric) => (
            <div key={metric.label} className="flex flex-col">
              <span className="font-mono text-[10.5px] uppercase tracking-wider text-neutral-500">
                {metric.label}
              </span>
              <span className="mt-0.5 font-sans text-xl font-semibold text-neutral-950 tabular-nums">
                {metric.value}
              </span>
              <span className="mt-0.5 text-[11px] text-neutral-500">{metric.detail}</span>
            </div>
          ))}
        </div>

        <RoadmapRelatedLinksSection
          title="Related Roadmaps & Foundations"
          links={relatedRoadmaps}
          onSelectRoadmap={handleSelectRoadmap}
          placement="header"
        />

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
                        variant="best-practice"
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
