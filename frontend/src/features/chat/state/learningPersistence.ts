import type { ChatConversation } from "../components/chatTypes";
import {
  DEFAULT_LIGHT_INK_COLOR,
  isDrawingPending,
  visibleStrokes,
  type DrawingCanvasSnapshot,
  type Point,
  type Stroke,
  type StrokeTool,
  type Tool,
} from "../components/drawing-pad/drawingState";

export interface PersistedSideLink {
  sideParentId: string;
  sideParentMessageCount: number;
}

export interface PersistedLearningState {
  drawSheets: Record<string, DrawingCanvasSnapshot>;
  sideLinks: Record<string, PersistedSideLink>;
  deliveredSideMessages: Record<string, number>;
}

const STORAGE_PREFIX = "sara.chat.learningState.v1";
const MAX_PERSISTED_DRAW_SHEETS = 20;
const VALID_TOOLS = new Set<Tool>(["pen", "eraser", "hand"]);
const VALID_STROKE_TOOLS = new Set<StrokeTool>(["pen", "eraser", "clear"]);

function getStorageKey(userId?: string | null): string {
  return `${STORAGE_PREFIX}:${userId?.trim() || "guest"}`;
}

function getSafeLocalStorage(): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

export function createEmptyLearningState(): PersistedLearningState {
  return {
    drawSheets: {},
    sideLinks: {},
    deliveredSideMessages: {},
  };
}

function sanitizePoint(raw: unknown): Point | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as Record<string, unknown>;
  const x = candidate.x;
  const y = candidate.y;
  const pressure = candidate.pressure;
  if (
    typeof x !== "number" ||
    !Number.isFinite(x) ||
    typeof y !== "number" ||
    !Number.isFinite(y)
  ) {
    return null;
  }
  const safePressure =
    typeof pressure === "number" && Number.isFinite(pressure) && pressure >= 0 && pressure <= 1
      ? pressure
      : 0.5;
  return { x, y, pressure: safePressure };
}

function sanitizeStroke(raw: unknown): Stroke | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as Record<string, unknown>;
  const tool = candidate.tool;
  if (typeof tool !== "string" || !VALID_STROKE_TOOLS.has(tool as StrokeTool)) return null;
  if (tool === "clear") {
    return { tool: "clear", points: [] };
  }
  if (!Array.isArray(candidate.points)) return null;
  const points: Point[] = [];
  for (const item of candidate.points) {
    const point = sanitizePoint(item);
    if (point) points.push(point);
  }
  if (points.length === 0) return null;
  const color =
    typeof candidate.color === "string" && candidate.color.trim() ? candidate.color : undefined;
  return {
    tool: tool as StrokeTool,
    points,
    ...(color ? { color } : {}),
  };
}

function sanitizeDrawingSnapshot(raw: unknown): DrawingCanvasSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as Record<string, unknown>;
  if (!Array.isArray(candidate.strokes)) return null;
  const strokes: Stroke[] = [];
  for (const item of candidate.strokes) {
    const stroke = sanitizeStroke(item);
    if (stroke) strokes.push(stroke);
  }
  const hasInk = visibleStrokes(strokes).length > 0;
  if (!hasInk) return null;

  const redoStack: Stroke[] = [];
  if (Array.isArray(candidate.redoStack)) {
    for (const item of candidate.redoStack) {
      const stroke = sanitizeStroke(item);
      if (stroke) redoStack.push(stroke);
    }
  }

  const panRaw = candidate.pan as Record<string, unknown> | undefined;
  const panX = typeof panRaw?.x === "number" && Number.isFinite(panRaw.x) ? panRaw.x : 0;
  const panY = typeof panRaw?.y === "number" && Number.isFinite(panRaw.y) ? panRaw.y : 0;

  return {
    id:
      typeof candidate.id === "number" && Number.isFinite(candidate.id) && candidate.id > 0
        ? Math.floor(candidate.id)
        : 1,
    revision:
      typeof candidate.revision === "number" &&
      Number.isFinite(candidate.revision) &&
      candidate.revision >= 0
        ? Math.floor(candidate.revision)
        : strokes.length,
    tool:
      typeof candidate.tool === "string" && VALID_TOOLS.has(candidate.tool as Tool)
        ? (candidate.tool as Tool)
        : "pen",
    color:
      typeof candidate.color === "string" && candidate.color.trim()
        ? candidate.color
        : DEFAULT_LIGHT_INK_COLOR,
    background: typeof candidate.background === "string" ? candidate.background : "",
    backgroundColor:
      typeof candidate.backgroundColor === "string" && candidate.backgroundColor.trim()
        ? candidate.backgroundColor
        : "#ffffff",
    width:
      typeof candidate.width === "number" &&
      Number.isFinite(candidate.width) &&
      candidate.width >= 0
        ? candidate.width
        : 0,
    height:
      typeof candidate.height === "number" &&
      Number.isFinite(candidate.height) &&
      candidate.height >= 0
        ? candidate.height
        : 0,
    pixelRatio:
      typeof candidate.pixelRatio === "number" &&
      Number.isFinite(candidate.pixelRatio) &&
      candidate.pixelRatio > 0
        ? candidate.pixelRatio
        : 1,
    pan: { x: panX, y: panY },
    strokes,
    redoStack,
    hasInk,
    // Only unsent sheets are persisted, so reloaded ink remains pending for the next send.
    sentSignature: "",
  };
}

