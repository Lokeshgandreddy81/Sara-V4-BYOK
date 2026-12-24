export const CHAT_MODES = ["default", "teaching", "practice", "diagnose"] as const;
export type ChatMode = (typeof CHAT_MODES)[number];

export const TEACHING_PHASES = ["prober", "teacher"] as const;
export type TeachingPhase = (typeof TEACHING_PHASES)[number];

export const QUESTION_ROLES = ["predict", "check"] as const;
export type QuestionRole = (typeof QUESTION_ROLES)[number];

export const PROMPT_AGENTS = ["prober", "teacher", "practice", "diagnoser"] as const;
export type PromptAgent = (typeof PROMPT_AGENTS)[number];

export const SLASH_COMMAND_NAMES = ["teaching", "practice", "diagnose"] as const;
export type SlashCommandName = (typeof SLASH_COMMAND_NAMES)[number];

export const TEACHING_PRACTICE_TOOL_NAMES = [
  "probe",
  "recall",
  "probe_done",
  "plan_init",
  "quiz",
  "explain",
  "problem",
  "conclude",
  "diagnose_verdict",
] as const;
export type TeachingPracticeToolName = (typeof TEACHING_PRACTICE_TOOL_NAMES)[number];

export const PRACTICE_DEMAND_MODES = ["recall", "discrimination", "composition"] as const;
export type PracticeDemandMode = (typeof PRACTICE_DEMAND_MODES)[number];

export const CONCLUDE_OUTCOMES = [
  "solved",
  "solvedWithHints",
  "movedOn",
  "surrendered",
  "dismissed",
] as const;
export type ConcludeOutcome = (typeof CONCLUDE_OUTCOMES)[number];

export const CONCLUDE_RUNGS = ["R0", "R1", "R2", "R3", "R4", "R5"] as const;
export type ConcludeRung = (typeof CONCLUDE_RUNGS)[number];

export const CONCLUDE_MISS_CLASSES = [
  "cue",
  "discrimination",
  "execution",
  "careless",
  "structural",
] as const;
export type ConcludeMissClass = (typeof CONCLUDE_MISS_CLASSES)[number];

export const CONFIDENCE_STOPS = [0, 30, 50, 70, 90, 100] as const;
export const DEFAULT_CONFIDENCE_INDEX = 2;

export interface QuizOption {
  label: string;
  value: string;
}

export interface ParsedSlashCommand {
  command: SlashCommandName;
  mode: SlashCommandName;
  topic: string;
  rawInput: string;
}

export interface ProbeStrand {
  strand: string;
  assessment: string;
}

export interface ProbeAssessment {
  strands: ProbeStrand[];
  summary?: string | undefined;
}

export interface TeachingPlanNode {
  id: string;
  title: string;
}

export interface TeachingPlanEdge {
  from: string;
  to: string;
}

export interface TeachingPlanTree {
  nodes: TeachingPlanNode[];
  edges: TeachingPlanEdge[];
}

export interface ActivePracticeProblem {
  id: string;
  statement: string;
  mode: PracticeDemandMode;
  target?: string[] | undefined;
  modelSolution: string;
  posedAt: number;
}

export interface ConcludedPracticeProblem {
  problemId: string;
  statement: string;
  modelSolution: string;
  outcome: ConcludeOutcome;
  verdict: string;
  rung: ConcludeRung | null;
  missClass: ConcludeMissClass | null;
  retest: boolean;
  concludedAt: number;
}

/** /diagnose asks at least this many questions before a readiness verdict. */
export const DIAGNOSE_MIN_QUESTIONS = 2;
/** /diagnose never asks more than this many questions. */
export const DIAGNOSE_MAX_QUESTIONS = 3;

/** The roadmap node a /diagnose session targets, recorded by the server from `lookup_roadmap_node`. */
export interface DiagnosticRoadmapAnchor {
  roadmapId: string;
  roadmapTitle?: string | undefined;
  nodeId: string;
  nodeTitle: string;
  stageContext?: string | undefined;
  /** Nodes just before the target in the roadmap: its likely prerequisites. */
  previousNodeTitles?: string[] | undefined;
  /** Nodes just after the target: what mastering it unlocks next. */
  nextNodeTitles?: string[] | undefined;
}

/** One answered /diagnose question. `correct` is null when free text was left to the model. */
export interface DiagnosticCheck {
  questionId: string;
  question: string;
  correct: boolean | null;
  dontKnow: boolean;
}

/** The readiness verdict that ends a /diagnose probe. */
export interface ReadinessVerdict {
  /** Prerequisites/concepts the learner already showed: skip them. */
  verified: string[];
  /** The single prerequisite or sub-concept that is missing. */
  gap: string;
  /** Where teaching starts, anchored in the roadmap stage. */
  nextStep: string;
}

