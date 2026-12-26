import React, { useCallback, useMemo, useRef, useState } from "react";
import { Eraser, Hand, Moon, Pen, Redo2, Send, Sun, Trash2, Undo2 } from "lucide-react";
import {
  addStroke,
  canClear,
  captureDrawing,
  clear,
  createDrawingState,
  exportToSvg,
  markSubmissionAccepted,
  redo,
  setCanvasSurface,
  setColor,
  setPan,
  setTool,
  strokeWidth,
  undo,
  visibleStrokes,
  visibleUnderEraser,
  type DrawingCanvasSnapshot,
  type Point,
  type Stroke,
  type Tool,
} from "./drawingState.ts";

export const LIGHT_CANVAS_BACKGROUND = "#ffffff";
export const DARK_CANVAS_BACKGROUND = "#12161f";

export const DRAWING_COLOR_SWATCHES = [
  "#111827",
  "#2563eb",
  "#dc2626",
  "#16a34a",
  "#d97706",
  "#7c3aed",
] as const;

export const DARK_DRAWING_COLOR_SWATCHES = [
  "#f8fafc",
  "#60a5fa",
  "#f87171",
  "#4ade80",
  "#fbbf24",
  "#c084fc",
] as const;

export function isDarkCanvasSurface(backgroundColor?: string): boolean {
  return (backgroundColor ?? "").toLowerCase() === DARK_CANVAS_BACKGROUND;
}

export interface DrawingPadSubmitPayload {
  poseId?: string | undefined;
  mimeType: "image/svg+xml";
  data: string;
  width: number;
  height: number;
  strokeCount: number;
  signature: string;
  caption?: string | undefined;
}

export interface DrawingPadCardProps {
  poseId?: string | undefined;
  title?: string | undefined;
  prompt?: string | undefined;
  referenceSvg?: string | undefined;
  width?: number | undefined;
  height?: number | undefined;
  initialColor?: string | undefined;
  /** Default paper polarity when uncontrolled (`light` white paper or `dark` slate board). */
  canvasTheme?: "light" | "dark" | undefined;
  onSubmit?: ((payload: DrawingPadSubmitPayload) => void | Promise<void>) | undefined;
  /** Controlled mode: the sheet lives with the caller (e.g. kept across open/close). */
  state?: DrawingCanvasSnapshot | undefined;
  onStateChange?: ((next: DrawingCanvasSnapshot) => void) | undefined;
  /** Hide caption + submit when ink is sent with the learner's next message instead. */
  showSubmit?: boolean | undefined;
  /** Read-only content shown above the canvas (the question being worked on). */
  reference?: React.ReactNode;
}

function renderStrokeElements(
  stroke: Stroke,
  fallbackColor: string,
  keyPrefix: string
): React.ReactNode[] {
  const color = stroke.color ?? fallbackColor;
  return stroke.points.map((point, index) => {
    const prev = stroke.points[Math.max(0, index - 1)]!;
    const width = strokeWidth(prev, point);
    if (prev.x === point.x && prev.y === point.y) {
      return (
        <circle key={`${keyPrefix}-${index}`} cx={prev.x} cy={prev.y} r={width / 2} fill={color} />
      );
    }
    return (
      <line
        key={`${keyPrefix}-${index}`}
        x1={prev.x}
        y1={prev.y}
        x2={point.x}
        y2={point.y}
        stroke={color}
        strokeWidth={width}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    );
  });
}

