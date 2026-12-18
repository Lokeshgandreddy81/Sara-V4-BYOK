/**
 * Ported from `learnharness/plugins/drawing-pad/src/{geometry.ts,strokes.ts,state.ts,settings.ts}`.
 * Coordinates and pressure remain in unrestricted world space; strokes and history arrays
 * are immutable once committed so WeakMap caches stay valid.
 */

export const DEFAULT_DARK_INK_COLOR = "#ffffff";
export const DEFAULT_LIGHT_INK_COLOR = "#000000";
export const DEFAULT_IMAGE_SCALE = 50;
export const MAX_EXPORT_DIMENSION = 2000;
export const DEFAULT_EXPORT_PADDING = 24;

export interface Point {
  x: number;
  y: number;
  pressure: number;
}

export type StrokeTool = "pen" | "eraser" | "clear";

/** A `"clear"` entry has no points: it hides everything before it, and Undo removes it. */
export interface Stroke {
  tool: StrokeTool;
  points: Point[];
  color?: string | undefined;
}

export type Tool = "pen" | "eraser" | "hand";

export interface Offset {
  x: number;
  y: number;
}

export interface Bounds extends Offset {
  width: number;
  height: number;
}

export interface StrokeBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface DrawingCanvasSnapshot {
  id: number;
  revision: number;
  tool: Tool;
  color: string;
  background: string;
  backgroundColor: string;
  width: number;
  height: number;
  pixelRatio: number;
  pan: Offset;
  strokes: Stroke[];
  redoStack: Stroke[];
  hasInk: boolean;
  sentSignature: string;
}

export interface CaptureSnapshot {
  state: DrawingCanvasSnapshot;
  signature: string;
  color: string;
  imageScale: number;
  sendImage: boolean;
}

/** True when the history's newest entry is a Clear. */
export function endsInClear(history: readonly Stroke[]): boolean {
  return history.at(-1)?.tool === "clear";
}

export function strokeWidth(a: Point, b: Point): number {
  return 1.5 + (3 * (a.pressure + b.pressure)) / 2;
}

export function pointSegmentDistanceSquared(point: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const t =
    lengthSquared === 0
      ? 0
      : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared));
  return (point.x - a.x - t * dx) ** 2 + (point.y - a.y - t * dy) ** 2;
}

export function segmentDistanceSquared(a: Point, b: Point, c: Point, d: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const ex = d.x - c.x;
  const ey = d.y - c.y;
  const determinant = dx * ey - dy * ex;
  if (determinant !== 0) {
    const t = ((c.x - a.x) * ey - (c.y - a.y) * ex) / determinant;
    const u = ((c.x - a.x) * dy - (c.y - a.y) * dx) / determinant;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return 0;
  }
  return Math.min(
    pointSegmentDistanceSquared(a, c, d),
    pointSegmentDistanceSquared(b, c, d),
    pointSegmentDistanceSquared(c, a, b),
    pointSegmentDistanceSquared(d, a, b)
  );
}

const boundsCache = new WeakMap<Stroke, StrokeBounds>();

function measureStroke(stroke: Stroke): StrokeBounds {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (let i = 0; i < stroke.points.length; i++) {
    const a = stroke.points[Math.max(0, i - 1)]!;
    const b = stroke.points[i]!;
    const radius = strokeWidth(a, b) / 2;
    left = Math.min(left, a.x - radius, b.x - radius);
    top = Math.min(top, a.y - radius, b.y - radius);
    right = Math.max(right, a.x + radius, b.x + radius);
    bottom = Math.max(bottom, a.y + radius, b.y + radius);
  }
  return { left, top, right, bottom };
}

/** Committed strokes only. Includes each segment's half width. */
export function strokeBounds(stroke: Stroke): StrokeBounds {
  let cached = boundsCache.get(stroke);
  if (!cached) {
    cached = measureStroke(stroke);
    boundsCache.set(stroke, cached);
  }
  return cached;
}

/** Same as strokeBounds, never cached: for a still-growing (active) stroke. */
export function liveBounds(stroke: Stroke): StrokeBounds {
  return measureStroke(stroke);
}

function eraserBounds(eraser: Stroke): StrokeBounds {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const point of eraser.points) {
    left = Math.min(left, point.x);
    top = Math.min(top, point.y);
    right = Math.max(right, point.x);
    bottom = Math.max(bottom, point.y);
  }
  return { left, top, right, bottom };
}

