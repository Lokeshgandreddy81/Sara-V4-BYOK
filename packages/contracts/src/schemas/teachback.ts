import { z } from "zod";
import {
  TEACHBACK_INVARIANT_STATUSES,
  TEACHBACK_MAX_TURNS,
  TEACHBACK_VERDICT_LEVELS,
} from "../types/teachback.js";

const NonWhitespaceStringSchema = z
  .string()
  .regex(/\S/, "Value must contain at least one non-whitespace character.");

export const TeachbackVerdictLevelSchema = z.enum(TEACHBACK_VERDICT_LEVELS);
export const TeachbackInvariantStatusSchema = z.enum(TEACHBACK_INVARIANT_STATUSES);

export const TeachbackInvariantSchema = z
  .object({
    id: z.string().trim().min(1).max(80),
    statement: NonWhitespaceStringSchema.max(1_000),
  })
  .strict();

/** Server-only mastery rubric (3-4 invariants + 1 planted misconception). */
export const TeachbackRubricSchema = z
  .object({
    topic: z.string().trim().min(1).max(300),
    roadmapNodeId: z.string().trim().min(1).max(200).optional(),
    invariants: z.array(TeachbackInvariantSchema).min(3).max(4),
    plantedMisconception: NonWhitespaceStringSchema.max(2_000),
    juniorPersonaContext: z.string().trim().min(1).max(2_000).optional(),
  })
  .strict();

export const TeachbackInvariantResultSchema = z
  .object({
    id: z.string().trim().min(1).max(80),
    statement: NonWhitespaceStringSchema.max(1_000),
    status: TeachbackInvariantStatusSchema,
    evidence: NonWhitespaceStringSchema.max(2_000),
  })
  .strict();

export const TeachbackVerdictSchema = z
  .object({
    sessionId: z.string().trim().min(1).max(120),
    topic: z.string().trim().min(1).max(300),
    level: TeachbackVerdictLevelSchema,
    score: z.number().int().min(0).max(100),
    misconceptionCaught: z.boolean(),
    misconceptionSummary: NonWhitespaceStringSchema.max(2_000),
    invariants: z.array(TeachbackInvariantResultSchema).min(3).max(4),
    strengths: z.array(z.string().trim().min(1).max(1_000)).max(10),
    gaps: z.array(z.string().trim().min(1).max(1_000)).max(10),
    nextStep: NonWhitespaceStringSchema.max(1_000),
    turnsUsed: z.number().int().min(1).max(TEACHBACK_MAX_TURNS),
    concludedAt: z.number().int().nonnegative(),
  })
  .strict();

/** Server-only full session state. */
export const TeachbackSessionStateSchema = z
  .object({
    sessionId: z.string().trim().min(1).max(120),
    conversationId: z.string().trim().min(1).max(200),
    topic: z.string().trim().min(1).max(300),
    roadmapNodeId: z.string().trim().min(1).max(200).optional(),
    rubric: TeachbackRubricSchema,
    turnCount: z.number().int().min(0).max(TEACHBACK_MAX_TURNS),
    maxTurns: z.number().int().min(1).max(TEACHBACK_MAX_TURNS).default(TEACHBACK_MAX_TURNS),
    concluded: z.boolean(),
    verdict: TeachbackVerdictSchema.optional(),
    updatedAt: z.number().int().nonnegative(),
  })
  .strict();

/**
 * Learner-safe teach-back state: strictly rejects rubric, invariants, and plantedMisconception.
 */
export const LearnerTeachbackStateSchema = z
  .object({
    sessionId: z.string().trim().min(1).max(120),
    topic: z.string().trim().min(1).max(300),
    roadmapNodeId: z.string().trim().min(1).max(200).optional(),
    turnCount: z.number().int().min(0).max(TEACHBACK_MAX_TURNS),
    maxTurns: z.number().int().min(1).max(TEACHBACK_MAX_TURNS),
    invariantCount: z.number().int().min(3).max(4),
    concluded: z.boolean(),
  })
  .strict();

export const TeachbackSlashCommandPayloadSchema = z
  .object({
    command: z.literal("teachback"),
    topic: z.string().trim().min(1).max(500).optional(),
  })
  .strict();

export const TeachbackMetadataSchema = z
  .object({
    mode: z.literal("teachback"),
    topic: z.string().trim().min(1).max(300).optional(),
    activeSessionId: z.string().trim().min(1).max(120).optional(),
    turnCount: z.number().int().min(0).max(TEACHBACK_MAX_TURNS).optional(),
    maxTurns: z.number().int().min(1).max(TEACHBACK_MAX_TURNS).optional(),
    concluded: z.boolean().optional(),
    session: LearnerTeachbackStateSchema.optional(),
    verdict: TeachbackVerdictSchema.optional(),
  })
  .strict();

export const StartTeachbackSessionInputSchema = z
  .object({
    topic: z.string().trim().min(1).max(300),
    roadmapNodeId: z.string().trim().min(1).max(200).optional(),
    invariants: z.array(TeachbackInvariantSchema).min(3).max(4),
    plantedMisconception: NonWhitespaceStringSchema.max(2_000),
    juniorPersonaContext: z.string().trim().min(1).max(2_000).optional(),
  })
  .strict();

export const RecordTeachbackProbeInputSchema = z
  .object({
    sessionId: z.string().trim().min(1).max(120),
    probeQuestion: NonWhitespaceStringSchema.max(4_000),
    misconceptionAddressedSoFar: z.boolean().optional(),
  })
  .strict();

export const EmitTeachbackVerdictInputSchema = z
  .object({
    sessionId: z.string().trim().min(1).max(120),
    level: TeachbackVerdictLevelSchema,
    score: z.number().int().min(0).max(100),
    misconceptionCaught: z.boolean(),
    misconceptionSummary: NonWhitespaceStringSchema.max(2_000),
    invariants: z.array(TeachbackInvariantResultSchema).min(3).max(4),
    strengths: z.array(z.string().trim().min(1).max(1_000)).max(10),
    gaps: z.array(z.string().trim().min(1).max(1_000)).max(10),
    nextStep: NonWhitespaceStringSchema.max(1_000),
  })
  .strict();

export type StartTeachbackSessionInput = z.infer<typeof StartTeachbackSessionInputSchema>;
export type RecordTeachbackProbeInput = z.infer<typeof RecordTeachbackProbeInputSchema>;
export type EmitTeachbackVerdictInput = z.infer<typeof EmitTeachbackVerdictInputSchema>;
