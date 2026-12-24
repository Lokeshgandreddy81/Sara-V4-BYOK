import type {
  ChatRequest,
  CodingChallengeMetadata,
  CodingSlashCommandPayload,
  DebugLabMetadata,
  DebugLabSlashCommandPayload,
  FlashcardsMetadata,
  FlashcardsSlashCommandPayload,
  ParsedSlashCommand,
  PromptAgent,
  SideChatMetadata,
  SideChatOriginMode,
  SqlLabMetadata,
  SqlSlashCommandPayload,
  TeachbackMetadata,
  TeachbackSlashCommandPayload,
  TeachingPracticeMetadata,
  TeachingPracticeSessionState,
  AnsweredQuestionReveal,
  PracticeAttemptSubmission,
  QuestionAnswerSubmission,
} from "@charan-interiors/contracts";
import { composeTeachingPracticePrompt } from "../prompts/teaching-practice/index.js";
import { formatPracticeAttemptForModel, gradeQuestionAnswer } from "./teachingPracticeGrading.js";
import {
  CodingChallengeStore,
  codingChallengeStore,
  getCodingChallengeSystemPrompt,
  getCodingChallengeToolDefinitions,
  type CodingAnthropicToolDefinition,
} from "./codingChallengesTools.js";
import {
  DebugLabStore,
  debugLabStore,
  getDebugLabSystemPrompt,
  getDebugLabToolDefinitions,
  type DebugLabAnthropicToolDefinition,
} from "./debugLabTools.js";
import {
  TeachbackSessionStore,
  teachbackSessionStore,
  getTeachbackSystemPrompt,
  getTeachbackToolDefinitions,
  type TeachbackAnthropicToolDefinition,
} from "./teachbackTools.js";
import {
  SqlLabStore,
  sqlLabStore,
  getSqlLabSystemPrompt,
  getSqlLabToolDefinitions,
  type SqlLabAnthropicToolDefinition,
} from "./sqlLabTools.js";
import { FlashcardsStore, flashcardsStore } from "./flashcardsStore.js";
import {
  composeFlashcardSessionSystemPrompt,
  getFlashcardsToolDefinitions,
  type FlashcardsAnthropicToolDefinition,
} from "./flashcardsTools.js";
import {
  TeachingPracticeSessionStore,
  getActivePromptAgent,
  teachingPracticeSessionStore,
  toTeachingPracticeMetadata,
} from "./teachingPracticeState.js";
import { getTeachingPracticeToolDefinitions } from "./teachingPracticeTools.js";
import {
  formatDiagnoseTargetForModel,
  formatDiagnosticProgressForModel,
  getDiagnoseLoopToolDefinitions,
  seedDiagnoseAnchorFromRequest,
  type TeachingPracticeLoopTool,
} from "./diagnoseSession.js";
import {
  resolveSideChatTurn as resolveSideChatTurnCore,
  type SideChatHistoryInputMessage,
  type SideModelTurn,
} from "./sideChat.js";

const SLASH_COMMAND_RE = /^\/(teaching|practice|diagnose)(?:\s+([\s\S]*))?$/i;
/** "Am I ready for X?" and close variants: start-anchored so ordinary chat never enters /diagnose. */
const READINESS_CHECK_RE =
  /^(?:am\s+i\s+ready\s+(?:for|to\s+(?:learn|start|tackle))|(?:can\s+you\s+)?check\s+(?:my\s+)?readiness\s+(?:for|on|in)|diagnose\s+my\s+(?:readiness|knowledge|level|understanding)\s+(?:for|of|on|in))\s+([\s\S]+?)[\s?.!]*$/i;
const FLASHCARDS_SLASH_COMMAND_RE = /^\/flashcards(?:\s+([\s\S]*))?$/i;
const CODING_SLASH_COMMAND_RE = /^\/coding(?:\s+([\s\S]*))?$/i;
const DEBUG_SLASH_COMMAND_RE = /^\/debug(?:\s+([\s\S]*))?$/i;
const TEACHBACK_SLASH_COMMAND_RE = /^\/teachback(?:\s+([\s\S]*))?$/i;
const SQL_SLASH_COMMAND_RE = /^\/sql(?:\s+([\s\S]*))?$/i;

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

