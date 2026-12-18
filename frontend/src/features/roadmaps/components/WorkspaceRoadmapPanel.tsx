import React, { useEffect, useMemo, useState } from "react";
import type {
  RoadmapNodesWorkspacePanelPayload,
  RoadmapWorkspacePanelPayload,
} from "@charan-interiors/contracts";
import {
  ArrowDown,
  BookOpen,
  Code2,
  GitBranch,
  Layers,
  List,
  Map as MapIcon,
  Stethoscope,
} from "lucide-react";
import { ROADMAP_CATALOG } from "../data/roadmapCatalog";
import { getCatalogRoadmapChapters } from "../data/catalogRoadmaps";
import roadmapConceptIndexRaw from "../data/roadmapConceptIndex.json";
import { RoadmapCanvas } from "./RoadmapCanvas";
import type { ResolvedRoadmapBlockNode, RoadmapBlockNodeAction } from "./EmbeddableRoadmapBlock";

export type WorkspaceRoadmapPayload =
  RoadmapWorkspacePanelPayload | RoadmapNodesWorkspacePanelPayload;

export interface WorkspaceRoadmapNodeItem extends ResolvedRoadmapBlockNode {
  orderIndex: number;
  guideSummary?: string | undefined;
}

export interface ResolvedWorkspaceRoadmapData {
  found: boolean;
  kind: WorkspaceRoadmapPayload["kind"];
  roadmapId: string;
  roadmapTitle: string;
  focusNodeId?: string | undefined;
  nodes: WorkspaceRoadmapNodeItem[];
}

export interface WorkspaceRoadmapPanelProps {
  payload: WorkspaceRoadmapPayload;
  onNodeAction?: (action: RoadmapBlockNodeAction, node: ResolvedRoadmapBlockNode) => void;
  className?: string;
}

interface NodeGuideJsonEntry {
  description?: string;
}

const CONCEPT_INDEX: Record<string, string[][]> = roadmapConceptIndexRaw;

const NODE_GUIDE_LOADERS: Record<string, () => Promise<Record<string, NodeGuideJsonEntry>>> =
  typeof import.meta.glob === "function"
    ? import.meta.glob<Record<string, NodeGuideJsonEntry>>("../data/nodeGuides/*.json", {
        import: "default",
      })
    : {};

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function resolveRoadmapCatalogId(rawIdOrName: string): {
  id: string;
  title: string;
} | null {
  const trimmed = rawIdOrName.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  const norm = normalizeText(trimmed);
  const slug = norm.replace(/\s+/g, "-");

  const entry =
    ROADMAP_CATALOG.find((e) => e.id.toLowerCase() === lower) ??
    ROADMAP_CATALOG.find(
      (e) =>
        e.id.toLowerCase() === `skill-${slug}` ||
        e.id.toLowerCase() === `role-${slug}` ||
        e.id.toLowerCase() === `best-practice-${slug}`
    ) ??
    ROADMAP_CATALOG.find((e) => normalizeText(e.title) === norm);

  if (entry) {
    return { id: entry.id, title: entry.title };
  }
  if (CONCEPT_INDEX[lower]) {
    return { id: lower, title: trimmed };
  }
  return null;
}

