import { z } from "zod";
import {
  CODING_DIAGNOSTIC_SEVERITIES,
  CODING_TEST_STATUSES,
  type CodingTestResult,
  type CodingTests,
} from "../types/codingChallenges.js";

const NonWhitespaceStringSchema = z
  .string()
  .regex(/\S/, "Value must contain at least one non-whitespace character.");

export const CodingTestStatusSchema = z.enum(CODING_TEST_STATUSES);

export const CodingDiagnosticSeveritySchema = z.enum(CODING_DIAGNOSTIC_SEVERITIES);

export const CodingTestsSchema = z
  .object({
    program: NonWhitespaceStringSchema.max(500),
    args: z.array(z.string().max(1_000)).max(64),
    code: NonWhitespaceStringSchema.max(200_000),
  })
  .strict();

export const CodingTestCaseSchema = z
  .object({
    id: z.string().trim().min(1).max(120),
    name: z.string().trim().min(1).max(200),
    input: z.string().max(20_000).optional(),
    expectedOutput: z.string().max(20_000).optional(),
    assertionCode: z.string().max(40_000).optional(),
    hidden: z.boolean().optional(),
  })
  .strict();

export const CodingDiagnosticSchema = z
  .object({
    line: z.number().int().min(1),
    column: z.number().int().min(1),
    endLine: z.number().int().min(1).optional(),
    endColumn: z.number().int().min(1).optional(),
    severity: CodingDiagnosticSeveritySchema,
    message: z.string().min(1).max(2_000),
  })
  .strict();

export const CodingTestCaseResultSchema = z
  .object({
    id: z.string().trim().min(1).max(120),
    name: z.string().trim().min(1).max(200),
    passed: z.boolean(),
    hidden: z.boolean().optional(),
    actual: z.string().max(20_000).optional(),
    expected: z.string().max(20_000).optional(),
    error: z.string().max(4_000).optional(),
    durationMs: z.number().nonnegative().finite().optional(),
  })
  .strict();

export const CodingTestResultSchema = z
  .object({
    status: CodingTestStatusSchema,
    exitCode: z.number().int().nullable(),
    stdout: z.string(),
    stderr: z.string(),
    stdoutTruncated: z.boolean(),
    stderrTruncated: z.boolean(),
    message: z.string().max(2_000).optional(),
    timedOut: z.boolean().optional(),
    durationMs: z.number().nonnegative().finite().optional(),
    caseResults: z.array(CodingTestCaseResultSchema).max(200).optional(),
    diagnostics: z.array(CodingDiagnosticSchema).max(200).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.status === "passed" && value.exitCode !== 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["exitCode"],
        message: 'A "passed" test result must have exitCode 0.',
      });
    }
    if (value.status === "failed" && (value.exitCode === null || value.exitCode === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["exitCode"],
        message: 'A "failed" test result must have a non-zero exitCode.',
      });
    }
  });

const ReferenceSolutionsMapSchema = z
  .record(z.string().trim().min(1).max(40), NonWhitespaceStringSchema.max(50_000))
  .optional();

export const CodingChallengeSchema = z
  .object({
    id: z.string().trim().min(1).max(120),
    title: z.string().trim().min(1).max(300),
    prompt: NonWhitespaceStringSchema.max(20_000),
    language: NonWhitespaceStringSchema.max(80),
    starterCode: z.string().max(100_000).optional(),
    testCases: z.array(CodingTestCaseSchema).max(100),
    tests: CodingTestsSchema.optional(),
    hints: z.array(z.string().trim().min(1).max(2_000)).max(20),
    referenceSolution: NonWhitespaceStringSchema.max(100_000),
    referenceSolutions: ReferenceSolutionsMapSchema,
    topic: z.string().trim().min(1).max(300).optional(),
    createdAt: z.number().int().nonnegative(),
  })
  .strict()
  .refine((challenge) => challenge.testCases.length > 0 || challenge.tests !== undefined, {
    message: "Provide at least one testCase or a tests process recipe.",
    path: ["testCases"],
  });

export const SanitizedCodingChallengeSchema = z
  .object({
    id: z.string().trim().min(1).max(120),
    title: z.string().trim().min(1).max(300),
    prompt: NonWhitespaceStringSchema.max(20_000),
    language: NonWhitespaceStringSchema.max(80),
    starterCode: z.string().max(100_000).optional(),
    testCases: z.array(CodingTestCaseSchema).max(100),
    hiddenTestCount: z.number().int().nonnegative(),
    hints: z.array(z.string().trim().min(1).max(2_000)).max(20),
    topic: z.string().trim().min(1).max(300).optional(),
    solutionRevealed: z.boolean(),
    pythonAutoGradeable: z.boolean().optional(),
    referenceSolution: NonWhitespaceStringSchema.max(100_000).optional(),
    referenceSolutions: ReferenceSolutionsMapSchema,
    createdAt: z.number().int().nonnegative(),
  })
  .strict();

export const CodingSubmissionSchema = z
  .object({
    challengeId: z.string().trim().min(1).max(120),
    code: NonWhitespaceStringSchema.max(200_000),
    language: z.string().trim().min(1).max(40).optional(),
    thinking: z.string().max(10_000).optional(),
    revealSolution: z.boolean().optional(),
  })
  .strict();

export const CodingGradeResultSchema = z
  .object({
    challengeId: z.string().trim().min(1).max(120),
    passed: z.boolean(),
    passedCount: z.number().int().nonnegative(),
    totalCount: z.number().int().nonnegative(),
    testResult: CodingTestResultSchema,
    caseResults: z.array(CodingTestCaseResultSchema).max(200),
    diagnostics: z.array(CodingDiagnosticSchema).max(200),
    solutionRevealed: z.boolean(),
    referenceSolution: NonWhitespaceStringSchema.max(100_000).optional(),
    referenceSolutions: ReferenceSolutionsMapSchema,
    attemptNumber: z.number().int().min(1),
  })
  .strict();

