import { z } from "zod";
import {
  CHAT_MODES,
  CONCLUDE_MISS_CLASSES,
  CONCLUDE_OUTCOMES,
  CONCLUDE_RUNGS,
  DIAGNOSE_MAX_QUESTIONS,
  PRACTICE_DEMAND_MODES,
  PROMPT_AGENTS,
  QUESTION_ROLES,
  SLASH_COMMAND_NAMES,
  TEACHING_PHASES,
  TEACHING_PRACTICE_TOOL_NAMES,
  type QuestionRole,
} from "../types/teachingPractice.js";

// ─── Core Mode & Phase Schemas ───────────────────────────────────────────────

export const ChatModeSchema = z.enum(CHAT_MODES);
export const TeachingPhaseSchema = z.enum(TEACHING_PHASES);
export const QuestionRoleSchema = z.enum(QUESTION_ROLES);
export const PromptAgentSchema = z.enum(PROMPT_AGENTS);
export const SlashCommandNameSchema = z.enum(SLASH_COMMAND_NAMES);
export const TeachingPracticeToolNameSchema = z.enum(TEACHING_PRACTICE_TOOL_NAMES);
export const PracticeDemandModeSchema = z.enum(PRACTICE_DEMAND_MODES);
export const ConcludeOutcomeSchema = z.enum(CONCLUDE_OUTCOMES);
export const ConcludeRungSchema = z.enum(CONCLUDE_RUNGS);
export const ConcludeMissClassSchema = z.enum(CONCLUDE_MISS_CLASSES);

export const SlashCommandPayloadSchema = z.object({
  command: SlashCommandNameSchema,
  mode: SlashCommandNameSchema,
  topic: z.string().trim().max(4_000).default(""),
  rawInput: z.string().max(40_000),
});

// ─── Pure Validation Helpers (learnharness/src/core/question-core.ts parity) ─

/**
 * Strip copy-syntax debris a model glues onto a membership value:
 * surrounding whitespace, colons, periods, quotes, and backticks.
 */
export function stripModelValueDebris(value: string): string {
  return value.replace(/^[\s:."'`]+/, "").replace(/[\s:."'`]+$/, "");
}

/**
 * Normalize a persisted question role (`role` / legacy `type`), healing
 * quoted model wobble (e.g. `"\"predict\""`).
 */
export function normalizeQuestionRole(raw: unknown): QuestionRole | undefined {
  if (typeof raw !== "string") return undefined;
  const cleaned = stripModelValueDebris(raw);
  return cleaned === "predict" ? "predict" : cleaned === "check" ? "check" : undefined;
}

/**
 * Reveal law (learnharness/src/core/question-core.ts):
 * A teacher-phase `check` collapses behind "Check your understanding";
 * a `predict` NEVER collapses (it arrives open before teaching).
 * Probe/recall calls and non-teacher phases never collapse.
 */
export function questionNeedsReveal(tool: string, rawInput: unknown, phase: string): boolean {
  if ((tool !== "quiz" && tool !== "explain") || phase !== "teacher") {
    return false;
  }
  const record =
    rawInput && typeof rawInput === "object"
      ? (rawInput as { role?: unknown; type?: unknown })
      : null;
  const role = normalizeQuestionRole(record?.role ?? record?.type);
  return role !== "predict";
}

/**
 * GLM wobble guard: models sometimes emit `options` as a JSON-encoded string
 * instead of an array. Returns the input untouched when it isn't a parseable array.
 */
export function parseOptionsIfString<T>(options: string | T[] | undefined): unknown {
  if (typeof options !== "string") return options;
  try {
    const parsed: unknown = JSON.parse(options);
    if (Array.isArray(parsed)) return parsed;
  } catch {
    // not valid JSON — fall through untouched so validation reports honestly
  }
  return options;
}

/**
 * Preserve an exact option key before trying copy-syntax cleanup, and support
 * JSON-stringified multi-select arrays.
 */
export function coerceCorrectAnswer(
  correctAnswer: string | string[],
  optionValues: readonly string[]
): string[] {
  const clean = (value: string): string => {
    const trimmed = value.trim();
    return optionValues.includes(trimmed) ? trimmed : stripModelValueDebris(value);
  };
  if (Array.isArray(correctAnswer)) return correctAnswer.map(clean);
  const trimmed = correctAnswer.trim();
  if (optionValues.includes(trimmed)) return [trimmed];
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return parsed.map((v) => clean(String(v)));
    } catch {
      // treat as single literal value
    }
  }
  return [clean(correctAnswer)];
}