export function resolveWorkspaceRoadmapPayload(
  payload: WorkspaceRoadmapPayload
): ResolvedWorkspaceRoadmapData {
  if (payload.kind === "roadmap") {
    const resolved = resolveRoadmapCatalogId(payload.roadmapId);
    const roadmapId = resolved?.id ?? payload.roadmapId.trim();
    const roadmapTitle = resolved?.title ?? payload.title ?? roadmapId;
    const rawTuples = CONCEPT_INDEX[roadmapId] ?? [];

    if (!resolved && rawTuples.length === 0) {
      return {
        found: false,
        kind: "roadmap",
        roadmapId,
        roadmapTitle,
        nodes: [],
      };
    }

    const nodes: WorkspaceRoadmapNodeItem[] = rawTuples
      .filter(
        (tuple): tuple is [string, string, ...string[]] =>
          typeof tuple[0] === "string" && typeof tuple[1] === "string"
      )
      .map((tuple, idx) => ({
        orderIndex: idx,
        nodeId: tuple[0],
        nodeTitle: tuple[1],
        stageContext: tuple[2] || "Core Topics",
        roadmapId,
        roadmapTitle,
      }));

    let focusNodeId: string | undefined;
    if (payload.focusNodeId) {
      const rawFocus = payload.focusNodeId.trim().toLowerCase();
      const normFocus = normalizeText(payload.focusNodeId);
      const match =
        nodes.find((n) => n.nodeId.toLowerCase() === rawFocus) ??
        nodes.find((n) => normalizeText(n.nodeTitle) === normFocus);
      focusNodeId = match?.nodeId;
    }

    return {
      found: true,
      kind: "roadmap",
      roadmapId,
      roadmapTitle,
      ...(focusNodeId ? { focusNodeId } : {}),
      nodes,
    };
  }

  // kind === "roadmap_nodes"
  const resolvedEntry = payload.roadmapId ? resolveRoadmapCatalogId(payload.roadmapId) : null;
  let inferredRoadmapId = resolvedEntry?.id ?? "";
  let inferredRoadmapTitle = resolvedEntry?.title ?? payload.title;

  const searchRoadmaps: Array<[string, string[][]]> = resolvedEntry
    ? [[resolvedEntry.id, CONCEPT_INDEX[resolvedEntry.id] ?? []]]
    : Object.entries(CONCEPT_INDEX);

  const orderedNodes: WorkspaceRoadmapNodeItem[] = [];
  const seen = new Set<string>();

  for (const rawNodeId of payload.nodeIds) {
    const lower = rawNodeId.trim().toLowerCase();
    const norm = normalizeText(rawNodeId);
    if (!lower) continue;

    for (const [rmId, tuples] of searchRoadmaps) {
      const match =
        tuples.find((t) => typeof t[0] === "string" && t[0].toLowerCase() === lower) ??
        tuples.find((t) => typeof t[1] === "string" && normalizeText(t[1]) === norm);

      if (match && typeof match[0] === "string" && typeof match[1] === "string") {
        const key = `${rmId}::${match[0]}`;
        if (!seen.has(key)) {
          seen.add(key);
          const catalogEntry = ROADMAP_CATALOG.find((e) => e.id === rmId);
          const rmTitle = catalogEntry?.title ?? rmId;
          if (!inferredRoadmapId) {
            inferredRoadmapId = rmId;
            inferredRoadmapTitle = rmTitle;
          }
          orderedNodes.push({
            orderIndex: orderedNodes.length,
            nodeId: match[0],
            nodeTitle: match[1],
            stageContext: match[2] || "Core Topics",
            roadmapId: rmId,
            roadmapTitle: rmTitle,
          });
        }
        break;
      }
    }
  }

  return {
    found: orderedNodes.length > 0,
    kind: "roadmap_nodes",
    roadmapId: inferredRoadmapId || payload.roadmapId || "",
    roadmapTitle: inferredRoadmapTitle,
    nodes: orderedNodes,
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

export const WorkspaceRoadmapPanel: React.FC<WorkspaceRoadmapPanelProps> = ({
  payload,
  onNodeAction,
  className = "",
}) => {
  const resolved = useMemo(() => resolveWorkspaceRoadmapPayload(payload), [payload]);
  const [viewMode, setViewMode] = useState<"canvas" | "outline">("canvas");
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    resolved.focusNodeId ?? resolved.nodes[0]?.nodeId ?? null
  );
  const [guidesByNodeId, setGuidesByNodeId] = useState<Record<string, NodeGuideJsonEntry>>({});

  useEffect(() => {
    setSelectedNodeId(resolved.focusNodeId ?? resolved.nodes[0]?.nodeId ?? null);
  }, [resolved.focusNodeId, resolved.roadmapId, payload.kind]);

  // Lazily load guide summaries for the active roadmap
  useEffect(() => {
    if (!resolved.roadmapId) {
      setGuidesByNodeId({});
      return;
    }
    const loaderKey = `../data/nodeGuides/${resolved.roadmapId}.json`;
    const loader = NODE_GUIDE_LOADERS[loaderKey];
    if (!loader) {
      setGuidesByNodeId({});
      return;
    }
    let cancelled = false;
    void loader()
      .then((data) => {
        if (!cancelled && data && typeof data === "object") {
          setGuidesByNodeId(data);
        }
      })
      .catch(() => {
        if (!cancelled) setGuidesByNodeId({});
      });
    return () => {
      cancelled = true;
    };
  }, [resolved.roadmapId]);

  const chapters = useMemo(() => {
    if (payload.kind !== "roadmap" || !resolved.found) return [];
    return getCatalogRoadmapChapters(resolved.roadmapId, resolved.roadmapTitle);
  }, [payload.kind, resolved.found, resolved.roadmapId, resolved.roadmapTitle]);

  const selectedRowNumber = useMemo(() => {
    if (!selectedNodeId || chapters.length === 0) return null;
    const targetNode = resolved.nodes.find((n) => n.nodeId === selectedNodeId);
    if (!targetNode) return null;
    const normTitle = normalizeText(targetNode.nodeTitle);
    const normStage = normalizeText(targetNode.stageContext);
    const matchedChapter =
      chapters.find((c) =>
        normalizeText(c.chapter_title ?? c.merchant ?? "").includes(normTitle)
      ) ??
      chapters.find((c) => normalizeText(c.chapter_title ?? c.merchant ?? "") === normStage) ??
      chapters.find((c) => normalizeText(c.summary ?? "").includes(normTitle));
    return matchedChapter?.row ?? null;
  }, [chapters, resolved.nodes, selectedNodeId]);

  const activeSelectedNode = useMemo<ResolvedRoadmapBlockNode | null>(() => {
    if (!selectedNodeId) return resolved.nodes[0] ?? null;
    return resolved.nodes.find((n) => n.nodeId === selectedNodeId) ?? resolved.nodes[0] ?? null;
  }, [resolved.nodes, selectedNodeId]);

  if (!resolved.found) {
    return (
      <div
        className={`rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/60 p-4 text-sm text-zinc-600 dark:text-zinc-400 ${className}`}
      >
        <p className="font-medium text-zinc-900 dark:text-zinc-100">
          {payload.title ?? "Roadmap View"}
        </p>
        <p className="mt-1 text-xs">
          No matching roadmap topics were found in Sara&apos;s curated Roadmaps catalog.
        </p>
      </div>
    );
  }

  // Full interactive roadmap canvas view (kind === "roadmap")
  if (payload.kind === "roadmap") {
    const activeGuide = activeSelectedNode
      ? guidesByNodeId[activeSelectedNode.nodeId]?.description
      : undefined;

    return (
      <div className={`flex h-full min-h-0 flex-col ${className}`}>
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] px-4 py-2">
          <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted,#737373)]">
            <span className="font-medium text-[var(--text-strong,#161616)]">
              {resolved.roadmapTitle}
            </span>
            <span>•</span>
            <span className="tabular-nums">{resolved.nodes.length} topics</span>
          </div>
          <div className="inline-flex items-center rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setViewMode("canvas")}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium transition-colors ${
                viewMode === "canvas"
                  ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                  : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
              }`}
            >
              <MapIcon className="h-3 w-3" />
              <span>Canvas</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("outline")}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium transition-colors ${
                viewMode === "outline"
                  ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                  : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
              }`}
            >
              <List className="h-3 w-3" />
              <span>Topics</span>
            </button>
          </div>
        </div>

        <div className="relative min-h-0 flex-1 overflow-hidden">
          {viewMode === "canvas" && chapters.length > 0 ? (
            <RoadmapCanvas
              isOpen={true}
              onClose={() => undefined}
              chapters={chapters}
              selectedRow={selectedRowNumber}
              onSelectChapter={(rowNum) => {
                const chapter = chapters.find((c) => c.row === rowNum);
                if (!chapter) return;
                const normChapter = normalizeText(chapter.chapter_title ?? chapter.merchant ?? "");
                const match =
                  resolved.nodes.find((n) => normalizeText(n.stageContext) === normChapter) ??
                  resolved.nodes.find((n) => normalizeText(n.nodeTitle).includes(normChapter));
                if (match) {
                  setSelectedNodeId(match.nodeId);
                }
              }}
              docTitle={resolved.roadmapTitle}
              mode="docked"
              showExploreButton={false}
            />
          ) : (
            <div className="h-full overflow-y-auto px-4 py-3 space-y-2">
              {resolved.nodes.map((node) => {
                const isSelected = activeSelectedNode?.nodeId === node.nodeId;
                return (
                  <button
                    key={node.nodeId}
                    type="button"
                    onClick={() => setSelectedNodeId(node.nodeId)}
                    className={`w-full text-left rounded-lg border px-3 py-2 transition-colors ${
                      isSelected
                        ? "border-indigo-400 bg-indigo-50/70 dark:border-indigo-500/70 dark:bg-indigo-950/40"
                        : "border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-900/60 hover:border-zinc-300 dark:hover:border-zinc-700"
                    }`}
                  >
                    <div className="text-[10px] font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                      {node.stageContext}
                    </div>
                    <div className="text-xs font-medium text-zinc-900 dark:text-zinc-100">
                      {node.nodeTitle}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {activeSelectedNode && onNodeAction ? (
          <div className="shrink-0 border-t border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-raised,#fafafa)] px-4 py-3 dark:bg-zinc-900/80">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                  {activeSelectedNode.stageContext}
                </div>
                <div className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  {activeSelectedNode.nodeTitle}
                </div>
                {activeGuide ? (
                  <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-400">
                    {activeGuide}
                  </p>
                ) : null}
              </div>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              {ACTION_BUTTONS.map(({ action, label, Icon }) => (
                <button
                  key={action}
                  type="button"
                  onClick={() => onNodeAction(action, activeSelectedNode)}
                  className="inline-flex items-center gap-1 rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-2.5 py-1 text-[11px] font-medium text-zinc-700 dark:text-zinc-200 hover:border-indigo-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
                >
                  <Icon className="h-3 w-3" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  // Focused prerequisite -> unlock node slice (kind === "roadmap_nodes")
  return (
    <div className={`flex h-full min-h-0 flex-col ${className}`}>
      <div className="shrink-0 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] px-4 py-2.5">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
          <GitBranch className="h-3.5 w-3.5" />
          <span>{resolved.roadmapTitle}</span>
          <span className="text-zinc-300 dark:text-zinc-700">•</span>
          <span className="tabular-nums">
            {resolved.nodes.length} {resolved.nodes.length === 1 ? "node" : "nodes"}
          </span>
        </div>
        {payload.reason ? (
          <p className="mt-1 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
            {payload.reason}
          </p>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        <ol className="space-y-1">
          {resolved.nodes.map((node, index) => {
            const isSelected = selectedNodeId === node.nodeId;
            const guideSummary = guidesByNodeId[node.nodeId]?.description;
            const stepRole =
              resolved.nodes.length === 1
                ? "Target"
                : index === 0
                  ? "Start / Prerequisite"
                  : index === resolved.nodes.length - 1
                    ? "Next Unlock"
                    : `Step ${index + 1}`;

            return (
              <li key={`${node.roadmapId}-${node.nodeId}`} className="list-none">
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedNodeId(node.nodeId)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedNodeId(node.nodeId);
                    }
                  }}
                  className={`cursor-pointer rounded-xl border p-3 transition-colors ${
                    isSelected
                      ? "border-indigo-400 bg-indigo-50/50 dark:border-indigo-500/70 dark:bg-indigo-950/30"
                      : "border-zinc-200/85 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-900/60 hover:border-zinc-300 dark:hover:border-zinc-700"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-[10px] font-semibold text-white tabular-nums dark:bg-zinc-100 dark:text-zinc-900">
                        {index + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                          {node.stageContext} · {stepRole}
                        </div>
                        <h4 className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                          {node.nodeTitle}
                        </h4>
                      </div>
                    </div>
                  </div>

                  {guideSummary ? (
                    <p className="mt-2 line-clamp-3 text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-400">
                      {guideSummary}
                    </p>
                  ) : null}

                  {onNodeAction ? (
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      {ACTION_BUTTONS.map(({ action, label, Icon }) => (
                        <button
                          key={action}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onNodeAction(action, node);
                          }}
                          className="inline-flex items-center gap-1 rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-2.5 py-0.5 text-[11px] font-medium text-zinc-700 dark:text-zinc-200 hover:border-indigo-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
                        >
                          <Icon className="h-3 w-3" />
                          <span>{label}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>

                {index < resolved.nodes.length - 1 ? (
                  <div className="flex justify-center py-0.5 text-zinc-300 dark:text-zinc-700">
                    <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
};
