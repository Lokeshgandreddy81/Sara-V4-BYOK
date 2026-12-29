import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Code2, Copy, Eye, Minus, Plus, X } from "lucide-react";
import {
  classifyVisualFence,
  normalizeVisualFences,
  sanitizeHtmlForPreview,
  sanitizeSvgMarkup,
} from "@charan-interiors/contracts";
import Prism from "prismjs";
import "../../../app/rendering/registerPrismLanguages";
import {
  formatArtifactSize,
  isRenderableMarkup,
  normalizeArtifactLanguage,
} from "../utils/artifactFormats";
import { IntelligentUiDispatcher, MermaidRenderer } from "../../chat/components/intelligent-ui";
import {
  DiagramPreviewContext,
  DiagramPreviewTools,
  isMarkdownFenceClose,
  isMarkdownFenceOpen,
  parseMarkdownFence,
  type DiagramPreview,
} from "../../chat/publicApi";
import { pagePoint } from "../../../app/theme/pageZoom";

interface ArtifactContentViewProps {
  category: "Code" | "Documents";
  content: string;
  language?: string;
}

const ArtifactDiagramPreviewHost: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [availableDiagrams, setAvailableDiagrams] = useState<DiagramPreview[]>([]);
  const [activePreview, setActivePreview] = useState<DiagramPreview | null>(null);
  const [zoom, setZoom] = useState(1);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const panStateRef = useRef<{
    x: number;
    y: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);

  const register = useCallback((preview: DiagramPreview) => {
    setAvailableDiagrams((prev) => {
      const idx = prev.findIndex((item) => item.id === preview.id);
      if (idx === -1) return [...prev, preview];
      if (prev[idx]?.svg === preview.svg && prev[idx]?.source === preview.source) return prev;
      const next = [...prev];
      next[idx] = preview;
      return next;
    });
  }, []);

  const open = useCallback((preview: DiagramPreview) => {
    setActivePreview(preview);
    setZoom(1);
  }, []);

  const close = useCallback(() => {
    setActivePreview(null);
  }, []);

  const controller = useMemo(
    () => ({
      activeDiagramId: activePreview?.id ?? null,
      availableDiagrams,
      register,
      open,
      close,
    }),
    [activePreview?.id, availableDiagrams, close, open, register]
  );

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (zoom <= 1 || !viewportRef.current) return;
    panStateRef.current = {
      ...pagePoint(event),
      scrollLeft: viewportRef.current.scrollLeft,
      scrollTop: viewportRef.current.scrollTop,
    };
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const pan = panStateRef.current;
    if (!pan || !viewportRef.current) return;
    const { x, y } = pagePoint(event);
    viewportRef.current.scrollLeft = pan.scrollLeft - (x - pan.x);
    viewportRef.current.scrollTop = pan.scrollTop - (y - pan.y);
  };

  const handlePointerEnd = () => {
    panStateRef.current = null;
  };

  const handleSourceChange = async (source: string) => {
    if (!activePreview) return;
    const svg = await activePreview.renderSource(source);
    setActivePreview((current) => (current ? { ...current, source, svg } : null));
  };

  return (
    <DiagramPreviewContext.Provider value={controller}>
      {children}
      {activePreview && (
        <div className="fixed inset-0 z-[100] grid place-items-center bg-neutral-950/35 p-3 sm:p-6">
          <section
            role="dialog"
            aria-modal="true"
            aria-label={activePreview.title || "Interactive diagram preview"}
            className="flex h-[90dvh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-[var(--surface-base,#ffffff)] shadow-2xl"
          >
            <header className="flex shrink-0 items-center gap-3 border-b border-neutral-200/70 px-5 py-3">
              <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-neutral-900">
                {activePreview.title || "Diagram preview"}
              </h2>
              <div className="inline-flex items-center gap-1 rounded-full border border-neutral-200 bg-neutral-50 px-1.5 py-0.5">
                <button
                  type="button"
                  aria-label="Zoom out"
                  onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                  className="grid size-6 place-items-center rounded-full text-neutral-600 hover:bg-neutral-200"
                >
                  <Minus size={13} />
                </button>
                <span className="min-w-[3rem] text-center text-[11px] font-medium tabular-nums text-neutral-700">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  aria-label="Zoom in"
                  onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
                  className="grid size-6 place-items-center rounded-full text-neutral-600 hover:bg-neutral-200"
                >
                  <Plus size={13} />
                </button>
              </div>
              <button
                type="button"
                onClick={close}
                aria-label="Close diagram preview"
                className="grid size-8 shrink-0 place-items-center rounded-full text-neutral-500 transition hover:bg-neutral-100 hover:text-neutral-900"
              >
                <X size={16} />
              </button>
            </header>
            <DiagramPreviewTools
              preview={activePreview}
              zoom={zoom}
              viewportRef={viewportRef}
              contentRef={contentRef}
              onCanvasPointerDown={handlePointerDown}
              onCanvasPointerMove={handlePointerMove}
              onCanvasPointerEnd={handlePointerEnd}
              onSourceChange={handleSourceChange}
            />
          </section>
        </div>
      )}
    </DiagramPreviewContext.Provider>
  );
};

