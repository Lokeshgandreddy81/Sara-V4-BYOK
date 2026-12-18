import React, { useMemo, useState } from "react";
import type { RoadmapBlockWorkspacePanelPayload } from "@charan-interiors/contracts";
import { BookOpen, Code2, Layers, PanelRightOpen, Search, Stethoscope } from "lucide-react";
import { ROADMAP_CATALOG } from "../data/roadmapCatalog";
import roadmapConceptIndexRaw from "../data/roadmapConceptIndex.json";

export type RoadmapBlockNodeAction = "explain" | "diagnose" | "practice" | "flashcards";

export interface ResolvedRoadmapBlockNode {
  nodeId: string;
  nodeTitle: string;
  stageContext: string;
  roadmapId: string;
  roadmapTitle: string;
}

export interface ResolvedRoadmapBlockData {
  found: boolean;
  roadmapId: string;
  roadmapTitle: string;
  totalRoadmapNodes: number;
  nodes: ResolvedRoadmapBlockNode[];
  stages: Array<{ stageContext: string; nodes: ResolvedRoadmapBlockNode[] }>;
  isCompact: boolean;
}

export interface EmbeddableRoadmapBlockProps {
  payload: RoadmapBlockWorkspacePanelPayload;
  mode?: "inline" | "panel";
  onNodeAction?: (action: RoadmapBlockNodeAction, node: ResolvedRoadmapBlockNode) => void;
  onOpenInPanel?: (payload: RoadmapBlockWorkspacePanelPayload) => void;
  className?: string;
}

const CONCEPT_INDEX: Record<string, string[][]> = roadmapConceptIndexRaw;

const COMPACT_NODE_LIMIT = 8;

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function resolveEmbeddableRoadmapBlockData(
  payload: RoadmapBlockWorkspacePanelPayload
): ResolvedRoadmapBlockData {
  const catalogEntry = ROADMAP_CATALOG.find(
    (entry) =>
      entry.id.toLowerCase() === payload.roadmapId.trim().toLowerCase() ||
      normalizeText(entry.title) === normalizeText(payload.roadmapId)
  );
  const resolvedRoadmapId = catalogEntry?.id ?? payload.roadmapId.trim();
  const rawTuples = CONCEPT_INDEX[resolvedRoadmapId];

  if (!catalogEntry && !rawTuples) {
    return {
      found: false,
      roadmapId: resolvedRoadmapId,
      roadmapTitle: payload.title,
      totalRoadmapNodes: 0,
      nodes: [],
      stages: [],
      isCompact: true,
    };
  }

  const roadmapTitle = catalogEntry?.title ?? resolvedRoadmapId;
  const allNodes: ResolvedRoadmapBlockNode[] = (rawTuples ?? [])
    .filter(
      (tuple): tuple is [string, string, ...string[]] =>
        typeof tuple[0] === "string" && typeof tuple[1] === "string"
    )
    .map((tuple) => ({
      nodeId: tuple[0],
      nodeTitle: tuple[1],
      stageContext: tuple[2] || "Core Topics",
      roadmapId: resolvedRoadmapId,
      roadmapTitle,
    }));

  let matchedNodes: ResolvedRoadmapBlockNode[] = [];

  if (payload.nodeIds && payload.nodeIds.length > 0) {
    const wanted = new Set(payload.nodeIds.map((id) => id.trim().toLowerCase()));
    matchedNodes = allNodes.filter((node) => wanted.has(node.nodeId.toLowerCase()));
  } else if (payload.sectionQuery && payload.sectionQuery.trim().length > 0) {
    const normalizedQuery = normalizeText(payload.sectionQuery);
    const queryTokens = normalizedQuery.split(/\s+/).filter(Boolean);

    const exactStageOrTitle = allNodes.filter((node) => {
      const normStage = normalizeText(node.stageContext);
      const normTitle = normalizeText(node.nodeTitle);
      return (
        normStage === normalizedQuery ||
        normTitle === normalizedQuery ||
        normStage.includes(normalizedQuery) ||
        normTitle.includes(normalizedQuery)
      );
    });

    if (exactStageOrTitle.length > 0) {
      matchedNodes = exactStageOrTitle;
    } else if (queryTokens.length > 0) {
      matchedNodes = allNodes.filter((node) => {
        const haystack = normalizeText(`${node.stageContext} ${node.nodeTitle} ${node.nodeId}`);
        return queryTokens.every((token) => haystack.includes(token));
      });
    }
  } else {
    matchedNodes = allNodes;
  }

  if (matchedNodes.length === 0) {
    return {
      found: false,
      roadmapId: resolvedRoadmapId,
      roadmapTitle,
      totalRoadmapNodes: allNodes.length,
      nodes: [],
      stages: [],
      isCompact: true,
    };
  }

  const stageMap = new Map<string, ResolvedRoadmapBlockNode[]>();
  for (const node of matchedNodes) {
    const list = stageMap.get(node.stageContext);
    if (list) {
      list.push(node);
    } else {
      stageMap.set(node.stageContext, [node]);
    }
  }

  const stages = Array.from(stageMap.entries()).map(([stageContext, nodes]) => ({
    stageContext,
    nodes,
  }));

  return {
    found: true,
    roadmapId: resolvedRoadmapId,
    roadmapTitle,
    totalRoadmapNodes: allNodes.length,
    nodes: matchedNodes,
    stages,
    isCompact: matchedNodes.length <= COMPACT_NODE_LIMIT,
  };
}

