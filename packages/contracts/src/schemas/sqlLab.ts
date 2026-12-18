import { z } from "zod";
import { SQL_LAB_DEFAULT_TIMEOUT_MS, SQL_LAB_MAX_ROWS } from "../types/sqlLab.js";

const NonWhitespaceStringSchema = z
  .string()
  .regex(/\S/, "Value must contain at least one non-whitespace character.");

export const SqlCellValueSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);

export const SqlColumnSummarySchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    type: z.string().trim().min(1).max(80),
    nullable: z.boolean().optional(),
    primaryKey: z.boolean().optional(),
  })
  .strict();

export const SqlTableSchemaSummarySchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    columns: z.array(SqlColumnSummarySchema).min(1).max(64),
    sampleRowCount: z.number().int().nonnegative().optional(),
  })
  .strict();

export const SqlResultSetSchema = z
  .object({
    columns: z.array(z.string().max(200)).max(64),
    rows: z.array(z.array(SqlCellValueSchema).max(64)).max(SQL_LAB_MAX_ROWS),
    rowCount: z.number().int().nonnegative(),
    truncated: z.boolean(),
    durationMs: z.number().nonnegative().finite(),
  })
  .strict();

/** Server-only SQL challenge record (includes seed SQL, referenceSql, and expectedResult). */
export const SqlChallengeSchema = z
  .object({
    id: z.string().trim().min(1).max(120),
    title: z.string().trim().min(1).max(300),
    prompt: NonWhitespaceStringSchema.max(20_000),
    topic: z.string().trim().min(1).max(300).optional(),
    roadmapNodeId: z.string().trim().min(1).max(200).optional(),
    schemaSql: NonWhitespaceStringSchema.max(200_000),
    tables: z.array(SqlTableSchemaSummarySchema).min(1).max(20),
    starterSql: z.string().max(40_000).optional(),
    referenceSql: NonWhitespaceStringSchema.max(40_000),
    expectedResult: SqlResultSetSchema.optional(),
    orderSensitive: z.boolean().default(false),
    hints: z.array(z.string().trim().min(1).max(2_000)).max(20),
    createdAt: z.number().int().nonnegative(),
  })
  .strict();

/** Learner-safe SQL challenge schema: strictly rejects referenceSql before reveal and expectedResult. */
export const SanitizedSqlChallengeSchema = z
  .object({
    id: z.string().trim().min(1).max(120),
    title: z.string().trim().min(1).max(300),
    prompt: NonWhitespaceStringSchema.max(20_000),
    topic: z.string().trim().min(1).max(300).optional(),
    roadmapNodeId: z.string().trim().min(1).max(200).optional(),
    tables: z.array(SqlTableSchemaSummarySchema).min(1).max(20),
    starterSql: z.string().max(40_000).optional(),
    orderSensitive: z.boolean(),
    hints: z.array(z.string().trim().min(1).max(2_000)).max(20),
    solutionRevealed: z.boolean(),
    referenceSql: NonWhitespaceStringSchema.max(40_000).optional(),
    createdAt: z.number().int().nonnegative(),
  })
  .strict()
  .superRefine((challenge, ctx) => {
    if (!challenge.solutionRevealed && challenge.referenceSql !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["referenceSql"],
        message: "referenceSql must not be exposed before solutionRevealed is true.",
      });
    }
  });

export const SqlGradeResultSchema = z
  .object({
    challengeId: z.string().trim().min(1).max(120),
    passed: z.boolean(),
    error: z.string().max(4_000).optional(),
    diffSummary: z.string().max(4_000).optional(),
    actualResult: SqlResultSetSchema.optional(),
    expectedRowCount: z.number().int().nonnegative().optional(),
    expectedColumns: z.array(z.string().max(200)).max(64).optional(),
    solutionRevealed: z.boolean(),
    referenceSql: NonWhitespaceStringSchema.max(40_000).optional(),
    attemptNumber: z.number().int().min(1),
  })
  .strict()
  .superRefine((grade, ctx) => {
    if (!grade.solutionRevealed && grade.referenceSql !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["referenceSql"],
        message: "referenceSql must not be exposed before solutionRevealed is true.",
      });
    }
  });

export const SqlSlashCommandPayloadSchema = z
  .object({
    command: z.literal("sql"),
    topic: z.string().trim().min(1).max(500).optional(),
  })
  .strict();

export const SqlLabMetadataSchema = z
  .object({
    mode: z.literal("sql"),
    activeChallengeId: z.string().trim().min(1).max(120).optional(),
    topic: z.string().trim().min(1).max(300).optional(),
    passed: z.boolean().optional(),
    solutionRevealed: z.boolean().optional(),
    challenge: SanitizedSqlChallengeSchema.optional(),
    lastGrade: SqlGradeResultSchema.optional(),
  })
  .strict();

export const PoseSqlChallengeInputSchema = z
  .object({
    id: z.string().trim().min(1).max(120).optional(),
    title: z.string().trim().min(1).max(300),
    prompt: NonWhitespaceStringSchema.max(20_000),
    topic: z.string().trim().min(1).max(300).optional(),
    roadmapNodeId: z.string().trim().min(1).max(200).optional(),
    schemaSql: NonWhitespaceStringSchema.max(200_000),
    starterSql: z.string().max(40_000).optional(),
    referenceSql: NonWhitespaceStringSchema.max(40_000),
    orderSensitive: z.boolean().default(false),
    hints: z.array(z.string().trim().min(1).max(2_000)).max(20).default([]),
  })
  .strict();

export const GradeSqlQueryInputSchema = z
  .object({
    challengeId: z.string().trim().min(1).max(120),
    sql: NonWhitespaceStringSchema.max(40_000),
    revealSolution: z.boolean().optional(),
    timeoutMs: z
      .number()
      .int()
      .min(50)
      .max(SQL_LAB_DEFAULT_TIMEOUT_MS * 5)
      .optional(),
    maxRows: z.number().int().min(1).max(SQL_LAB_MAX_ROWS).optional(),
  })
  .strict();

export const RevealSqlSolutionInputSchema = z
  .object({
    challengeId: z.string().trim().min(1).max(120),
  })
  .strict();

export const SqlLabSubmitRequestSchema = z
  .object({
    conversationId: z.string().trim().min(1).max(200),
    sql: NonWhitespaceStringSchema.max(40_000),
    revealSolution: z.boolean().optional(),
  })
  .strict();

export const SqlLabSubmitResponseSchema = z
  .object({
    grade: SqlGradeResultSchema,
    challenge: SanitizedSqlChallengeSchema,
  })
  .strict();

export const SqlLabRevealRequestSchema = z
  .object({
    conversationId: z.string().trim().min(1).max(200),
  })
  .strict();

export const SqlLabRevealResponseSchema = z
  .object({
    challenge: SanitizedSqlChallengeSchema,
  })
  .strict();

export type PoseSqlChallengeInput = z.infer<typeof PoseSqlChallengeInputSchema>;
export type GradeSqlQueryInput = z.infer<typeof GradeSqlQueryInputSchema>;
export type RevealSqlSolutionInput = z.infer<typeof RevealSqlSolutionInputSchema>;
