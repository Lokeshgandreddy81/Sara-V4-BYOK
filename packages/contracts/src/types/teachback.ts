export const TEACHBACK_MAX_TURNS = 3 as const;

export const TEACHBACK_VERDICT_LEVELS = ["mastered", "developing", "needs_review"] as const;
export type TeachbackVerdictLevel = (typeof TEACHBACK_VERDICT_LEVELS)[number];

export const TEACHBACK_INVARIANT_STATUSES = ["covered", "partial", "missed"] as const;
export type TeachbackInvariantStatus = (typeof TEACHBACK_INVARIANT_STATUSES)[number];

/** Server-only invariant inside the mastery rubric. */
export interface TeachbackInvariant {
  id: string;
  statement: string;
}

/** Server-only mastery rubric generated at session start (never sent to learner while active). */
export interface TeachbackRubric {
  topic: string;
  roadmapNodeId?: string | undefined;
  invariants: TeachbackInvariant[];
  plantedMisconception: string;
  juniorPersonaContext?: string | undefined;
}

export interface TeachbackInvariantResult {
  id: string;
  statement: string;
  status: TeachbackInvariantStatus;
  evidence: string;
}

/** Structured Mastery Verdict emitted once the learner solves the teach-back or reaches max turns. */
export interface TeachbackVerdict {
  sessionId: string;
  topic: string;
  level: TeachbackVerdictLevel;
  score: number;
  misconceptionCaught: boolean;
  misconceptionSummary: string;
  invariants: TeachbackInvariantResult[];
  strengths: string[];
  gaps: string[];
  nextStep: string;
  turnsUsed: number;
  concludedAt: number;
}

/** Full server-side teach-back session state (includes hidden rubric & planted misconception). */
export interface TeachbackSessionState {
  sessionId: string;
  conversationId: string;
  topic: string;
  roadmapNodeId?: string | undefined;
  rubric: TeachbackRubric;
  turnCount: number;
  maxTurns: number;
  concluded: boolean;
  verdict?: TeachbackVerdict | undefined;
  updatedAt: number;
}

/**
 * Learner-safe teach-back state.
 * Strictly omits `rubric`, invariant statements, and `plantedMisconception`.
 */
export interface LearnerTeachbackState {
  sessionId: string;
  topic: string;
  roadmapNodeId?: string | undefined;
  turnCount: number;
  maxTurns: number;
  invariantCount: number;
  concluded: boolean;
}

export interface TeachbackSlashCommandPayload {
  command: "teachback";
  topic?: string | undefined;
}

export interface TeachbackMetadata {
  mode: "teachback";
  topic?: string | undefined;
  activeSessionId?: string | undefined;
  turnCount?: number | undefined;
  maxTurns?: number | undefined;
  concluded?: boolean | undefined;
  session?: LearnerTeachbackState | undefined;
  verdict?: TeachbackVerdict | undefined;
}