/**
 * Parse `/flashcards [topic]` from the start of a user turn.
 * Returns null if the message does not start with `/flashcards`.
 */
export function parseFlashcardsSlashCommand(input: string): FlashcardsSlashCommandPayload | null {
  const trimmed = input.trim();
  const match = FLASHCARDS_SLASH_COMMAND_RE.exec(trimmed);
  if (!match) return null;
  const topic = (match[1] ?? "").trim();
  return {
    command: "flashcards",
    mode: "flashcards",
    topic,
    rawInput: input,
  };
}

/**
 * Parse `/coding [topic]` from the start of a user turn.
 * Returns null if the message does not start with `/coding`.
 */
export function parseCodingSlashCommand(input: string): CodingSlashCommandPayload | null {
  const trimmed = input.trim();
  const match = CODING_SLASH_COMMAND_RE.exec(trimmed);
  if (!match) return null;
  const topic = (match[1] ?? "").trim();
  return {
    command: "coding",
    ...(topic ? { topic } : {}),
  };
}

/**
 * Parse `/debug [topic]` from the start of a user turn.
 * Returns null if the message does not start with `/debug`.
 */
export function parseDebugSlashCommand(input: string): DebugLabSlashCommandPayload | null {
  const trimmed = input.trim();
  const match = DEBUG_SLASH_COMMAND_RE.exec(trimmed);
  if (!match) return null;
  const topic = (match[1] ?? "").trim();
  return {
    command: "debug",
    ...(topic ? { topic } : {}),
  };
}

/**
 * Parse `/teachback [topic]` from the start of a user turn.
 * Returns null if the message does not start with `/teachback`.
 */
export function parseTeachbackSlashCommand(input: string): TeachbackSlashCommandPayload | null {
  const trimmed = input.trim();
  const match = TEACHBACK_SLASH_COMMAND_RE.exec(trimmed);
  if (!match) return null;
  const topic = (match[1] ?? "").trim();
  return {
    command: "teachback",
    ...(topic ? { topic } : {}),
  };
}

/**
 * Parse `/sql [topic]` from the start of a user turn.
 * Returns null if the message does not start with `/sql`.
 */
export function parseSqlSlashCommand(input: string): SqlSlashCommandPayload | null {
  const trimmed = input.trim();
  const match = SQL_SLASH_COMMAND_RE.exec(trimmed);
  if (!match) return null;
  const topic = (match[1] ?? "").trim();
  return {
    command: "sql",
    ...(topic ? { topic } : {}),
  };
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
  requestedMode?: NonNullable<ChatRequest["chatMode"]> | undefined;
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
  store?: TeachingPracticeSessionStore | undefined;
}

export interface ResolvedTeachingPracticeTurn {
  active: boolean;
  activeAgent: PromptAgent | null;
  state: TeachingPracticeSessionState;
  metadata?: TeachingPracticeMetadata | undefined;
  systemPrompt?: string | undefined;
  tools: TeachingPracticeLoopTool[];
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
 * 3. Compose the active prompt pipeline (`prober`, `teacher`, or `practice`) and
 *    phase-scoped tool definitions.
 */
export function resolveTeachingPracticeTurn(
  params: ResolveTeachingPracticeTurnParams
): ResolvedTeachingPracticeTurn {
  const store = params.store ?? teachingPracticeSessionStore;

  if (
    params.requestedMode === "flashcards" ||
    params.requestedMode === "coding" ||
    params.requestedMode === "notes" ||
    params.requestedMode === "draw" ||
    params.requestedMode === "side" ||
    params.requestedMode === "debug" ||
    params.requestedMode === "teachback" ||
    params.requestedMode === "sql" ||
    parseFlashcardsSlashCommand(params.latestUserMessage) !== null ||
    parseCodingSlashCommand(params.latestUserMessage) !== null ||
    parseDebugSlashCommand(params.latestUserMessage) !== null ||
    parseTeachbackSlashCommand(params.latestUserMessage) !== null ||
    parseSqlSlashCommand(params.latestUserMessage) !== null
  ) {
    return {
      active: false,
      activeAgent: null,
      state: store.getOrCreate(params.conversationId),
      tools: [],
      parsedCommand: null,
    };
  }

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
      tools: [],
      parsedCommand: null,
      // Confirms an explicit exit so the client can drop the mode pill.
      ...(params.requestedMode === "default"
        ? { metadata: toTeachingPracticeMetadata(state) }
        : {}),
    };
  }

  const systemPrompt = composeTeachingPracticePrompt(activeAgent, { notationBlocks: true });
  const tools: TeachingPracticeLoopTool[] =
    activeAgent === "diagnoser"
      ? getDiagnoseLoopToolDefinitions()
      : getTeachingPracticeToolDefinitions(activeAgent);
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
    systemPrompt,
    tools,
    parsedCommand,
    ...(graded ? { answeredQuestion: graded.reveal } : {}),
    ...(answerForModel ? { answerForModel } : {}),
  };
}

