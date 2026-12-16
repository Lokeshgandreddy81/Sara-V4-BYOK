import React, { useEffect, useRef, useState, useId } from "react";
import { Maximize2, X } from "lucide-react";
import { sanitizeSvgMarkup, validateMermaidSource } from "@charan-interiors/contracts";
import mermaid from "mermaid";
import { DiagramRenderingState } from "./DiagramRenderingState";
import { useDiagramPreview } from "./DiagramPreviewContext";
import {
  MERMAID_THEME_CSS,
  beautifyMermaidChart,
  isRenderedSvgCollapsed,
  quoteFlowchartLabelsFallback,
  stripUnsupportedHtmlTags,
  validateRenderedMermaidSvg,
} from "./mermaidTheme";
import { computeMermaidMinWidth, parseMermaidViewBox } from "./mermaidSizing";

export { validateRenderedMermaidSvg };

interface MermaidRendererProps {
  chart: string;
  isStreaming?: boolean;
  title?: string;
  answerContext?: string;
}

// Sophisticated, production-grade Mermaid theme inspired by Sara Benchmarks design language.
// Non-flowchart diagrams (classDiagram, stateDiagram-v2, erDiagram, sequenceDiagram, mindmap, gitGraph)
// use readable dark text on light surfaces; flowcharts receive explicit dark fills + .sara-dark-node class.
mermaid.initialize({
  startOnLoad: false,
  theme: "base",
  securityLevel: "strict",
  // Use native SVG text globally so Safari does not mis-measure or drop
  // foreignObject HTML labels inside flowchart, state, or class nodes.
  htmlLabels: false,
  fontFamily:
    "ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  themeVariables: {
    fontFamily:
      "ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    fontSize: "12.5px",
    primaryColor: "#f8fafc",
    primaryTextColor: "#0f172a",
    primaryBorderColor: "#cbd5e1",
    lineColor: "#64748b",
    secondaryColor: "#f1f5f9",
    tertiaryColor: "#e2e8f0",
    mainBkg: "#f8fafc",
    nodeBorder: "#cbd5e1",
    nodeTextColor: "#0f172a",
    textColor: "#0f172a",
    labelColor: "#0f172a",
    classText: "#0f172a",
    clusterBkg: "transparent",
    clusterBorder: "#cbd5e1",
    edgeLabelBackground: "#ffffff",
    actorBkg: "#1e293b",
    actorBorder: "transparent",
    actorTextColor: "#ffffff",
    signalColor: "#64748b",
    signalTextColor: "#0f172a",
  },
  themeCSS: MERMAID_THEME_CSS,
  flowchart: {
    // Native SVG text is sized predictably in Safari and avoids foreignObject
    // layout differences that can leave rendered node shapes without labels.
    htmlLabels: false,
    curve: "basis",
    padding: 20,
    nodeSpacing: 64,
    rankSpacing: 84,
    diagramPadding: 16,
    wrappingWidth: 220,
  },
  sequence: {
    diagramMarginX: 14,
    diagramMarginY: 10,
    actorMargin: 34,
    width: 124,
    height: 40,
    boxMargin: 6,
  },
  state: {
    padding: 14,
    nodeSpacing: 56,
    rankSpacing: 72,
  },
  class: {
    nodeSpacing: 56,
    rankSpacing: 72,
  },
  er: {
    entityPadding: 18,
    minEntityWidth: 110,
    minEntityHeight: 75,
  },
});

function formatMermaidSource(source: string): string {
  return source
    .trim()
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/\t/g, "  ").trimEnd())
    .join("\n");
}

function normalizeMermaidLayerOrder(svg: string): string {
  if (typeof DOMParser === "undefined" || typeof XMLSerializer === "undefined") {
    return svg;
  }
  try {
    const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
    const rootSvg = doc.documentElement;
    if (!rootSvg || rootSvg.nodeName.toLowerCase() !== "svg") return svg;

    // Paint clusters -> edges/relations -> nodes -> edgeLabels so lines never draw across node cards.
    const groups = rootSvg.querySelectorAll("g");
    groups.forEach((group) => {
      const children = Array.from(group.children);
      const clusters = children.find((el) => el.classList.contains("clusters"));
      const edgePaths = children.find(
        (el) => el.classList.contains("edgePaths") || el.classList.contains("relations")
      );
      const nodes = children.find((el) => el.classList.contains("nodes"));
      const edgeLabels = children.find((el) => el.classList.contains("edgeLabels"));
      if (!edgePaths || !nodes) return;
      if (clusters) group.appendChild(clusters);
      group.appendChild(edgePaths);
      group.appendChild(nodes);
      if (edgeLabels) group.appendChild(edgeLabels);
    });

    return new XMLSerializer().serializeToString(rootSvg);
  } catch {
    return svg;
  }
}