function optionProblems(options: ReadonlyArray<{ label: string; value?: string | undefined }>): {
  problems: string[];
  keys: string[];
} {
  const problems: string[] = [];
  const keys: string[] = [];
  options.forEach((option, index) => {
    const label = option.label.trim();
    if (label.length === 0) {
      problems.push(`options[${index}].label is empty — every option needs a label.`);
      return;
    }
    const key = option.value?.trim() || label;
    if (keys.includes(key)) {
      problems.push(`Two options resolve to the same value "${key}" — options must be distinct.`);
    }
    keys.push(key);
  });
  return { problems, keys };
}

/**
 * Full quiz/probe authoring contract: option sanity + gradeable correctAnswer.
 */
export function quizInputProblems(input: {
  options: ReadonlyArray<{ label: string; value?: string | undefined }>;
  correctAnswer: string | string[];
  multiSelect?: boolean | undefined;
}): string[] {
  const { problems, keys } = optionProblems(input.options);
  const entries = coerceCorrectAnswer(input.correctAnswer, keys);
  const unique = [...new Set(entries)];

  if (unique.length === 0 || unique.some((value) => value.length === 0)) {
    problems.push(
      "correctAnswer is required — provide the value (or label) of the correct option(s)."
    );
    return problems;
  }

  for (const value of unique) {
    if (!keys.includes(value)) {
      problems.push(
        `correctAnswer "${value}" does not match any option value. Valid values: ${keys
          .map((key) => `"${key}"`)
          .join(
            ", "
          )}. Copy the exact value (or label) of the intended option — never a paraphrase or slug.`
      );
    }
  }

  if (unique.length > 1 && input.multiSelect !== true) {
    problems.push(
      `correctAnswer lists ${unique.length} values but multiSelect is not true — a single-select question with several correct answers can never be answered correctly. Set multiSelect: true, or make exactly one option correct.`
    );
  }

  return problems;
}

/**
 * Explain/recall authoring contract: committed correctAnswer must be non-empty.
 */
export function explainInputProblems(input: { correctAnswer: string }): string[] {
  if (input.correctAnswer.trim().length === 0) {
    return [
      "correctAnswer is required — commit to the full correct answer BEFORE posing the question.",
    ];
  }
  return [];
}

// ─── Tool Input Schemas ──────────────────────────────────────────────────────

/**
 * Quiz/probe option schema — strictly NO `description` field (learnharness
 * owner ruling: descriptions leak correctness and allow elimination).
 */
export const QuizOptionSchema = z
  .object({
    label: z.string().trim().min(1, "Option label is required."),
    value: z.string().trim().min(1).optional(),
  })
  .strict();

const QuizBaseShape = {
  question: z.string().trim().min(1, "Question is required."),
  options: z.array(QuizOptionSchema).min(2, "At least 2 options are required."),
  multiSelect: z.boolean().optional(),
  explanation: z.string().trim().min(1, "Explanation is required."),
  correctAnswer: z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]),
  details: z.string().optional(),
};

function attachQuizRefinements<
  T extends z.ZodType<{
    options: ReadonlyArray<{ label: string; value?: string | undefined }>;
    correctAnswer: string | string[];
    multiSelect?: boolean | undefined;
  }>,
>(schema: T) {
  return schema.superRefine((data, ctx) => {
    const problems = quizInputProblems(data);
    for (const problem of problems) {
      ctx.addIssue({
        code: "custom",
        message: problem,
      });
    }
  });
}

/** Prober MC quizzing tool: NO `role` and NO `nodeId`. */
export const ProbeInputSchema = attachQuizRefinements(z.object(QuizBaseShape).strict());