export const CodingSlashCommandPayloadSchema = z
  .object({
    command: z.literal("coding"),
    topic: z.string().trim().min(1).max(500).optional(),
  })
  .strict();

export const CodingChallengeMetadataSchema = z
  .object({
    mode: z.literal("coding"),
    activeChallengeId: z.string().trim().min(1).max(120).optional(),
    topic: z.string().trim().min(1).max(300).optional(),
    language: z.string().trim().min(1).max(80).optional(),
    passedCount: z.number().int().nonnegative().optional(),
    totalCount: z.number().int().nonnegative().optional(),
    solutionRevealed: z.boolean().optional(),
    challenge: SanitizedCodingChallengeSchema.optional(),
    lastGrade: CodingGradeResultSchema.optional(),
  })
  .strict();

export const CodingChallengeRevealRequestSchema = z
  .object({
    conversationId: z.string().trim().min(1).max(200),
  })
  .strict();

export const CodingChallengeRevealResponseSchema = z
  .object({
    challenge: SanitizedCodingChallengeSchema,
  })
  .strict();

export const CodingChallengeSubmitRequestSchema = z
  .object({
    conversationId: z.string().trim().min(1).max(200),
    code: NonWhitespaceStringSchema.max(200_000),
    language: z.string().trim().min(1).max(40).optional(),
    thinking: z.string().max(10_000).optional(),
    revealSolution: z.boolean().optional(),
  })
  .strict();

export const CodingChallengeSubmitResponseSchema = z
  .object({
    grade: CodingGradeResultSchema,
    challenge: SanitizedCodingChallengeSchema,
  })
  .strict();

export const CodingCustomTestCaseSchema = z
  .object({
    id: z.string().trim().min(1).max(80),
    name: z.string().trim().min(1).max(120),
    assertionCode: z.string().max(4_000).optional(),
    expectedOutput: z.string().max(4_000).optional(),
  })
  .strict();

export const CodingChallengeRunRequestSchema = z
  .object({
    conversationId: z.string().trim().min(1).max(200),
    code: NonWhitespaceStringSchema.max(200_000),
    language: z.string().trim().min(1).max(40).optional(),
    customCases: z.array(CodingCustomTestCaseSchema).max(10).optional(),
  })
  .strict();

export const CodingCapabilitiesResponseSchema = z
  .object({
    liveLanguages: z.array(z.string().trim().min(1).max(40)).max(20),
    osSandboxAvailable: z.boolean(),
  })
  .strict();

export const CodingChallengeRunResponseSchema = z
  .object({
    challengeId: z.string().trim().min(1).max(120),
    passed: z.boolean(),
    passedCount: z.number().int().nonnegative(),
    totalCount: z.number().int().nonnegative(),
    testResult: CodingTestResultSchema,
    caseResults: z.array(CodingTestCaseResultSchema).max(200),
    diagnostics: z.array(CodingDiagnosticSchema).max(200),
  })
  .strict();

export const PoseCodingChallengeInputSchema = z
  .object({
    title: z.string().trim().min(1).max(300),
    prompt: NonWhitespaceStringSchema.max(20_000),
    language: NonWhitespaceStringSchema.max(80),
    starterCode: z.string().max(100_000).optional(),
    testCases: z.array(CodingTestCaseSchema).max(100).default([]),
    tests: CodingTestsSchema.optional(),
    hints: z.array(z.string().trim().min(1).max(2_000)).max(20).default([]),
    referenceSolution: NonWhitespaceStringSchema.max(100_000),
    referenceSolutions: ReferenceSolutionsMapSchema,
    topic: z.string().trim().min(1).max(300).optional(),
  })
  .strict()
  .refine((input) => input.testCases.length > 0 || input.tests !== undefined, {
    message: "Provide at least one testCase or a tests process recipe.",
    path: ["testCases"],
  })
  .refine(
    (input) => {
      const seen = new Set<string>();
      for (const tc of input.testCases) {
        if (seen.has(tc.id)) return false;
        seen.add(tc.id);
      }
      return true;
    },
    {
      message: "Each testCase must have a unique id.",
      path: ["testCases"],
    }
  );

export const GradeCodingSubmissionInputSchema = z
  .object({
    challengeId: z.string().trim().min(1).max(120),
    code: NonWhitespaceStringSchema.max(200_000),
    language: z.string().trim().min(1).max(40).optional(),
    thinking: z.string().max(10_000).optional(),
    revealSolution: z.boolean().optional(),
    timeoutMs: z.number().int().min(50).max(30_000).optional(),
  })
  .strict();

/**
 * Defensive reading of saved coding test result; never coerce or infer a missing result.
 * Ported from `learnharness/plugins/coding-questions/src/test-result.ts`.
 */
export function readCodingTestResult(value: unknown): CodingTestResult | null {
  const parsed = CodingTestResultSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/**
 * Narrow an untrusted coding payload's `tests` recipe, matching
 * `learnharness/plugins/coding-questions/src/contract.ts`.
 */
export function readCodingTests(payload: unknown): CodingTests {
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("Coding question payload is unavailable.");
  }
  const tests = (payload as Record<string, unknown>).tests;
  const parsed = CodingTestsSchema.safeParse(tests);
  if (!parsed.success) {
    throw new Error("Coding question test recipe is invalid.");
  }
  return parsed.data;
}

export type PoseCodingChallengeInput = z.infer<typeof PoseCodingChallengeInputSchema>;
export type GradeCodingSubmissionInput = z.infer<typeof GradeCodingSubmissionInputSchema>;
