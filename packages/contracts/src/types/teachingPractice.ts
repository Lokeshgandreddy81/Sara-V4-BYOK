export const CHAT_MODES = ["default", "teaching", "practice"] as const;
export type ChatMode = (typeof CHAT_MODES)[number];

export const TEACHING_PHASES = ["prober", "teacher"] as const;
export type TeachingPhase = (typeof TEACHING_PHASES)[number];

export const QUESTION_ROLES = ["predict", "check"] as const;
export type QuestionRole = (typeof QUESTION_ROLES)[number];

export const PROMPT_AGENTS = ["prober", "teacher", "practice"] as const;
export type PromptAgent = (typeof PROMPT_AGENTS)[number];

export const SLASH_COMMAND_NAMES = ["teaching", "practice"] as const;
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
  mode: "teaching" | "practice";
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
  updatedAt: number;
}

export interface TeachingPracticeMetadata {
  mode: ChatMode;
  phase?: TeachingPhase | undefined;
  topic?: string | undefined;
  concludePaused?: boolean | undefined;
  activeProblemId?: string | undefined;
  currentPlanNodeId?: string | undefined;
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