// The exact test accepts distances up to 12 + width / 2 between a pen segment and
// an eraser segment; inflating pen bounds by 12 + 1e-6 only rejects true misses.
export const ERASER_CONTACT_RADIUS = 12;
const CONTACT = ERASER_CONTACT_RADIUS + 1e-6;

export function touchesStroke(
  stroke: Stroke,
  eraser: Stroke,
  pen: StrokeBounds,
  erase: StrokeBounds
): boolean {
  if (
    pen.left - CONTACT > erase.right ||
    pen.right + CONTACT < erase.left ||
    pen.top - CONTACT > erase.bottom ||
    pen.bottom + CONTACT < erase.top
  ) {
    return false;
  }
  for (let i = 0; i < stroke.points.length; i++) {
    const a = stroke.points[Math.max(0, i - 1)]!;
    const b = stroke.points[i]!;
    const radius = ERASER_CONTACT_RADIUS + strokeWidth(a, b) / 2;
    for (let j = 0; j < eraser.points.length; j++) {
      const c = eraser.points[Math.max(0, j - 1)]!;
      const d = eraser.points[j]!;
      if (segmentDistanceSquared(a, b, c, d) <= radius * radius) return true;
    }
  }
  return false;
}

function applyEraser(visible: readonly Stroke[], eraser: Stroke): readonly Stroke[] {
  if (!visible.length || !eraser.points.length) return visible;
  const area = eraserBounds(eraser);
  const kept = visible.filter((pen) => !touchesStroke(pen, eraser, strokeBounds(pen), area));
  return kept.length === visible.length ? visible : kept;
}

const resolvedCache = new WeakMap<readonly Stroke[], readonly Stroke[]>();
let lastResolved: { history: readonly Stroke[]; visible: readonly Stroke[] } | undefined;

function extendsLast(history: readonly Stroke[]): boolean {
  if (!lastResolved || history.length !== lastResolved.history.length + 1) return false;
  for (let i = 0; i < lastResolved.history.length; i++) {
    if (history[i] !== lastResolved.history[i]) return false;
  }
  return true;
}

/**
 * Keep eraser gestures in history so Undo restores complete removed strokes.
 * Memoised per history array; one appended stroke is resolved incrementally.
 * The returned array is shared: never mutate it.
 */
export function visibleStrokes(history: readonly Stroke[]): readonly Stroke[] {
  let visible = resolvedCache.get(history);
  if (!visible) {
    if (extendsLast(history)) {
      const stroke = history.at(-1)!;
      if (stroke.tool === "clear") {
        visible = [];
      } else if (stroke.tool === "pen") {
        visible = stroke.points.length ? [...lastResolved!.visible, stroke] : lastResolved!.visible;
      } else {
        visible = applyEraser(lastResolved!.visible, stroke);
      }
    } else {
      let replay: Stroke[] = [];
      for (const stroke of history) {
        if (stroke.tool === "clear") replay = [];
        else if (stroke.tool === "pen" && stroke.points.length) replay.push(stroke);
        else if (stroke.tool === "eraser") replay = applyEraser(replay, stroke) as Stroke[];
      }
      visible = replay;
    }
    resolvedCache.set(history, visible);
  }
  lastResolved = { history, visible };
  return visible;
}

/** Visible committed strokes minus those touched by a still-growing eraser stroke. Never cached. */
export function visibleUnderEraser(visible: readonly Stroke[], eraser: Stroke): readonly Stroke[] {
  return applyEraser(visible, eraser);
}

const strokeIds = new WeakMap<Stroke, number>();
let nextStrokeId = 0;

function getStrokeId(stroke: Stroke): number {
  let id = strokeIds.get(stroke);
  if (id === undefined) {
    id = ++nextStrokeId;
    strokeIds.set(stroke, id);
  }
  return id;
}

/**
 * History-only edits (or Undo back to the sent drawing) are not new image content.
 * Visible strokes are identified by object identity, not by their points: an
 * erased stroke redrawn with identical coordinates counts as changed.
 */
export function inkSignature(history: readonly Stroke[], color: string): string {
  const visible = visibleStrokes(history);
  if (!visible.length) return "";
  return `${color}|${visible
    .map((stroke) => `${getStrokeId(stroke)}${stroke.color ? `:${stroke.color}` : ""}`)
    .join(",")}`;
}

