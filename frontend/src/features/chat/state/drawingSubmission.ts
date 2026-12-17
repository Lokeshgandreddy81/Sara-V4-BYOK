import type { TeachingPracticeMetadata } from "@charan-interiors/contracts";
import type { ChatAttachmentFile } from "../../../app/files/chatAttachments";
import {
  captureDrawing,
  createDrawingState,
  drawingSignature,
  markSubmissionAccepted,
  type CaptureSnapshot,
  type DrawingCanvasSnapshot,
} from "../components/drawing-pad/drawingState";

/**
 * Drawing Pad, as in LearnHarness: a learner-owned scratch sheet. Nothing is sent
 * to the model on its own: visible, unsent ink rides along as a PNG on the next
 * message the learner sends. The model never sees the answer key through it.
 */

export function isOpenDrawCommand(text: string): boolean {
  return /^\/draw(\s|$)/i.test(text.trim());
}

export interface DrawingReference {
  /** Changes when the learner is looking at a different question or problem. */
  key: string;
  heading: string;
  text: string;
  options: string[];
}

/** What the learner is working on: the open question or the active practice problem. */
export function drawingReference(
  metadata: TeachingPracticeMetadata | undefined
): DrawingReference | null {
  const question = metadata?.openQuestion;
  if (question) {
    return {
      key: `question:${question.id}`,
      heading: "Question",
      text: question.question,
      options: "options" in question ? question.options.map((option) => option.label) : [],
    };
  }
  const problem = metadata?.activeProblem;
  if (problem) {
    return {
      key: `problem:${problem.id}`,
      heading: "Problem",
      text: problem.statement,
      options: [],
    };
  }
  return null;
}

export function toDrawingAttachment(
  image: { base64: string; width: number; height: number },
  now = Date.now()
): ChatAttachmentFile {
  const base64 = image.base64.replace(/^data:[^;]+;base64,/, "");
  return {
    id: `drawing-${now}`,
    name: "drawing.png",
    size: Math.floor((base64.length * 3) / 4),
    type: "image/png",
    mimeType: "image/png",
    uploadedAt: now,
    base64Data: base64,
    previewUrl: `data:image/png;base64,${base64}`,
  };
}

/**
 * After the message carrying the drawing was accepted.
 * Practice keeps the board (and its undo history) and only remembers what was sent,
 * so unchanged ink is not resent. Elsewhere the sent sheet is cleared, unless the
 * learner kept drawing while it was being sent.
 */
export function afterDrawingSent(
  current: DrawingCanvasSnapshot,
  captured: CaptureSnapshot,
  mode: "practice" | "other"
): DrawingCanvasSnapshot {
  if (mode === "practice") return markSubmissionAccepted(current, captured);
  if (current.id === captured.state.id && drawingSignature(current) === captured.signature) {
    return createDrawingState({ color: current.color });
  }
  return markSubmissionAccepted(current, captured);
}

export { captureDrawing };
