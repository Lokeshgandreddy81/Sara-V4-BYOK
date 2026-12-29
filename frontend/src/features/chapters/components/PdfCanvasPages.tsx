import React, { useEffect, useMemo, useRef, useState } from "react";
import { GlobalWorkerOptions, TextLayer } from "pdfjs-dist";
import type { PDFDocumentProxy } from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { loadPdfDocument } from "../../../app/files/pdfDocumentCache";

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfCanvasPagesProps {
  url: string;
  fromPage?: number;
  toPage?: number;
  /** Add this offset when the rendered PDF is a chapter-only page slice. */
  pageNumberOffset?: number;
  /** Original 1-based PDF page to scroll into view. */
  scrollToPage?: number;
  /** Keep the latest citation destination visibly marked in the document. */
  highlightPage?: number;
  scrollRequestId?: number;
  aspectHint?: number | null;
  zoom?: number;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * Renders PDF pages onto canvases inside an app-owned scroll column.
 * Deliberately avoids the browser's native PDF viewer (iframe/embed), whose
 * floating toolbar, zoom and download chrome cannot be hidden via CSS.
 */
export const PdfCanvasPages: React.FC<PdfCanvasPagesProps> = ({
  url,
  fromPage = 1,
  toPage,
  pageNumberOffset = 0,
  scrollToPage,
  highlightPage,
  scrollRequestId,
  aspectHint,
  zoom = 1,
  className = "w-full flex flex-col",
  style,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [failed, setFailed] = useState<boolean>(false);
  const [rasterKey, setRasterKey] = useState<number>(0);

  useEffect(() => {
    let active = true;
    setDoc(null);
    setFailed(false);
    if (!url || typeof url !== "string") {
      return;
    }
    loadPdfDocument(url).then(
      (loaded) => {
        if (active) setDoc(loaded);
      },
      (error) => {
        console.error("Failed to load PDF preview:", error);
        if (active) setFailed(true);
      }
    );
    return () => {
      active = false;
    };
  }, [url]);

  // Re-rasterize pages at the new pixel width when the column is genuinely resized.
  // Threshold >20px prevents scrollbar appear/disappear oscillation (~15-17px).
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !doc) return;
    let lastWidth = el.clientWidth;
    let timer: number | undefined;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      if (w <= 0 || Math.abs(w - lastWidth) < 24) return;
      lastWidth = w;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setRasterKey((k) => k + 1), 200);
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      window.clearTimeout(timer);
    };
  }, [doc]);

  const pageNumbers = useMemo(() => {
    if (!doc) return [];
    const last = Math.min(doc.numPages, toPage ?? doc.numPages);
    const first = Math.max(1, Math.min(fromPage, last));
    const numbers: number[] = [];
    for (let p = first; p <= last; p++) numbers.push(p);
    return numbers;
  }, [doc, fromPage, toPage]);

  useEffect(() => {
    if (!scrollToPage || !doc) return;
    const frame = window.requestAnimationFrame(() => {
      const target = scrollRef.current?.querySelector<HTMLElement>(
        `[data-original-page="${scrollToPage}"]`
      );
      target?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [doc, scrollToPage, scrollRequestId, pageNumberOffset]);

  const placeholderAspect = aspectHint && aspectHint > 0 ? aspectHint : 8.5 / 11;

  if (failed) {
    return (
      <div
        className={`${className} flex items-center justify-center bg-[var(--surface-raised,#fafafa)]`}
        style={style}
      >
        <span className="font-mono text-[11px] tracking-[0.18em] text-[var(--text-muted,#808080)] uppercase">
          PDF preview unavailable
        </span>
      </div>
    );
  }

  return (
    <div
      ref={scrollRef}
      className={`${className} ${zoom > 1 ? "chapter-page-zoom overflow-x-auto items-start" : "overflow-x-hidden"} max-w-full`}
      style={style}
    >
      {doc ? (
        pageNumbers.map((pageNumber, index) => (
          <PdfPageCanvas
            key={pageNumber}
            doc={doc}
            pageNumber={pageNumber}
            originalPageNumber={pageNumber + pageNumberOffset}
            highlighted={pageNumber + pageNumberOffset === highlightPage}
            aspectHint={placeholderAspect}
            separated={index > 0}
            zoom={zoom}
            rasterKey={rasterKey}
          />
        ))
      ) : (
        <div
          className="shrink-0 rounded-none border-b border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)]"
          style={{ width: `${zoom * 100}%`, aspectRatio: String(placeholderAspect) }}
        />
      )}
    </div>
  );
};

interface PdfPageCanvasProps {
  doc: PDFDocumentProxy;
  pageNumber: number;
  originalPageNumber: number;
  highlighted: boolean;
  aspectHint: number;
  separated: boolean;
  zoom: number;
  rasterKey: number;
}

const PdfPageCanvas: React.FC<PdfPageCanvasProps> = ({
  doc,
  pageNumber,
  originalPageNumber,
  highlighted,
  aspectHint,
  separated,
  zoom,
  rasterKey,
}) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState<boolean>(false);
  const [aspect, setAspect] = useState<number>(aspectHint);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState<number>(0);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        setVisible(entry.isIntersecting);
      },
      { rootMargin: "600px 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Release the pixel buffer of sheets scrolled well out of view; the wrapper
  // keeps its aspect box so the column geometry never shifts.
  useEffect(() => {
    if (visible) return;
    const canvas = canvasRef.current;
    if (canvas && canvas.width > 0) {
      canvas.width = 0;
      canvas.height = 0;
    }
    const textEl = textLayerRef.current;
    if (textEl) {
      textEl.innerHTML = "";
    }
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;
    let textLayerTask: { cancel: () => void; render: () => Promise<void> } | null = null;
    setRenderError(null);

    (async () => {
      const page = await doc.getPage(pageNumber);
      if (cancelled) return;

      const base = page.getViewport({ scale: 1 });
      setAspect(base.width / base.height);

      const el = wrapRef.current;
      const canvas = canvasRef.current;
      if (!el || !canvas) return;
      const cssWidth = el.clientWidth;
      if (cssWidth <= 0) return;

      const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
      const viewport = page.getViewport({
        scale: (cssWidth * dpr) / base.width,
      });
      const targetWidth = Math.floor(viewport.width);
      const targetHeight = Math.floor(viewport.height);

      // Render to an offscreen canvas first so resizing or re-rasterizing never
      // clears the visible page to blank white mid-render.
      const offscreen = document.createElement("canvas");
      offscreen.width = targetWidth;
      offscreen.height = targetHeight;
      const offscreenCtx = offscreen.getContext("2d");
      if (!offscreenCtx) return;

      renderTask = page.render({ canvasContext: offscreenCtx, viewport });
      await renderTask.promise;
      if (cancelled) return;

      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(offscreen, 0, 0);
      }

      const textEl = textLayerRef.current;
      if (textEl) {
        textEl.innerHTML = "";
        const cssViewport = page.getViewport({
          scale: cssWidth / base.width,
        });
        const textContent = await page.getTextContent();
        if (cancelled) return;
        textLayerTask = new TextLayer({
          textContentSource: textContent,
          container: textEl,
          viewport: cssViewport,
        });
        await textLayerTask.render();
      }

      page.cleanup();
    })().catch((err: unknown) => {
      if (cancelled) return;
      if ((err as { name?: string })?.name === "RenderingCancelledException") return;
      setRenderError(err instanceof Error && err.message ? err.message : "Failed to render page.");
    });

    return () => {
      cancelled = true;
      try {
        renderTask?.cancel();
        textLayerTask?.cancel();
      } catch {
        // already finished
      }
    };
  }, [doc, pageNumber, visible, zoom, rasterKey, retryNonce]);

  return (
    <div
      ref={wrapRef}
      data-original-page={originalPageNumber}
      className={`group relative shrink-0 rounded-none overflow-hidden bg-white transition-[box-shadow,border-color] duration-300 ${highlighted ? "ring-2 ring-inset ring-sky-400 shadow-[0_2px_12px_rgba(14,116,144,0.08)]" : "border-b border-neutral-200/60"}${separated ? " mt-6" : ""}`}
      style={{ width: `${zoom * 100}%`, aspectRatio: String(aspect) }}
    >
      <canvas ref={canvasRef} className="block w-full h-full" />
      <div ref={textLayerRef} className="pdf-text-layer absolute inset-0 select-text" />
      {renderError && (
        <div
          role="alert"
          className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-neutral-50/95 p-4 text-center"
        >
          <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-neutral-600">
            Page {originalPageNumber} failed to render
          </span>
          <p className="m-0 max-w-xs text-xs text-neutral-500">{renderError}</p>
          <button
            type="button"
            onClick={() => setRetryNonce((n) => n + 1)}
            className="inline-flex h-8 items-center justify-center rounded-full bg-neutral-900 px-3.5 text-xs font-medium text-white hover:bg-neutral-800 cursor-pointer border-0"
          >
            Retry page
          </button>
        </div>
      )}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-full backdrop-blur-xs text-white text-[10px] font-mono tabular-nums transition-opacity duration-200 ${highlighted ? "bg-slate-700/80 opacity-100" : "bg-neutral-900/65 opacity-0 group-hover:opacity-100"}`}
      >
        {highlighted ? `Source · p. ${originalPageNumber}` : `p. ${originalPageNumber}`}
      </div>
    </div>
  );
};