/** Bound only the export raster, never world geometry or the display camera. */
export function exportRaster(
  bounds: Bounds,
  pixelRatio: number,
  imageScale: number
): { width: number; height: number } {
  if (
    ![bounds.x, bounds.y, bounds.width, bounds.height, pixelRatio, imageScale].every(
      Number.isFinite
    ) ||
    bounds.width <= 0 ||
    bounds.height <= 0 ||
    pixelRatio <= 0 ||
    imageScale <= 0 ||
    imageScale > 100
  ) {
    throw new Error("The drawing bounds cannot be exported. Your drawing has been kept.");
  }
  const scale = Math.min(
    (pixelRatio * imageScale) / 100,
    MAX_EXPORT_DIMENSION / bounds.width,
    MAX_EXPORT_DIMENSION / bounds.height
  );
  return {
    width: Math.max(1, Math.min(MAX_EXPORT_DIMENSION, Math.round(bounds.width * scale))),
    height: Math.max(1, Math.min(MAX_EXPORT_DIMENSION, Math.round(bounds.height * scale))),
  };
}

/**
 * A camera translation, never a scale. References stay bottom-centered with a
 * 24px gap plus the saved pan offset; blank sheets retain their centered origin.
 */
export function viewOrigin(
  width: number,
  height: number,
  pan: Offset,
  referenceHeight = 0
): Offset {
  return {
    x: width / 2 + pan.x,
    y: (referenceHeight > 0 ? height - 24 - referenceHeight / 2 : height / 2) + pan.y,
  };
}

export function referenceBounds(width: number, height: number): Bounds {
  return { x: -width / 2, y: -height / 2, width, height };
}

/** Includes round caps and each pressure-dependent segment's full painted extent. */
export function inkBounds(history: readonly Stroke[]): Bounds | undefined {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const stroke of visibleStrokes(history)) {
    for (let i = 0; i < stroke.points.length; i++) {
      const a = stroke.points[Math.max(0, i - 1)]!;
      const b = stroke.points[i]!;
      const radius = strokeWidth(a, b) / 2;
      left = Math.min(left, a.x - radius, b.x - radius);
      top = Math.min(top, a.y - radius, b.y - radius);
      right = Math.max(right, a.x + radius, b.x + radius);
      bottom = Math.max(bottom, a.y + radius, b.y + radius);
    }
  }
  return left === Infinity
    ? undefined
    : { x: left, y: top, width: right - left, height: bottom - top };
}

/** Independent of camera, viewport, and erased history. Reuse the existing 24px margin. */
export function exportBounds(
  width: number,
  height: number,
  history: readonly Stroke[],
  padding = DEFAULT_EXPORT_PADDING
): Bounds | undefined {
  const ink = inkBounds(history);
  if (!ink) return undefined;
  const reference = referenceBounds(width, height);
  const hasReference = width > 0 && height > 0;
  const x = Math.floor(Math.min(ink.x, hasReference ? reference.x : ink.x) - padding);
  const y = Math.floor(Math.min(ink.y, hasReference ? reference.y : ink.y) - padding);
  const right = Math.ceil(
    Math.max(ink.x + ink.width, hasReference ? reference.x + width : ink.x + ink.width) + padding
  );
  const bottom = Math.ceil(
    Math.max(ink.y + ink.height, hasReference ? reference.y + height : ink.y + ink.height) + padding
  );
  return { x, y, width: right - x, height: bottom - y };
}

export function paintSegment(
  context: CanvasRenderingContext2D,
  a: Point,
  b: Point,
  color: string
): void {
  context.globalCompositeOperation = "source-over";
  context.strokeStyle = color;
  context.fillStyle = color;
  context.lineCap = "round";
  context.lineJoin = "round";
  context.lineWidth = strokeWidth(a, b);
  context.beginPath();
  if (a.x === b.x && a.y === b.y) {
    context.arc(a.x, a.y, context.lineWidth / 2, 0, Math.PI * 2);
    context.fill();
  } else {
    context.moveTo(a.x, a.y);
    context.lineTo(b.x, b.y);
    context.stroke();
  }
}

export function paintStroke(
  context: CanvasRenderingContext2D,
  stroke: Stroke,
  fallbackColor: string
): void {
  const strokeColor = stroke.color ?? fallbackColor;
  stroke.points.forEach((point, i) =>
    paintSegment(context, stroke.points[Math.max(0, i - 1)]!, point, strokeColor)
  );
}

