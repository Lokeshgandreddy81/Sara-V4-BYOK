/**
 * Coding Challenges domain types ported from learnharness/plugins/coding-questions
 * (`src/contract.ts`, `src/test-result.ts`, `src/diagnostics.ts`).
 */

export const CODING_QUESTION_TYPE_ID = "code" as const;
export const CODING_PROBLEM_TYPE_ID = "code" as const;
export const CODING_OUTPUT_LIMIT_BYTES = 64 * 1024;
export const CODING_DEFAULT_TIMEOUT_MS = 30_000;

export const CODING_TEST_STATUSES = ["passed", "failed", "error"] as const;
export type CodingTestStatus = (typeof CODING_TEST_STATUSES)[number];

export const CODING_DIAGNOSTIC_SEVERITIES = ["error", "warning", "info"] as const;
export type CodingDiagnosticSeverity = (typeof CODING_DIAGNOSTIC_SEVERITIES)[number];

/**
 * LearnHarness process recipe (`tests: { program, args, code }`).
 * Learner code is written to `answer.txt` in a fresh temp directory;
 * `code` is fed verbatim to stdin of `program` with `args` (no implicit shell).
 */
export interface CodingTests {
  program: string;
  args: string[];
  code: string;
}

export interface CodingTestCase {
  id: string;
  name: string;
  input?: string | undefined;
  expectedOutput?: string | undefined;
  assertionCode?: string | undefined;
  hidden?: boolean | undefined;
}

export interface CodingDiagnostic {
  line: number;
  column: number;
  endLine?: number | undefined;
  endColumn?: number | undefined;
  severity: CodingDiagnosticSeverity;
  message: string;
}

export interface CodingTestCaseResult {
  id: string;
  name: string;
  passed: boolean;
  hidden?: boolean | undefined;
  actual?: string | undefined;
  expected?: string | undefined;
  error?: string | undefined;
  durationMs?: number | undefined;
}

/**
 * A test-process observation, never a claim that the learner's code is correct.
 * Mirrors `learnharness/plugins/coding-questions/src/test-result.ts`.
 */
export interface CodingTestResult {
  status: CodingTestStatus;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  stdoutTruncated: boolean;
  stderrTruncated: boolean;
  message?: string | undefined;
  timedOut?: boolean | undefined;
  durationMs?: number | undefined;
  caseResults?: CodingTestCaseResult[] | undefined;
  diagnostics?: CodingDiagnostic[] | undefined;
}

/** Full server-side coding challenge record (includes hidden tests & referenceSolution). */
export interface CodingChallenge {
  id: string;
  title: string;
  prompt: string;
  language: string;
  starterCode?: string | undefined;
  testCases: CodingTestCase[];
  tests?: CodingTests | undefined;
  hints: string[];
  /** Markdown with fenced solution code and optional explanation (LearnHarness `modelSolution`). */
  referenceSolution: string;
  /** Optional per-language reference implementations keyed by language id (python, cpp, c, java, javascript, typescript). */
  referenceSolutions?: Record<string, string> | undefined;
  topic?: string | undefined;
  createdAt: number;
}

/**
 * Client-safe coding challenge view.
 * `referenceSolution` is omitted until the learner passes or explicitly reveals it,
 * and hidden test case assertions/expected outputs are stripped.
 */
export interface SanitizedCodingChallenge {
  id: string;
  title: string;
  prompt: string;
  language: string;
  starterCode?: string | undefined;
  testCases: CodingTestCase[];
  hiddenTestCount: number;
  hints: string[];
  topic?: string | undefined;
  solutionRevealed: boolean;
  pythonAutoGradeable?: boolean | undefined;
  referenceSolution?: string | undefined;
  referenceSolutions?: Record<string, string> | undefined;
  createdAt: number;
}

export interface CodingSubmission {
  challengeId: string;
  code: string;
  language?: string | undefined;
  thinking?: string | undefined;
  revealSolution?: boolean | undefined;
}

export interface CodingGradeResult {
  challengeId: string;
  passed: boolean;
  passedCount: number;
  totalCount: number;
  testResult: CodingTestResult;
  caseResults: CodingTestCaseResult[];
  diagnostics: CodingDiagnostic[];
  solutionRevealed: boolean;
  referenceSolution?: string | undefined;
  referenceSolutions?: Record<string, string> | undefined;
  attemptNumber: number;
}

export interface CodingSlashCommandPayload {
  command: "coding";
  topic?: string | undefined;
}

export interface CodingChallengeMetadata {
  mode: "coding";
  activeChallengeId?: string | undefined;
  topic?: string | undefined;
  language?: string | undefined;
  passedCount?: number | undefined;
  totalCount?: number | undefined;
  solutionRevealed?: boolean | undefined;
  challenge?: SanitizedCodingChallenge | undefined;
  lastGrade?: CodingGradeResult | undefined;
}

export interface CodingChallengeRevealRequest {
  conversationId: string;
}

export interface CodingChallengeRevealResponse {
  challenge: SanitizedCodingChallenge;
}

export interface CodingChallengeSubmitRequest {
  conversationId: string;
  code: string;
  language?: string | undefined;
  thinking?: string | undefined;
  revealSolution?: boolean | undefined;
}

export interface CodingChallengeSubmitResponse {
  grade: CodingGradeResult;
  challenge: SanitizedCodingChallenge;
}

export interface CodingCustomTestCase {
  id: string;
  name: string;
  assertionCode?: string | undefined;
  expectedOutput?: string | undefined;
}

export interface CodingChallengeRunRequest {
  conversationId: string;
  code: string;
  language?: string | undefined;
  customCases?: CodingCustomTestCase[] | undefined;
}

export interface CodingCapabilitiesResponse {
  liveLanguages: string[];
  osSandboxAvailable: boolean;
}

export interface CodingChallengeRunResponse {
  challengeId: string;
  passed: boolean;
  passedCount: number;
  totalCount: number;
  testResult: CodingTestResult;
  caseResults: CodingTestCaseResult[];
  diagnostics: CodingDiagnostic[];
}

export const CODING_DIAGNOSTIC_SUPPORTED_LANGUAGES = [
  "Python",
  "JavaScript",
  "TypeScript",
  "C",
  "C++",
  "Java",
  "Rust",
  "Go",
  "JSON",
] as const;

/** Readiness is not correctness, and must never trim the actual answer. */
export function isCodingAnswerReady(code: string): boolean {
  return /\S/.test(code);
}

/** Normalize CRLF/CR to LF verbatim from learnharness/plugins/coding-questions/src/contract.ts. */
export function normalizeCodingLineEndings(code: string): string {
  return code.replace(/\r\n?/g, "\n");
}
