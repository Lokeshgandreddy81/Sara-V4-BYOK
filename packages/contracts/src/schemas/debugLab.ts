import { z } from "zod";
import {
  CodingDiagnosticSchema,
  CodingTestCaseResultSchema,
  CodingTestCaseSchema,
  CodingTestResultSchema,
  CodingTestsSchema,
} from "./codingChallenges.js";

const NonWhitespaceStringSchema = z
  .string()
  .regex(/\S/, "Value must contain at least one non-whitespace character.");

export const DebugLabChallengeSchema = z
  .object({
    id: z.string().trim().min(1).max(120),
    title: z.string().trim().min(1).max(300),
    symptom: NonWhitespaceStringSchema.max(20_000),
    language: NonWhitespaceStringSchema.max(80),
    buggyCode: NonWhitespaceStringSchema.max(100_000),
    testCases: z.array(CodingTestCaseSchema).max(100),
    tests: CodingTestsSchema.optional(),
    hints: z.array(z.string().trim().min(1).max(2_000)).max(20),
    referenceFix: NonWhitespaceStringSchema.max(100_000),
    rootCause: z.string().trim().min(1).max(10_000).optional(),
    topic: z.string().trim().min(1).max(300).optional(),
    roadmapNodeId: z.string().trim().min(1).max(200).optional(),
    createdAt: z.number().int().nonnegative(),
  })
  .strict()
  .refine((challenge) => challenge.testCases.length > 0 || challenge.tests !== undefined, {
    message: "Provide at least one testCase or a tests process recipe.",
    path: ["testCases"],
  });

/** Learner-safe debug-lab challenge schema: strictly rejects unrevealed answers or hidden tests. */
export const SanitizedDebugLabChallengeSchema = z
  .object({
    id: z.string().trim().min(1).max(120),
    title: z.string().trim().min(1).max(300),
    symptom: NonWhitespaceStringSchema.max(20_000),
    language: NonWhitespaceStringSchema.max(80),
    buggyCode: NonWhitespaceStringSchema.max(100_000),
    testCases: z.array(CodingTestCaseSchema).max(100),
    hiddenTestCount: z.number().int().nonnegative(),
    hints: z.array(z.string().trim().min(1).max(2_000)).max(20),
    topic: z.string().trim().min(1).max(300).optional(),
    roadmapNodeId: z.string().trim().min(1).max(200).optional(),
    solutionRevealed: z.boolean(),
    referenceFix: NonWhitespaceStringSchema.max(100_000).optional(),
    rootCause: z.string().trim().min(1).max(10_000).optional(),
    createdAt: z.number().int().nonnegative(),
  })
  .strict()
  .superRefine((challenge, ctx) => {
    if (!challenge.solutionRevealed) {
      if (challenge.referenceFix !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["referenceFix"],
          message: "referenceFix must not be exposed before solutionRevealed is true.",
        });
      }
      if (challenge.rootCause !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["rootCause"],
          message: "rootCause must not be exposed before solutionRevealed is true.",
        });
      }
    }
    if (challenge.testCases.some((tc) => tc.hidden === true)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["testCases"],
        message: "Hidden regression tests must not be present in learner-facing testCases.",
      });
    }
  });

export const DebugLabGradeResultSchema = z
  .object({
    challengeId: z.string().trim().min(1).max(120),
    passed: z.boolean(),
    passedCount: z.number().int().nonnegative(),
    totalCount: z.number().int().nonnegative(),
    visiblePassedCount: z.number().int().nonnegative(),
    visibleTotalCount: z.number().int().nonnegative(),
    hiddenPassedCount: z.number().int().nonnegative(),
    hiddenTotalCount: z.number().int().nonnegative(),
    testResult: CodingTestResultSchema,
    caseResults: z.array(CodingTestCaseResultSchema).max(200),
    diagnostics: z.array(CodingDiagnosticSchema).max(200),
    solutionRevealed: z.boolean(),
    referenceFix: NonWhitespaceStringSchema.max(100_000).optional(),
    rootCause: z.string().trim().min(1).max(10_000).optional(),
    attemptNumber: z.number().int().min(1),
  })
  .strict()
  .superRefine((grade, ctx) => {
    if (!grade.solutionRevealed) {
      if (grade.referenceFix !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["referenceFix"],
          message: "referenceFix must not be exposed before solutionRevealed is true.",
        });
      }
      if (grade.rootCause !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["rootCause"],
          message: "rootCause must not be exposed before solutionRevealed is true.",
        });
      }
    }
  });