/**
 * Full repaint of already-resolved visible strokes. Leaves the world transform set,
 * so later segments can be painted on top incrementally.
 */
export function paintStrokes(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  visible: readonly Stroke[],
  color: string,
  origin: Offset = { x: 0, y: 0 }
): void {
  const canvas = context.canvas;
  context.resetTransform();
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.setTransform(
    canvas.width / width,
    0,
    0,
    canvas.height / height,
    (origin.x * canvas.width) / width,
    (origin.y * canvas.height) / height
  );
  for (const stroke of visible) paintStroke(context, stroke, color);
}

export function paintInk(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  strokes: readonly Stroke[],
  color: string,
  origin: Offset = { x: 0, y: 0 }
): void {
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Could not create the drawing canvas.");
  paintStrokes(context, width, height, visibleStrokes(strokes), color, origin);
}

let nextCanvasId = 0;

export interface CreateDrawingStateOptions {
  id?: number | undefined;
  color?: string | undefined;
  background?: string | undefined;
  backgroundColor?: string | undefined;
  width?: number | undefined;
  height?: number | undefined;
  pixelRatio?: number | undefined;
}

export function createDrawingState(options: CreateDrawingStateOptions = {}): DrawingCanvasSnapshot {
  return {
    id: options.id ?? ++nextCanvasId,
    revision: 0,
    tool: "pen",
    color: options.color ?? DEFAULT_LIGHT_INK_COLOR,
    background: options.background ?? "",
    backgroundColor: options.backgroundColor ?? "#ffffff",
    width: options.width ?? 0,
    height: options.height ?? 0,
    pixelRatio: options.pixelRatio ?? 1,
    pan: { x: 0, y: 0 },
    strokes: [],
    redoStack: [],
    hasInk: false,
    sentSignature: "",
  };
}

export function canClear(state: DrawingCanvasSnapshot): boolean {
  return state.strokes.length > 0 && !endsInClear(state.strokes);
}

export function addStroke(state: DrawingCanvasSnapshot, stroke: Stroke): DrawingCanvasSnapshot {
  if (stroke.tool === "clear" && stroke.points.length > 0) {
    throw new Error('A "clear" stroke entry must have no points.');
  }
  if ((stroke.tool === "pen" || stroke.tool === "eraser") && stroke.points.length === 0) {
    return state;
  }
  const committed: Stroke =
    stroke.tool === "pen" && !stroke.color
      ? { tool: stroke.tool, points: [...stroke.points], color: state.color }
      : {
          tool: stroke.tool,
          points: [...stroke.points],
          ...(stroke.color ? { color: stroke.color } : {}),
        };
  const strokes = [...state.strokes, committed];
  return {
    ...state,
    revision: state.revision + 1,
    strokes,
    redoStack: [],
    hasInk: visibleStrokes(strokes).length > 0,
  };
}

export function undo(state: DrawingCanvasSnapshot): DrawingCanvasSnapshot {
  if (state.strokes.length === 0) return state;
  const popped = state.strokes[state.strokes.length - 1]!;
  const strokes = state.strokes.slice(0, -1);
  return {
    ...state,
    revision: state.revision + 1,
    strokes,
    redoStack: [...state.redoStack, popped],
    hasInk: visibleStrokes(strokes).length > 0,
  };
}

export function redo(state: DrawingCanvasSnapshot): DrawingCanvasSnapshot {
  if (state.redoStack.length === 0) return state;
  const restored = state.redoStack[state.redoStack.length - 1]!;
  const strokes = [...state.strokes, restored];
  return {
    ...state,
    revision: state.revision + 1,
    strokes,
    redoStack: state.redoStack.slice(0, -1),
    hasInk: visibleStrokes(strokes).length > 0,
  };
}

export function clear(state: DrawingCanvasSnapshot): DrawingCanvasSnapshot {
  if (!canClear(state)) return state;
  const strokes: Stroke[] = [...state.strokes, { tool: "clear", points: [] }];
  return {
    ...state,
    revision: state.revision + 1,
    strokes,
    redoStack: [],
    hasInk: false,
  };
}

export function setTool(state: DrawingCanvasSnapshot, tool: Tool): DrawingCanvasSnapshot {
  if (state.tool === tool) return state;
  return { ...state, tool };
}

