import crypto from "node:crypto";
import {
  GradeSqlQueryInputSchema,
  PoseSqlChallengeInputSchema,
  RevealSqlSolutionInputSchema,
  SanitizedSqlChallengeSchema,
  SqlGradeResultSchema,
  type SanitizedSqlChallenge,
  type SqlChallenge,
  type SqlGradeResult,
  type SqlLabMetadata,
} from "@charan-interiors/contracts";
import {
  LOOKUP_ROADMAP_NODE_TOOL_DEFINITION,
  LOOKUP_ROADMAP_NODE_TOOL_NAME,
} from "./knowledgeGroundingTools.js";
import type { ExerciseRecord, ExerciseStore } from "./exerciseStore.js";
import { compareSqlResultSets, executeSandboxedSql } from "./sqlRunner.js";

export type SqlLabStore = ExerciseStore<SqlChallenge, SqlGradeResult>;

export interface SqlLabAnthropicToolDefinition {
  name: string;
  description: string;
  input_schema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: readonly string[];
    additionalProperties?: boolean;
  };
}

export const SQL_LAB_TOOL_NAMES = [
  "pose_sql_challenge",
  "grade_sql_query",
  "reveal_sql_solution",
] as const;

export type SqlLabToolName = (typeof SQL_LAB_TOOL_NAMES)[number];

export function isSqlLabToolName(name: string): name is SqlLabToolName {
  return (SQL_LAB_TOOL_NAMES as readonly string[]).includes(name);
}

export function getSqlLabSystemPrompt(topic?: string): string {
  const base = [
    "You are Sara in `/sql` (Interactive SQL & Data Lab) mode.",
    "Your job is to pose realistic SQLite data-querying challenges backed by a live in-memory sandbox, then guide the learner based on actual execution results.",
    `1. Optionally call \`${LOOKUP_ROADMAP_NODE_TOOL_NAME}\` first to ground the challenge in a SQL / data engineering roadmap concept.`,
    "2. Call `pose_sql_challenge` with valid SQLite `schemaSql` (CREATE TABLE + INSERT seed rows), a clear analytical `prompt`, optional `starterSql`, `orderSensitive` flag, progressive `hints`, and a verified `referenceSql`.",
    "3. NEVER reveal `referenceSql` or the exact expected output rows in your chat prose before the learner passes or explicitly clicks Reveal.",
    "4. When the learner submits a query, call `grade_sql_query` (or review their graded result) and coach them on joins, aggregations, window functions, or edge cases.",
    "5. If the learner asks to give up or see the answer, call `reveal_sql_solution`.",
  ].join("\n");

  return topic ? `${base}\n\nRequested SQL topic / focus: ${topic}` : base;
}

/**
 * Strictly projects a server-side SQL challenge into a learner-safe view.
 * NEVER exposes `schemaSql`, `expectedResult`, or `referenceSql` before reveal.
 */
export function sanitizeSqlChallenge(
  record: ExerciseRecord<SqlChallenge, SqlGradeResult>
): SanitizedSqlChallenge {
  return SanitizedSqlChallengeSchema.parse({
    id: record.challenge.id,
    title: record.challenge.title,
    prompt: record.challenge.prompt,
    ...(record.challenge.topic ? { topic: record.challenge.topic } : {}),
    ...(record.challenge.roadmapNodeId ? { roadmapNodeId: record.challenge.roadmapNodeId } : {}),
    tables: record.challenge.tables,
    ...(record.challenge.starterSql !== undefined
      ? { starterSql: record.challenge.starterSql }
      : {}),
    orderSensitive: record.challenge.orderSensitive,
    hints: [...record.challenge.hints],
    solutionRevealed: record.solutionRevealed,
    ...(record.solutionRevealed ? { referenceSql: record.challenge.referenceSql } : {}),
    createdAt: record.challenge.createdAt,
  });
}