/** Prober free-recall quizzing tool: NO `role` and NO `nodeId`. */
export const RecallInputSchema = z
  .object({
    question: z.string().trim().min(1, "Question is required."),
    correctAnswer: z
      .string()
      .trim()
      .min(1, "correctAnswer is required — commit to the full answer before posing."),
    details: z.string().optional(),
  })
  .strict();

/** Prober phase-transition tool (`probe_done`). */
export const ProbeStrandSchema = z.object({
  strand: z.string().trim().min(1, "Strand name is required."),
  assessment: z.string().trim().min(1, "Strand assessment is required."),
});

export const ProbeAssessmentSchema = z.object({
  strands: z.array(ProbeStrandSchema).min(1, "At least one dependency strand is required."),
  summary: z.string().trim().min(1).optional(),
});

export const ProbeDoneInputSchema = z.object({
  assessment: ProbeAssessmentSchema,
});

/** Teacher plan authoring tool (`plan_init`). */
export const PlanInitInputSchema = z.object({
  mermaid: z.string().trim().min(1, "A mermaid graph block is required."),
});

/** Teacher MC quizzing tool: REQUIRES `role` ("predict" | "check") AND `nodeId`. */
export const QuizInputSchema = attachQuizRefinements(
  z
    .object({
      role: QuestionRoleSchema,
      nodeId: z.string().trim().min(1, "nodeId is required for teacher quizzes."),
      ...QuizBaseShape,
    })
    .strict()
);

/** Teacher free-recall quizzing tool: REQUIRES `role` ("predict" | "check") AND `nodeId`. */
export const ExplainInputSchema = z
  .object({
    role: QuestionRoleSchema,
    nodeId: z.string().trim().min(1, "nodeId is required for teacher explain questions."),
    question: z.string().trim().min(1, "Question is required."),
    correctAnswer: z
      .string()
      .trim()
      .min(1, "correctAnswer is required — commit to the full answer before posing."),
    details: z.string().optional(),
  })
  .strict();

/** Practice pose tool (`problem`): commits `modelSolution` BEFORE posing. */
export const ProblemInputSchema = z
  .object({
    statement: z.string().trim().min(1, "Problem statement is required."),
    mode: PracticeDemandModeSchema,
    target: z.array(z.string().trim().min(1)).min(1).optional(),
    modelSolution: z
      .string()
      .trim()
      .min(1, "modelSolution is required — commit the full solution before posing."),
  })
  .strict();

/** Practice conclude tool (`conclude`): reveals committed solution and pauses. */
export const ConcludeInputSchema = z
  .object({
    outcome: ConcludeOutcomeSchema,
    verdict: z.string().trim().min(1, "Verdict is required."),
    rung: ConcludeRungSchema.nullable(),
    missClass: ConcludeMissClassSchema.nullable(),
    retest: z.boolean(),
  })
  .strict();

/** /diagnose verdict tool (`diagnose_verdict`): ends the probe and hands off to teaching. */
export const DiagnoseVerdictInputSchema = z
  .object({
    verified: z
      .array(z.string().trim().min(1).max(300))
      .max(12, "List at most 12 verified concepts."),
    gap: z
      .string()
      .trim()
      .min(1, "gap is required — name the single missing prerequisite or sub-concept.")
      .max(500),
    nextStep: z
      .string()
      .trim()
      .min(1, "nextStep is required — say where teaching starts.")
      .max(800),
  })
  .strict();

// ─── Tool Output & Session State Schemas ─────────────────────────────────────

export const TeachingPracticeToolResultSchema = z.object({
  ok: z.boolean(),
  tool: TeachingPracticeToolNameSchema,
  terminateTurn: z.boolean().optional(),
  text: z.string(),
  error: z.string().optional(),
  details: z.record(z.string(), z.unknown()).optional(),
});

export const TeachingPlanNodeSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
});

export const TeachingPlanEdgeSchema = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
});

export const TeachingPlanTreeSchema = z.object({
  nodes: z.array(TeachingPlanNodeSchema),
  edges: z.array(TeachingPlanEdgeSchema),
});