export interface ResolveFlashcardsTurnParams {
  conversationId: string;
  ownerId?: string | undefined;
  latestUserMessage: string;
  requestedMode?: NonNullable<ChatRequest["chatMode"]> | undefined;
  store?: FlashcardsStore | undefined;
  now?: number | undefined;
}

export interface ResolvedFlashcardsTurn {
  active: boolean;
  parsedCommand: FlashcardsSlashCommandPayload | null;
  systemPrompt?: string | undefined;
  tools: FlashcardsAnthropicToolDefinition[];
  metadata?: FlashcardsMetadata | undefined;
}

/**
 * Resolve the `/flashcards` pipeline for a chat turn:
 * 1. Detect `/flashcards [topic]` slash command or explicit `chatMode === "flashcards"`.
 * 2. Look up any existing conversation deck to surface live due/total counts.
 * 3. Compose the flashcards system prompt (verbatim LearnHarness card-writing doctrine)
 *    and register `generate_flashcards` + `review_flashcard` tool definitions.
 */
export function resolveFlashcardsTurn(params: ResolveFlashcardsTurnParams): ResolvedFlashcardsTurn {
  if (
    params.requestedMode === "coding" ||
    params.requestedMode === "debug" ||
    params.requestedMode === "teachback" ||
    params.requestedMode === "sql" ||
    params.requestedMode === "side" ||
    parseCodingSlashCommand(params.latestUserMessage) !== null ||
    parseDebugSlashCommand(params.latestUserMessage) !== null ||
    parseTeachbackSlashCommand(params.latestUserMessage) !== null ||
    parseSqlSlashCommand(params.latestUserMessage) !== null
  ) {
    return {
      active: false,
      parsedCommand: null,
      tools: [],
    };
  }

  const parsedCommand = parseFlashcardsSlashCommand(params.latestUserMessage);
  const isActive = parsedCommand !== null || params.requestedMode === "flashcards";
  if (!isActive) {
    return {
      active: false,
      parsedCommand: null,
      tools: [],
    };
  }

  const store = params.store ?? flashcardsStore;
  const ownerId = params.ownerId ?? "dev-user";
  const existingDeck = store.findDeckByConversation(params.conversationId, ownerId);
  const stats = existingDeck ? store.getDeckStats(existingDeck.id, params.now) : undefined;
  const topic = parsedCommand?.topic || existingDeck?.topic || undefined;

  const metadata: FlashcardsMetadata = {
    mode: "flashcards",
    ...(existingDeck ? { deckId: existingDeck.id, deckTitle: existingDeck.title } : {}),
    ...(topic ? { topic } : {}),
    ...(stats ? { dueCount: stats.dueNow, totalCards: stats.totalCards } : {}),
  };

  return {
    active: true,
    parsedCommand,
    systemPrompt: composeFlashcardSessionSystemPrompt(topic),
    tools: getFlashcardsToolDefinitions(),
    metadata,
  };
}

export interface ResolveCodingTurnParams {
  conversationId: string;
  latestUserMessage: string;
  requestedMode?: NonNullable<ChatRequest["chatMode"]> | undefined;
  store?: CodingChallengeStore | undefined;
}

export interface ResolvedCodingTurn {
  active: boolean;
  parsedCommand: CodingSlashCommandPayload | null;
  systemPrompt?: string | undefined;
  tools: CodingAnthropicToolDefinition[];
  metadata?: CodingChallengeMetadata | undefined;
}

