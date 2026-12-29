import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
  StepBack,
  StepForward,
} from "lucide-react";
import type { DiagramPreview } from "./DiagramPreviewContext";
import { useDiagramPreview } from "./DiagramPreviewContext";
import { DiagramMiniMap } from "./DiagramMiniMap";
import {
  calculateWhatIfImpact,
  compareFlowcharts,
  findDirectedPath,
  parseFlowchart,
  setFlowchartDirection,
  type DiagramEdge,
} from "./diagramGraph";

interface DiagramPreviewToolsProps {
  preview: DiagramPreview;
  zoom: number;
  viewportRef: React.RefObject<HTMLDivElement | null>;
  contentRef: React.RefObject<HTMLDivElement | null>;
  onCanvasPointerDown: (event: React.PointerEvent<HTMLDivElement>) => void;
  onCanvasPointerMove: (event: React.PointerEvent<HTMLDivElement>) => void;
  onCanvasPointerEnd: () => void;
  onSourceChange: (source: string) => Promise<void>;
}

type PreviewMode = "inspect" | "trace" | "present" | "motion" | "compare" | "quality" | "whatif";
type WhatIfChange = { kind: "node" | "edge"; id: string };

function describeRole(incoming: number, outgoing: number): string {
  if (incoming === 0 && outgoing > 0) return "Entry point in the connections shown.";
  if (incoming > 0 && outgoing === 0) return "Endpoint in the connections shown.";
  if (incoming > 0 && outgoing > 0) return "Sits between incoming and outgoing connections.";
  return "No connections are shown for this component.";
}