/** Server-side /diagnose record on the session. Holds no answer keys. */
export interface DiagnosticSessionState {
  /** True once `lookup_roadmap_node` ran in this diagnose session (found or not). */
  roadmapLookedUp: boolean;
  anchor?: DiagnosticRoadmapAnchor | undefined;
  /**
   * True when the anchor is the exact node the learner chose (a clicked node's validated ids, or a
   * lookup by exact ids), not a title search's top hit. Only a confirmed anchor gets its verdict
   * saved on the roadmap. Server-only; never sent to the client.
   */
  anchorConfirmed?: boolean | undefined;
  /** Questions posed so far (open one included). */
  posedCount: number;
  checks: DiagnosticCheck[];
  verdict?: ReadinessVerdict | undefined;
}

/** Learner-safe /diagnose progress carried in reply metadata. */
export interface DiagnosticProgressMetadata {
  anchor?: DiagnosticRoadmapAnchor | undefined;
  asked: number;
  answered: number;
  maxQuestions: number;
  verdict?: ReadinessVerdict | undefined;
}

export interface TeachingPracticeSessionState {
  conversationId: string;
  mode: ChatMode;
  teachingPhase: TeachingPhase;
  topic?: string | undefined;
  probeDone: boolean;
  probeAssessment?: ProbeAssessment | undefined;
  planTree?: TeachingPlanTree | undefined;
  currentPlanNodeId?: string | undefined;
  visitedPlanNodeIds: string[];
  activeProblem: ActivePracticeProblem | null;
  concludePaused: boolean;
  lastConcludedProblem: ConcludedPracticeProblem | null;
  hasOpenQuestion: boolean;
  /** Server-only: the full question currently awaiting the learner, including its answer. */
  openQuestion?: QuizCardPayload | ExplainCardPayload | undefined;
  /** /diagnose progress; kept after the verdict hands off to teaching, dropped on any mode entry. */
  diagnostic?: DiagnosticSessionState | undefined;
  updatedAt: number;
}

export interface TeachingPracticeMetadata {
  mode: ChatMode;
  phase?: TeachingPhase | undefined;
  topic?: string | undefined;
  concludePaused?: boolean | undefined;
  activeProblemId?: string | undefined;
  currentPlanNodeId?: string | undefined;
  /** The question awaiting the learner, with its answer and explanation removed. */
  openQuestion?: LearnerQuestionCard | undefined;
  /** The grade and committed answer for the question the learner answered this turn. */
  answeredQuestion?: AnsweredQuestionReveal | undefined;
  /** The teaching plan from `plan_init`, once the teacher has made one. */
  plan?: TeachingPlanTree | undefined;
  /** Plan nodes a quiz/explain has been posed on so far. */
  visitedPlanNodeIds?: string[] | undefined;
  /** The active practice problem as the learner may see it: no modelSolution. */
  activeProblem?: LearnerPracticeProblemCard | undefined;
  /** The most recently concluded practice problem, including the revealed modelSolution. */
  lastConcludedProblem?: ConcludedPracticeProblem | undefined;
  /** /diagnose progress and, once made, the readiness verdict. */
  diagnostic?: DiagnosticProgressMetadata | undefined;
}

export interface QuizCardPayload {
  kind: "quiz" | "probe";
  id: string;
  role?: QuestionRole | undefined;
  nodeId?: string | undefined;
  question: string;
  options: QuizOption[];
  multiSelect?: boolean | undefined;
  explanation: string;
  correctAnswer: string | string[];
  details?: string | undefined;
}

export interface ExplainCardPayload {
  kind: "explain" | "recall";
  id: string;
  role?: QuestionRole | undefined;
  nodeId?: string | undefined;
  question: string;
  correctAnswer: string;
  details?: string | undefined;
}

export interface ProblemCardPayload {
  kind: "problem";
  id: string;
  statement: string;
  mode: PracticeDemandMode;
  target?: string[] | undefined;
  /** Committed before posing; hidden from learner UI until conclude. */
  modelSolution?: string | undefined;
}

export interface ConcludeCardPayload {
  kind: "conclude";
  id: string;
  outcome: ConcludeOutcome;
  verdict: string;
  rung: ConcludeRung | null;
  missClass: ConcludeMissClass | null;
  retest: boolean;
  modelSolution: string;
  statement?: string | undefined;
  paused: boolean;
}

export type TeachingPracticeCardPayload =
  QuizCardPayload | ExplainCardPayload | ProblemCardPayload | ConcludeCardPayload;

/** A quiz/probe as the learner may see it before answering: no correct answer, no explanation. */
export type LearnerQuizCard = Omit<QuizCardPayload, "correctAnswer" | "explanation">;
/** An explain/recall prompt as the learner may see it before answering: no model answer. */
export type LearnerExplainCard = Omit<ExplainCardPayload, "correctAnswer">;
export type LearnerQuestionCard = LearnerQuizCard | LearnerExplainCard;
/** A practice problem as the learner may see it before conclude: no modelSolution. */
export type LearnerPracticeProblemCard = Omit<ActivePracticeProblem, "modelSolution" | "posedAt">;

/** Released after the learner answers: the server's grade plus the committed answer. */
export interface AnsweredQuestionReveal {
  id: string;
  /** null when the answer is free text and the model judges it. */
  correct: boolean | null;
  dontKnow: boolean;
  correctAnswer: string | string[];
  explanation?: string | undefined;
}
