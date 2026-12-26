import type {
  AnsweredQuestionReveal,
  ChatMode,
  ChatRequest,
  ParsedSlashCommand,
  PracticeAttemptSubmission,
  PromptAgent,
  QuestionAnswerSubmission,
  SideChatMetadata,
  SideChatOriginMode,
  TeachingPracticeMetadata,
  TeachingPracticeSessionState,
} from "@charan-interiors/contracts";
import {
  formatDiagnoseTargetForModel,
  formatDiagnosticProgressForModel,
  seedDiagnoseAnchorFromRequest,
} from "./diagnoseSession.js";
import {
  resolveSideChatTurn as resolveSideChatTurnCore,
  type SideChatHistoryInputMessage,
  type SideModelTurn,
} from "./sideChat.js";
import { formatPracticeAttemptForModel, gradeQuestionAnswer } from "./teachingPracticeGrading.js";
import {
  getActivePromptAgent,
  toTeachingPracticeMetadata,
  type TeachingPracticeSessionStore,
} from "./teachingPracticeState.js";

/** The study modes that set exercises or cards; a lesson has a state machine of its own. */
export type ExerciseMode = "flashcards" | "coding" | "debug" | "teachback" | "sql";

const SLASH_COMMAND_RE = /^\/(teaching|practice|diagnose)(?:\s+([\s\S]*))?$/i;
/** "Am I ready for X?" and close variants: start-anchored so ordinary chat never enters /diagnose. */
const READINESS_CHECK_RE =
  /^(?:am\s+i\s+ready\s+(?:for|to\s+(?:learn|start|tackle))|(?:can\s+you\s+)?check\s+(?:my\s+)?readiness\s+(?:for|on|in)|diagnose\s+my\s+(?:readiness|knowledge|level|understanding)\s+(?:for|of|on|in))\s+([\s\S]+?)[\s?.!]*$/i;
const EXERCISE_COMMAND_RE = /^\/(flashcards|coding|debug|teachback|sql)(?:\s+([\s\S]*))?$/i;

const EXPLICIT_PRACTICE_ADVANCE_PATTERNS: readonly RegExp[] = [
  /^(?:next|next\s+problem|continue|ready|proceed|go\s+on|move\s+on|keep\s+going|another|another\s+problem|one\s+more)(?:[.!?\s]*)$/i,
  /^(?:let'?s\s+(?:continue|move\s+on|do\s+another|go\s+next)|give\s+me\s+(?:another|the\s+next)(?:\s+problem)?|i'?m\s+ready(?:\s+for\s+the\s+next)?)(?:[.!?\s]*)$/i,
];

/**
 * Parse `/teaching [topic]`, `/practice [topic]` or `/diagnose [topic]` from the start of a user turn.
 * Returns null if the message does not start with a supported teaching/practice slash command.
 */
export function parseTeachingPracticeSlashCommand(input: string): ParsedSlashCommand | null {
  const trimmed = input.trim();
  const match = SLASH_COMMAND_RE.exec(trimmed);
  if (!match) return null;
  const rawCmd = match[1]?.toLowerCase();
  if (rawCmd !== "teaching" && rawCmd !== "practice" && rawCmd !== "diagnose") return null;
  const topic = (match[2] ?? "").trim();
  return {
    command: rawCmd,
    mode: rawCmd,
    topic,
    rawInput: input,
  };
}

/**
 * Parse an explicit readiness check ("Am I ready for Kubernetes?") as `/diagnose <topic>`.
 * Returns null for anything else.
 */
export function parseReadinessCheckIntent(input: string): ParsedSlashCommand | null {
  const match = READINESS_CHECK_RE.exec(input.trim());
  const topic = match?.[1]?.trim();
  if (!topic) return null;
  return { command: "diagnose", mode: "diagnose", topic, rawInput: input };
}

/** Parses `/flashcards`, `/coding`, `/debug`, `/teachback` or `/sql`, each with an optional topic. */
export function parseExerciseCommand(
  input: string
): { mode: ExerciseMode; topic: string | undefined } | null {
  const [, mode, topic] = EXERCISE_COMMAND_RE.exec(input.trim()) ?? [];
  if (!mode) return null;
  return { mode: mode.toLowerCase() as ExerciseMode, topic: topic?.trim() || undefined };
}

/**
 * Detect whether the learner explicitly asked to move on from a post-`conclude`
 * pause in `/practice` mode.
 */