export function toSqlLabMetadata(store: SqlLabStore, askedTopic?: string): SqlLabMetadata {
  const record = store.latest;
  const topic = askedTopic ?? record?.challenge.topic;
  return {
    mode: "sql",
    ...(topic ? { topic } : {}),
    ...(record
      ? {
          activeChallengeId: record.challenge.id,
          passed: record.passed,
          solutionRevealed: record.solutionRevealed,
          challenge: sanitizeSqlChallenge(record),
          ...(record.lastGrade ? { lastGrade: record.lastGrade } : {}),
        }
      : {}),
  };
}

export function getSqlLabToolDefinitions(): SqlLabAnthropicToolDefinition[] {
  return [
    {
      name: "pose_sql_challenge",
      description:
        "Create a sandboxed SQLite data challenge with seed DDL/INSERT statements and a server-held referenceSql query. Validates the schema and pre-computes expected output server-side.",
      input_schema: {
        type: "object",
        properties: {
          title: { type: "string" },
          prompt: { type: "string" },
          topic: { type: "string" },
          roadmapNodeId: { type: "string" },
          schemaSql: {
            type: "string",
            description: "Valid SQLite CREATE TABLE + INSERT statements to seed the in-memory DB.",
          },
          starterSql: { type: "string" },
          referenceSql: {
            type: "string",
            description:
              "Verified read-only reference SQL query (kept server-side until pass/Reveal).",
          },
          orderSensitive: { type: "boolean" },
          hints: { type: "array", items: { type: "string" } },
        },
        required: ["title", "prompt", "schemaSql", "referenceSql"],
      },
    },
    {
      name: "grade_sql_query",
      description:
        "Execute the learner's read-only SQL query in an isolated in-memory SQLite DB and grade its result set against the server-held expected output.",
      input_schema: {
        type: "object",
        properties: {
          challengeId: { type: "string" },
          sql: { type: "string" },
          revealSolution: { type: "boolean" },
          timeoutMs: { type: "integer" },
          maxRows: { type: "integer" },
        },
        required: ["challengeId", "sql"],
      },
    },
    {
      name: "reveal_sql_solution",
      description: "Explicitly reveal the server-held referenceSql for an active SQL challenge.",
      input_schema: {
        type: "object",
        properties: {
          challengeId: { type: "string" },
        },
        required: ["challengeId"],
      },
    },
    {
      name: LOOKUP_ROADMAP_NODE_TOOL_DEFINITION.name,
      description: LOOKUP_ROADMAP_NODE_TOOL_DEFINITION.description,
      input_schema: LOOKUP_ROADMAP_NODE_TOOL_DEFINITION.input_schema,
    },
  ];
}

export interface SqlLabToolExecutionResult {
  content: string;
  isError?: boolean | undefined;
  challenge?: SanitizedSqlChallenge | undefined;
  grade?: SqlGradeResult | undefined;
}