const ACTION_BUTTONS: Array<{
  action: RoadmapBlockNodeAction;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { action: "explain", label: "Explain", Icon: BookOpen },
  { action: "diagnose", label: "Diagnose", Icon: Stethoscope },
  { action: "practice", label: "Practice", Icon: Code2 },
  { action: "flashcards", label: "Flashcards", Icon: Layers },
];

export const EmbeddableRoadmapBlock: React.FC<EmbeddableRoadmapBlockProps> = ({
  payload,
  mode,
  onNodeAction,
  onOpenInPanel,
  className = "",
}) => {
  const effectiveMode = mode ?? payload.placement;
  const [filterText, setFilterText] = useState("");
  const resolved = useMemo(() => resolveEmbeddableRoadmapBlockData(payload), [payload]);

  const filteredStages = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return resolved.stages;
    return resolved.stages
      .map((stage) => ({
        stageContext: stage.stageContext,
        nodes: stage.nodes.filter(
          (node) =>
            node.nodeTitle.toLowerCase().includes(q) ||
            node.stageContext.toLowerCase().includes(q) ||
            node.nodeId.toLowerCase().includes(q)
        ),
      }))
      .filter((stage) => stage.nodes.length > 0);
  }, [filterText, resolved.stages]);

  if (!resolved.found) {
    return (
      <div
        className={`rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/60 p-4 text-sm text-zinc-600 dark:text-zinc-400 ${className}`}
      >
        <p className="font-medium text-zinc-900 dark:text-zinc-100">{payload.title}</p>
        <p className="mt-1 text-xs">
          Could not find matching nodes for roadmap{" "}
          <code className="font-mono">{payload.roadmapId}</code>
          {payload.sectionQuery ? ` ("${payload.sectionQuery}")` : ""}.
        </p>
      </div>
    );
  }

  // Inline preview card when the payload targets the side panel
  if (effectiveMode === "inline" && payload.placement === "panel") {
    const previewNodes = resolved.nodes.slice(0, 6);
    const remainingCount = Math.max(0, resolved.nodes.length - previewNodes.length);
    return (
      <div
        className={`rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/90 p-4 shadow-sm ${className}`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-wide text-indigo-600 dark:text-indigo-400">
              <span>Roadmap Block</span>
              <span className="text-zinc-300 dark:text-zinc-700">•</span>
              <span>{resolved.roadmapTitle}</span>
            </div>
            <h4 className="mt-0.5 truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              {payload.title}
            </h4>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              {resolved.nodes.length} topics across {resolved.stages.length}{" "}
              {resolved.stages.length === 1 ? "stage" : "stages"}
            </p>
          </div>
          {onOpenInPanel ? (
            <button
              type="button"
              onClick={() => onOpenInPanel({ ...payload, placement: "panel" })}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 px-3 py-1.5 text-xs font-medium text-white dark:text-zinc-900 hover:bg-zinc-700 dark:hover:bg-zinc-200 transition-colors"
            >
              <PanelRightOpen className="h-3.5 w-3.5" />
              <span>Open in side panel</span>
            </button>
          ) : null}
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {previewNodes.map((node) => (
            <span
              key={node.nodeId}
              className="inline-flex items-center rounded-md border border-zinc-200/90 dark:border-zinc-700/80 bg-zinc-50 dark:bg-zinc-800/80 px-2 py-0.5 text-xs text-zinc-700 dark:text-zinc-300"
            >
              {node.nodeTitle}
            </span>
          ))}
          {remainingCount > 0 ? (
            <span className="inline-flex items-center rounded-md px-2 py-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              +{remainingCount} more
            </span>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/90 ${
        effectiveMode === "panel" ? "flex h-full flex-col overflow-hidden" : "p-4 shadow-sm"
      } ${className}`}
    >
      <div
        className={`flex flex-wrap items-center justify-between gap-2 ${
          effectiveMode === "panel"
            ? "border-b border-zinc-200 dark:border-zinc-800 px-4 py-3"
            : "pb-3 border-b border-zinc-100 dark:border-zinc-800/80"
        }`}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-wide text-indigo-600 dark:text-indigo-400">
            <span>{resolved.roadmapTitle}</span>
            <span className="text-zinc-300 dark:text-zinc-700">•</span>
            <span>{resolved.nodes.length} topics</span>
          </div>
          <h3 className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            {payload.title}
          </h3>
        </div>
        {effectiveMode === "inline" && onOpenInPanel ? (
          <button
            type="button"
            onClick={() => onOpenInPanel({ ...payload, placement: "panel" })}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 px-2.5 py-1 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <PanelRightOpen className="h-3.5 w-3.5" />
            <span>Open in side panel</span>
          </button>
        ) : null}
      </div>

      {effectiveMode === "panel" && resolved.nodes.length > COMPACT_NODE_LIMIT ? (
        <div className="border-b border-zinc-100 dark:border-zinc-800/80 px-4 py-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={filterText}
              onChange={(event) => setFilterText(event.target.value)}
              placeholder="Filter topics in this block..."
              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 py-1.5 pl-8 pr-3 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </div>
      ) : null}

      <div
        className={
          effectiveMode === "panel"
            ? "flex-1 overflow-y-auto px-4 py-3 space-y-4"
            : "mt-3 space-y-3"
        }
      >
        {filteredStages.map((stage) => (
          <div key={stage.stageContext} className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              {stage.stageContext}
            </div>
            <div className="grid grid-cols-1 gap-2">
              {stage.nodes.map((node) => (
                <div
                  key={node.nodeId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/70 px-3 py-2"
                >
                  <span className="text-xs font-medium text-zinc-900 dark:text-zinc-100">
                    {node.nodeTitle}
                  </span>
                  {onNodeAction ? (
                    <div className="flex flex-wrap items-center gap-1">
                      {ACTION_BUTTONS.map(({ action, label, Icon }) => (
                        <button
                          key={action}
                          type="button"
                          onClick={() => onNodeAction(action, node)}
                          className="inline-flex items-center gap-1 rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-2 py-0.5 text-[11px] font-medium text-zinc-700 dark:text-zinc-200 hover:border-indigo-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
                        >
                          <Icon className="h-3 w-3" />
                          <span>{label}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
