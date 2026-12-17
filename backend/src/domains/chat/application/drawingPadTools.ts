import { randomUUID } from "node:crypto";
import { z } from "zod";

export const DRAWING_PAD_TOOL_NAMES = ["pose_drawing_exercise", "submit_drawing"] as const;
export type DrawingPadToolName = (typeof DRAWING_PAD_TOOL_NAMES)[number];

export interface DrawingPadAnthropicToolDefinition {
  name: DrawingPadToolName;
  description: string;
  input_schema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export function isDrawingPadToolName(name: string): name is DrawingPadToolName {
  return (DRAWING_PAD_TOOL_NAMES as readonly string[]).includes(name);
}

export const DRAWING_PAD_SYSTEM_PROMPT = [
  "You are Sara's visual sketching and diagramming tutor.",
  "When posing a visual or diagramming exercise, call `pose_drawing_exercise` with a clear `prompt`, optional `title`, `topic`, `referenceSvg`, and `expectedConcepts`.",
  "When the learner submits a drawing via `submit_drawing` (SVG or PNG), carefully inspect the submitted diagram, verify key relationships and labels against the prompt, acknowledge what is accurate, and point out specific visual or conceptual corrections constructively.",
  "Do not clear or overwrite the learner's canvas state; only pose a new exercise when the learner asks for a new problem or explicitly advances.",
].join("\n\n");

export interface DrawingPoseRecord {
  id: string;
  conversationId: string;
  prompt: string;
  topic?: string | undefined;
  title?: string | undefined;
  referenceSvg?: string | undefined;
  referenceWidth?: number | undefined;
  referenceHeight?: number | undefined;
  expectedConcepts?: string[] | undefined;
  status: "open" | "submitted" | "reviewed";
  createdAt: number;
  updatedAt: number;
}

export interface DrawingSubmissionRecord {
  id: string;
  poseId?: string | undefined;
  conversationId: string;
  mimeType: "image/png" | "image/svg+xml";
  data: string;
  width: number;
  height: number;
  strokeCount: number;
  signature: string;
  caption?: string | undefined;
  feedback?: string | undefined;
  submittedAt: number;
}

export interface DrawingPadMetadataSnapshot {
  mode: "draw";
  poseId?: string | undefined;
  prompt?: string | undefined;
  title?: string | undefined;
  status?: "open" | "submitted" | "reviewed" | undefined;
  submissionCount?: number | undefined;
}

const PoseDrawingInputSchema = z
  .object({
    prompt: z.string().trim().min(1, "Drawing prompt is required.").max(8_000),
    title: z.string().trim().min(1).max(200).optional(),
    topic: z.string().trim().min(1).max(500).optional(),
    referenceSvg: z.string().max(500_000).optional(),
    referenceWidth: z.number().finite().positive().optional(),
    referenceHeight: z.number().finite().positive().optional(),
    expectedConcepts: z.array(z.string().trim().min(1).max(300)).max(20).optional(),
  })
  .strict();

const SubmitDrawingInputSchema = z
  .object({
    poseId: z.string().trim().min(1).max(200).optional(),
    mimeType: z.enum(["image/png", "image/svg+xml"]),
    data: z.string().min(1, "Drawing image data is required.").max(10_000_000),
    width: z.number().finite().positive(),
    height: z.number().finite().positive(),
    strokeCount: z.number().int().nonnegative(),
    signature: z.string().min(1, "Drawing signature is required.").max(20_000),
    caption: z.string().trim().max(4_000).optional(),
  })
  .strict();

/**
 * Ported from `learnharness/plugins/drawing-pad/src/poses.ts`.
 * Observe pose acknowledgments only; never infer active input or read solutions.
 */
function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

export interface SubmissionOccurrence {
  messageId: string;
  contentIndex: number;
  toolCallId: string;
  toolName: string;
}

export function occurrenceKey(occurrence: SubmissionOccurrence): string {
  return JSON.stringify([
    occurrence.messageId,
    occurrence.contentIndex,
    occurrence.toolCallId,
    occurrence.toolName,
  ]);
}

export function acceptedPoseKeys(messages: readonly unknown[]): string[] {
  const results = new Map<string, { index: number; native: boolean; custom: boolean }>();
  messages.forEach((value, index) => {
    const message = asRecord(value);
    if (
      !message ||
      message.role !== "toolResult" ||
      message.isError ||
      typeof message.toolCallId !== "string" ||
      typeof message.toolName !== "string"
    ) {
      return;
    }
    const details = asRecord(message.details);
    const snapshot = asRecord(details?.pluginProblem);
    const custom =
      snapshot?.protocolVersion === 1 &&
      typeof snapshot.problemId === "string" &&
      typeof snapshot.pluginId === "string" &&
      typeof snapshot.typeId === "string";
    if (message.toolName === "problem" || message.toolName === "pose_drawing_exercise" || custom) {
      results.set(JSON.stringify([message.toolCallId, message.toolName]), {
        index,
        native: message.toolName === "problem" || message.toolName === "pose_drawing_exercise",
        custom,
      });
    }
  });

  const poses: string[] = [];
  messages.forEach((value, index) => {
    const message = asRecord(value);
    if (
      !message ||
      message.role !== "assistant" ||
      typeof message.id !== "string" ||
      !Array.isArray(message.content)
    ) {
      return;
    }
    const messageId = message.id;
    message.content.forEach((partValue: unknown, contentIndex: number) => {
      const part = asRecord(partValue);
      if (
        !part ||
        part.type !== "toolCall" ||
        typeof part.id !== "string" ||
        typeof part.name !== "string"
      ) {
        return;
      }
      const ack = results.get(JSON.stringify([part.id, part.name]));
      if (!ack || ack.index <= index || (!ack.native && !ack.custom)) return;
      poses.push(
        occurrenceKey({ messageId, contentIndex, toolCallId: part.id, toolName: part.name })
      );
    });
  });
  return poses;
}

export function parsePoseResponse(value: unknown, sessionId: string): string[] {
  const input = asRecord(value);
  if (
    !input ||
    input.sessionId !== sessionId ||
    !Array.isArray(input.poses) ||
    !input.poses.every((pose) => typeof pose === "string")
  ) {
    throw new Error("Could not confirm the current practice problem. Your drawing has been kept.");
  }
  return input.poses as string[];
}

/**
 * In-memory server-side store for drawing exercises and submitted sketches.
 */
export class DrawingPadStore {
  private readonly poses = new Map<string, DrawingPoseRecord>();
  private readonly submissions = new Map<string, DrawingSubmissionRecord[]>();
  private readonly latestPoseByConversation = new Map<string, string>();
  private readonly submissionsByConversation = new Map<string, DrawingSubmissionRecord[]>();

