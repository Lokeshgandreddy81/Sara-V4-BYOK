import React, { useCallback, useMemo } from "react";
import { ExternalLink } from "lucide-react";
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
import {
  AI_AGENTS_CONTINUE_LEARNING,
  AI_AGENTS_MARKERS,
  AI_AGENTS_RELATED_ROADMAPS,
  AI_AGENTS_SECTIONS,
  type AiAgentsRoadmapGroup,
  type AiAgentsRoadmapLink,
  type AiAgentsRoadmapNode,
  type AiAgentsRoadmapStage,
} from "./aiAgentsRoadmapData";
import type {
  RoleRoadmapLink,
  RoleRoadmapMarker,
  RoleRoadmapSection,
} from "../roles/roleRoadmapTypes";

export interface SkillRoadmapPageProps {
  roadmapId?: string;
  title: string;
  sections: RoleRoadmapSection[];
  markers: RoleRoadmapMarker[];
  relatedRoadmaps: RoleRoadmapLink[];
  continueLearning: RoleRoadmapLink[];
  description?: string;
  resources?: Array<{ label: string; badge?: string; url: string }>;
  resourcesTitle?: string;
  onBack?: () => void;
  backLabel?: string;
  onSelectRoadmap?: (roadmapId: string) => void;
}

export interface AiAgentsRoadmapPageProps {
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

const NodeTile: React.FC<InteractiveNodeProps & { node: AiAgentsRoadmapNode }> = ({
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
        "inline-flex max-w-full items-center border transition-colors",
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
    group: AiAgentsRoadmapGroup;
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
        <button
          type="button"
          data-roadmap-node-id={group.parent.id}
          data-roadmap-dimmed={isNodeDimmed(group.parent.id) ? "true" : "false"}
          aria-pressed={selectedTopicId === group.parent.id}
          onClick={() => onInspectNode(group.parent!.id)}
          className={[
            "inline-flex max-w-full cursor-pointer items-center gap-2 border px-3 py-2 text-left text-[12px] font-semibold leading-snug transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500",
            getCatalogNodeDimClass(isNodeDimmed(group.parent.id)),
            getCatalogNodeStateClasses(
              getStatus(group.parent.id),
              selectedTopicId === group.parent.id,
              "light"
            ),
          ].join(" ")}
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
    groups?: AiAgentsRoadmapGroup[];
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

const StageRow: React.FC<InteractiveNodeProps & { stage: AiAgentsRoadmapStage }> = ({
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
    <div className="roadmap-stage-row relative grid gap-5 md:grid-cols-[minmax(0,1fr)_230px_minmax(0,1fr)] md:items-center">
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
        <button
          type="button"
          data-roadmap-node-id={stage.node.id}
          data-roadmap-dimmed={stageDimmed ? "true" : "false"}
          aria-pressed={isSelected}
          onClick={() => onInspectNode(stage.node.id)}
          className={[
            "relative w-full max-w-[280px] cursor-pointer px-5 py-3 text-center text-[13px] font-medium leading-snug tracking-wide transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400",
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
          <span className="inline-flex items-center justify-center gap-2">
            <RoadmapNodeProgressMark
              status={status}
              importance={stage.node.status}
              variant="dark"
            />
            <span>{stage.node.title}</span>
          </span>
        </button>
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

export const SkillRoadmapPage: React.FC<SkillRoadmapPageProps> = ({
  roadmapId,
  title,
  sections,
  markers,
  relatedRoadmaps,
  continueLearning,
  description,
  resources,
  resourcesTitle = "Additional Resources",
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
          categoryLabel="Skill Track"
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
              {description ? (
                <p className="max-w-xl text-center text-[13.5px] leading-6 text-neutral-500">
                  {description}
                </p>
              ) : null}
              <RoadmapMarkerLegend markers={markers} />
            </div>

            <RoadmapRelatedLinksSection
              title="Related Roadmaps"
              links={relatedRoadmaps}
              onSelectRoadmap={handleSelectRoadmap}
              placement="header"
            />

            {resources?.length ? (
              <section className="mt-6 border-t border-neutral-100 pt-6">
                <h2 className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-neutral-500">
                  {resourcesTitle}
                </h2>
                <div className="mt-3 flex flex-wrap gap-2">
                  {resources.map((resource) => (
                    <a
                      key={resource.url}
                      href={resource.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-3 py-1 text-[12px] font-medium text-neutral-700 transition-colors hover:border-neutral-400 hover:bg-neutral-50"
                    >
                      <span>{resource.label}</span>
                      <ExternalLink size={11} className="shrink-0 text-neutral-400" />
                    </a>
                  ))}
                </div>
              </section>
            ) : null}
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
                        variant="skill"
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

export const AiAgentsRoadmapPage: React.FC<AiAgentsRoadmapPageProps> = (props) => (
  <SkillRoadmapPage
    {...props}
    roadmapId="skill-ai-agents"
    title="AI Agents Roadmap"
    sections={AI_AGENTS_SECTIONS}
    markers={AI_AGENTS_MARKERS}
    relatedRoadmaps={AI_AGENTS_RELATED_ROADMAPS}
    continueLearning={AI_AGENTS_CONTINUE_LEARNING}
  />
);

export default AiAgentsRoadmapPage;