function ComparisonColumn({
  title,
  nodes,
  connections,
  addedNodes,
  addedConnections,
  tradeoffs,
  side,
}: {
  title: string;
  nodes: string[];
  connections: string[];
  addedNodes: string[];
  addedConnections: string[];
  tradeoffs: string[];
  side: "A" | "B";
}) {
  return (
    <section className="min-w-0" aria-label={`Design ${side}: ${title}`}>
      <h3 className="truncate text-[12px] font-semibold text-neutral-900" title={title}>
        {title}
      </h3>
      <ComparisonList title="Components" shared={nodes} unique={addedNodes} />
      <ComparisonList title="Connections" shared={connections} unique={addedConnections} />
      <div className="mt-2">
        <h4 className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
          Tradeoff-related labels
        </h4>
        {tradeoffs.length ? (
          <ul className="mt-1 space-y-0.5">
            {tradeoffs.map((item) => (
              <li key={item} className="break-words text-[11px] leading-4 text-neutral-700">
                {item}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-[11px] leading-4 text-neutral-400">
            None labeled in this diagram.
          </p>
        )}
      </div>
    </section>
  );
}

function ComparisonList({
  title,
  shared,
  unique,
}: {
  title: string;
  shared: string[];
  unique: string[];
}) {
  return (
    <div className="mt-2">
      <h4 className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
        {title}
      </h4>
      {unique.length || shared.length ? (
        <ul className="mt-1 space-y-0.5">
          {unique.map((item) => (
            <li
              key={`unique-${item}`}
              className="break-words text-[11px] leading-4 font-medium text-[var(--accent-brand,#0047ff)]"
            >
              + {item}
            </li>
          ))}
          {shared.map((item) => (
            <li
              key={`shared-${item}`}
              className="break-words text-[11px] leading-4 text-neutral-500"
            >
              = {item}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-[11px] leading-4 text-neutral-400">
          No {title.toLowerCase()} detected.
        </p>
      )}
    </div>
  );
}

export const DiagramPreviewTools: React.FC<DiagramPreviewToolsProps> = ({
  preview,
  zoom,
  viewportRef,
  contentRef,
  onCanvasPointerDown,
  onCanvasPointerMove,
  onCanvasPointerEnd,
  onSourceChange,
}) => {
  const previewController = useDiagramPreview();
  const parsed = useMemo(() => parseFlowchart(preview.source), [preview.source]);
  const graph = parsed.graph;
  const [mode, setMode] = useState<PreviewMode>("inspect");
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [traceStartId, setTraceStartId] = useState<string | null>(null);
  const [traceEdges, setTraceEdges] = useState<DiagramEdge[] | null>(null);
  const [traceMessage, setTraceMessage] = useState("");
  const [presentationIndex, setPresentationIndex] = useState(0);
  const [motionIndex, setMotionIndex] = useState(0);
  const [motionPlaying, setMotionPlaying] = useState(false);
  const [comparisonDiagramId, setComparisonDiagramId] = useState<string | null>(null);
  const [originalSource, setOriginalSource] = useState<string | null>(null);
  const [layoutBusy, setLayoutBusy] = useState(false);
  const [layoutError, setLayoutError] = useState("");
  const [whatIfSelection, setWhatIfSelection] = useState<WhatIfChange | null>(null);
  const [whatIfChange, setWhatIfChange] = useState<WhatIfChange | null>(null);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(
    () =>
      typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
  const currentMotionEdge = graph?.edges[motionIndex];
  const comparisonCandidates = useMemo(
    () =>
      previewController?.availableDiagrams.flatMap((item) => {
        if (item.id === preview.id) return [];
        const candidateGraph = parseFlowchart(item.source).graph;
        return candidateGraph ? [{ preview: item, graph: candidateGraph }] : [];
      }) ?? [],
    [preview.id, previewController?.availableDiagrams]
  );
  const comparisonCandidate =
    comparisonCandidates.find((item) => item.preview.id === comparisonDiagramId) ??
    comparisonCandidates[0];
  const comparison =
    graph && comparisonCandidate ? compareFlowcharts(graph, comparisonCandidate.graph) : null;
  const whatIfImpact = graph && whatIfChange ? calculateWhatIfImpact(graph, whatIfChange) : null;

  const activeEdgeIds = useMemo(() => {
    if (mode === "present" && graph?.edges[presentationIndex]) {
      return new Set([graph.edges[presentationIndex].id]);
    }
    if (mode === "motion" && currentMotionEdge) return new Set([currentMotionEdge.id]);
    if (mode === "trace" && traceEdges) return new Set(traceEdges.map((edge) => edge.id));
    if (selectedEdgeId) return new Set([selectedEdgeId]);
    return new Set<string>();
  }, [currentMotionEdge, graph, mode, presentationIndex, selectedEdgeId, traceEdges]);

  const getNodeLabel = useCallback(
    (id: string) => graph?.nodes.find((node) => node.id === id)?.label ?? id,
    [graph]
  );

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updatePreference = () => {
      setPrefersReducedMotion(preference.matches);
      if (preference.matches) setMotionPlaying(false);
    };
    updatePreference();
    preference.addEventListener("change", updatePreference);
    return () => preference.removeEventListener("change", updatePreference);
  }, []);

  useEffect(() => {
    if (!motionPlaying || mode !== "motion" || !graph?.edges.length || prefersReducedMotion) return;
    const timer = window.setTimeout(() => {
      if (motionIndex >= graph.edges.length - 1) {
        setMotionPlaying(false);
      } else {
        setMotionIndex((index) => index + 1);
      }
    }, 1250);
    return () => window.clearTimeout(timer);
  }, [graph, mode, motionIndex, motionPlaying, prefersReducedMotion]);

  useEffect(() => {
    const root = contentRef.current;
    if (!root || !graph) return;
    const svgNodes = Array.from(root.querySelectorAll<SVGGElement>("g.node"));
    const svgEdges = Array.from(root.querySelectorAll<SVGGElement>("g.edgePath"));
    const nodeBySvgId = new Map(graph.nodes.map((node) => [node.id, node] as const));

    svgNodes.forEach((svgNode, index) => {
      const match = /^flowchart-([A-Za-z][A-Za-z0-9_]*)-\d+$/.exec(svgNode.id);
      const node = match
        ? nodeBySvgId.get(match[1])
        : svgNodes.length === graph.nodes.length
          ? graph.nodes[index]
          : undefined;
      if (!node) return;
      svgNode.setAttribute("data-preview-node", "true");
      svgNode.setAttribute("data-diagram-node-id", node.id);
      svgNode.setAttribute("tabindex", "0");
      svgNode.setAttribute("role", "button");
      svgNode.setAttribute("aria-label", `Inspect ${node.label}`);
    });

    // Mermaid emits a source-ordered edge group for the supported subset. If
    // the count disagrees, leave edges non-interactive rather than bind the
    // wrong label to a visual path.
    if (svgEdges.length !== graph.edges.length) return;
    svgEdges.forEach((svgEdge, index) => {
      const edge = graph.edges[index];
      if (!edge) return;
      svgEdge.setAttribute("data-diagram-edge-id", edge.id);
      svgEdge.setAttribute("tabindex", "0");
      svgEdge.setAttribute("role", "button");
      const from = nodeBySvgId.get(edge.from)?.label ?? edge.from;
      const to = nodeBySvgId.get(edge.to)?.label ?? edge.to;
      svgEdge.setAttribute(
        "aria-label",
        `Trace flow from ${from} to ${to}${edge.label ? `: ${edge.label}` : ""}`
      );
    });
  }, [contentRef, graph, preview.svg]);

  useEffect(() => {
    const root = contentRef.current;
    if (!root) return;
    root.querySelectorAll<SVGGElement>("[data-diagram-node-id]").forEach((node) => {
      const id = node.getAttribute("data-diagram-node-id");
      const related = Boolean(
        graph &&
        selectedNodeId &&
        graph.edges.some(
          (edge) =>
            (edge.from === selectedNodeId && edge.to === id) ||
            (edge.to === selectedNodeId && edge.from === id)
        )
      );
      node.setAttribute("data-preview-selected", String(id === selectedNodeId));
      node.setAttribute(
        "aria-pressed",
        String(
          Boolean(
            id &&
            (id === selectedNodeId ||
              id === traceStartId ||
              (whatIfSelection?.kind === "node" && whatIfSelection.id === id) ||
              (whatIfChange?.kind === "node" && whatIfChange.id === id))
          )
        )
      );
      node.setAttribute("data-preview-related", String(related));
      node.setAttribute(
        "data-preview-active-route",
        String(
          Boolean(
            mode === "trace" && traceEdges?.some((edge) => edge.from === id || edge.to === id)
          )
        )
      );
      node.setAttribute("data-preview-trace-start", String(id === traceStartId));
      node.setAttribute(
        "data-preview-presenting",
        String(
          Boolean(
            mode === "present" &&
            graph?.edges[presentationIndex] &&
            (graph.edges[presentationIndex].from === id || graph.edges[presentationIndex].to === id)
          )
        )
      );
      node.setAttribute(
        "data-preview-whatif-hidden",
        String(Boolean(whatIfChange?.kind === "node" && whatIfChange.id === id))
      );
      node.setAttribute(
        "data-preview-whatif-affected",
        String(Boolean(whatIfImpact?.affectedNodeIds.includes(id ?? "")))
      );
      if (id)
        node.setAttribute(
          "aria-label",
          `${mode === "whatif" ? "Select" : "Inspect"} component ${getNodeLabel(id)}`
        );
    });
    root.querySelectorAll<SVGGElement>("[data-diagram-edge-id]").forEach((edge) => {
      const id = edge.getAttribute("data-diagram-edge-id");
      const model = graph?.edges.find((item) => item.id === id);
      edge.setAttribute("data-preview-selected-edge", String(id === selectedEdgeId));
      edge.setAttribute(
        "aria-pressed",
        String(
          Boolean(
            id &&
            (id === selectedEdgeId ||
              traceEdges?.some((item) => item.id === id) ||
              (whatIfSelection?.kind === "edge" && whatIfSelection.id === id) ||
              (whatIfChange?.kind === "edge" && whatIfChange.id === id))
          )
        )
      );
      edge.setAttribute("data-preview-active-route", String(Boolean(id && activeEdgeIds.has(id))));
      edge.setAttribute(
        "data-preview-whatif-hidden",
        String(
          Boolean(
            whatIfChange?.kind === "node" &&
            model &&
            (model.from === whatIfChange.id || model.to === whatIfChange.id)
          )
        )
      );
      edge.setAttribute(
        "data-preview-whatif-broken",
        String(Boolean(whatIfChange?.kind === "edge" && whatIfChange.id === id))
      );
      if (model)
        edge.setAttribute(
          "aria-label",
          `${mode === "whatif" ? "Select connection to break" : "Inspect connection"}: ${getNodeLabel(model.from)} to ${getNodeLabel(model.to)}${model.label ? `, ${model.label}` : ""}`
        );
    });
  }, [
    activeEdgeIds,
    contentRef,
    getNodeLabel,
    graph,
    mode,
    presentationIndex,
    selectedEdgeId,
    selectedNodeId,
    traceEdges,
    traceStartId,
    whatIfChange,
    whatIfImpact,
    whatIfSelection,
  ]);

  // Animate a small marker on the renderer-authored SVG path. The graph parser
  // only supplies edge identity; geometry always comes from Mermaid itself.
  useEffect(() => {
    const root = contentRef.current;
    if (!root) return;
    root.querySelectorAll("[data-preview-motion-marker]").forEach((marker) => marker.remove());
    if (mode !== "motion" || !motionPlaying || !currentMotionEdge) return;
    const edgeGroup = Array.from(
      root.querySelectorAll<SVGGElement>("g.edgePath[data-diagram-edge-id]")
    ).find((edge) => edge.getAttribute("data-diagram-edge-id") === currentMotionEdge.id);
    const path = edgeGroup?.querySelector<SVGPathElement>("path.path");
    const svg = path?.ownerSVGElement;
    const pathData = path?.getAttribute("d");
    if (!svg || !pathData) return;

    const marker = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    marker.setAttribute("r", "5");
    marker.setAttribute("fill", "var(--accent-brand, #0047ff)");
    marker.setAttribute("stroke", "var(--surface-base, #ffffff)");
    marker.setAttribute("stroke-width", "2");
    marker.setAttribute("data-preview-motion-marker", "true");
    marker.setAttribute("aria-hidden", "true");
    const animate = document.createElementNS("http://www.w3.org/2000/svg", "animateMotion");
    animate.setAttribute("dur", "1.2s");
    animate.setAttribute("fill", "freeze");
    animate.setAttribute("path", pathData);
    marker.appendChild(animate);
    svg.appendChild(marker);
    return () => marker.remove();
  }, [contentRef, currentMotionEdge, mode, motionIndex, motionPlaying, preview.svg]);

  const chooseNode = (nodeId: string) => {
    if (!graph) return;
    if (mode === "whatif") {
      setWhatIfSelection({ kind: "node", id: nodeId });
      setWhatIfChange(null);
      setSelectedNodeId(nodeId);
      setSelectedEdgeId(null);
      return;
    }
    if (mode === "trace") {
      if (!traceStartId) {
        setTraceStartId(nodeId);
        setTraceEdges(null);
        setTraceMessage("Choose a destination component.");
      } else {
        const path = findDirectedPath(graph, traceStartId, nodeId);
        setTraceEdges(path);
        setTraceMessage(
          path
            ? `${path.length} ${path.length === 1 ? "connection" : "connections"} from ${graph.nodes.find((item) => item.id === traceStartId)?.label ?? traceStartId} to ${graph.nodes.find((item) => item.id === nodeId)?.label ?? nodeId}.`
            : "No directed route connects those components."
        );
      }
      return;
    }
    setSelectedNodeId(nodeId);
    setSelectedEdgeId(null);
  };

  const handleDiagramClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const target = event.target instanceof Element ? event.target : null;
    const node = target?.closest<SVGGElement>("[data-diagram-node-id]");
    if (node?.dataset.diagramNodeId) {
      chooseNode(node.dataset.diagramNodeId);
      return;
    }
    const edge = target?.closest<SVGGElement>("[data-diagram-edge-id]");
    if (edge?.dataset.diagramEdgeId) {
      if (mode === "whatif") {
        setWhatIfSelection({ kind: "edge", id: edge.dataset.diagramEdgeId });
        setWhatIfChange(null);
        setSelectedEdgeId(edge.dataset.diagramEdgeId);
        setSelectedNodeId(null);
        return;
      }
      if (mode === "trace" && graph) {
        const selected = graph.edges.find((item) => item.id === edge.dataset.diagramEdgeId);
        if (selected) {
          setTraceStartId(selected.from);
          setTraceEdges([selected]);
          setTraceMessage(
            `Selected flow from ${getNodeLabel(selected.from)} to ${getNodeLabel(selected.to)}.`
          );
        }
        return;
      }
      setSelectedEdgeId(edge.dataset.diagramEdgeId);
      setSelectedNodeId(null);
      setTraceMessage("");
      if (mode !== "trace") setMode("inspect");
    }
  };

  const handleDiagramKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const target = event.target instanceof Element ? event.target : null;
    const node = target?.closest<SVGGElement>("[data-diagram-node-id]");
    const edge = target?.closest<SVGGElement>("[data-diagram-edge-id]");
    if (node?.dataset.diagramNodeId) {
      event.preventDefault();
      chooseNode(node.dataset.diagramNodeId);
    } else if (edge?.dataset.diagramEdgeId) {
      event.preventDefault();
      if (mode === "whatif") {
        setWhatIfSelection({ kind: "edge", id: edge.dataset.diagramEdgeId });
        setWhatIfChange(null);
        setSelectedEdgeId(edge.dataset.diagramEdgeId);
        setSelectedNodeId(null);
        return;
      }
      if (mode === "trace" && graph) {
        const selected = graph.edges.find((item) => item.id === edge.dataset.diagramEdgeId);
        if (selected) {
          setTraceStartId(selected.from);
          setTraceEdges([selected]);
          setTraceMessage(
            `Selected flow from ${getNodeLabel(selected.from)} to ${getNodeLabel(selected.to)}.`
          );
        }
        return;
      }
      setSelectedEdgeId(edge.dataset.diagramEdgeId);
      setSelectedNodeId(null);
      if (mode !== "trace") setMode("inspect");
    }
  };

  const previewLeftToRight = async () => {
    if (!graph || layoutBusy) return;
    setLayoutBusy(true);
    setLayoutError("");
    try {
      const base = originalSource ?? preview.source;
      const candidate = setFlowchartDirection(base, "LR");
      await onSourceChange(candidate);
      setOriginalSource(base);
    } catch {
      setLayoutError(
        "The alternate layout could not be rendered. Your original diagram is unchanged."
      );
    } finally {
      setLayoutBusy(false);
    }
  };

  const undoLayout = async () => {
    if (!originalSource || layoutBusy) return;
    setLayoutBusy(true);
    setLayoutError("");
    try {
      await onSourceChange(originalSource);
      setOriginalSource(null);
    } catch {
      setLayoutError("The original preview could not be restored. The chat answer is unchanged.");
    } finally {
      setLayoutBusy(false);
    }
  };

  const selectedNode = graph?.nodes.find((node) => node.id === selectedNodeId);
  const selectedEdge = graph?.edges.find((edge) => edge.id === selectedEdgeId);
  const connectedFlows =
    graph && selectedNode
      ? graph.edges.filter((edge) => edge.from === selectedNode.id || edge.to === selectedNode.id)
      : [];
  const currentPresentationEdge = graph?.edges[presentationIndex];

  const modes: Array<{ id: PreviewMode; label: string }> = [
    { id: "inspect", label: "Explore" },
    { id: "trace", label: "Trace flow" },
    { id: "present", label: "Present" },
    { id: "motion", label: "Data in motion" },
    ...(comparisonCandidates.length ? [{ id: "compare" as const, label: "Compare" }] : []),
    { id: "whatif", label: "What if?" },
    { id: "quality", label: "Quality" },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        ref={viewportRef}
        className={`chat-diagram-preview-viewport relative min-h-0 flex-1 overflow-auto px-5 py-5 sm:px-6 sm:py-6 ${zoom > 1 ? "is-zoomed cursor-grab active:cursor-grabbing" : ""}`}
        onClick={handleDiagramClick}
        onKeyDown={handleDiagramKeyDown}
        onPointerDown={onCanvasPointerDown}
        onPointerMove={onCanvasPointerMove}
        onPointerUp={onCanvasPointerEnd}
        onPointerCancel={onCanvasPointerEnd}
      >
        <div
          ref={contentRef}
          className="mx-auto flex min-h-full min-w-0 items-center justify-center [&>svg]:!max-h-none [&>svg]:h-auto [&>svg]:max-w-none"
          style={{ width: `${zoom * 100}%` }}
          dangerouslySetInnerHTML={{ __html: preview.svg }}
        />
        {graph && (
          <DiagramMiniMap
            viewportRef={viewportRef}
            contentRef={contentRef}
            zoom={zoom}
            diagramRevision={preview.svg}
          />
        )}
      </div>

      {graph ? (
        <section
          className="chat-diagram-learning shrink-0 px-5 pb-4 pt-2 sm:px-6"
          aria-label="Diagram learning tools"
        >
          <div
            className="flex min-w-0 items-center gap-1 overflow-x-auto pb-1"
            role="group"
            aria-label="Diagram tools"
          >
            {modes.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={mode === item.id}
                onClick={() => {
                  setMode(item.id);
                  setMotionPlaying(false);
                  setTraceStartId(null);
                  setTraceEdges(null);
                  setTraceMessage("");
                  setWhatIfSelection(null);
                  setWhatIfChange(null);
                  if (item.id === "whatif") {
                    setSelectedNodeId(null);
                    setSelectedEdgeId(null);
                  }
                  if (item.id === "present") {
                    setPresentationIndex(0);
                    setSelectedNodeId(null);
                    setSelectedEdgeId(null);
                  }
                  if (item.id === "motion") {
                    setMotionIndex(0);
                    setSelectedNodeId(null);
                    setSelectedEdgeId(null);
                    setMotionPlaying(true);
                  }
                  if (item.id === "compare" && comparisonCandidates.length) {
                    setComparisonDiagramId(comparisonCandidates[0].preview.id);
                    setSelectedNodeId(null);
                    setSelectedEdgeId(null);
                  }
                }}
                className={`shrink-0 rounded-full px-3 py-1 text-[12px] font-medium transition cursor-pointer border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 ${mode === item.id ? "bg-neutral-900 text-white shadow-2xs" : "text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900"}`}
              >
                {item.label}
              </button>
            ))}
            <span className="ml-auto shrink-0 text-[11px] text-neutral-400">
              {graph.nodes.length} components · {graph.edges.length} flows
            </span>
          </div>

          <div
            className="mt-2 max-h-[148px] min-h-[40px] overflow-y-auto text-[12px] leading-5 text-neutral-600"
            aria-live="polite"
            aria-atomic="true"
          >
            {mode === "trace" ? (
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium text-neutral-800">
                    {traceMessage ||
                      (traceStartId
                        ? "Choose a destination component."
                        : "Select a starting component, then its destination.")}
                  </p>
                  {traceEdges && traceEdges.length > 0 && (
                    <p className="mt-1 break-words text-neutral-600">
                      {traceEdges.map((edge, index) => (
                        <React.Fragment key={edge.id}>
                          {index > 0 ? "  ·  " : ""}
                          {getNodeLabel(edge.from)}
                          {edge.label ? ` — ${edge.label} → ` : " — flow unspecified → "}
                          {getNodeLabel(edge.to)}
                        </React.Fragment>
                      ))}
                    </p>
                  )}
                </div>
                {(traceStartId || traceEdges) && (
                  <button
                    type="button"
                    onClick={() => {
                      setTraceStartId(null);
                      setTraceEdges(null);
                      setTraceMessage("");
                    }}
                    className="shrink-0 text-[11px] font-medium text-neutral-800 hover:text-black hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                  >
                    Reset trace
                  </button>
                )}
              </div>
            ) : mode === "present" ? (
              currentPresentationEdge ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Previous presentation step"
                    disabled={presentationIndex === 0}
                    onClick={() => setPresentationIndex((index) => Math.max(0, index - 1))}
                    className="grid size-7 shrink-0 place-items-center rounded-full text-neutral-500 transition hover:bg-neutral-100 disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <p className="min-w-0 flex-1">
                    <span className="font-semibold text-neutral-900">
                      Step {presentationIndex + 1} of {graph.edges.length}.
                    </span>{" "}
                    {getNodeLabel(currentPresentationEdge.from)}{" "}
                    {currentPresentationEdge.label ? `— ${currentPresentationEdge.label} →` : "→"}{" "}
                    {getNodeLabel(currentPresentationEdge.to)}
                  </p>
                  <button
                    type="button"
                    aria-label="Next presentation step"
                    disabled={presentationIndex >= graph.edges.length - 1}
                    onClick={() =>
                      setPresentationIndex((index) => Math.min(graph.edges.length - 1, index + 1))
                    }
                    className="grid size-7 shrink-0 place-items-center rounded-full text-neutral-500 transition hover:bg-neutral-100 disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              ) : (
                <p>This flowchart has no presentation steps.</p>
              )
            ) : mode === "motion" ? (
              currentMotionEdge ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Previous flow"
                    disabled={motionIndex === 0}
                    onClick={() => {
                      setMotionPlaying(false);
                      setMotionIndex((index) => Math.max(0, index - 1));
                    }}
                    className="grid size-7 shrink-0 place-items-center rounded-full text-neutral-500 transition hover:bg-neutral-100 disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                  >
                    <StepBack size={15} />
                  </button>
                  <p className="min-w-0 flex-1">
                    <span className="font-semibold text-neutral-900">
                      Flow {motionIndex + 1} of {graph.edges.length}.
                    </span>{" "}
                    {getNodeLabel(currentMotionEdge.from)}{" "}
                    <span className="text-neutral-400">
                      {currentMotionEdge.label ? `— ${currentMotionEdge.label} →` : "→"}
                    </span>{" "}
                    {getNodeLabel(currentMotionEdge.to)}
                    {!currentMotionEdge.label && (
                      <span className="ml-1 text-neutral-400">(no flow label)</span>
                    )}
                  </p>
                  <button
                    type="button"
                    disabled={prefersReducedMotion}
                    aria-describedby={
                      prefersReducedMotion ? "diagram-motion-reduced-note" : undefined
                    }
                    title={
                      prefersReducedMotion
                        ? "Animation is disabled by your reduced-motion preference"
                        : undefined
                    }
                    aria-label={
                      motionPlaying
                        ? "Pause flow animation"
                        : motionIndex >= graph.edges.length - 1
                          ? "Replay flow animation"
                          : "Play flow animation"
                    }
                    onClick={() => {
                      if (motionPlaying) setMotionPlaying(false);
                      else {
                        if (motionIndex >= graph.edges.length - 1) setMotionIndex(0);
                        setMotionPlaying(true);
                      }
                    }}
                    className="grid size-7 shrink-0 place-items-center rounded-full text-neutral-900 transition hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                  >
                    {motionPlaying ? (
                      <Pause size={15} />
                    ) : motionIndex >= graph.edges.length - 1 ? (
                      <RotateCcw size={15} />
                    ) : (
                      <Play size={15} />
                    )}
                  </button>
                  {prefersReducedMotion && (
                    <span id="diagram-motion-reduced-note" className="sr-only">
                      Flow animation is disabled by your reduced-motion preference. Use the step
                      controls.
                    </span>
                  )}
                  <button
                    type="button"
                    aria-label="Next flow"
                    disabled={motionIndex >= graph.edges.length - 1}
                    onClick={() => {
                      setMotionPlaying(false);
                      setMotionIndex((index) => Math.min(graph.edges.length - 1, index + 1));
                    }}
                    className="grid size-7 shrink-0 place-items-center rounded-full text-neutral-500 transition hover:bg-neutral-100 disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                  >
                    <StepForward size={15} />
                  </button>
                </div>
              ) : (
                <p>This flowchart has no connections to animate.</p>
              )
            ) : mode === "compare" ? (
              comparison && comparisonCandidate ? (
                <div className="max-h-[30vh] overflow-y-auto">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px]">
                    <p className="text-neutral-500">
                      Compared by matching component names and directed connections.
                    </p>
                    <label className="inline-flex items-center gap-1.5 text-neutral-500">
                      Compare with
                      <select
                        value={comparisonCandidate.preview.id}
                        onChange={(event) => setComparisonDiagramId(event.target.value)}
                        className="max-w-[180px] bg-transparent font-medium text-neutral-800 outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                      >
                        {comparisonCandidates.map(({ preview: candidate }) => (
                          <option key={candidate.id} value={candidate.id}>
                            {candidate.title}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <ComparisonColumn
                      title={preview.title}
                      nodes={comparison.shared.nodes}
                      connections={comparison.shared.connections}
                      addedNodes={comparison.onlyInA.nodes}
                      addedConnections={comparison.onlyInA.connections}
                      tradeoffs={comparison.statedTradeoffs.a}
                      side="A"
                    />
                    <ComparisonColumn
                      title={comparisonCandidate.preview.title}
                      nodes={comparison.shared.nodes}
                      connections={comparison.shared.connections}
                      addedNodes={comparison.onlyInB.nodes}
                      addedConnections={comparison.onlyInB.connections}
                      tradeoffs={comparison.statedTradeoffs.b}
                      side="B"
                    />
                  </div>
                  <p className="mt-2 text-[10px] text-neutral-400">
                    Tradeoffs are shown only when a diagram explicitly labels them; this comparison
                    does not infer system qualities.
                  </p>
                </div>
              ) : (
                <p>
                  Open another supported flowchart in this conversation to compare the two designs.
                </p>
              )
            ) : mode === "whatif" ? (
              <div className="space-y-1.5">
                {!whatIfSelection && !whatIfChange ? (
                  <p className="text-neutral-500">
                    Select a component to hide it, or a connection to break it. Sara will highlight
                    components that become unreachable.
                  </p>
                ) : (
                  <>
                    {whatIfSelection && (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <p className="min-w-0 flex-1 text-neutral-700">
                          {whatIfSelection.kind === "node" ? "Component" : "Connection"}:{" "}
                          <span className="font-semibold text-neutral-900">
                            {whatIfSelection.kind === "node"
                              ? getNodeLabel(whatIfSelection.id)
                              : `${getNodeLabel(graph.edges.find((edge) => edge.id === whatIfSelection.id)?.from ?? "")} → ${getNodeLabel(graph.edges.find((edge) => edge.id === whatIfSelection.id)?.to ?? "")}`}
                          </span>
                        </p>
                        <button
                          type="button"
                          disabled={
                            whatIfChange?.kind === whatIfSelection.kind &&
                            whatIfChange.id === whatIfSelection.id
                          }
                          onClick={() => setWhatIfChange(whatIfSelection)}
                          className="shrink-0 text-[11px] font-semibold text-neutral-900 hover:underline disabled:text-neutral-400 disabled:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                        >
                          {whatIfChange?.kind === whatIfSelection.kind &&
                          whatIfChange.id === whatIfSelection.id
                            ? "Scenario active"
                            : whatIfSelection.kind === "node"
                              ? "Hide component"
                              : "Break connection"}
                        </button>
                      </div>
                    )}
                    {whatIfImpact && (
                      <div role="status" aria-live="polite">
                        {whatIfImpact.hasEntryPoints ? (
                          <>
                            <p className="font-medium text-neutral-800">
                              {whatIfImpact.affectedNodeIds.length
                                ? `${whatIfImpact.affectedNodeIds.length} ${whatIfImpact.affectedNodeIds.length === 1 ? "component becomes" : "components become"} unreachable from the diagram’s entry points.`
                                : "No other component becomes unreachable from the diagram’s entry points."}
                            </p>
                            {whatIfImpact.affectedNodeIds.length > 0 && (
                              <p className="mt-0.5 break-words text-neutral-600">
                                {whatIfImpact.affectedNodeIds.map(getNodeLabel).join(" · ")}
                              </p>
                            )}
                          </>
                        ) : (
                          <p className="text-neutral-600">
                            This diagram has no clear entry point, so downstream impact cannot be
                            determined from its connections alone.
                          </p>
                        )}
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                          <button
                            type="button"
                            onClick={() => {
                              setWhatIfChange(null);
                              setWhatIfSelection(null);
                              setSelectedNodeId(null);
                              setSelectedEdgeId(null);
                            }}
                            className="text-[11px] font-semibold text-neutral-900 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                          >
                            Reset scenario
                          </button>
                          <span className="text-[10px] text-neutral-400">
                            Preview simulation only; the answer and diagram source are unchanged.
                          </span>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            ) : mode === "quality" ? (
              <div className="space-y-1.5">
                {graph.diagnostics.length ? (
                  graph.diagnostics.map((diagnostic) => (
                    <p key={diagnostic.id} className="flex gap-2">
                      <span aria-hidden="true" className="text-neutral-700">
                        •
                      </span>
                      <span>{diagnostic.message}</span>
                    </p>
                  ))
                ) : (
                  <p>
                    The diagram structure looks connected and readable. This check cannot verify
                    whether the design is semantically correct.
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1">
                  {graph.direction !== "LR" && (
                    <button
                      type="button"
                      disabled={layoutBusy}
                      onClick={() => void previewLeftToRight()}
                      className="text-[11px] font-semibold text-neutral-900 transition hover:underline disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                    >
                      {layoutBusy ? "Updating preview…" : "Try left-to-right layout"}
                    </button>
                  )}
                  {originalSource && (
                    <button
                      type="button"
                      disabled={layoutBusy}
                      onClick={() => void undoLayout()}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-neutral-500 hover:text-neutral-900 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                    >
                      <RotateCcw size={12} /> Undo layout
                    </button>
                  )}
                  {originalSource && (
                    <span className="text-[10px] text-neutral-400">
                      Preview only; the original answer is unchanged.
                    </span>
                  )}
                  {layoutError && (
                    <span className="text-[11px] text-rose-700" role="status">
                      {layoutError}
                    </span>
                  )}
                </div>
              </div>
            ) : selectedNode ? (
              <div>
                <p className="font-semibold text-neutral-900">{selectedNode.label}</p>
                <p>
                  {describeRole(
                    connectedFlows.filter((edge) => edge.to === selectedNode.id).length,
                    connectedFlows.filter((edge) => edge.from === selectedNode.id).length
                  )}
                </p>
                {connectedFlows.length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5">
                    {connectedFlows.map((edge) => (
                      <button
                        key={edge.id}
                        type="button"
                        onClick={() => setSelectedEdgeId(edge.id)}
                        className="max-w-full truncate text-left text-[11px] text-neutral-500 transition hover:text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                      >
                        {edge.from === selectedNode.id ? "To" : "From"}{" "}
                        {getNodeLabel(edge.from === selectedNode.id ? edge.to : edge.from)}
                        {edge.label ? ` · ${edge.label}` : ""}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : selectedEdge ? (
              <div>
                <p className="font-semibold text-neutral-900">
                  {getNodeLabel(selectedEdge.from)}{" "}
                  <span className="font-normal text-neutral-400">→</span>{" "}
                  {getNodeLabel(selectedEdge.to)}
                </p>
                <p>
                  {selectedEdge.label
                    ? `Flow: ${selectedEdge.label}`
                    : "This connection has no authored label; the diagram does not specify what moves along it."}
                </p>
              </div>
            ) : (
              <p className="text-neutral-500">
                Select a component or connection to inspect it. All descriptions here are grounded
                in the diagram labels and links.
              </p>
            )}
          </div>
        </section>
      ) : (
        <p className="shrink-0 px-5 pb-3 text-[11px] text-neutral-400 sm:px-6">{parsed.reason}</p>
      )}
    </div>
  );
};