export function isExplicitPracticeAdvanceMessage(input: string): boolean {
  const trimmed = input.trim();
  if (!trimmed) return false;
  return EXPLICIT_PRACTICE_ADVANCE_PATTERNS.some((pattern) => pattern.test(trimmed));
}

export interface ResolveTeachingPracticeTurnParams {
  conversationId: string;
  latestUserMessage: string;
  requestedMode?: ChatMode | undefined;
  /** Structured answer to the open question, from the learner's question card. */
  questionAnswer?: QuestionAnswerSubmission | undefined;
  /** Structured attempt on the active /practice problem, from the learner's problem card. */
  practiceAttempt?: PracticeAttemptSubmission | undefined;
  /**
   * Whether this turn could run the diagnoser's tools (saved conversation, own API key, a
   * tool-capable model). When false, a readiness question is answered as plain chat: entering
   * /diagnose would only fail, and the session would stay stuck in a mode it cannot run.
   */
  toolsAvailable?: boolean | undefined;
  /** The roadmap node a node action was clicked on; seeds the /diagnose anchor when valid. */
  roadmapAnchor?: { roadmapId: string; nodeId: string } | undefined;
  store: TeachingPracticeSessionStore;
}

export interface ResolvedTeachingPracticeTurn {
  active: boolean;
  activeAgent: PromptAgent | null;
  state: TeachingPracticeSessionState;
  metadata?: TeachingPracticeMetadata | undefined;
  parsedCommand: ParsedSlashCommand | null;
  /** The graded answer to the open question, when the learner answered through its card. */
  answeredQuestion?: AnsweredQuestionReveal | undefined;
  /** Replaces the learner's latest message in the model's context with the graded answer. */
  answerForModel?: string | undefined;
}

/**
 * Resolve the active teaching/practice pipeline for a chat turn:
 * 1. Parse `/teaching` or `/practice` slash command (or explicit `chatMode` override).
 * 2. Update the per-conversation state machine cleanly (including clearing
 *    `hasOpenQuestion` on user replies and clearing `concludePaused` ONLY on
 *    explicit learner advance).
 * 3. Say which agent (`prober`, `teacher`, `practice` or `diagnoser`) runs the turn.
 */