/**
 * Resolve the `/coding` pipeline for a chat turn:
 * 1. Detect `/coding [topic]` slash command or explicit `chatMode === "coding"`.
 * 2. Look up any active coding challenge for the conversation to populate pill metadata.
 * 3. Compose the LearnHarness-aligned coding challenge system prompt and register
 *    `pose_coding_challenge` + `grade_coding_submission` tool definitions.
 */
export function resolveCodingTurn(params: ResolveCodingTurnParams): ResolvedCodingTurn {
  if (
    params.requestedMode === "side" ||
    params.requestedMode === "debug" ||
    params.requestedMode === "teachback" ||
    params.requestedMode === "sql" ||
    parseDebugSlashCommand(params.latestUserMessage) !== null ||
    parseTeachbackSlashCommand(params.latestUserMessage) !== null ||
    parseSqlSlashCommand(params.latestUserMessage) !== null
  ) {
    return {
      active: false,
      parsedCommand: null,
      tools: [],
    };
  }

  const parsedCommand = parseCodingSlashCommand(params.latestUserMessage);
  const isActive = parsedCommand !== null || params.requestedMode === "coding";
  if (!isActive) {
    return {
      active: false,
      parsedCommand: null,
      tools: [],
    };
  }

  const store = params.store ?? codingChallengeStore;
  const topic = parsedCommand?.topic || undefined;
  const metadata = store.getActiveMetadataForConversation(params.conversationId, topic);

  const systemPrompt = topic
    ? `${getCodingChallengeSystemPrompt()}\n\nRequested topic / focus: ${topic}`
    : getCodingChallengeSystemPrompt();

  return {
    active: true,
    parsedCommand,
    systemPrompt,
    tools: getCodingChallengeToolDefinitions(),
    metadata,
  };
}

export interface ResolveDebugTurnParams {
  conversationId: string;
  latestUserMessage: string;
  requestedMode?: NonNullable<ChatRequest["chatMode"]> | undefined;
  store?: DebugLabStore | undefined;
}

export interface ResolvedDebugTurn {
  active: boolean;
  parsedCommand: DebugLabSlashCommandPayload | null;
  systemPrompt?: string | undefined;
  tools: DebugLabAnthropicToolDefinition[];
  metadata?: DebugLabMetadata | undefined;
}

/**
 * Resolve the `/debug` pipeline for a chat turn:
 * 1. Detect `/debug [topic]` slash command or explicit `chatMode === "debug"`.
 * 2. Look up any active debug lab challenge for the conversation.
 * 3. Compose the debug lab system prompt and register debug lab tool definitions.
 */
export function resolveDebugTurn(params: ResolveDebugTurnParams): ResolvedDebugTurn {
  if (params.requestedMode === "side") {
    return { active: false, parsedCommand: null, tools: [] };
  }
  const parsedCommand = parseDebugSlashCommand(params.latestUserMessage);
  const isActive = parsedCommand !== null || params.requestedMode === "debug";
  if (!isActive) {
    return { active: false, parsedCommand: null, tools: [] };
  }
  const store = params.store ?? debugLabStore;
  const topic = parsedCommand?.topic || undefined;
  const metadata = store.getActiveMetadataForConversation(params.conversationId, topic);
  return {
    active: true,
    parsedCommand,
    systemPrompt: getDebugLabSystemPrompt(topic),
    tools: getDebugLabToolDefinitions(),
    metadata,
  };
}

export interface ResolveTeachbackTurnParams {
  conversationId: string;
  latestUserMessage: string;
  requestedMode?: NonNullable<ChatRequest["chatMode"]> | undefined;
  store?: TeachbackSessionStore | undefined;
}

export interface ResolvedTeachbackTurn {
  active: boolean;
  parsedCommand: TeachbackSlashCommandPayload | null;
  systemPrompt?: string | undefined;
  tools: TeachbackAnthropicToolDefinition[];
  metadata?: TeachbackMetadata | undefined;
}

/**
 * Resolve the `/teachback` pipeline for a chat turn:
 * 1. Detect `/teachback [topic]` slash command or explicit `chatMode === "teachback"`.
 * 2. Look up any active teach-back session state for the conversation.
 * 3. Compose the Feynman teach-back system prompt and register teach-back tool definitions.
 */
