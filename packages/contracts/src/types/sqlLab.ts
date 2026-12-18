export const SQL_LAB_MAX_ROWS = 200 as const;
export const SQL_LAB_DEFAULT_TIMEOUT_MS = 2_000 as const;

export type SqlCellValue = string | number | boolean | null;

export interface SqlColumnSummary {
  name: string;
  type: string;
  nullable?: boolean | undefined;
  primaryKey?: boolean | undefined;
}

export interface SqlTableSchemaSummary {
  name: string;
  columns: SqlColumnSummary[];
  sampleRowCount?: number | undefined;
}

export interface SqlResultSet {
  columns: string[];
  rows: SqlCellValue[][];
  rowCount: number;
  truncated: boolean;
  durationMs: number;
}

/** Full server-side SQL challenge record (includes seed SQL, referenceSql, and expectedResult). */
export interface SqlChallenge {
  id: string;
  title: string;
  prompt: string;
  topic?: string | undefined;
  roadmapNodeId?: string | undefined;
  schemaSql: string;
  tables: SqlTableSchemaSummary[];
  starterSql?: string | undefined;
  /** Server-only reference SQL query until pass or explicit Reveal. */
  referenceSql: string;
  /** Server-only expected result set computed from referenceSql. */
  expectedResult?: SqlResultSet | undefined;
  orderSensitive: boolean;
  hints: string[];
  createdAt: number;
}

/**
 * Learner-safe SQL challenge view.
 * `referenceSql` and `expectedResult` stay server-side until pass or explicit Reveal.
 */
export interface SanitizedSqlChallenge {
  id: string;
  title: string;
  prompt: string;
  topic?: string | undefined;
  roadmapNodeId?: string | undefined;
  tables: SqlTableSchemaSummary[];
  starterSql?: string | undefined;
  orderSensitive: boolean;
  hints: string[];
  solutionRevealed: boolean;
  referenceSql?: string | undefined;
  createdAt: number;
}

export interface SqlGradeResult {
  challengeId: string;
  passed: boolean;
  error?: string | undefined;
  diffSummary?: string | undefined;
  actualResult?: SqlResultSet | undefined;
  expectedRowCount?: number | undefined;
  expectedColumns?: string[] | undefined;
  solutionRevealed: boolean;
  referenceSql?: string | undefined;
  attemptNumber: number;
}

export interface SqlSlashCommandPayload {
  command: "sql";
  topic?: string | undefined;
}

export interface SqlLabMetadata {
  mode: "sql";
  activeChallengeId?: string | undefined;
  topic?: string | undefined;
  passed?: boolean | undefined;
  solutionRevealed?: boolean | undefined;
  challenge?: SanitizedSqlChallenge | undefined;
  lastGrade?: SqlGradeResult | undefined;
}

export interface SqlLabSubmitRequest {
  conversationId: string;
  sql: string;
  revealSolution?: boolean | undefined;
}

export interface SqlLabSubmitResponse {
  grade: SqlGradeResult;
  challenge: SanitizedSqlChallenge;
}

export interface SqlLabRevealRequest {
  conversationId: string;
}

export interface SqlLabRevealResponse {
  challenge: SanitizedSqlChallenge;
}
