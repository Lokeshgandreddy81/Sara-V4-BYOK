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
    if (matchedNodes.length === 1 && allNodes.length > 1) {
      const targetNode = matchedNodes[0]!;
      const targetStageNorm = normalizeText(targetNode.stageContext);
      const sameStage = targetStageNorm
        ? allNodes.filter((n) => normalizeText(n.stageContext) === targetStageNorm)
        : [];
      if (sameStage.length > 1 && sameStage.length <= 24) {
        matchedNodes = sameStage;
      } else {
        const idx = allNodes.findIndex((n) => n.nodeId === targetNode.nodeId);
        if (idx >= 0) {
          const start = Math.max(0, idx - 4);
          const end = Math.min(allNodes.length, idx + 5);
          matchedNodes = allNodes.slice(start, end);
        }
      }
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
  const showGraphView = resolved.nodes.length <= 24;
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    () => resolved.nodes[0]?.nodeId ?? null
  );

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

  const graphLayout = useMemo(() => {
    const nodes = resolved.nodes;
    if (nodes.length === 0) {
      return {
        focal: null as ResolvedRoadmapBlockNode | null,
        left: [] as ResolvedRoadmapBlockNode[],
        right: [] as ResolvedRoadmapBlockNode[],
      };
    }
    const normSection = payload.sectionQuery ? normalizeText(payload.sectionQuery) : "";
    const focalIndex = normSection
      ? Math.max(
          0,
          nodes.findIndex((n) => normalizeText(n.nodeTitle) === normSection)
        )
      : 0;
    const focal = nodes[focalIndex] ?? nodes[0]!;
    const others = nodes.filter((_, idx) => idx !== focalIndex);
    const splitAt = Math.ceil(others.length / 2);
    return {
      focal,
      left: others.slice(0, splitAt),
      right: others.slice(splitAt),
    };
  }, [payload.sectionQuery, resolved.nodes]);

  const selectedGraphNode = useMemo(
    () =>
      resolved.nodes.find((n) => n.nodeId === selectedNodeId) ??
      graphLayout.focal ??
      resolved.nodes[0] ??
      null,
    [graphLayout.focal, resolved.nodes, selectedNodeId]
  );

  if (!resolved.found) {
    return (
      <div
        className={`rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#f7f8fa)] p-4 text-sm text-[var(--text-weak,#52525b)] ${className}`}
      >
        <p className="font-serif text-base font-medium text-[var(--text-strong,#161616)]">
          {payload.title}
        </p>
        <p className="mt-1 text-xs text-[var(--text-muted,#666c75)]">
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
        className={`rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#f7f8fa)] p-4 shadow-sm ${className}`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-[10.5px] font-semibold uppercase tracking-wider text-indigo-400">
              <span>Roadmap Block</span>
              <span className="text-[var(--text-muted,#666c75)]">•</span>
              <span>{resolved.roadmapTitle}</span>
            </div>
            <h4 className="mt-1 line-clamp-2 font-serif text-[15px] font-medium leading-snug text-[var(--text-strong,#161616)]">
              {payload.title}
            </h4>
            <p className="mt-0.5 text-xs tabular-nums text-[var(--text-muted,#666c75)]">
              {resolved.nodes.length} topics across {resolved.stages.length}{" "}
              {resolved.stages.length === 1 ? "stage" : "stages"}
            </p>
          </div>
          {onOpenInPanel ? (
            <button
              type="button"
              onClick={() => onOpenInPanel({ ...payload, placement: "panel" })}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-inset,#eef0f4)] px-3 py-1.5 text-xs font-medium text-[var(--text-strong,#161616)] transition-colors hover:border-[var(--accent-brand,#3794ff)] hover:text-[var(--accent-brand,#3794ff)]"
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
              className="inline-flex items-center rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-inset,#eef0f4)] px-2.5 py-0.5 text-xs font-medium text-[var(--text-strong,#161616)]"
            >
              {node.nodeTitle}
            </span>
          ))}
          {remainingCount > 0 ? (
            <span className="inline-flex items-center rounded-full px-2 py-0.5 text-xs tabular-nums text-[var(--text-muted,#666c75)]">
              +{remainingCount} more
            </span>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`${
        effectiveMode === "panel"
          ? "flex h-full flex-col overflow-hidden bg-[var(--surface-base,#ffffff)]"
          : "rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] p-4 shadow-sm"
      } ${className}`}
    >
      <div
        className={`flex items-start justify-between gap-3 border-b border-[var(--border-weak,rgba(0,0,0,0.1))] ${
          effectiveMode === "panel" ? "px-4 py-2.5" : "pb-3"
        }`}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-[10.5px] font-semibold uppercase tracking-wider text-indigo-400">
            <span>{resolved.roadmapTitle}</span>
            <span className="text-[var(--text-muted,#666c75)]">•</span>
            <span className="tabular-nums">{resolved.nodes.length} topics</span>
          </div>
          {effectiveMode !== "panel" && (
            <h3 className="mt-0.5 line-clamp-2 font-serif text-[15px] font-medium leading-snug text-[var(--text-strong,#161616)]">
              {payload.title}
            </h3>
          )}
        </div>
        {effectiveMode !== "panel" && onOpenInPanel ? (
          <button
            type="button"
            onClick={() => onOpenInPanel({ ...payload, placement: "panel" })}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-inset,#eef0f4)] px-3 py-1.5 text-xs font-medium text-[var(--text-strong,#161616)] transition-colors hover:border-[var(--accent-brand,#3794ff)] hover:text-[var(--accent-brand,#3794ff)]"
          >
            <PanelRightOpen className="h-3.5 w-3.5" />
            <span>Open in side panel</span>
          </button>
        ) : null}
      </div>

      {showGraphView && graphLayout.focal ? (
        <div className="flex min-h-0 flex-1 flex-col justify-between overflow-y-auto">
          <div className="relative overflow-x-auto px-3 py-5">
            <div className="relative mx-auto flex min-w-[460px] max-w-[760px] items-center justify-center">
              {/* Subtle vertical center axis */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-0 bottom-0 left-1/2 w-px -translate-x-1/2 bg-[var(--border-weak,rgba(0,0,0,0.12))]"
              />

              {/* Left branches */}
              {graphLayout.left.length > 0 && (
                <div className="flex flex-1 items-center justify-end">
                  <div className="relative flex flex-col items-end gap-2.5 py-1 pr-4">
                    {graphLayout.left.length > 1 && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute right-0 top-4 bottom-4 w-px bg-[var(--text-muted,#666c75)]/45"
                      />
                    )}
                    {graphLayout.left.map((node) => {
                      const isSelected = selectedGraphNode?.nodeId === node.nodeId;
                      return (
                        <div key={node.nodeId} className="relative flex items-center">
                          <button
                            type="button"
                            onClick={() => setSelectedNodeId(node.nodeId)}
                            className={`cursor-pointer rounded-none border px-3 py-1.5 text-right text-xs font-medium transition-colors ${
                              isSelected
                                ? "border-[var(--accent-brand,#3794ff)] bg-[var(--surface-inset,#eef0f4)] text-[var(--text-strong,#161616)]"
                                : "border-[var(--border-weak,rgba(0,0,0,0.16))] bg-[var(--surface-raised,#f7f8fa)] text-[var(--text-strong,#161616)] hover:border-[var(--text-muted,#666c75)]"
                            }`}
                          >
                            {node.nodeTitle}
                          </button>
                          <span
                            aria-hidden="true"
                            className="h-px w-4 shrink-0 bg-[var(--text-muted,#666c75)]/45"
                          />
                        </div>
                      );
                    })}
                  </div>
                  <span
                    aria-hidden="true"
                    className="h-px w-4 shrink-0 bg-[var(--text-muted,#666c75)]/45"
                  />
                </div>
              )}

              {/* Center focal node */}
              <div className="relative z-10 shrink-0">
                <button
                  type="button"
                  onClick={() => setSelectedNodeId(graphLayout.focal!.nodeId)}
                  className={`min-w-[140px] max-w-[200px] cursor-pointer rounded-none border px-4 py-2.5 text-center text-xs font-semibold transition-all ${
                    selectedGraphNode?.nodeId === graphLayout.focal.nodeId
                      ? "border-[var(--accent-brand,#3794ff)] bg-[var(--text-strong,#161616)] text-[var(--surface-base,#ffffff)] ring-2 ring-[var(--accent-brand,#3794ff)]/40"
                      : "border-transparent bg-[var(--text-strong,#161616)] text-[var(--surface-base,#ffffff)] hover:opacity-90"
                  }`}
                >
                  {graphLayout.focal.nodeTitle}
                </button>
              </div>

              {/* Right branches */}
              {graphLayout.right.length > 0 && (
                <div className="flex flex-1 items-center justify-start">
                  <span
                    aria-hidden="true"
                    className="h-px w-4 shrink-0 bg-[var(--text-muted,#666c75)]/45"
                  />
                  <div className="relative flex flex-col items-start gap-2.5 py-1 pl-4">
                    {graphLayout.right.length > 1 && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute left-0 top-4 bottom-4 w-px bg-[var(--text-muted,#666c75)]/45"
                      />
                    )}
                    {graphLayout.right.map((node) => {
                      const isSelected = selectedGraphNode?.nodeId === node.nodeId;
                      return (
                        <div key={node.nodeId} className="relative flex items-center">
                          <span
                            aria-hidden="true"
                            className="h-px w-4 shrink-0 bg-[var(--text-muted,#666c75)]/45"
                          />
                          <button
                            type="button"
                            onClick={() => setSelectedNodeId(node.nodeId)}
                            className={`cursor-pointer rounded-none border px-3 py-1.5 text-left text-xs font-medium transition-colors ${
                              isSelected
                                ? "border-[var(--accent-brand,#3794ff)] bg-[var(--surface-inset,#eef0f4)] text-[var(--text-strong,#161616)]"
                                : "border-[var(--border-weak,rgba(0,0,0,0.16))] bg-[var(--surface-raised,#f7f8fa)] text-[var(--text-strong,#161616)] hover:border-[var(--text-muted,#666c75)]"
                            }`}
                          >
                            {node.nodeTitle}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          {selectedGraphNode && onNodeAction ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-raised,#f7f8fa)] px-3.5 py-2.5">
              <div className="min-w-0">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted,#666c75)]">
                  {selectedGraphNode.stageContext}
                </div>
                <div className="truncate text-xs font-semibold text-[var(--text-strong,#161616)]">
                  {selectedGraphNode.nodeTitle}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {ACTION_BUTTONS.map(({ action, label, Icon }) => (
                  <button
                    key={action}
                    type="button"
                    onClick={() => onNodeAction(action, selectedGraphNode)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-inset,#eef0f4)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-strong,#161616)] transition-colors hover:border-[var(--accent-brand,#3794ff)] hover:text-[var(--accent-brand,#3794ff)]"
                  >
                    <Icon className="h-3 w-3" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <>
          {effectiveMode === "panel" && resolved.nodes.length > COMPACT_NODE_LIMIT ? (
            <div className="border-b border-[var(--border-weak,rgba(0,0,0,0.1))] px-4 py-2.5">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted,#666c75)]" />
                <input
                  type="text"
                  value={filterText}
                  onChange={(event) => setFilterText(event.target.value)}
                  placeholder="Filter topics in this block..."
                  className="w-full rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#f7f8fa)] py-1.5 pl-8 pr-3 text-xs text-[var(--text-strong,#161616)] placeholder:text-[var(--text-muted,#666c75)] focus:border-[var(--accent-brand,#3794ff)] focus:outline-none"
                />
              </div>
            </div>
          ) : null}

          <div
            className={
              effectiveMode === "panel"
                ? "flex-1 space-y-4 overflow-y-auto px-4 py-3"
                : "mt-3 space-y-3"
            }
          >
            {filteredStages.map((stage) => (
              <div key={stage.stageContext} className="space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted,#666c75)]">
                  {stage.stageContext}
                </div>
                <div className="grid grid-cols-1 gap-2">
                  {stage.nodes.map((node) => (
                    <div
                      key={node.nodeId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-raised,#f7f8fa)] px-3 py-2"
                    >
                      <span className="text-xs font-medium text-[var(--text-strong,#161616)]">
                        {node.nodeTitle}
                      </span>
                      {onNodeAction ? (
                        <div className="flex flex-wrap items-center gap-1">
                          {ACTION_BUTTONS.map(({ action, label, Icon }) => (
                            <button
                              key={action}
                              type="button"
                              onClick={() => onNodeAction(action, node)}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-inset,#eef0f4)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-strong,#161616)] transition-colors hover:border-[var(--accent-brand,#3794ff)] hover:text-[var(--accent-brand,#3794ff)]"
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
        </>
      )}
    </div>
  );
};
