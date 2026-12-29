import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, ChevronDown, FileText, Maximize2, X } from "lucide-react";
import dagre from "@dagrejs/dagre";
import {
  Background,
  BackgroundVariant,
  MarkerType,
  ReactFlow,
  ReactFlowProvider,
  type Edge,
  type Node,
} from "@xyflow/react";
import type { ChapterChatMessage } from "../services/chapterChatThreads";

interface ChapterChatSourcesProps {
  message: Pick<
    ChapterChatMessage,
    "id" | "citations" | "findings" | "knowledgeMap" | "answerReview"
  >;
  onOpenCitation: (pageNumber: number) => void;
}

function formatExcerptText(raw: string): string {
  const normalized = raw.replace(/\r\n?/g, "\n").trim();
  if (!normalized) return "";
  // Collapse jagged mid-sentence PDF line wraps while preserving paragraph breaks and structured lines.
  const paragraphs = normalized.split(/\n{2,}/);
  return paragraphs
    .map((paragraph) => {
      const lines = paragraph
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);
      if (lines.length <= 1) return lines[0] ?? "";
      const looksStructured = lines.some(
        (line) =>
          /^(\{|\[|"|[-*•]|\d+[.)]|ROLE\b|PERSONA\b|Output:)/i.test(line) || line.endsWith(":")
      );
      return looksStructured ? lines.join("\n") : lines.join(" ");
    })
    .filter(Boolean)
    .join("\n\n");
}

export function ChapterChatSources({ message, onOpenCitation }: ChapterChatSourcesProps) {
  const evidencePanelRef = useRef<HTMLDetailsElement>(null);
  const mapFrameRef = useRef<HTMLDivElement>(null);
  const [isMapFullscreen, setIsMapFullscreen] = useState(false);
  const [isNarrowMap, setIsNarrowMap] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(max-width: 600px)").matches
  );
  useEffect(() => {
    if (!isMapFullscreen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setIsMapFullscreen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [isMapFullscreen]);
  useEffect(() => {
    const frame = mapFrameRef.current;
    if (!frame) return;
    const observer = new ResizeObserver(([entry]) =>
      setIsNarrowMap(entry.contentRect.width <= 600)
    );
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);
  const evidencePanelId = `chapter-evidence-panel-${encodeURIComponent(message.id)}`;
  const citations = message.citations ?? [];
  const { mapNodes, mapEdges } = useMemo(() => {
    const nodes = message.knowledgeMap?.nodes ?? [];
    const edges = message.knowledgeMap?.edges ?? [];
    if (nodes.length === 0) {
      return { mapNodes: [] as Node[], mapEdges: [] as Edge[] };
    }
    const graph = new dagre.graphlib.Graph();
    const mapNodeWidth = isNarrowMap ? 164 : 180;
    const mapNodeHeight = isNarrowMap ? 64 : 68;
    graph.setGraph({
      rankdir: isNarrowMap ? "TB" : "LR",
      nodesep: isNarrowMap ? 20 : 40,
      ranksep: isNarrowMap ? 28 : 64,
      marginx: 24,
      marginy: 24,
    });
    graph.setDefaultEdgeLabel(() => ({}));
    nodes.forEach((node) => graph.setNode(node.id, { width: mapNodeWidth, height: mapNodeHeight }));
    edges.forEach((edge) =>
      graph.setEdge(edge.from, edge.to, {
        width: Math.min(160, edge.relation.length * 7 + 20),
        height: 22,
      })
    );
    dagre.layout(graph);
    const computedNodes: Node[] = nodes.map((node, index) => ({
      id: node.id,
      position: {
        x: (graph.node(node.id)?.x ?? (index % 3) * 200 + 90) - mapNodeWidth / 2,
        y: (graph.node(node.id)?.y ?? Math.floor(index / 3) * 104 + 34) - mapNodeHeight / 2,
      },
      data: { label: `${node.label}\n${node.kind}` },
      style: {
        width: mapNodeWidth,
        minHeight: mapNodeHeight,
        border: "1px solid var(--border-weak, rgba(128,128,128,0.28))",
        borderRadius: 10,
        padding: "10px 12px",
        color: "var(--text-strong, #18181b)",
        background: "var(--surface-raised, #ffffff)",
        fontSize: 12.5,
        lineHeight: 1.35,
        whiteSpace: "pre-line",
        textAlign: "center",
        boxShadow: "0 1px 2px rgba(0,0,0,0.06)",
      },
    }));
    const computedEdges: Edge[] = edges.map((edge, index) => ({
      id: `map-edge-${index}`,
      source: edge.from,
      target: edge.to,
      label: edge.relation,
      type: "smoothstep",
      data: { sourceIds: edge.sourceIds },
      markerEnd: { type: MarkerType.ArrowClosed, color: "var(--text-muted, #71717a)" },
      style: { stroke: "var(--text-muted, #71717a)", strokeWidth: 1.5 },
      labelStyle: { fill: "var(--text-strong, #27272a)", fontSize: 12, fontWeight: 500 },
      labelBgStyle: { fill: "var(--surface-base, #ffffff)", fillOpacity: 0.92 },
      labelBgPadding: [6, 3],
      labelBgBorderRadius: 4,
    }));
    return { mapNodes: computedNodes, mapEdges: computedEdges };
  }, [message.knowledgeMap, isNarrowMap]);

  const inspectEvidence = (sourceId: string) => {
    if (!evidencePanelRef.current) return;
    evidencePanelRef.current.open = true;
    requestAnimationFrame(() =>
      document
        .getElementById(`${evidencePanelId}-${encodeURIComponent(sourceId)}`)
        ?.scrollIntoView({ block: "center", behavior: "smooth" })
    );
  };

  const inspectSources = (sourceIds: string[]) => {
    const sourceId = sourceIds.find((id) => citations.some((citation) => citation.id === id));
    if (!sourceId) return;
    const citation = citations.find((item) => item.id === sourceId);
    if (citation?.excerpt) inspectEvidence(sourceId);
    if (citation?.pageNumber !== undefined) onOpenCitation(citation.pageNumber);
  };

  const citationsWithExcerpt = citations.filter((citation) => Boolean(citation.excerpt?.trim()));

  return (
    <>
      {citations.length > 0 && (
        <div className="mt-3" aria-label="Answer sources">
          <div className="flex flex-wrap gap-1.5">
            {[
              ...new Map(
                citations.map((citation) => [
                  citation.pageNumber ? `page-${citation.pageNumber}` : `source-${citation.id}`,
                  citation,
                ])
              ).values(),
            ].map((citation) =>
              citation.pageNumber ? (
                <button
                  key={citation.id}
                  type="button"
                  onClick={() => onOpenCitation(citation.pageNumber!)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--border-weak,rgba(128,128,128,0.22))] bg-[var(--surface-inset,#f2f2f2)] px-3 py-1 text-xs font-medium text-[var(--text-strong,#161616)] transition-colors hover:border-[var(--accent-brand,#3794ff)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-brand,#3794ff)]"
                  aria-label={`Open the PDF to source page ${citation.pageNumber}`}
                >
                  <span className="tabular-nums">Open PDF · p. {citation.pageNumber}</span>
                  <ArrowRight size={12} aria-hidden="true" />
                </button>
              ) : (
                <span
                  key={citation.id}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-weak,rgba(128,128,128,0.22))] bg-[var(--surface-inset,#f2f2f2)] px-3 py-1 text-xs font-medium text-[var(--text-strong,#161616)]"
                >
                  {citation.sourceName || "Attached file"}
                </span>
              )
            )}
          </div>
          {citationsWithExcerpt.length > 0 && (
            <details
              id={evidencePanelId}
              ref={evidencePanelRef}
              className="group mt-2.5 max-w-2xl rounded-xl border border-[var(--border-weak,rgba(128,128,128,0.2))] bg-[var(--surface-raised,#f7f8fa)]/60"
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-[12.5px] font-medium text-[var(--text-strong,#161616)] transition-colors hover:text-[var(--text-strong,#161616)] marker:hidden focus-visible:outline-none">
                <span className="inline-flex items-center gap-1.5">
                  <FileText size={13} className="shrink-0 opacity-70" aria-hidden="true" />
                  <span className="group-open:hidden">
                    Inspect cited source text ({citationsWithExcerpt.length})
                  </span>
                  <span className="hidden group-open:inline">
                    Hide cited source text ({citationsWithExcerpt.length})
                  </span>
                </span>
                <ChevronDown
                  size={14}
                  aria-hidden="true"
                  className="shrink-0 text-[var(--text-weak,#71717a)] transition-transform duration-150 group-open:rotate-180"
                />
              </summary>
              <div className="max-h-72 space-y-2.5 overflow-y-auto border-t border-[var(--border-weak,rgba(128,128,128,0.16))] p-2.5">
                {citationsWithExcerpt.map((citation) => (
                  <figure
                    key={citation.id}
                    id={`${evidencePanelId}-${encodeURIComponent(citation.id)}`}
                    className="min-w-0 rounded-lg border border-[var(--border-weak,rgba(128,128,128,0.16))] bg-[var(--surface-base,#ffffff)]/80 p-2.5"
                  >
                    <figcaption className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px] font-medium text-[var(--text-weak,#71717a)]">
                      <span className="truncate">{citation.sourceName || "Document excerpt"}</span>
                      {citation.pageNumber !== undefined ? (
                        <button
                          type="button"
                          onClick={() => onOpenCitation(citation.pageNumber!)}
                          className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-[var(--surface-inset,#f2f2f2)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[var(--text-strong,#161616)] transition-colors hover:text-[var(--text-strong,#161616)]"
                        >
                          p. {citation.pageNumber}
                          <ArrowRight size={10} aria-hidden="true" />
                        </button>
                      ) : (
                        citation.sourceName && <span>Source preview</span>
                      )}
                    </figcaption>
                    <blockquote className="max-h-36 overflow-y-auto whitespace-pre-wrap border-l-2 border-[var(--accent-brand,#3794ff)]/45 pl-2.5 text-[12.5px] leading-relaxed text-[var(--text-strong,#161616)]">
                      {formatExcerptText(citation.excerpt!)}
                    </blockquote>
                  </figure>
                ))}
              </div>
            </details>
          )}
        </div>
      )}
      {message.findings && message.findings.length > 0 && (
        <section
          className="mt-4 max-w-2xl border-t border-[var(--border-weak,rgba(128,128,128,0.2))] pt-3"
          aria-label="Source comparison findings"
        >
          <h4 className="font-serif text-[17px] leading-tight text-[var(--text-strong,#161616)]">
            Source comparison
          </h4>
          <ul className="mt-2 divide-y divide-[var(--border-weak,rgba(128,128,128,0.16))]">
            {message.findings.map((finding, index) => (
              <li key={`${finding.kind}-${index}`} className="py-2.5 first:pt-0">
                <p className="text-[13px] leading-relaxed text-[var(--text-strong,#161616)]">
                  {finding.statement}
                </p>
                <span className="mt-1.5 inline-flex rounded-full border border-[var(--border-weak,rgba(128,128,128,0.2))] bg-[var(--surface-inset,#f2f2f2)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--accent-brand,#3794ff)]">
                  {finding.kind === "open_question"
                    ? "Open question"
                    : finding.kind === "agreement"
                      ? "Agreement"
                      : "Difference"}
                </span>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {finding.sourceIds.map((sourceId) => {
                    const citation = citations.find((item) => item.id === sourceId);
                    if (!citation) return null;
                    return (
                      <span key={sourceId} className="inline-flex flex-wrap items-center gap-1.5">
                        {citation.excerpt && (
                          <button
                            type="button"
                            onClick={() => inspectEvidence(sourceId)}
                            className="cursor-pointer rounded-full border border-[var(--border-weak,rgba(128,128,128,0.2))] bg-[var(--surface-inset,#f2f2f2)] px-2.5 py-1 text-xs font-medium text-[var(--text-strong,#161616)] transition-colors hover:border-[var(--accent-brand,#3794ff)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none"
                          >
                            Inspect{" "}
                            {citation.sourceName ||
                              (citation.pageNumber ? `page ${citation.pageNumber}` : "source")}
                          </button>
                        )}
                        {citation.pageNumber !== undefined && (
                          <button
                            type="button"
                            onClick={() => onOpenCitation(citation.pageNumber!)}
                            className="cursor-pointer rounded-full border border-[var(--border-weak,rgba(128,128,128,0.2))] bg-[var(--surface-inset,#f2f2f2)] px-2.5 py-1 text-xs font-medium text-[var(--text-strong,#161616)] transition-colors hover:border-[var(--accent-brand,#3794ff)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none"
                          >
                            Open p. <span className="tabular-nums">{citation.pageNumber}</span>
                          </button>
                        )}
                        {!citation.excerpt && citation.pageNumber === undefined && (
                          <span className="rounded-full bg-[var(--surface-inset,#f2f2f2)] px-2.5 py-1 text-xs text-[var(--text-weak,#71717a)]">
                            {citation.sourceName || "Attached source"}
                          </span>
                        )}
                      </span>
                    );
                  })}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {message.knowledgeMap && (
        <section
          className="mt-4 max-w-2xl border-t border-[var(--border-weak,rgba(128,128,128,0.2))] pt-3"
          aria-label="Knowledge map"
        >
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-serif text-[17px] leading-tight text-[var(--text-strong,#161616)]">
              Knowledge map
            </h4>
            {message.knowledgeMap.nodes.length > 0 && (
              <button
                type="button"
                onClick={() => setIsMapFullscreen(true)}
                title="Open knowledge map fullscreen"
                aria-label="Open knowledge map fullscreen"
                className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent text-[var(--text-weak,#71717a)] transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none"
              >
                <Maximize2 size={14} strokeWidth={1.85} aria-hidden="true" />
              </button>
            )}
          </div>
          {message.knowledgeMap.nodes.length > 0 && (
            <>
              <p className="mt-0.5 text-[11.5px] text-[var(--text-weak,#71717a)]">
                Pan to explore · Double-click or pinch to zoom
              </p>
              <div
                ref={mapFrameRef}
                className={`mt-2 overflow-hidden rounded-xl border border-[var(--border-weak,rgba(128,128,128,0.22))] bg-[var(--surface-inset,#f4f4f5)]/40 ${isNarrowMap ? "h-72" : "h-56"}`}
                role="region"
                aria-label="Connected people and ideas"
              >
                <ReactFlowProvider>
                  <ReactFlow
                    key={isNarrowMap ? "narrow-map" : "wide-map"}
                    nodes={mapNodes}
                    edges={mapEdges}
                    fitView
                    fitViewOptions={{ padding: 0.2 }}
                    minZoom={0.45}
                    maxZoom={1.5}
                    nodesDraggable={false}
                    nodesConnectable={false}
                    elementsSelectable={false}
                    zoomOnScroll={false}
                    panOnDrag
                  >
                    <Background
                      variant={BackgroundVariant.Dots}
                      gap={20}
                      size={1}
                      color="var(--text-muted, #71717a)"
                    />
                  </ReactFlow>
                </ReactFlowProvider>
              </div>
            </>
          )}
          {message.knowledgeMap.edges.length > 0 ? (
            <ul className="mt-2 divide-y divide-[var(--border-weak,rgba(128,128,128,0.16))]">
              {message.knowledgeMap.edges.map((edge, index) => {
                const from =
                  message.knowledgeMap?.nodes.find((node) => node.id === edge.from)?.label ??
                  edge.from;
                const to =
                  message.knowledgeMap?.nodes.find((node) => node.id === edge.to)?.label ?? edge.to;
                return (
                  <li key={`map-relation-${index}`}>
                    <button
                      type="button"
                      onClick={() => inspectSources(edge.sourceIds)}
                      className="w-full cursor-pointer rounded-lg px-2 py-2 text-left text-[12.5px] text-[var(--text-strong,#161616)] transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] focus-visible:outline-none"
                      aria-label={`Inspect evidence: ${from} ${edge.relation} ${to}`}
                    >
                      <span className="font-medium text-[var(--text-strong,#161616)]">{from}</span>
                      <span className="mx-1.5 text-[var(--accent-brand,#3794ff)]">
                        {edge.relation}
                      </span>
                      <span className="font-medium text-[var(--text-strong,#161616)]">{to}</span>
                      <span className="ml-2 text-xs text-[var(--text-weak,#71717a)]">
                        Inspect source
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-2 text-[13px] text-[var(--text-weak,#71717a)]">
              No source-supported connections were found.
            </p>
          )}
          {isMapFullscreen &&
            typeof document !== "undefined" &&
            createPortal(
              <div
                data-chat-surface="opencode"
                role="dialog"
                aria-modal="true"
                aria-label="Fullscreen knowledge map"
                className="fixed inset-0 z-[160] flex flex-col bg-[var(--surface-base,#ffffff)] text-[var(--text-strong,#161616)]"
              >
                <header className="flex h-13 shrink-0 items-center justify-between gap-3 border-b border-[var(--border-weak,rgba(128,128,128,0.22))] px-4 sm:px-6">
                  <div className="flex min-w-0 items-baseline gap-3">
                    <h2 className="font-serif text-[18px] font-medium tracking-tight text-[var(--text-strong,#161616)]">
                      Knowledge map
                    </h2>
                    <span className="hidden text-xs text-[var(--text-weak,#71717a)] sm:inline">
                      Pan to explore · Scroll or pinch to zoom
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsMapFullscreen(false)}
                    title="Close fullscreen (Esc)"
                    aria-label="Close fullscreen knowledge map"
                    className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-weak,#71717a)] transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none"
                  >
                    <X size={16} strokeWidth={1.9} aria-hidden="true" />
                  </button>
                </header>
                <div className="min-h-0 flex-1">
                  <ReactFlowProvider>
                    <ReactFlow
                      key="fullscreen-map"
                      nodes={mapNodes}
                      edges={mapEdges}
                      fitView
                      fitViewOptions={{ padding: 0.16 }}
                      minZoom={0.35}
                      maxZoom={2.2}
                      nodesDraggable={false}
                      nodesConnectable={false}
                      elementsSelectable={false}
                      zoomOnScroll
                      panOnDrag
                    >
                      <Background
                        variant={BackgroundVariant.Dots}
                        gap={20}
                        size={1}
                        color="var(--text-muted, #71717a)"
                      />
                    </ReactFlow>
                  </ReactFlowProvider>
                </div>
              </div>,
              document.body
            )}
        </section>
      )}
      {message.answerReview && (
        <section
          className="mt-4 max-w-2xl border-t border-[var(--border-weak,rgba(128,128,128,0.2))] pt-3"
          aria-label="Answer review"
        >
          <h4 className="font-serif text-[17px] leading-tight text-[var(--text-strong,#161616)]">
            Answer review
          </h4>
          <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-strong,#161616)]">
            {message.answerReview.summary}
          </p>
          {message.answerReview.supportedPoints.length > 0 && (
            <div className="mt-3">
              <h5 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-weak,#71717a)]">
                Supported by the sources
              </h5>
              <ul className="mt-1.5 divide-y divide-[var(--border-weak,rgba(128,128,128,0.16))]">
                {message.answerReview.supportedPoints.map((point, index) => (
                  <li key={`review-supported-${index}`} className="py-2.5 first:pt-0">
                    <p className="text-[13px] leading-relaxed text-[var(--text-strong,#161616)]">
                      {point.statement}
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {point.sourceIds.map((sourceId) => {
                        const citation = citations.find((item) => item.id === sourceId);
                        if (!citation) return null;
                        return (
                          <button
                            key={sourceId}
                            type="button"
                            onClick={() => inspectSources([sourceId])}
                            className="cursor-pointer rounded-full border border-[var(--border-weak,rgba(128,128,128,0.2))] bg-[var(--surface-inset,#f2f2f2)] px-2.5 py-1 text-xs font-medium text-[var(--text-strong,#161616)] transition-colors hover:border-[var(--accent-brand,#3794ff)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none"
                          >
                            Inspect{" "}
                            {citation.sourceName ||
                              (citation.pageNumber ? `page ${citation.pageNumber}` : "source")}
                          </button>
                        );
                      })}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {message.answerReview.missingInformation.length > 0 && (
            <div className="mt-3 border-l-2 border-[var(--accent-brand,#3794ff)] pl-3">
              <h5 className="text-xs font-semibold uppercase tracking-wide text-[var(--accent-brand,#3794ff)]">
                Missing from the sources
              </h5>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-[13px] leading-relaxed text-[var(--text-strong,#161616)]">
                {message.answerReview.missingInformation.map((item, index) => (
                  <li key={`review-missing-${index}`}>{item}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </>
  );
}