export const ActivePracticeProblemSchema = z.object({
  id: z.string().min(1),
  statement: z.string().min(1),
  mode: PracticeDemandModeSchema,
  target: z.array(z.string().min(1)).optional(),
  modelSolution: z.string().min(1),
  posedAt: z.number().int().nonnegative(),
});

export const ConcludedPracticeProblemSchema = z.object({
  problemId: z.string().min(1),
  statement: z.string().min(1),
  modelSolution: z.string().min(1),
  outcome: ConcludeOutcomeSchema,
  verdict: z.string().min(1),
  rung: ConcludeRungSchema.nullable(),
  missClass: ConcludeMissClassSchema.nullable(),
  retest: z.boolean(),
  concludedAt: z.number().int().nonnegative(),
});

export const DiagnosticRoadmapAnchorSchema = z.object({
  roadmapId: z.string().min(1).max(200),
  roadmapTitle: z.string().max(300).optional(),
  nodeId: z.string().min(1).max(200),
  nodeTitle: z.string().min(1).max(300),
  stageContext: z.string().max(500).optional(),
  previousNodeTitles: z.array(z.string().max(300)).max(10).optional(),
  nextNodeTitles: z.array(z.string().max(300)).max(10).optional(),
});

export const DiagnosticCheckSchema = z.object({
  questionId: z.string().min(1).max(200),
  question: z.string().min(1),
  correct: z.boolean().nullable(),
  dontKnow: z.boolean(),
});

export const ReadinessVerdictSchema = z.object({
  verified: z.array(z.string().min(1).max(300)).max(12),
  gap: z.string().min(1).max(500),
  nextStep: z.string().min(1).max(800),
});

export const DiagnosticSessionStateSchema = z.object({
  roadmapLookedUp: z.boolean(),
  anchor: DiagnosticRoadmapAnchorSchema.optional(),
  anchorConfirmed: z.boolean().optional(),
  posedCount: z.number().int().nonnegative(),
  checks: z.array(DiagnosticCheckSchema).max(DIAGNOSE_MAX_QUESTIONS),
  verdict: ReadinessVerdictSchema.optional(),
});

/** Learner-safe /diagnose progress: no questions, no answer keys. */
export const DiagnosticProgressMetadataSchema = z
  .object({
    anchor: DiagnosticRoadmapAnchorSchema.optional(),
    asked: z.number().int().nonnegative(),
    answered: z.number().int().nonnegative(),
    maxQuestions: z.number().int().positive(),
    verdict: ReadinessVerdictSchema.optional(),
  })
  .strict();

export const TeachingPracticeSessionStateSchema = z.object({
  conversationId: z.string().min(1),
  mode: ChatModeSchema,
  teachingPhase: TeachingPhaseSchema,
  topic: z.string().optional(),
  probeDone: z.boolean(),
  probeAssessment: ProbeAssessmentSchema.optional(),
  planTree: TeachingPlanTreeSchema.optional(),
  currentPlanNodeId: z.string().optional(),
  visitedPlanNodeIds: z.array(z.string()),
  activeProblem: ActivePracticeProblemSchema.nullable(),
  concludePaused: z.boolean(),
  lastConcludedProblem: ConcludedPracticeProblemSchema.nullable(),
  hasOpenQuestion: z.boolean(),
  openQuestion: z.lazy(() => StoredQuestionCardSchema).optional(),
  diagnostic: DiagnosticSessionStateSchema.optional(),
  updatedAt: z.number().int().nonnegative(),
});

/** Released after the learner answers: the server's grade plus the committed answer. */
export const AnsweredQuestionRevealSchema = z
  .object({
    id: z.string().min(1).max(200),
    /** null when the answer is free text and the model judges it. */
    correct: z.boolean().nullable(),
    dontKnow: z.boolean(),
    correctAnswer: z.union([z.string(), z.array(z.string())]),
    explanation: z.string().optional(),
  })
  .strict();

const LearnerQuestionCardBaseSchema = z.object({
  id: z.string().min(1).max(200),
  role: QuestionRoleSchema.optional(),
  nodeId: z.string().max(200).optional(),
  question: z.string().min(1),
  details: z.string().optional(),
});