export const DrawingPadCard: React.FC<DrawingPadCardProps> = ({
  poseId,
  title = "Drawing Pad",
  prompt,
  referenceSvg,
  width = 640,
  height = 360,
  initialColor,
  canvasTheme = "light",
  onSubmit,
  state: controlledState,
  onStateChange,
  showSubmit = true,
  reference,
}) => {
  const [internalState, setInternalState] = useState<DrawingCanvasSnapshot>(() =>
    createDrawingState({
      color:
        initialColor ??
        (canvasTheme === "dark" ? DARK_DRAWING_COLOR_SWATCHES[0] : DRAWING_COLOR_SWATCHES[0]),
      backgroundColor: canvasTheme === "dark" ? DARK_CANVAS_BACKGROUND : LIGHT_CANVAS_BACKGROUND,
      width: 0,
      height: 0,
    })
  );
  const state = controlledState ?? internalState;
  const latestStateRef = useRef(state);
  latestStateRef.current = state;
  const onStateChangeRef = useRef(controlledState ? onStateChange : undefined);
  onStateChangeRef.current = controlledState ? onStateChange : undefined;
  // Stable, so the handlers below need no extra dependencies.
  const setState = useCallback((update: (prev: DrawingCanvasSnapshot) => DrawingCanvasSnapshot) => {
    const notify = onStateChangeRef.current;
    if (notify) {
      const next = update(latestStateRef.current);
      latestStateRef.current = next;
      notify(next);
      return;
    }
    setInternalState(update);
  }, []);
  const [activeStroke, setActiveStroke] = useState<Stroke | null>(null);
  const [caption, setCaption] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submittedMessage, setSubmittedMessage] = useState<string | null>(null);
  /** Where on the canvas the hand took hold, and how far it was moved then. */
  const panStartRef = useRef<{ from: Point; pan: { x: number; y: number } } | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const visible = useMemo(() => {
    const committed = visibleStrokes(state.strokes);
    if (activeStroke?.tool === "eraser") {
      return visibleUnderEraser(committed, activeStroke);
    }
    return committed;
  }, [state.strokes, activeStroke]);

  /** The spot on the canvas under the pointer, however the canvas and the page are scaled. */
  const toCanvasPoint = useCallback((event: React.PointerEvent<SVGSVGElement>): Point => {
    const matrix = svgRef.current?.getScreenCTM();
    const { x, y } = matrix
      ? new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
      : { x: 0, y: 0 };
    const pressure =
      Number.isFinite(event.pressure) && event.pressure > 0 ? Math.min(1, event.pressure) : 0.5;
    return { x, y, pressure };
  }, []);
  const toWorldPoint = useCallback(
    (event: React.PointerEvent<SVGSVGElement>): Point => {
      const point = toCanvasPoint(event);
      return { ...point, x: point.x - state.pan.x, y: point.y - state.pan.y };
    },
    [state.pan.x, state.pan.y, toCanvasPoint]
  );

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<SVGSVGElement>) => {
      event.currentTarget.setPointerCapture?.(event.pointerId);
      setSubmittedMessage(null);
      if (state.tool === "hand") {
        panStartRef.current = { from: toCanvasPoint(event), pan: state.pan };
        return;
      }
      const point = toWorldPoint(event);
      setActiveStroke({
        tool: state.tool,
        points: [point],
        ...(state.tool === "pen" ? { color: state.color } : {}),
      });
    },
    [state.tool, state.color, state.pan, toCanvasPoint, toWorldPoint]
  );

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<SVGSVGElement>) => {
      if (state.tool === "hand" && panStartRef.current) {
        const { from, pan } = panStartRef.current;
        const to = toCanvasPoint(event);
        setState((prev) => setPan(prev, { x: pan.x + to.x - from.x, y: pan.y + to.y - from.y }));
        return;
      }
      if (!activeStroke) return;
      const point = toWorldPoint(event);
      setActiveStroke((prev) => (prev ? { ...prev, points: [...prev.points, point] } : null));
    },
    [activeStroke, setState, state.tool, toCanvasPoint, toWorldPoint]
  );

  const finishStroke = useCallback(() => {
    if (panStartRef.current) {
      panStartRef.current = null;
      return;
    }
    if (!activeStroke) return;
    setState((prev) => addStroke(prev, activeStroke));
    setActiveStroke(null);
  }, [activeStroke]);

  const handleToolSelect = useCallback((tool: Tool) => {
    setState((prev) => setTool(prev, tool));
  }, []);

  const handleColorSelect = useCallback((color: string) => {
    setState((prev) => setColor(setTool(prev, "pen"), color));
  }, []);

  const handleUndo = useCallback(() => {
    setState((prev) => undo(prev));
  }, []);

  const handleRedo = useCallback(() => {
    setState((prev) => redo(prev));
  }, []);

  const handleClear = useCallback(() => {
    setState((prev) => clear(prev));
  }, []);

  const darkCanvas = isDarkCanvasSurface(state.backgroundColor);
  const canvasBackground = darkCanvas ? DARK_CANVAS_BACKGROUND : LIGHT_CANVAS_BACKGROUND;
  const activeSwatches = darkCanvas ? DARK_DRAWING_COLOR_SWATCHES : DRAWING_COLOR_SWATCHES;

  const handleToggleCanvasSurface = useCallback(() => {
    setState((prev) => {
      const nextDark = !isDarkCanvasSurface(prev.backgroundColor);
      const nextBg = nextDark ? DARK_CANVAS_BACKGROUND : LIGHT_CANVAS_BACKGROUND;
      const currentColor = prev.color.toLowerCase();
      let nextColor: string | undefined;
      if (nextDark && (currentColor === "#111827" || currentColor === "#000000")) {
        nextColor = DARK_DRAWING_COLOR_SWATCHES[0];
      } else if (!nextDark && (currentColor === "#f8fafc" || currentColor === "#ffffff")) {
        nextColor = DRAWING_COLOR_SWATCHES[0];
      }
      return setCanvasSurface(prev, nextBg, nextColor);
    });
  }, [setState]);

  const handleSubmit = useCallback(async () => {
    if (!state.hasInk || submitting) return;
    const svg = exportToSvg(state);
    if (!svg) return;
    const captured = captureDrawing(state);
    setSubmitting(true);
    try {
      await onSubmit?.({
        ...(poseId ? { poseId } : {}),
        mimeType: "image/svg+xml",
        data: svg,
        width,
        height,
        strokeCount: visibleStrokes(state.strokes).length,
        signature: captured.signature,
        ...(caption.trim() ? { caption: caption.trim() } : {}),
      });
      setState((prev) => markSubmissionAccepted(prev, captured));
      setSubmittedMessage("Drawing sent to Sara.");
    } finally {
      setSubmitting(false);
    }
  }, [caption, height, onSubmit, poseId, state, submitting, width]);

  const cursorClass =
    state.tool === "hand"
      ? "cursor-grab active:cursor-grabbing"
      : state.tool === "eraser"
        ? "cursor-cell"
        : "cursor-crosshair";

  return (
    <section
      data-testid="drawing-pad-card"
      data-tool={state.tool}
      data-canvas-theme={darkCanvas ? "dark" : "light"}
      className="flex flex-col gap-2.5 rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] p-3 text-[var(--text-strong,#161616)]"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="m-0 text-[13px] font-semibold leading-snug">{title}</h3>
          {prompt && (
            <p className="m-0 mt-0.5 text-[12px] text-[var(--text-muted,#525252)]">{prompt}</p>
          )}
        </div>

        <div
          className="flex flex-wrap items-center gap-1"
          role="toolbar"
          aria-label="Drawing tools"
        >
          <button
            type="button"
            data-testid="drawing-tool-pen"
            aria-label="Pen tool"
            aria-pressed={state.tool === "pen"}
            onClick={() => handleToolSelect("pen")}
            className={`inline-flex h-7 w-7 items-center justify-center rounded-md border text-[12px] cursor-pointer ${
              state.tool === "pen"
                ? "border-[var(--text-strong,#161616)] bg-[var(--text-strong,#161616)] text-[var(--surface-base,#ffffff)]"
                : "border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] text-[var(--text-strong,#161616)]"
            }`}
          >
            <Pen size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            data-testid="drawing-tool-eraser"
            aria-label="Eraser tool"
            aria-pressed={state.tool === "eraser"}
            onClick={() => handleToolSelect("eraser")}
            className={`inline-flex h-7 w-7 items-center justify-center rounded-md border text-[12px] cursor-pointer ${
              state.tool === "eraser"
                ? "border-[var(--text-strong,#161616)] bg-[var(--text-strong,#161616)] text-[var(--surface-base,#ffffff)]"
                : "border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] text-[var(--text-strong,#161616)]"
            }`}
          >
            <Eraser size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            data-testid="drawing-tool-hand"
            aria-label="Pan tool"
            aria-pressed={state.tool === "hand"}
            onClick={() => handleToolSelect("hand")}
            className={`inline-flex h-7 w-7 items-center justify-center rounded-md border text-[12px] cursor-pointer ${
              state.tool === "hand"
                ? "border-[var(--text-strong,#161616)] bg-[var(--text-strong,#161616)] text-[var(--surface-base,#ffffff)]"
                : "border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] text-[var(--text-strong,#161616)]"
            }`}
          >
            <Hand size={14} aria-hidden="true" />
          </button>

          <span
            className="mx-1 h-4 w-px bg-[var(--border-weak,rgba(0,0,0,0.12))]"
            aria-hidden="true"
          />

          {activeSwatches.map((swatch) => (
            <button
              key={swatch}
              type="button"
              data-testid={`drawing-color-${swatch.slice(1)}`}
              aria-label={`Ink color ${swatch}`}
              aria-pressed={state.color === swatch}
              onClick={() => handleColorSelect(swatch)}
              className={`h-5 w-5 rounded-full border cursor-pointer ${
                state.color === swatch
                  ? "border-2 border-[var(--text-strong,#161616)] scale-110"
                  : "border-[var(--border-weak,rgba(0,0,0,0.2))]"
              }`}
              style={{ backgroundColor: swatch }}
            />
          ))}

          <span
            className="mx-1 h-4 w-px bg-[var(--border-weak,rgba(0,0,0,0.12))]"
            aria-hidden="true"
          />

          <button
            type="button"
            data-testid="drawing-canvas-theme-toggle"
            aria-label={darkCanvas ? "Switch to light canvas" : "Switch to dark canvas"}
            aria-pressed={darkCanvas}
            title={darkCanvas ? "Switch to light canvas" : "Switch to dark canvas"}
            onClick={handleToggleCanvasSurface}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] text-[var(--text-strong,#161616)] cursor-pointer"
          >
            {darkCanvas ? (
              <Sun size={14} aria-hidden="true" />
            ) : (
              <Moon size={14} aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            data-testid="drawing-undo"
            aria-label="Undo"
            disabled={state.strokes.length === 0}
            onClick={handleUndo}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] text-[var(--text-strong,#161616)] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            <Undo2 size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            data-testid="drawing-redo"
            aria-label="Redo"
            disabled={state.redoStack.length === 0}
            onClick={handleRedo}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] text-[var(--text-strong,#161616)] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            <Redo2 size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            data-testid="drawing-clear"
            aria-label="Clear canvas"
            disabled={!canClear(state)}
            onClick={handleClear}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] text-[var(--text-strong,#161616)] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            <Trash2 size={14} aria-hidden="true" />
          </button>
        </div>
      </header>

      {reference}
      <div
        data-testid="drawing-canvas-surface"
        className="relative overflow-hidden rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.12))]"
        style={{ backgroundColor: canvasBackground }}
      >
        {referenceSvg && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-40"
            dangerouslySetInnerHTML={{ __html: referenceSvg }}
          />
        )}
        <svg
          ref={svgRef}
          data-testid="drawing-canvas"
          viewBox={`0 0 ${width} ${height}`}
          className={`block h-[300px] w-full touch-none select-none ${cursorClass}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
        >
          <g transform={`translate(${state.pan.x} ${state.pan.y})`}>
            {visible.map((stroke, idx) => renderStrokeElements(stroke, state.color, `s-${idx}`))}
            {activeStroke?.tool === "pen" &&
              renderStrokeElements(activeStroke, state.color, "active")}
          </g>
        </svg>
      </div>

      {showSubmit && (
        <footer className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            data-testid="drawing-caption-input"
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Optional note about your drawing..."
            className="min-w-[180px] flex-1 rounded-md border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-2.5 py-1.5 text-[12px] text-[var(--text-strong,#161616)] placeholder:text-[var(--text-muted,#737373)]"
          />
          <span
            data-testid="drawing-stroke-count"
            className="text-[11px] tabular-nums text-[var(--text-muted,#737373)]"
          >
            {visible.length} {visible.length === 1 ? "stroke" : "strokes"}
          </span>
          <button
            type="button"
            data-testid="drawing-submit"
            disabled={!state.hasInk || submitting}
            onClick={() => {
              void handleSubmit();
            }}
            className="inline-flex items-center gap-1.5 rounded-full border-0 bg-[var(--text-strong,#161616)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--surface-base,#ffffff)] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            <Send size={13} aria-hidden="true" />
            <span>{submitting ? "Sending…" : "Submit to Sara"}</span>
          </button>
        </footer>
      )}

      {submittedMessage && (
        <p data-testid="drawing-submitted-status" className="m-0 text-[11px] text-emerald-700">
          {submittedMessage}
        </p>
      )}
    </section>
  );
};