export const DebugLabSlashCommandPayloadSchema = z
  .object({
    command: z.literal("debug"),
    topic: z.string().trim().min(1).max(500).optional(),
  })
  .strict();

export const DebugLabMetadataSchema = z
  .object({
    mode: z.literal("debug"),
    activeChallengeId: z.string().trim().min(1).max(120).optional(),
    topic: z.string().trim().min(1).max(300).optional(),
    language: z.string().trim().min(1).max(80).optional(),
    passedCount: z.number().int().nonnegative().optional(),
    totalCount: z.number().int().nonnegative().optional(),
    solutionRevealed: z.boolean().optional(),
    challenge: SanitizedDebugLabChallengeSchema.optional(),
    lastGrade: DebugLabGradeResultSchema.optional(),
  })
  .strict();

export const PoseDebugLabChallengeInputSchema = z
  .object({
    id: z.string().trim().min(1).max(120).optional(),
    title: z.string().trim().min(1).max(300),
    symptom: NonWhitespaceStringSchema.max(20_000),
    language: NonWhitespaceStringSchema.max(80),
    buggyCode: NonWhitespaceStringSchema.max(100_000),
    testCases: z.array(CodingTestCaseSchema).max(100).default([]),
    tests: CodingTestsSchema.optional(),
    hints: z.array(z.string().trim().min(1).max(2_000)).max(20).default([]),
    referenceFix: NonWhitespaceStringSchema.max(100_000),
    rootCause: z.string().trim().min(1).max(10_000).optional(),
    topic: z.string().trim().min(1).max(300).optional(),
    roadmapNodeId: z.string().trim().min(1).max(200).optional(),
  })
  .strict()
  .refine((input) => input.testCases.length > 0 || input.tests !== undefined, {
    message: "Provide at least one testCase or a tests process recipe.",
    path: ["testCases"],
  });

export const GradeDebugLabPatchInputSchema = z
  .object({
    challengeId: z.string().trim().min(1).max(120),
    code: NonWhitespaceStringSchema.max(200_000),
    hypothesis: z.string().max(10_000).optional(),
    revealSolution: z.boolean().optional(),
    timeoutMs: z.number().int().min(50).max(30_000).optional(),
  })
  .strict();

export const RevealDebugLabFixInputSchema = z
  .object({
    challengeId: z.string().trim().min(1).max(120),
  })
  .strict();

export const DebugLabSubmitRequestSchema = z
  .object({
    conversationId: z.string().trim().min(1).max(200),
    code: NonWhitespaceStringSchema.max(200_000),
    hypothesis: z.string().max(10_000).optional(),
    revealSolution: z.boolean().optional(),
  })
  .strict();

export const DebugLabSubmitResponseSchema = z
  .object({
    grade: DebugLabGradeResultSchema,
    challenge: SanitizedDebugLabChallengeSchema,
  })
  .strict();

export const DebugLabRevealRequestSchema = z
  .object({
    conversationId: z.string().trim().min(1).max(200),
  })
  .strict();

export const DebugLabRevealResponseSchema = z
  .object({
    challenge: SanitizedDebugLabChallengeSchema,
  })
  .strict();

export type PoseDebugLabChallengeInput = z.infer<typeof PoseDebugLabChallengeInputSchema>;
export type GradeDebugLabPatchInput = z.infer<typeof GradeDebugLabPatchInputSchema>;
export type RevealDebugLabFixInput = z.infer<typeof RevealDebugLabFixInputSchema>;