/** Learner-safe question card: never carries correctAnswer or explanation. */
export const LearnerQuestionCardSchema = z.union([
  LearnerQuestionCardBaseSchema.extend({
    kind: z.enum(["quiz", "probe"]),
    options: z.array(z.object({ label: z.string(), value: z.string() })),
    multiSelect: z.boolean().optional(),
  }).strict(),
  LearnerQuestionCardBaseSchema.extend({ kind: z.enum(["explain", "recall"]) }).strict(),
]);

/** Learner-safe practice problem card: never carries modelSolution. */
export const LearnerPracticeProblemCardSchema = z
  .object({
    id: z.string().min(1).max(200),
    statement: z.string().min(1),
    mode: PracticeDemandModeSchema,
    target: z.array(z.string().min(1)).optional(),
  })
  .strict();

/** Server-only stored question: the learner card plus its committed answer. */
const StoredQuestionCardSchema = z.union([
  LearnerQuestionCardBaseSchema.extend({
    kind: z.enum(["quiz", "probe"]),
    options: z.array(z.object({ label: z.string(), value: z.string() })),
    multiSelect: z.boolean().optional(),
    explanation: z.string(),
    correctAnswer: z.union([z.string(), z.array(z.string())]),
  }),
  LearnerQuestionCardBaseSchema.extend({
    kind: z.enum(["explain", "recall"]),
    correctAnswer: z.string(),
  }),
]);

export const TeachingPracticeMetadataSchema = z.object({
  mode: ChatModeSchema,
  phase: TeachingPhaseSchema.optional(),
  topic: z.string().max(500).optional(),
  concludePaused: z.boolean().optional(),
  activeProblemId: z.string().max(200).optional(),
  currentPlanNodeId: z.string().max(200).optional(),
  openQuestion: LearnerQuestionCardSchema.optional(),
  answeredQuestion: AnsweredQuestionRevealSchema.optional(),
  plan: TeachingPlanTreeSchema.optional(),
  visitedPlanNodeIds: z.array(z.string().max(200)).max(500).optional(),
  activeProblem: LearnerPracticeProblemCardSchema.optional(),
  lastConcludedProblem: ConcludedPracticeProblemSchema.optional(),
  diagnostic: DiagnosticProgressMetadataSchema.optional(),
});

export const QuestionAnswerSubmissionSchema = z.object({
  questionId: z.string().trim().min(1),
  kind: z.enum(["quiz", "probe", "explain", "recall"]),
  dontKnow: z.boolean().optional(),
  values: z.array(z.string()).optional(),
  text: z.string().optional(),
  thinking: z.string().optional(),
  readingThinking: z.string().optional(),
  confidence: z.number().min(0).max(100).optional(),
});

export const PracticeAttemptSubmissionSchema = z.object({
  problemId: z.string().trim().min(1),
  text: z.string().optional(),
  dontKnow: z.boolean().optional(),
});

export type SlashCommandPayload = z.infer<typeof SlashCommandPayloadSchema>;
export type ProbeInput = z.infer<typeof ProbeInputSchema>;
export type RecallInput = z.infer<typeof RecallInputSchema>;
export type ProbeDoneInput = z.infer<typeof ProbeDoneInputSchema>;
export type PlanInitInput = z.infer<typeof PlanInitInputSchema>;
export type QuizInput = z.infer<typeof QuizInputSchema>;
export type ExplainInput = z.infer<typeof ExplainInputSchema>;
export type ProblemInput = z.infer<typeof ProblemInputSchema>;
export type ConcludeInput = z.infer<typeof ConcludeInputSchema>;
export type DiagnoseVerdictInput = z.infer<typeof DiagnoseVerdictInputSchema>;
export type TeachingPracticeToolResult = z.infer<typeof TeachingPracticeToolResultSchema>;
export type QuestionAnswerSubmission = z.infer<typeof QuestionAnswerSubmissionSchema>;
export type PracticeAttemptSubmission = z.infer<typeof PracticeAttemptSubmissionSchema>;