export function resolveTeachbackTurn(params: ResolveTeachbackTurnParams): ResolvedTeachbackTurn {
  if (params.requestedMode === "side") {
    return { active: false, parsedCommand: null, tools: [] };
  }
  const parsedCommand = parseTeachbackSlashCommand(params.latestUserMessage);
  const isActive = parsedCommand !== null || params.requestedMode === "teachback";
  if (!isActive) {
    return { active: false, parsedCommand: null, tools: [] };
  }
  const store = params.store ?? teachbackSessionStore;
  const topic = parsedCommand?.topic || undefined;
  const state = store.getByConversation(params.conversationId);
  const metadata = store.getActiveMetadataForConversation(params.conversationId, topic);
  return {
    active: true,
    parsedCommand,
    systemPrompt: getTeachbackSystemPrompt(state, topic),
    tools: getTeachbackToolDefinitions(),
    metadata,
  };
}

export interface ResolveSqlTurnParams {
  conversationId: string;
  latestUserMessage: string;
  requestedMode?: NonNullable<ChatRequest["chatMode"]> | undefined;
  store?: SqlLabStore | undefined;
}

export interface ResolvedSqlTurn {
  active: boolean;
  parsedCommand: SqlSlashCommandPayload | null;
  systemPrompt?: string | undefined;
  tools: SqlLabAnthropicToolDefinition[];
  metadata?: SqlLabMetadata | undefined;
}

/**
 * Resolve the `/sql` pipeline for a chat turn:
 * 1. Detect `/sql [topic]` slash command or explicit `chatMode === "sql"`.
 * 2. Look up any active SQL lab challenge for the conversation.
 * 3. Compose the SQL lab system prompt and register SQL lab tool definitions.
 */
export function resolveSqlTurn(params: ResolveSqlTurnParams): ResolvedSqlTurn {
  if (params.requestedMode === "side") {
    return { active: false, parsedCommand: null, tools: [] };
  }
  const parsedCommand = parseSqlSlashCommand(params.latestUserMessage);
  const isActive = parsedCommand !== null || params.requestedMode === "sql";
  if (!isActive) {
    return { active: false, parsedCommand: null, tools: [] };
  }
  const store = params.store ?? sqlLabStore;
  const topic = parsedCommand?.topic || undefined;
  const metadata = store.getActiveMetadataForConversation(params.conversationId, topic);
  return {
    active: true,
    parsedCommand,
    systemPrompt: getSqlLabSystemPrompt(topic),
    tools: getSqlLabToolDefinitions(),
    metadata,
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

/** Prefix for a mode that cannot run on this request; the text after it is shown to the user. */
export const MODE_UNAVAILABLE_PREFIX = "MODE_UNAVAILABLE:";

/**
 * /teaching, /practice and /diagnose only work through tools (questions, plan, problems). Returns the
 * reason this request cannot run them, or null when it can, so the learner gets a clear
 * message instead of a prompt that asks for tools the model was never given.
 */
/**
 * Undoes a mode this turn entered when the turn cannot run it. The learner is shown why, and their
 * next message is plain chat again instead of failing the same way until they type /exit.
 * A mode that was already active is kept, so switching back to a capable model resumes it.
 */
export function releaseUnavailableTeachingPracticeTurn(
  turn: ResolvedTeachingPracticeTurn,
  conversationId: string,
  store: TeachingPracticeSessionStore = teachingPracticeSessionStore
): void {
  if (turn.parsedCommand) store.resetToDefaultMode(conversationId);
}

export function teachingPracticeUnavailableReason(params: {
  mode: "teaching" | "practice" | "diagnose";
  hasConversation: boolean;
  hasApiKey: boolean;
  modelSupportsTools: boolean;
}): string | null {
  const name =
    params.mode === "teaching" ? "Teaching" : params.mode === "diagnose" ? "Diagnose" : "Practice";
  if (!params.hasApiKey) {
    return `${name} mode needs your own API key for this provider. Add it in Customize → Providers, then send your message again.`;
  }
  if (!params.modelSupportsTools) {
    return `${name} mode needs a model that can use tools, and this one can't. Choose another model, then send your message again.`;
  }
  if (!params.hasConversation) {
    return `${name} mode needs a saved conversation. Turn off the temporary chat, then send your message again.`;
  }
  return null;
}