export const ArtifactContentView: React.FC<ArtifactContentViewProps> = ({
  category,
  content,
  language,
}) => {
  const [hasCopied, setHasCopied] = useState(false);
  const canRenderLive = isRenderableMarkup(category, language, content);
  const [activeTab, setActiveTab] = useState<"preview" | "code">(
    canRenderLive ? "preview" : "code"
  );

  useEffect(() => {
    setActiveTab(canRenderLive ? "preview" : "code");
  }, [canRenderLive]);

  const handleCopy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(content);
        setHasCopied(true);
        setTimeout(() => setHasCopied(false), 1800);
      }
    } catch {
      // Fallback: silent fail
    }
  };

  if (category === "Documents") {
    return (
      <ArtifactDiagramPreviewHost>
        <MarkdownDocument content={content} />
      </ArtifactDiagramPreviewHost>
    );
  }

  if (!content.trim()) {
    return (
      <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-neutral-200/60 bg-neutral-50/50 px-6 text-center text-neutral-500">
        <Code2 size={18} className="text-neutral-400" aria-hidden="true" />
        <p className="text-sm">Add code to preview it here</p>
      </div>
    );
  }

  const normalizedLanguage = normalizeArtifactLanguage(language);
  const visualClassification = classifyVisualFence(language || "", content, true);
  const highlighted = tokenizeCode(content, normalizedLanguage);
  const lineCount = content.split("\n").length;

  const renderLiveVisualPreview = () => {
    if (visualClassification.kind === "mermaid") {
      return (
        <ArtifactDiagramPreviewHost>
          <div className="min-h-0 flex-1 overflow-auto bg-[var(--surface-base,#ffffff)] p-4">
            <MermaidRenderer
              chart={visualClassification.chart}
              title={visualClassification.title}
              isStreaming={false}
            />
          </div>
        </ArtifactDiagramPreviewHost>
      );
    }
    if (visualClassification.kind === "intelligent-ui") {
      return (
        <div className="min-h-0 flex-1 overflow-auto bg-[var(--surface-base,#ffffff)] p-4">
          <IntelligentUiDispatcher
            payload={visualClassification.payload}
            fenceType={visualClassification.fenceType}
            rawContent={content}
            isStreaming={false}
          />
        </div>
      );
    }
    // Static, non-scripted sandboxed HTML/SVG preview (scripts and unsafe embedded content stripped).
    return (
      <div className="min-h-0 flex-1 bg-neutral-50/30 p-2">
        <iframe
          title="Artifact live preview"
          sandbox=""
          referrerPolicy="no-referrer"
          className="h-full min-h-[360px] w-full rounded-xl border border-neutral-200/60 bg-white shadow-xs"
          srcDoc={makeSandboxedHtml(content)}
        />
      </div>
    );
  };

  return (
    <section className="artifact-code-view flex h-full min-h-[280px] flex-col overflow-hidden rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] text-[13px] text-[var(--text-strong,#161616)] shadow-[0_1px_3px_rgba(0,0,0,0.02)]">
      <header className="flex h-11 shrink-0 items-center justify-between border-b border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-4">
        <div className="flex items-center gap-2.5">
          <span className="font-mono text-xs font-medium text-[var(--text-weak,#5c5c5c)]">
            {language || "text"}
          </span>
          {canRenderLive && (
            <div
              role="tablist"
              aria-label="Preview and code views"
              className="inline-flex items-center rounded-full bg-[var(--surface-inset,#ededed)] p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "preview"}
                onClick={() => setActiveTab("preview")}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                  activeTab === "preview"
                    ? "bg-[var(--surface-base,#ffffff)] text-[var(--text-strong,#161616)] shadow-sm"
                    : "text-[var(--text-weak,#5c5c5c)] hover:text-[var(--text-strong,#161616)]"
                }`}
              >
                <Eye size={12} />
                <span>Live preview</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "code"}
                onClick={() => setActiveTab("code")}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                  activeTab === "code"
                    ? "bg-[var(--surface-base,#ffffff)] text-[var(--text-strong,#161616)] shadow-sm"
                    : "text-[var(--text-weak,#5c5c5c)] hover:text-[var(--text-strong,#161616)]"
                }`}
              >
                <Code2 size={12} />
                <span>Code</span>
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[11px] tabular-nums text-[var(--text-muted,#808080)]">
            {lineCount} {lineCount === 1 ? "line" : "lines"}
          </span>
          <span className="text-[11px] text-[var(--text-muted,#808080)]">·</span>
          <span className="text-[11px] tabular-nums text-[var(--text-muted,#808080)]">
            {formatArtifactSize(new Blob([content]).size)}
          </span>
          <button
            type="button"
            aria-label={hasCopied ? "Code copied to clipboard" : "Copy code"}
            onClick={handleCopy}
            className="inline-flex h-7 items-center gap-1.5 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-2.5 text-[11px] font-medium text-[var(--text-weak,#5c5c5c)] shadow-xs transition-colors hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)]"
          >
            {hasCopied ? (
              <>
                <Check size={12} className="text-emerald-700" />
                <span className="text-emerald-700">Copied</span>
              </>
            ) : (
              <>
                <Copy size={12} />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      </header>

      {canRenderLive && activeTab === "preview" ? (
        renderLiveVisualPreview()
      ) : (
        <div className="min-h-0 flex-1 overflow-auto py-4 font-mono leading-6 bg-neutral-50/40">
          <div className="grid w-max min-w-full grid-cols-[3rem_auto] gap-x-5 px-4">
            <div
              aria-hidden="true"
              className="text-right text-neutral-400 select-none tabular-nums"
            >
              {Array.from({ length: lineCount }, (_, index) => (
                <div key={index} className="h-6">
                  {index + 1}
                </div>
              ))}
            </div>
            <pre className="m-0 whitespace-pre font-mono leading-6">
              <code>{highlighted ? renderCodeTokens(highlighted) : content}</code>
            </pre>
          </div>
        </div>
      )}
    </section>
  );
};

function tokenizeCode(content: string, language: string): Prism.TokenStream | null {
  const grammar = Prism.languages[language];
  if (!grammar) return null;
  return Prism.tokenize(content, grammar);
}

function renderCodeTokens(tokens: Prism.TokenStream): React.ReactNode {
  if (!Array.isArray(tokens)) {
    if (typeof tokens === "string") return tokens;
    const aliases = Array.isArray(tokens.alias) ? tokens.alias : tokens.alias ? [tokens.alias] : [];
    return (
      <span className={["token", tokens.type, ...aliases].join(" ")}>
        {renderCodeTokens(tokens.content)}
      </span>
    );
  }
  return tokens.map((token, index) => (
    <React.Fragment key={index}>{renderCodeTokens(token)}</React.Fragment>
  ));
}

export function makeSandboxedHtml(content: string): string {
  const isSvg = /^\s*<svg[\s>]/i.test(content.trim());
  const sanitized = isSvg ? sanitizeSvgMarkup(content) : sanitizeHtmlForPreview(content);
  const bodyStyles = isSvg
    ? "display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;box-sizing:border-box;background:#ffffff;"
    : "font:15px/1.55 system-ui,-apple-system,sans-serif;margin:24px;color:#172033;background:#ffffff;";

  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'none'; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none';"><style>html{color-scheme:light;height:100%}body{${bodyStyles}}img,svg,canvas{max-width:100%;height:auto;display:block}</style></head><body>${sanitized}</body></html>`;
}

const markdownInlinePattern =
  /(\[[^\]]+\]\([^\s)]+\)|`[^`]+`|\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*|_[^_]+_)/g;

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  return text
    .split(markdownInlinePattern)
    .filter(Boolean)
    .map((part, index) => {
      const key = `${keyPrefix}-${index}`;
      const link = part.match(/^\[([^\]]+)\]\(([^\s)]+)\)$/);
      if (link) {
        try {
          const url = new URL(link[2], window.location.href);
          if (url.protocol === "http:" || url.protocol === "https:") {
            return (
              <a
                key={key}
                href={url.href}
                target="_blank"
                rel="noreferrer"
                className="text-neutral-900 underline decoration-neutral-300 underline-offset-2 hover:text-black"
              >
                {link[1]}
              </a>
            );
          }
        } catch {
          /* Invalid URLs remain plain text. */
        }
        return <span key={key}>{link[1]}</span>;
      }
      if (part.startsWith("`"))
        return (
          <code
            key={key}
            className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-[0.9em] text-neutral-800"
          >
            {part.slice(1, -1)}
          </code>
        );
      if (part.startsWith("**") || part.startsWith("__"))
        return (
          <strong key={key} className="font-semibold text-neutral-900">
            {part.slice(2, -2)}
          </strong>
        );
      if (part.startsWith("*") || part.startsWith("_"))
        return <em key={key}>{part.slice(1, -1)}</em>;
      return <React.Fragment key={key}>{part}</React.Fragment>;
    });
}