  savePose(pose: DrawingPoseRecord): DrawingPoseRecord {
    const stored = structuredClone(pose);
    this.poses.set(stored.id, stored);
    this.latestPoseByConversation.set(stored.conversationId, stored.id);
    return structuredClone(stored);
  }

  getPose(poseId: string): DrawingPoseRecord | null {
    const found = this.poses.get(poseId);
    return found ? structuredClone(found) : null;
  }

  getLatestPoseForConversation(conversationId: string): DrawingPoseRecord | null {
    const id = this.latestPoseByConversation.get(conversationId);
    if (!id) return null;
    return this.getPose(id);
  }

  saveSubmission(submission: DrawingSubmissionRecord): {
    submission: DrawingSubmissionRecord;
    pose: DrawingPoseRecord | null;
    submissionCount: number;
  } {
    const stored = structuredClone(submission);
    const convList = this.submissionsByConversation.get(stored.conversationId) ?? [];
    convList.push(stored);
    this.submissionsByConversation.set(stored.conversationId, convList);

    let updatedPose: DrawingPoseRecord | null = null;
    if (stored.poseId) {
      const pose = this.poses.get(stored.poseId);
      if (pose) {
        pose.status = "submitted";
        pose.updatedAt = stored.submittedAt;
        updatedPose = structuredClone(pose);
      }
      const poseList = this.submissions.get(stored.poseId) ?? [];
      poseList.push(stored);
      this.submissions.set(stored.poseId, poseList);
    }

    return {
      submission: structuredClone(stored),
      pose: updatedPose,
      submissionCount: convList.length,
    };
  }

  getSubmissionsForPose(poseId: string): DrawingSubmissionRecord[] {
    return (this.submissions.get(poseId) ?? []).map((item) => structuredClone(item));
  }

  getSubmissionsForConversation(conversationId: string): DrawingSubmissionRecord[] {
    return (this.submissionsByConversation.get(conversationId) ?? []).map((item) =>
      structuredClone(item)
    );
  }

