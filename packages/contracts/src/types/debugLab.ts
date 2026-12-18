import type {
  CodingDiagnostic,
  CodingTestCase,
  CodingTestCaseResult,
  CodingTestResult,
  CodingTests,
} from "./codingChallenges.js";

/** Full server-side debug-lab challenge record (includes hidden regression tests & reference fix). */
export interface DebugLabChallenge {
  id: string;
  title: string;
  symptom: string;
  language: string;
  buggyCode: string;
  testCases: CodingTestCase[];
  tests?: CodingTests | undefined;
  hints: string[];
  /** Server-only until learner passes or explicitly reveals. */
  referenceFix: string;
  /** Server-only explanation of the underlying bug until pass or reveal. */
  rootCause?: string | undefined;
  topic?: string | undefined;
  roadmapNodeId?: string | undefined;
  createdAt: number;
}

/**
 * Learner-safe debug-lab challenge view.
 * `referenceFix`, `rootCause`, and hidden regression test assertions/expected outputs
 * are omitted until the learner passes or explicitly reveals them.
 */
export interface SanitizedDebugLabChallenge {
  id: string;
  title: string;
  symptom: string;
  language: string;
  buggyCode: string;
  testCases: CodingTestCase[];
  hiddenTestCount: number;
  hints: string[];
  topic?: string | undefined;
  roadmapNodeId?: string | undefined;
  solutionRevealed: boolean;
  referenceFix?: string | undefined;
  rootCause?: string | undefined;
  createdAt: number;
}

export interface DebugLabGradeResult {
  challengeId: string;
  passed: boolean;
  passedCount: number;
  totalCount: number;
  visiblePassedCount: number;
  visibleTotalCount: number;
  hiddenPassedCount: number;
  hiddenTotalCount: number;
  testResult: CodingTestResult;
  caseResults: CodingTestCaseResult[];
  diagnostics: CodingDiagnostic[];
  solutionRevealed: boolean;
  referenceFix?: string | undefined;
  rootCause?: string | undefined;
  attemptNumber: number;
}

export interface DebugLabSlashCommandPayload {
  command: "debug";
  topic?: string | undefined;
}

export interface DebugLabMetadata {
  mode: "debug";
  activeChallengeId?: string | undefined;
  topic?: string | undefined;
  language?: string | undefined;
  passedCount?: number | undefined;
  totalCount?: number | undefined;
  solutionRevealed?: boolean | undefined;
  challenge?: SanitizedDebugLabChallenge | undefined;
  lastGrade?: DebugLabGradeResult | undefined;
}

export interface DebugLabSubmitRequest {
  conversationId: string;
  code: string;
  hypothesis?: string | undefined;
  revealSolution?: boolean | undefined;
}

export interface DebugLabSubmitResponse {
  grade: DebugLabGradeResult;
  challenge: SanitizedDebugLabChallenge;
}

export interface DebugLabRevealRequest {
  conversationId: string;
}

export interface DebugLabRevealResponse {
  challenge: SanitizedDebugLabChallenge;
}