const MarkdownDocument: React.FC<{ content: string }> = ({ content }) => {
  const normalized = normalizeVisualFences(content);
  const lines = normalized.replace(/\r\n?/g, "\n").split("\n");
  const blocks: React.ReactNode[] = [];
  let index = 0;
  let blockId = 0;

  while (index < lines.length) {
    const line = lines[index] ?? "";
    if (!line.trim()) {
      index += 1;
      continue;
    }
    const fenceOpen = parseMarkdownFence(line);
    if (fenceOpen) {
      const codeLines: string[] = [];
      const rawLanguage = fenceOpen.info.trim();
      index += 1;
      while (index < lines.length && !isMarkdownFenceClose(lines[index] ?? "", fenceOpen)) {
        codeLines.push(lines[index] ?? "");
        index += 1;
      }
      const isFenceClosed = index < lines.length;
      if (isFenceClosed) index += 1;
      const codeContent = codeLines.join("\n");
      const classification = classifyVisualFence(rawLanguage, codeContent, isFenceClosed);

      if (classification.kind === "mermaid") {
        if (classification.isTruncated) {
          blocks.push(
            <section
              key={`block-${blockId++}`}
              className="my-4 w-full min-w-0 rounded-xl border border-amber-200/80 bg-amber-50/60 px-4 py-3 text-sm text-amber-950"
              role="alert"
              aria-label="Incomplete diagram"
            >
              <p className="text-[13px] font-semibold leading-5">
                This diagram was cut off before completion and cannot be rendered as complete.
              </p>
            </section>
          );
        } else {
          blocks.push(
            <MermaidRenderer
              key={`block-${blockId++}`}
              chart={classification.chart}
              title={classification.title}
              isStreaming={false}
            />
          );
        }
        continue;
      }
      if (classification.kind === "svg") {
        if (classification.isTruncated) {
          blocks.push(
            <section
              key={`block-${blockId++}`}
              className="my-4 w-full min-w-0 rounded-xl border border-amber-200/80 bg-amber-50/60 px-4 py-3 text-sm text-amber-950"
              role="alert"
              aria-label="Incomplete visual"
            >
              <p className="text-[13px] font-semibold leading-5">
                This visual was cut off before completion and could not be rendered.
              </p>
            </section>
          );
          continue;
        }
        const safeSvg = sanitizeSvgMarkup(classification.svg);
        if (/<svg[\s>]/i.test(safeSvg)) {
          blocks.push(
            <div
              key={`block-${blockId++}`}
              className="my-4 w-full min-w-0 overflow-x-auto rounded-xl border border-neutral-200/80 bg-white p-4 [&>svg]:mx-auto [&>svg]:block [&>svg]:h-auto [&>svg]:max-w-full"
              dangerouslySetInnerHTML={{ __html: safeSvg }}
            />
          );
          continue;
        }
      }
      if (classification.kind === "intelligent-ui") {
        if (classification.isTruncated) {
          blocks.push(
            <section
              key={`block-${blockId++}`}
              className="my-4 w-full min-w-0 rounded-xl border border-amber-200/80 bg-amber-50/60 px-4 py-3 text-sm text-amber-950"
              role="alert"
              aria-label="Incomplete visual"
            >
              <p className="text-[13px] font-semibold leading-5">
                This visual was cut off before completion and could not be rendered.
              </p>
            </section>
          );
        } else {
          blocks.push(
            <IntelligentUiDispatcher
              key={`block-${blockId++}`}
              payload={classification.payload}
              fenceType={classification.fenceType}
              rawContent={codeContent}
              isStreaming={false}
            />
          );
        }
        continue;
      }

      const normalizedLang = rawLanguage ? normalizeArtifactLanguage(rawLanguage) : "";
      const highlightedTokens = normalizedLang ? tokenizeCode(codeContent, normalizedLang) : null;
      blocks.push(
        <div
          key={`block-${blockId++}`}
          className="my-4 overflow-hidden rounded-xl border border-neutral-200/60 bg-neutral-50/50 shadow-2xs"
        >
          {rawLanguage && (
            <div className="flex h-7 items-center justify-between border-b border-neutral-200/60 bg-neutral-50/80 px-3.5 text-[11px] font-mono text-neutral-500">
              <span>{rawLanguage}</span>
            </div>
          )}
          <pre className="overflow-x-auto p-4 font-mono text-[13px] leading-6 text-neutral-800">
            <code>{highlightedTokens ? renderCodeTokens(highlightedTokens) : codeContent}</code>
          </pre>
        </div>
      );
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      const level = heading[1]!.length;
      const headingClass =
        level === 1
          ? "font-serif text-2xl font-normal tracking-tight text-neutral-950 mt-6 mb-2"
          : level === 2
            ? "font-serif text-xl font-normal tracking-tight text-neutral-950 mt-5 mb-2"
            : "font-serif text-lg font-normal tracking-tight text-neutral-900 mt-4 mb-1.5";
      blocks.push(
        React.createElement(
          `h${level}`,
          {
            key: `block-${blockId++}`,
            className: headingClass,
          },
          renderInline(heading[2]!, `h-${blockId}`)
        )
      );
      index += 1;
      continue;
    }
    if (/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
      blocks.push(<hr key={`block-${blockId++}`} className="my-5 border-neutral-200/60" />);
      index += 1;
      continue;
    }
    const list = line.match(/^\s*(?:[-*+]\s+|\d+[.)]\s+)(.*)$/);
    if (list) {
      const items: string[] = [];
      while (index < lines.length) {
        const item = (lines[index] ?? "").match(/^\s*(?:[-*+]\s+|\d+[.)]\s+)(.*)$/);
        if (!item) break;
        items.push(item[1] ?? "");
        index += 1;
      }
      const ordered = /^\s*\d+[.)]/.test(line);
      const ListTag = ordered ? "ol" : "ul";
      blocks.push(
        <ListTag
          key={`block-${blockId++}`}
          className={`my-3 space-y-1 pl-6 text-[15px] leading-7 text-neutral-700 ${ordered ? "list-decimal" : "list-disc"}`}
        >
          {items.map((item, itemIndex) => (
            <li key={itemIndex}>{renderInline(item, `li-${blockId}-${itemIndex}`)}</li>
          ))}
        </ListTag>
      );
      continue;
    }
    if (/^>\s?/.test(line)) {
      const quote = line.replace(/^>\s?/, "");
      blocks.push(
        <blockquote
          key={`block-${blockId++}`}
          className="my-3 border-l-2 border-neutral-300 pl-4 italic text-neutral-600"
        >
          {renderInline(quote, `q-${blockId}`)}
        </blockquote>
      );
      index += 1;
      continue;
    }
    const paragraph: string[] = [line];
    index += 1;
    while (
      index < lines.length &&
      (lines[index] ?? "").trim() &&
      !isMarkdownFenceOpen(lines[index] ?? "") &&
      !/^(#{1,6}\s|\s*(?:[-*+]\s+|\d+[.)]\s+)|>\s?)/.test(lines[index] ?? "")
    ) {
      paragraph.push(lines[index] ?? "");
      index += 1;
    }
    blocks.push(
      <p
        key={`block-${blockId++}`}
        className="my-3 whitespace-pre-wrap text-[15px] leading-7 text-neutral-700"
      >
        {renderInline(paragraph.join("\n"), `p-${blockId}`)}
      </p>
    );
  }
  return (
    <article className="h-full overflow-y-auto rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-7 py-6">
      {blocks.length ? blocks : <p className="text-sm text-neutral-400">This document is empty.</p>}
    </article>
  );
};