function sanitizeDrawSheets(value: unknown): Record<string, DrawingCanvasSnapshot> {
  if (!value || typeof value !== "object") return {};
  const result: Record<string, DrawingCanvasSnapshot> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!key.trim()) continue;
    const snapshot = sanitizeDrawingSnapshot(entry);
    if (snapshot) {
      result[key] = snapshot;
    }
  }
  return result;
}

function sanitizeSideLinks(value: unknown): Record<string, PersistedSideLink> {
  if (!value || typeof value !== "object") return {};
  const result: Record<string, PersistedSideLink> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!key.trim() || !entry || typeof entry !== "object") continue;
    const candidate = entry as Record<string, unknown>;
    const sideParentId =
      typeof candidate.sideParentId === "string" ? candidate.sideParentId.trim() : "";
    const count = candidate.sideParentMessageCount;
    if (!sideParentId || typeof count !== "number" || !Number.isFinite(count) || count < 0) {
      continue;
    }
    result[key] = {
      sideParentId,
      sideParentMessageCount: Math.floor(count),
    };
  }
  return result;
}

function sanitizeDeliveredSideMessages(value: unknown): Record<string, number> {
  if (!value || typeof value !== "object") return {};
  const result: Record<string, number> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!key.trim()) continue;
    if (typeof entry === "number" && Number.isFinite(entry) && entry >= 0) {
      result[key] = Math.floor(entry);
    }
  }
  return result;
}

/** Keep only unsent sheets with visible ink, capped to avoid localStorage quota pressure. */
export function filterPersistableDrawSheets(
  sheets: Readonly<Record<string, DrawingCanvasSnapshot>>
): Record<string, DrawingCanvasSnapshot> {
  const entries = Object.entries(sheets).filter(
    ([key, sheet]) => key.trim().length > 0 && isDrawingPending(sheet)
  );
  const capped = entries.slice(-MAX_PERSISTED_DRAW_SHEETS);
  const next: Record<string, DrawingCanvasSnapshot> = {};
  for (const [key, sheet] of capped) {
    next[key] = { ...sheet, sentSignature: "" };
  }
  return next;
}

export function loadPersistedLearningState(userId?: string | null): PersistedLearningState {
  const storage = getSafeLocalStorage();
  if (!storage) return createEmptyLearningState();
  try {
    const raw = storage.getItem(getStorageKey(userId));
    if (!raw) return createEmptyLearningState();
    const parsed = JSON.parse(raw) as Partial<PersistedLearningState>;
    return {
      drawSheets: sanitizeDrawSheets(parsed?.drawSheets),
      sideLinks: sanitizeSideLinks(parsed?.sideLinks),
      deliveredSideMessages: sanitizeDeliveredSideMessages(parsed?.deliveredSideMessages),
    };
  } catch {
    return createEmptyLearningState();
  }
}

export function savePersistedLearningState(
  userId: string | null | undefined,
  state: PersistedLearningState
): void {
  const storage = getSafeLocalStorage();
  if (!storage) return;
  const key = getStorageKey(userId);
  const payload: PersistedLearningState = {
    drawSheets: filterPersistableDrawSheets(state.drawSheets),
    sideLinks: sanitizeSideLinks(state.sideLinks),
    deliveredSideMessages: sanitizeDeliveredSideMessages(state.deliveredSideMessages),
  };
  try {
    storage.setItem(key, JSON.stringify(payload));
  } catch {
    // Retry without drawing stroke payloads so /side links and delivery counts still survive.
    try {
      storage.setItem(
        key,
        JSON.stringify({
          drawSheets: {},
          sideLinks: payload.sideLinks,
          deliveredSideMessages: payload.deliveredSideMessages,
        })
      );
    } catch {
      /* ignore storage quota or private-mode errors */
    }
  }
}

export function resolveConversationSideLink(
  conversation: Pick<ChatConversation, "id" | "sideParentId" | "sideParentMessageCount">,
  sideLinks: Readonly<Record<string, PersistedSideLink>>
): PersistedSideLink | null {
  if (conversation.sideParentId) {
    return {
      sideParentId: conversation.sideParentId,
      sideParentMessageCount: conversation.sideParentMessageCount ?? 0,
    };
  }
  return sideLinks[conversation.id] ?? null;
}

export function hydrateConversationWithSideLink(
  conversation: ChatConversation,
  sideLinks: Readonly<Record<string, PersistedSideLink>>
): ChatConversation {
  const link = resolveConversationSideLink(conversation, sideLinks);
  if (!link) return conversation;
  if (
    conversation.sideParentId === link.sideParentId &&
    conversation.sideParentMessageCount === link.sideParentMessageCount
  ) {
    return conversation;
  }
  return {
    ...conversation,
    sideParentId: link.sideParentId,
    sideParentMessageCount: link.sideParentMessageCount,
    isSideQuestion: conversation.isSideQuestion ?? true,
  };
}