export function resolveTeachingPracticeTurn(
  params: ResolveTeachingPracticeTurnParams
): ResolvedTeachingPracticeTurn {
  const { store } = params;

  const parsedCommand =
    parseTeachingPracticeSlashCommand(params.latestUserMessage) ??
    // A readiness question starts /diagnose only from plain chat, never mid-session, and only
    // when the turn can run it.
    (params.requestedMode === undefined &&
    params.toolsAvailable !== false &&
    store.getOrCreate(params.conversationId).mode === "default"
      ? parseReadinessCheckIntent(params.latestUserMessage)
      : null);

  let state: TeachingPracticeSessionState;
  let graded: ReturnType<typeof gradeQuestionAnswer> | undefined;
  let practiceAttemptModelText: string | undefined;
  let diagnosticAnswerModelText: string | undefined;
  let diagnoseTargetModelText: string | undefined;
  if (parsedCommand) {
    state = store.setMode(params.conversationId, parsedCommand.mode, parsedCommand.topic);
    if (state.mode === "diagnose" && params.roadmapAnchor) {
      // A node action names its node by id: anchor there, not on a title search's first hit.
      const anchor = seedDiagnoseAnchorFromRequest(
        params.conversationId,
        params.roadmapAnchor,
        store
      );
      if (anchor) {
        state = store.getOrCreate(params.conversationId);
        diagnoseTargetModelText = `${params.latestUserMessage}\n\n${formatDiagnoseTargetForModel(anchor)}`;
      }
    }
  } else {
    const existing = store.getOrCreate(params.conversationId);
    // A client that missed the verdict turn's metadata still says "diagnose"; the session
    // already moved on to teaching from the gap, so keep it instead of restarting the diagnostic.
    const staleDiagnose =
      params.requestedMode === "diagnose" &&
      existing.mode === "teaching" &&
      Boolean(existing.diagnostic?.verdict);
    if (params.requestedMode && params.requestedMode !== existing.mode && !staleDiagnose) {
      state = store.setMode(params.conversationId, params.requestedMode);
    } else {
      const openQuestion = existing.hasOpenQuestion ? existing.openQuestion : undefined;
      if (openQuestion && params.questionAnswer?.questionId === openQuestion.id) {
        graded = gradeQuestionAnswer(openQuestion, params.questionAnswer);
      }
      state = store.markQuestionAnswered(params.conversationId);
      if (state.mode === "diagnose" && openQuestion) {
        // Any reply closes a diagnostic question: graded through the card, or typed and judged by the model.
        state = store.recordDiagnosticCheck(params.conversationId, {
          questionId: openQuestion.id,
          question: openQuestion.question,
          correct: graded?.reveal.correct ?? null,
          dontKnow: graded?.reveal.dontKnow ?? false,
        }).state;
        if (state.diagnostic) {
          diagnosticAnswerModelText = `${graded?.modelText ?? params.latestUserMessage}\n\n${formatDiagnosticProgressForModel(state.diagnostic)}`;
        }
      }
      if (
        state.mode === "practice" &&
        state.activeProblem &&
        params.practiceAttempt?.problemId === state.activeProblem.id
      ) {
        practiceAttemptModelText = formatPracticeAttemptForModel(
          state.activeProblem,
          params.practiceAttempt
        );
      }
      if (
        state.mode === "practice" &&
        state.concludePaused &&
        isExplicitPracticeAdvanceMessage(params.latestUserMessage)
      ) {
        state = store.clearConcludePause(params.conversationId);
      }
    }
  }

  const activeAgent = getActivePromptAgent(state);
  if (!activeAgent) {
    return {
      active: false,
      activeAgent: null,
      state,
      parsedCommand: null,
      // Confirms an explicit exit so the client can drop the mode pill.
      ...(params.requestedMode === "default"
        ? { metadata: toTeachingPracticeMetadata(state) }
        : {}),
    };
  }

  const answerForModel =
    diagnosticAnswerModelText ??
    graded?.modelText ??
    practiceAttemptModelText ??
    diagnoseTargetModelText;

  return {
    active: true,
    activeAgent,
    state,
    metadata: graded
      ? { ...toTeachingPracticeMetadata(state), answeredQuestion: graded.reveal }
      : toTeachingPracticeMetadata(state),
    parsedCommand,
    ...(graded ? { answeredQuestion: graded.reveal } : {}),
    ...(answerForModel ? { answerForModel } : {}),
  };
}

export interface ResolveSideTurnParams {
  conversationId: string;
  latestUserMessage: string;
  requestedMode?: NonNullable<ChatRequest["chatMode"]> | undefined;
  originMode?: SideChatOriginMode | undefined;
  history?: readonly SideChatHistoryInputMessage[] | undefined;
  quotes?: readonly string[] | undefined;
  anchorMessageId?: string | undefined;
  anchorPassage?: string | undefined;
  activeSessionSnapshot?: unknown;
  now?: string | undefined;
}

export interface ResolvedSideTurn {
  active: boolean;
  systemPrompt?: string | undefined;
  userPrompt?: string | undefined;
  modelTurns: SideModelTurn[];
  tools: readonly never[];
  metadata?: SideChatMetadata | undefined;
  mutatesActivePipelineState: false;
}

/**
 * Resolve the isolated `/side` pane pipeline for a chat turn (explicit `chatMode === "side"`).
 * Strictly read-only & tool-less: NEVER mutates active `/teaching`, `/practice`,
 * `/coding`, or `/flashcards` stores, and redacts hidden
 * `modelSolution` / `referenceSolution` fields from projected context.
 */
export function resolveSideTurn(params: ResolveSideTurnParams): ResolvedSideTurn {
  if (params.requestedMode !== "side") {
    return {
      active: false,
      modelTurns: [],
      tools: [],
      mutatesActivePipelineState: false,
    };
  }

  const question = params.latestUserMessage.trim();
  const resolved = resolveSideChatTurnCore({
    conversationId: params.conversationId,
    question,
    originMode: params.originMode ?? "default",
    history: params.history ?? [],
    quotes: params.quotes,
    anchorMessageId: params.anchorMessageId,
    anchorPassage: params.anchorPassage,
    activeSessionSnapshot: params.activeSessionSnapshot,
    now: params.now,
  });

  return {
    active: true,
    systemPrompt: resolved.systemPrompt,
    userPrompt: resolved.userPrompt,
    modelTurns: resolved.modelTurns,
    tools: [],
    metadata: resolved.metadata,
    mutatesActivePipelineState: false,
  };
}
