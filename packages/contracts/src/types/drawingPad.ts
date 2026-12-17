export const DRAWING_TOOLS = ["pen", "eraser", "hand"] as const;
export type DrawingTool = (typeof DRAWING_TOOLS)[number];

export const DRAWING_HISTORY_TOOLS = ["pen", "eraser", "clear"] as const;
export type DrawingStrokeTool = (typeof DRAWING_HISTORY_TOOLS)[number];

export const DRAWING_PAD_TOOL_NAMES = ["pose_drawing_exercise", "submit_drawing"] as const;
export type DrawingPadToolName = (typeof DRAWING_PAD_TOOL_NAMES)[number];

export const DRAWING_SUBMISSION_MIME_TYPES = ["image/png", "image/svg+xml"] as const;
export type DrawingSubmissionMimeType = (typeof DRAWING_SUBMISSION_MIME_TYPES)[number];

export const DRAWING_POSE_STATUSES = ["open", "submitted", "reviewed"] as const;
export type DrawingPoseStatus = (typeof DRAWING_POSE_STATUSES)[number];

export const DEFAULT_DARK_INK_COLOR = "#ffffff";
export const DEFAULT_LIGHT_INK_COLOR = "#000000";
export const DEFAULT_IMAGE_SCALE = 50;
export const DRAWING_MAX_EXPORT_DIMENSION = 2000;
export const DRAWING_DEFAULT_EXPORT_PADDING = 24;
export const DRAWING_ERASER_CONTACT_RADIUS = 12;

export interface DrawingPoint {
  x: number;
  y: number;
  pressure: number;
}

/**
 * A `"clear"` entry has no points: it hides everything before it, and Undo removes it.
 * Matches `learnharness/plugins/drawing-pad/src/strokes.ts`.
 */
export interface DrawingStroke {
  tool: DrawingStrokeTool;
  points: DrawingPoint[];
  color?: string | undefined;
}

export interface DrawingOffset {
  x: number;
  y: number;
}

export interface DrawingBounds extends DrawingOffset {
  width: number;
  height: number;
}

export interface DrawingPadSettings {
  revision: number;
  darkInkColor: string;
  lightInkColor: string;
  imageScale: number;
}

export interface DrawingCanvasState {
  id: number;
  revision: number;
  tool: DrawingTool;
  color: string;
  background: string;
  backgroundColor: string;
  width: number;
  height: number;
  pixelRatio: number;
  pan: DrawingOffset;
  strokes: DrawingStroke[];
  redoStack: DrawingStroke[];
  hasInk: boolean;
  sentSignature: string;
}

export interface DrawingPose {
  id: string;
  conversationId: string;
  prompt: string;
  topic?: string | undefined;
  title?: string | undefined;
  referenceSvg?: string | undefined;
  referenceWidth?: number | undefined;
  referenceHeight?: number | undefined;
  expectedConcepts?: string[] | undefined;
  status: DrawingPoseStatus;
  createdAt: number;
  updatedAt: number;
}

export interface DrawingSubmission {
  id: string;
  poseId?: string | undefined;
  conversationId: string;
  mimeType: DrawingSubmissionMimeType;
  data: string;
  width: number;
  height: number;
  strokeCount: number;
  signature: string;
  caption?: string | undefined;
  feedback?: string | undefined;
  submittedAt: number;
}

export interface DrawingSlashCommandPayload {
  command: "draw";
  mode: "draw";
  prompt: string;
  rawInput: string;
}

export interface DrawingPadMetadata {
  mode: "draw";
  poseId?: string | undefined;
  prompt?: string | undefined;
  title?: string | undefined;
  status?: DrawingPoseStatus | undefined;
  submissionCount?: number | undefined;
}