export async function executeSqlLabTool(
  toolName: string,
  rawInput: unknown,
  store: SqlLabStore
): Promise<SqlLabToolExecutionResult> {
  if (toolName === "pose_sql_challenge") {
    const parsed = PoseSqlChallengeInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        isError: true,
        content: `Invalid pose_sql_challenge input: ${parsed.error.issues.map((i) => i.message).join("; ")}`,
      };
    }

    const input = parsed.data;
    const expectedOutcome = await executeSandboxedSql({
      schemaSql: input.schemaSql,
      querySql: input.referenceSql,
    });
    if (!expectedOutcome.ok) {
      return {
        isError: true,
        content:
          expectedOutcome.stage === "schema"
            ? `Failed to seed SQLite schema: ${expectedOutcome.error}`
            : `referenceSql failed validation/execution: ${expectedOutcome.error}`,
      };
    }
    if (expectedOutcome.tables.length === 0) {
      return {
        isError: true,
        content: "schemaSql must create at least one table.",
      };
    }

    const challenge: SqlChallenge = {
      id: `sql-${crypto.randomUUID()}`,
      title: input.title,
      prompt: input.prompt,
      ...(input.topic ? { topic: input.topic } : {}),
      ...(input.roadmapNodeId ? { roadmapNodeId: input.roadmapNodeId } : {}),
      schemaSql: input.schemaSql,
      tables: expectedOutcome.tables,
      ...(input.starterSql !== undefined ? { starterSql: input.starterSql } : {}),
      referenceSql: input.referenceSql,
      expectedResult: expectedOutcome.result,
      orderSensitive: input.orderSensitive,
      hints: input.hints,
      createdAt: Date.now(),
    };

    const sanitized = sanitizeSqlChallenge(store.add(challenge));

    return {
      challenge: sanitized,
      content: JSON.stringify(
        {
          ok: true,
          challenge: sanitized,
          note: "SQL challenge posed. referenceSql and expectedResult are held server-side until pass or explicit Reveal.",
        },
        null,
        2
      ),
    };
  }

  if (toolName === "grade_sql_query") {
    const parsed = GradeSqlQueryInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        isError: true,
        content: `Invalid grade_sql_query input: ${parsed.error.issues.map((i) => i.message).join("; ")}`,
      };
    }

    const input = parsed.data;
    const record = store.find(input.challengeId);
    if (!record) {
      return {
        isError: true,
        content: `SQL challenge "${input.challengeId}" was not found.`,
      };
    }

    const expected = record.challenge.expectedResult;
    const runOutcome = await executeSandboxedSql({
      schemaSql: record.challenge.schemaSql,
      querySql: input.sql,
      maxRows: input.maxRows,
      timeoutMs: input.timeoutMs,
    });

    let passed = false;
    let error: string | undefined;
    let diffSummary: string | undefined;

    if (!runOutcome.ok) {
      error = runOutcome.error;
    } else if (!expected) {
      error = "Server-side expected result is unavailable for this challenge.";
    } else {
      const comparison = compareSqlResultSets(runOutcome.result, expected, {
        orderSensitive: record.challenge.orderSensitive,
      });
      passed = comparison.passed;
      diffSummary = comparison.diffSummary;
    }

    const solutionRevealed = Boolean(
      record.solutionRevealed || passed || input.revealSolution === true
    );

    const grade = SqlGradeResultSchema.parse({
      challengeId: record.challenge.id,
      passed,
      ...(error ? { error } : {}),
      ...(diffSummary ? { diffSummary } : {}),
      ...(runOutcome.ok ? { actualResult: runOutcome.result } : {}),
      ...(expected
        ? {
            expectedRowCount: expected.rowCount,
            expectedColumns: expected.columns,
          }
        : {}),
      solutionRevealed,
      ...(solutionRevealed ? { referenceSql: record.challenge.referenceSql } : {}),
      attemptNumber: record.attempts + 1,
    });

    store.recordGrade(grade.challengeId, grade);
    const sanitizedChallenge = sanitizeSqlChallenge(record);

    return {
      grade,
      challenge: sanitizedChallenge,
      content: JSON.stringify(
        {
          ok: true,
          grade,
        },
        null,
        2
      ),
    };
  }

  if (toolName === "reveal_sql_solution") {
    const parsed = RevealSqlSolutionInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        isError: true,
        content: `Invalid reveal_sql_solution input: ${parsed.error.issues.map((i) => i.message).join("; ")}`,
      };
    }

    const record = store.reveal(parsed.data.challengeId);
    if (!record) {
      return {
        isError: true,
        content: `SQL challenge "${parsed.data.challengeId}" was not found.`,
      };
    }

    const challenge = sanitizeSqlChallenge(record);
    return {
      challenge,
      content: JSON.stringify(
        {
          ok: true,
          challenge,
        },
        null,
        2
      ),
    };
  }

  return {
    isError: true,
    content: `Unknown SQL lab tool "${toolName}".`,
  };
}
