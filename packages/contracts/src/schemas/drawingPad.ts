import { z } from "zod";
import {
  DEFAULT_DARK_INK_COLOR,
  DEFAULT_IMAGE_SCALE,
  DEFAULT_LIGHT_INK_COLOR,
  DRAWING_HISTORY_TOOLS,
  DRAWING_PAD_TOOL_NAMES,
  DRAWING_POSE_STATUSES,
  DRAWING_SUBMISSION_MIME_TYPES,
  DRAWING_TOOLS,
} from "../types/drawingPad.js";

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

export const DrawingToolSchema = z.enum(DRAWING_TOOLS);
export const DrawingStrokeToolSchema = z.enum(DRAWING_HISTORY_TOOLS);
export const DrawingPadToolNameSchema = z.enum(DRAWING_PAD_TOOL_NAMES);
export const DrawingSubmissionMimeTypeSchema = z.enum(DRAWING_SUBMISSION_MIME_TYPES);
export const DrawingPoseStatusSchema = z.enum(DRAWING_POSE_STATUSES);

export const DrawingHexColorSchema = z
  .string()
  .regex(HEX_COLOR_RE, "Use a six-digit hex color, for example #facc15.")
  .transform((value) => value.toLowerCase());

export const DrawingImageScaleSchema = z
  .number()
  .finite()
  .gt(0, "Enter a percentage greater than 0 and at most 100.")
  .lte(100, "Enter a percentage greater than 0 and at most 100.");

export const DrawingPointSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  pressure: z.number().finite().nonnegative(),
});

export const DrawingStrokeSchema = z
  .object({
    tool: DrawingStrokeToolSchema,
    points: z.array(DrawingPointSchema).max(20_000),
    color: DrawingHexColorSchema.optional(),
  })
  .superRefine((stroke, ctx) => {
    if (stroke.tool === "clear" && stroke.points.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'A "clear" stroke entry must have no points.',
        path: ["points"],
      });
    }
  });

export const DrawingOffsetSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
});

export const DrawingBoundsSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().finite().positive(),
  height: z.number().finite().positive(),
});

export const DrawingPadSettingsSchema = z
  .object({
    revision: z.number().int().nonnegative().refine(Number.isSafeInteger, {
      message: "Invalid Drawing Pad settings revision.",
    }),
    darkInkColor: DrawingHexColorSchema.default(DEFAULT_DARK_INK_COLOR),
    lightInkColor: DrawingHexColorSchema.default(DEFAULT_LIGHT_INK_COLOR),
    imageScale: DrawingImageScaleSchema.default(DEFAULT_IMAGE_SCALE),
  })
  .strict();

export const DrawingCanvasStateSchema = z.object({
  id: z.number().int().positive(),
  revision: z.number().int().nonnegative(),
  tool: DrawingToolSchema,
  color: DrawingHexColorSchema,
  background: z.string(),
  backgroundColor: DrawingHexColorSchema,
  width: z.number().finite().nonnegative(),
  height: z.number().finite().nonnegative(),
  pixelRatio: z.number().finite().positive(),
  pan: DrawingOffsetSchema,
  strokes: z.array(DrawingStrokeSchema),
  redoStack: z.array(DrawingStrokeSchema),
  hasInk: z.boolean(),
  sentSignature: z.string(),
});

export const DrawingPoseSchema = z.object({
  id: z.string().trim().min(1).max(200),
  conversationId: z.string().trim().min(1).max(200),
  prompt: z.string().trim().min(1, "Drawing prompt is required.").max(8_000),
  topic: z.string().trim().min(1).max(500).optional(),
  title: z.string().trim().min(1).max(200).optional(),
  referenceSvg: z.string().max(500_000).optional(),
  referenceWidth: z.number().finite().positive().optional(),
  referenceHeight: z.number().finite().positive().optional(),
  expectedConcepts: z.array(z.string().trim().min(1).max(300)).max(20).optional(),
  status: DrawingPoseStatusSchema,
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
});

export const DrawingSubmissionSchema = z.object({
  id: z.string().trim().min(1).max(200),
  poseId: z.string().trim().min(1).max(200).optional(),
  conversationId: z.string().trim().min(1).max(200),
  mimeType: DrawingSubmissionMimeTypeSchema,
  data: z.string().min(1, "Drawing image data is required.").max(10_000_000),
  width: z.number().finite().positive(),
  height: z.number().finite().positive(),
  strokeCount: z.number().int().nonnegative(),
  signature: z.string().min(1, "Drawing signature is required.").max(20_000),
  caption: z.string().trim().max(4_000).optional(),
  feedback: z.string().trim().max(20_000).optional(),
  submittedAt: z.number().int().nonnegative(),
});

export const PoseDrawingExerciseInputSchema = z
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

export const SubmitDrawingInputSchema = z
  .object({
    poseId: z.string().trim().min(1).max(200).optional(),
    mimeType: DrawingSubmissionMimeTypeSchema,
    data: z.string().min(1, "Drawing image data is required.").max(10_000_000),
    width: z.number().finite().positive(),
    height: z.number().finite().positive(),
    strokeCount: z.number().int().nonnegative(),
    signature: z.string().min(1, "Drawing signature is required.").max(20_000),
    caption: z.string().trim().max(4_000).optional(),
  })
  .strict();

export const DrawingSlashCommandPayloadSchema = z.object({
  command: z.literal("draw"),
  mode: z.literal("draw"),
  prompt: z.string().trim().max(4_000).default(""),
  rawInput: z.string().max(40_000),
});

export const DrawingPadMetadataSchema = z.object({
  mode: z.literal("draw"),
  poseId: z.string().max(200).optional(),
  prompt: z.string().max(8_000).optional(),
  title: z.string().max(200).optional(),
  status: DrawingPoseStatusSchema.optional(),
  submissionCount: z.number().int().nonnegative().optional(),
});

export type PoseDrawingExerciseInput = z.infer<typeof PoseDrawingExerciseInputSchema>;
export type SubmitDrawingInput = z.infer<typeof SubmitDrawingInputSchema>;