function makeResponsiveSvg(svg: string, maxHeight: number | null): string {
  const ordered = normalizeMermaidLayerOrder(svg);
  // Inline chat renders get a legibility floor so very wide diagrams scroll
  // locally instead of shrinking their labels into illegibility.
  const inlineMinWidth =
    maxHeight === null ? 0 : computeMermaidMinWidth(parseMermaidViewBox(ordered)?.width ?? 0);
  const minWidthRule = inlineMinWidth > 0 ? `min-width:${inlineMinWidth}px;` : "";
  const cleaned = ordered.replace(/<svg\b([^>]*)>/i, (_tag, attributes: string) => {
    const responsiveAttributes = attributes
      .replace(/\swidth="[^"]*"/i, "")
      .replace(/\sheight="[^"]*"/i, "")
      .replace(/\sstyle="[^"]*"/i, "");
    const heightRule = maxHeight ? `max-height:${maxHeight}px;` : "";
    return `<svg${responsiveAttributes} width="100%" preserveAspectRatio="xMidYMid meet" style="display:block;width:100%;height:auto;max-width:100%;${minWidthRule}${heightRule}overflow:visible;">`;
  });

  return sanitizeSvgMarkup(cleaned);
}

function rewriteInitHtmlLabels(source: string): string {
  return source.replace(/%%\{[\s\S]*?\}%%/g, (directive) => {
    if (!/^%%\{\s*init\b/i.test(directive)) return directive;
    return directive.replace(/(["']?)htmlLabels\1(\s*:\s*)true\b/gi, "$1htmlLabels$1$2false");
  });
}

function stripMermaidInitDirectives(source: string): string {
  return source.replace(/%%\{\s*init\b[\s\S]*?\}%%\s*\n?/gi, "").trim();
}

async function tryRenderAndValidate(
  diagramSource: string,
  validationSource: string,
  renderId: string
) {
  const result = await mermaid.render(renderId, diagramSource);
  const sanitizedSvg = makeResponsiveSvg(result.svg, null);
  const check = validateRenderedMermaidSvg(sanitizedSvg, validationSource);
  if (!check.valid) {
    throw new Error(check.reason || "Rendered diagram SVG failed visibility validation.");
  }
  return { ...result, svg: sanitizedSvg };
}

async function renderPreviewSvg(source: string, renderPrefix: string): Promise<string> {
  const renderId = `${renderPrefix}_preview_edit_${Date.now()}`;
  const { svg } = await renderMermaidSource(source, renderId);
  return makeResponsiveSvg(svg, null);
}

async function renderMermaidSource(source: string, renderId: string) {
  const formattedSource = formatMermaidSource(source);
  const precheck = validateMermaidSource(formattedSource);
  if (!precheck.valid && precheck.issues.some((i) => /disallowed script|unsafe URL/i.test(i))) {
    throw new Error(precheck.issues[0]);
  }
  const rawSource = stripUnsupportedHtmlTags(rewriteInitHtmlLabels(formattedSource));
  const styledSource = beautifyMermaidChart(rawSource);

  let lastError: unknown;
  try {
    return await tryRenderAndValidate(styledSource, rawSource, renderId);
  } catch (styledError) {
    // Styling is an enhancement. If our rewrite or style injection is rejected,
    // retry the original diagram so valid model output still renders.
    lastError = styledError;
  }

  if (styledSource !== rawSource) {
    try {
      return await tryRenderAndValidate(rawSource, rawSource, `${renderId}_raw`);
    } catch (rawError) {
      lastError = rawError;
    }
  }

  const strippedSource = stripMermaidInitDirectives(rawSource);
  if (strippedSource && strippedSource !== rawSource) {
    try {
      return await tryRenderAndValidate(strippedSource, strippedSource, `${renderId}_noinit`);
    } catch (strippedError) {
      lastError = strippedError;
    }
  }

  const baseForFallback = strippedSource || rawSource;
  const quotedSource = quoteFlowchartLabelsFallback(baseForFallback);
  if (quotedSource && quotedSource !== baseForFallback) {
    const styledQuoted = beautifyMermaidChart(quotedSource);
    try {
      return await tryRenderAndValidate(styledQuoted, quotedSource, `${renderId}_quoted_styled`);
    } catch (quotedStyledErr) {
      lastError = quotedStyledErr;
    }
    if (styledQuoted !== quotedSource) {
      try {
        return await tryRenderAndValidate(quotedSource, quotedSource, `${renderId}_quoted`);
      } catch (quotedErr) {
        lastError = quotedErr;
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

export const MermaidRenderer: React.FC<MermaidRendererProps> = ({
  chart,
  isStreaming = false,
  title,
  answerContext = "",
}) => {
  const [svgHtml, setSvgHtml] = useState<string>("");
  const [previewSvgHtml, setPreviewSvgHtml] = useState<string>("");
  const [renderError, setRenderError] = useState<string | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);
  const [renderedChart, setRenderedChart] = useState("");
  const expandedDialogRef = useRef<HTMLElement>(null);
  const expandedCloseRef = useRef<HTMLButtonElement>(null);
  const svgContainerRef = useRef<HTMLDivElement>(null);
  const previewController = useDiagramPreview();
  const uniqueId = useId().replace(/[:]/g, "_");
  const isPreviewActive = previewController?.activeDiagramId === uniqueId;

  // Post-mount DOM verification: detect collapsed 0x0 SVG rendering in real browsers (e.g. Safari)
  useEffect(() => {
    if (isStreaming || isPreviewActive || !svgHtml || renderError) return;
    const container = svgContainerRef.current;
    if (!container) return;
    // Skip collapse detection when mounted inside a hidden container/tab (display: none)
    if (container.getBoundingClientRect().width <= 0) return;
    const svgEl = container.querySelector("svg");
    if (!svgEl) return;
    const rect = svgEl.getBoundingClientRect();
    if (isRenderedSvgCollapsed(rect)) {
      setRenderError("Rendered diagram SVG collapsed to zero visible dimensions.");
      setSvgHtml("");
    }
  }, [isPreviewActive, isStreaming, renderError, svgHtml]);

  useEffect(() => {
    if (isStreaming || !previewController || !previewSvgHtml || renderedChart !== chart) return;
    previewController.register({
      id: uniqueId,
      title: title || "Diagram preview",
      svg: previewSvgHtml,
      source: formatMermaidSource(chart),
      renderSource: (source) => renderPreviewSvg(source, uniqueId),
    });
  }, [chart, isStreaming, previewController, previewSvgHtml, renderedChart, title, uniqueId]);

  useEffect(() => {
    if (!isExpanded) return;
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    expandedCloseRef.current?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsExpanded(false);
      if (event.key !== "Tab") return;
      const focusable = expandedDialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
      );
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      window.removeEventListener("keydown", closeOnEscape);
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [isExpanded]);

  useEffect(() => {
    let isCancelled = false;

    if (isStreaming) {
      setSvgHtml("");
      setPreviewSvgHtml("");
      setRenderedChart("");
      setRenderError(null);
      return;
    }

    const cleanChart = formatMermaidSource(chart);
    if (!cleanChart) {
      setSvgHtml("");
      setPreviewSvgHtml("");
      setRenderError(null);
      return;
    }

    const renderDiagram = async () => {
      setSvgHtml("");
      setPreviewSvgHtml("");
      setRenderedChart("");
      setRenderError(null);
      try {
        const renderId = `mermaid_${uniqueId}_${Date.now()}`;
        const { svg } = await renderMermaidSource(cleanChart, renderId);
        if (!isCancelled) {
          const viewBox = /\bviewBox="[-\d.]+\s+[-\d.]+\s+([\d.]+)\s+([\d.]+)"/i.exec(svg);
          const viewWidth = Number(viewBox?.[1]);
          const viewHeight = Number(viewBox?.[2]);
          const shouldOfferExpandedView =
            viewWidth > 0 &&
            viewHeight > 0 &&
            (viewWidth > 1200 || viewHeight > 480 || viewHeight / viewWidth > 0.56);
          setIsExpanded(false);
          // Keep Mermaid's measured viewBox, while letting the chat column own the width.
          const responsiveSvg = makeResponsiveSvg(svg, shouldOfferExpandedView ? 420 : 560);
          const responsivePreviewSvg = makeResponsiveSvg(svg, null);
          setSvgHtml(responsiveSvg);
          setPreviewSvgHtml(responsivePreviewSvg);
          setRenderedChart(chart);
          setRenderError(null);
        }
      } catch (err: unknown) {
        if (!isCancelled) {
          const errMsg = err instanceof Error ? err.message : String(err);
          setRenderError(errMsg);
          setSvgHtml("");
          setPreviewSvgHtml("");
          setRenderedChart(chart);
        }
      } finally {
        // Clean up any stray container divs Mermaid may have injected directly into document.body on error
        document.querySelectorAll(`[id*="${uniqueId}"]`).forEach((el) => {
          if (el.parentElement === document.body) {
            el.remove();
          }
        });
      }
    };

    void renderDiagram();

    return () => {
      isCancelled = true;
    };
  }, [chart, isStreaming, uniqueId]);

  if (isStreaming || (chart.trim() && renderedChart !== chart)) {
    return (
      <DiagramRenderingState title={title} statusText="Rendering diagram..." badgeLabel="Diagram" />
    );
  }

  if (renderError) {
    return (
      <section
        className="my-4 w-full min-w-0 text-sm text-neutral-700"
        aria-label="Diagram fallback"
      >
        <div className="flex min-w-0 flex-col items-start gap-2">
          <p className="text-[13px] font-semibold leading-5 text-neutral-900">
            This diagram could not be displayed.
          </p>
          <details className="w-full min-w-0 text-[12px] text-neutral-600">
            <summary className="w-fit cursor-pointer font-semibold leading-5 text-neutral-700 underline decoration-neutral-300 underline-offset-4 transition hover:text-neutral-950">
              Inspect diagram source
            </summary>
            <pre className="mt-2 max-h-64 max-w-full overflow-auto whitespace-pre-wrap break-words rounded-lg bg-neutral-50 px-3.5 py-3 font-mono text-[11.5px] leading-[1.75] text-neutral-700">
              <code>{formatMermaidSource(chart)}</code>
            </pre>
          </details>
        </div>
        <p className="mt-1 text-xs text-neutral-500">
          {answerContext.trim()
            ? "The written explanation remains above."
            : "Use the surrounding answer for the explanation; the diagram source is available if needed."}
        </p>
      </section>
    );
  }

  return (
    <figure className="chat-visual-column chat-breakout-surface @container my-3.5 border-0 bg-transparent p-0 shadow-none">
      {title && (
        <figcaption className="mb-2 text-[15px] font-semibold tracking-tight text-[var(--text-strong,#161616)]">
          {title}
        </figcaption>
      )}
      {!isExpanded && (
        <div className="mb-1 flex items-center justify-between gap-3">
          {isPreviewActive ? (
            <p className="text-[12px] leading-5 text-neutral-500">
              Diagram open in the side preview.
            </p>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={() => {
              if (previewController) {
                if (isPreviewActive) {
                  previewController.close();
                } else {
                  previewController.open({
                    id: uniqueId,
                    title: title || "Diagram preview",
                    svg:
                      previewSvgHtml ||
                      svgHtml.replace(/max-height:\s*420px;/g, "max-height:none;"),
                    source: formatMermaidSource(chart),
                    renderSource: (source) => renderPreviewSvg(source, uniqueId),
                  });
                }
              } else {
                setIsExpanded(true);
              }
            }}
            className="inline-flex h-7 items-center gap-1.5 rounded-full border-0 px-3 text-xs font-medium text-[var(--text-weak,#5c5c5c)] bg-[var(--surface-inset,#f5f5f5)] hover:bg-[var(--surface-raised,#e5e5e5)] hover:text-[var(--text-strong,#161616)] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#a3a3a3)] active:scale-[0.98]"
            aria-label={isPreviewActive ? "Close diagram preview" : "Open diagram preview"}
          >
            {isPreviewActive ? (
              <X size={13} aria-hidden="true" />
            ) : (
              <Maximize2 size={13} aria-hidden="true" />
            )}
            {isPreviewActive ? "Close preview" : "Open preview"}
          </button>
        </div>
      )}
      {!isPreviewActive && (
        <div className="diagram-render-reveal w-full min-w-0 flex justify-center">
          <div
            ref={svgContainerRef}
            role="region"
            aria-label={title ? `Diagram: ${title}` : "Diagram"}
            tabIndex={0}
            className="w-full min-w-0 overflow-x-auto overflow-y-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
            dangerouslySetInnerHTML={{ __html: svgHtml }}
          />
        </div>
      )}
      {isExpanded && (
        <div className="fixed inset-0 z-[100] grid place-items-center bg-neutral-950/35 p-3 sm:p-6">
          <section
            ref={expandedDialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={title || "Full diagram"}
            className="flex max-h-[94dvh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base,#ffffff)] shadow-2xl"
          >
            <header className="flex shrink-0 items-center gap-4 px-5 py-3">
              <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-[var(--text-strong,#161616)]">
                {title || "Diagram"}
              </h2>
              <button
                ref={expandedCloseRef}
                type="button"
                onClick={() => setIsExpanded(false)}
                aria-label="Close full diagram"
                className="grid size-9 shrink-0 place-items-center rounded-full text-[var(--text-muted,#808080)] transition hover:bg-[var(--surface-inset,#f5f5f5)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#a3a3a3)]"
              >
                <X size={17} />
              </button>
            </header>
            <div className="min-h-0 flex-1 overflow-auto px-4 pb-4 sm:px-6">
              <div
                className="mx-auto w-full min-w-0 max-w-5xl [&>svg]:!max-h-none"
                dangerouslySetInnerHTML={{ __html: svgHtml }}
              />
            </div>
          </section>
        </div>
      )}
    </figure>
  );
};