  getActiveMetadataForConversation(
    conversationId: string,
    fallbackPrompt?: string
  ): DrawingPadMetadataSnapshot {
    const pose = this.getLatestPoseForConversation(conversationId);
    const submissionCount = (this.submissionsByConversation.get(conversationId) ?? []).length;
    const prompt = fallbackPrompt || pose?.prompt || undefined;

    return {
      mode: "draw",
      ...(pose ? { poseId: pose.id, status: pose.status } : {}),
      ...(pose?.title ? { title: pose.title } : {}),
      ...(prompt ? { prompt } : {}),
      ...(submissionCount > 0 ? { submissionCount } : {}),
    };
  }
}

export const drawingPadStore = new DrawingPadStore();

export function getDrawingPadToolDefinitions(): DrawingPadAnthropicToolDefinition[] {
  return [
    {
      name: "pose_drawing_exercise",
      description:
        "Pose an interactive visual sketching or diagramming exercise for the learner to complete on the drawing pad canvas.",
      input_schema: {
        type: "object",
        properties: {
          prompt: {
            type: "string",
            description: "Clear instructions describing what the learner should draw or diagram.",
          },
          title: { type: "string", description: "Optional short title for the drawing exercise." },
          topic: { type: "string", description: "Optional topic tag." },
          referenceSvg: {
            type: "string",
            description:
              "Optional starter or reference SVG markup displayed beneath the ink layer.",
          },
          referenceWidth: {
            type: "number",
            description: "Optional width of the reference SVG in CSS pixels.",
          },
          referenceHeight: {
            type: "number",
            description: "Optional height of the reference SVG in CSS pixels.",
          },
          expectedConcepts: {
            type: "array",
            description:
              "Key visual elements or relationships to check when reviewing the drawing.",
            items: { type: "string" },
          },
        },
        required: ["prompt"],
      },
    },
    {
      name: "submit_drawing",
      description:
        "Submit a learner's drawing (SVG or base64 PNG) with dimensions, stroke count, and content signature so Sara can inspect it and provide feedback.",
      input_schema: {
        type: "object",
        properties: {
          poseId: {
            type: "string",
            description: "Optional ID of the active drawing exercise pose.",
          },
          mimeType: {
            type: "string",
            enum: ["image/png", "image/svg+xml"],
            description: "MIME type of the exported drawing image.",
          },
          data: {
            type: "string",
            description: "SVG markup string or base64-encoded PNG image payload.",
          },
          width: { type: "number", description: "Exported drawing width in pixels." },
          height: { type: "number", description: "Exported drawing height in pixels." },
          strokeCount: {
            type: "number",
            description: "Number of visible strokes included in the submission.",
          },
          signature: {
            type: "string",
            description: "Immutable ink signature preventing accidental duplicate resends.",
          },
          caption: {
            type: "string",
            description: "Optional learner note describing their drawing.",
          },
        },
        required: ["mimeType", "data", "width", "height", "strokeCount", "signature"],
      },
    },
  ];
}

export interface DrawingPadToolExecutionContext {
  conversationId?: string | undefined;
  store?: DrawingPadStore | undefined;
  now?: number | undefined;
}

export interface DrawingPadToolExecutionResult {
  content: string;
  isError?: boolean | undefined;
  pose?: DrawingPoseRecord | undefined;
  submission?: DrawingSubmissionRecord | undefined;
}

export async function executeDrawingPadTool(
  toolName: DrawingPadToolName,
  rawInput: Record<string, unknown>,
  context: DrawingPadToolExecutionContext = {}
): Promise<DrawingPadToolExecutionResult> {
  const store = context.store ?? drawingPadStore;
  const now = context.now ?? Date.now();
  const conversationId = context.conversationId?.trim() || "default";

  if (toolName === "pose_drawing_exercise") {
    const parsed = PoseDrawingInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        isError: true,
        content: `Invalid pose_drawing_exercise input: ${parsed.error.issues
          .map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`)
          .join("; ")}`,
      };
    }

    const input = parsed.data;
    const pose: DrawingPoseRecord = store.savePose({
      id: `draw-pose-${randomUUID().slice(0, 8)}`,
      conversationId,
      prompt: input.prompt,
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.topic !== undefined ? { topic: input.topic } : {}),
      ...(input.referenceSvg !== undefined ? { referenceSvg: input.referenceSvg } : {}),
      ...(input.referenceWidth !== undefined ? { referenceWidth: input.referenceWidth } : {}),
      ...(input.referenceHeight !== undefined ? { referenceHeight: input.referenceHeight } : {}),
      ...(input.expectedConcepts !== undefined ? { expectedConcepts: input.expectedConcepts } : {}),
      status: "open",
      createdAt: now,
      updatedAt: now,
    });

    return {
      pose,
      content: JSON.stringify({ ok: true, pose }),
    };
  }

  // submit_drawing
  const parsed = SubmitDrawingInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      isError: true,
      content: `Invalid submit_drawing input: ${parsed.error.issues
        .map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`)
        .join("; ")}`,
    };
  }

  const input = parsed.data;
  if (input.poseId && !store.getPose(input.poseId)) {
    return {
      isError: true,
      content: `Drawing pose "${input.poseId}" was not found.`,
    };
  }

  const { submission, pose, submissionCount } = store.saveSubmission({
    id: `draw-sub-${randomUUID().slice(0, 8)}`,
    ...(input.poseId !== undefined ? { poseId: input.poseId } : {}),
    conversationId,
    mimeType: input.mimeType,
    data: input.data,
    width: input.width,
    height: input.height,
    strokeCount: input.strokeCount,
    signature: input.signature,
    ...(input.caption !== undefined ? { caption: input.caption } : {}),
    submittedAt: now,
  });

  return {
    submission,
    ...(pose ? { pose } : {}),
    content: JSON.stringify({
      ok: true,
      submission,
      submissionCount,
      ...(pose ? { poseStatus: pose.status } : {}),
    }),
  };
}