export function setColor(state: DrawingCanvasSnapshot, color: string): DrawingCanvasSnapshot {
  const normalized = color.toLowerCase();
  if (state.color === normalized) return state;
  return { ...state, color: normalized };
}

/** Switch canvas paper surface (e.g. light `#ffffff` vs dark `#12161f`) and optionally swap default ink. */
export function setCanvasSurface(
  state: DrawingCanvasSnapshot,
  backgroundColor: string,
  nextColor?: string
): DrawingCanvasSnapshot {
  const normalizedBg = backgroundColor.toLowerCase();
  const normalizedColor = nextColor ? nextColor.toLowerCase() : state.color;
  if (state.backgroundColor === normalizedBg && state.color === normalizedColor) return state;
  return {
    ...state,
    backgroundColor: normalizedBg,
    color: normalizedColor,
  };
}

/** Camera movement is not a content edit and cannot invalidate a submission signature. */
export function setPan(state: DrawingCanvasSnapshot, pan: Offset): DrawingCanvasSnapshot {
  if (state.pan.x === pan.x && state.pan.y === pan.y) return state;
  return { ...state, pan: { x: pan.x, y: pan.y } };
}

export function drawingSignature(state: DrawingCanvasSnapshot): string {
  if (!state.hasInk) return "";
  const ink = inkSignature(state.strokes, state.color);
  return ink ? `${state.id}:${ink}` : "";
}

export function isDrawingPending(state: DrawingCanvasSnapshot): boolean {
  const signature = drawingSignature(state);
  return Boolean(signature) && signature !== state.sentSignature;
}

export function captureDrawing(
  state: DrawingCanvasSnapshot,
  imageScale = DEFAULT_IMAGE_SCALE
): CaptureSnapshot {
  const signature = drawingSignature(state);
  return {
    state,
    signature,
    color: state.color,
    imageScale,
    sendImage: Boolean(signature) && signature !== state.sentSignature,
  };
}

export function markSubmissionAccepted(
  state: DrawingCanvasSnapshot,
  captured: CaptureSnapshot
): DrawingCanvasSnapshot {
  if (state.id !== captured.state.id) return state;
  if (!captured.sendImage) return state;
  return { ...state, sentSignature: captured.signature };
}

function escapeXmlAttr(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function formatNum(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/\.?0+$/, "");
}

/**
 * Serialize visible strokes into a standalone SVG string using `exportBounds`.
 * Returns `null` when the canvas has no visible ink.
 */
export function exportToSvg(
  state: DrawingCanvasSnapshot,
  padding = DEFAULT_EXPORT_PADDING
): string | null {
  const visible = visibleStrokes(state.strokes);
  if (visible.length === 0) return null;
  const bounds = exportBounds(state.width, state.height, state.strokes, padding);
  if (!bounds) return null;

  const elements: string[] = [];
  for (const stroke of visible) {
    const color = escapeXmlAttr(stroke.color ?? state.color);
    for (let i = 0; i < stroke.points.length; i++) {
      const a = stroke.points[Math.max(0, i - 1)]!;
      const b = stroke.points[i]!;
      const width = strokeWidth(a, b);
      if (a.x === b.x && a.y === b.y) {
        elements.push(
          `<circle cx="${formatNum(a.x)}" cy="${formatNum(a.y)}" r="${formatNum(width / 2)}" fill="${color}" />`
        );
      } else {
        elements.push(
          `<line x1="${formatNum(a.x)}" y1="${formatNum(a.y)}" x2="${formatNum(b.x)}" y2="${formatNum(b.y)}" stroke="${color}" stroke-width="${formatNum(width)}" stroke-linecap="round" stroke-linejoin="round" />`
        );
      }
    }
  }

  const bgColor = escapeXmlAttr(state.backgroundColor);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${formatNum(bounds.x)} ${formatNum(bounds.y)} ${formatNum(bounds.width)} ${formatNum(bounds.height)}" width="${formatNum(bounds.width)}" height="${formatNum(bounds.height)}">`,
    `<rect x="${formatNum(bounds.x)}" y="${formatNum(bounds.y)}" width="${formatNum(bounds.width)}" height="${formatNum(bounds.height)}" fill="${bgColor}" />`,
    ...elements,
    `</svg>`,
  ].join("");
}
