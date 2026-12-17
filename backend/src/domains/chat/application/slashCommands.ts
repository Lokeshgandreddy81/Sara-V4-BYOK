import type {
  ChatMode,
  CodingChallengeMetadata,
  CodingSlashCommandPayload,
  DrawingPadMetadata,
  DrawingSlashCommandPayload,
  FlashcardsMetadata,
  FlashcardsSlashCommandPayload,
  ParsedSlashCommand,
  PromptAgent,
  SessionNotesMetadata,
  SessionNotesSlashCommandPayload,
  SideChatMetadata,
  SideChatOriginMode,
  SideChatSlashCommandPayload,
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
import { FlashcardsStore, flashcardsStore } from "./flashcardsStore.js";
import {
  DRAWING_PAD_SYSTEM_PROMPT,
  DrawingPadStore,
  drawingPadStore,
  getDrawingPadToolDefinitions,
  type DrawingPadAnthropicToolDefinition,
} from "./drawingPadTools.js";
import {
  composeFlashcardSessionSystemPrompt,
  getFlashcardsToolDefinitions,
  type FlashcardsAnthropicToolDefinition,
} from "./flashcardsTools.js";
import { SessionNotesStore, sessionNotesStore } from "./sessionNotesStore.js";
import {
  composeSessionNotesSystemPrompt,
  getSessionNotesToolDefinitions,
  type SessionNotesAnthropicToolDefinition,
} from "./sessionNotesTools.js";
import {
  TeachingPracticeSessionStore,
  getActivePromptAgent,
  teachingPracticeSessionStore,
  toTeachingPracticeMetadata,
} from "./teachingPracticeState.js";
import {
  getTeachingPracticeToolDefinitions,
  type TeachingPracticeAnthropicToolDefinition,
} from "./teachingPracticeTools.js";
import {
  resolveSideChatTurn as resolveSideChatTurnCore,
  type SideChatHistoryInputMessage,
  type SideModelTurn,
} from "./sideChat.js";

const SLASH_COMMAND_RE = /^\/(teaching|practice)(?:\s+([\s\S]*))?$/i;
const FLASHCARDS_SLASH_COMMAND_RE = /^\/flashcards(?:\s+([\s\S]*))?$/i;
const CODING_SLASH_COMMAND_RE = /^\/coding(?:\s+([\s\S]*))?$/i;
const NOTES_SLASH_COMMAND_RE = /^\/notes(?:\s+([\s\S]*))?$/i;
const DRAW_SLASH_COMMAND_RE = /^\/draw(?:\s+([\s\S]*))?$/i;
const SIDE_SLASH_COMMAND_RE = /^\/side(?:\s+([\s\S]*))?$/i;

const EXPLICIT_PRACTICE_ADVANCE_PATTERNS: readonly RegExp[] = [
  /^(?:next|next\s+problem|continue|ready|proceed|go\s+on|move\s+on|keep\s+going|another|another\s+problem|one\s+more)(?:[.!?\s]*)$/i,
  /^(?:let'?s\s+(?:continue|move\s+on|do\s+another|go\s+next)|give\s+me\s+(?:another|the\s+next)(?:\s+problem)?|i'?m\s+ready(?:\s+for\s+the\s+next)?)(?:[.!?\s]*)$/i,
];

/**
 * Parse `/teaching [topic]` or `/practice [topic]` from the start of a user turn.
 * Returns null if the message does not start with a supported teaching/practice slash command.
 */
export function parseTeachingPracticeSlashCommand(input: string): ParsedSlashCommand | null {
  const trimmed = input.trim();
  const match = SLASH_COMMAND_RE.exec(trimmed);
  if (!match) return null;
  const rawCmd = match[1]?.toLowerCase();
  if (rawCmd !== "teaching" && rawCmd !== "practice") return null;
  const topic = (match[2] ?? "").trim();
  return {
    command: rawCmd,
    mode: rawCmd,
    topic,
    rawInput: input,
  };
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
 * Parse `/notes [topic]` from the start of a user turn.
 * Returns null if the message does not start with `/notes`.
 */
/**
 * Parse `/draw [prompt]` from the start of a user turn.
 * Returns null if the message does not start with `/draw`.
 */
export function parseDrawSlashCommand(input: string): DrawingSlashCommandPayload | null {
  const trimmed = input.trim();
  const match = DRAW_SLASH_COMMAND_RE.exec(trimmed);
  if (!match) return null;
  const prompt = (match[1] ?? "").trim();
  return {
    command: "draw",
    mode: "draw",
    prompt,
    rawInput: input,
  };
}

export function parseNotesSlashCommand(input: string): SessionNotesSlashCommandPayload | null {
  const trimmed = input.trim();
  const match = NOTES_SLASH_COMMAND_RE.exec(trimmed);
  if (!match) return null;
  const topic = (match[1] ?? "").trim();
  return {
    command: "notes",
    ...(topic ? { topic } : {}),
  };
}

/**
 * Parse `/side [question]` from the start of a user turn.
 * Returns null if the message does not start with `/side`.
 */
export function parseSideSlashCommand(input: string): SideChatSlashCommandPayload | null {
  const trimmed = input.trim();
  const match = SIDE_SLASH_COMMAND_RE.exec(trimmed);
  if (!match) return null;
  const question = (match[1] ?? "").trim();
  return {
    command: "side",
    mode: "side",
    question,
    rawInput: input,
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
  requestedMode?: ChatMode | "flashcards" | "coding" | "notes" | "draw" | "side" | undefined;
  /** Structured answer to the open question, from the learner's question card. */
  questionAnswer?: QuestionAnswerSubmission | undefined;
  /** Structured attempt on the active /practice problem, from the learner's problem card. */
  practiceAttempt?: PracticeAttemptSubmission | undefined;
  store?: TeachingPracticeSessionStore | undefined;
}

export interface ResolvedTeachingPracticeTurn {
  active: boolean;
  activeAgent: PromptAgent | null;
  state: TeachingPracticeSessionState;
  metadata?: TeachingPracticeMetadata | undefined;
  systemPrompt?: string | undefined;
  tools: TeachingPracticeAnthropicToolDefinition[];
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
    parseFlashcardsSlashCommand(params.latestUserMessage) !== null ||
    parseCodingSlashCommand(params.latestUserMessage) !== null ||
    parseNotesSlashCommand(params.latestUserMessage) !== null ||
    parseDrawSlashCommand(params.latestUserMessage) !== null ||
    parseSideSlashCommand(params.latestUserMessage) !== null
  ) {
    return {
      active: false,
      activeAgent: null,
      state: store.getOrCreate(params.conversationId),
      tools: [],
      parsedCommand: null,
    };
  }

  const parsedCommand = parseTeachingPracticeSlashCommand(params.latestUserMessage);

  let state: TeachingPracticeSessionState;
  let graded: ReturnType<typeof gradeQuestionAnswer> | undefined;
  let practiceAttemptModelText: string | undefined;
  if (parsedCommand) {
    state =
      parsedCommand.mode === "teaching"
        ? store.enterTeachingMode(params.conversationId, parsedCommand.topic)
        : store.enterPracticeMode(params.conversationId, parsedCommand.topic);
  } else {
    const existing = store.getOrCreate(params.conversationId);
    if (params.requestedMode && params.requestedMode !== existing.mode) {
      state = store.setMode(params.conversationId, params.requestedMode);
    } else {
      const openQuestion = existing.hasOpenQuestion ? existing.openQuestion : undefined;
      if (openQuestion && params.questionAnswer?.questionId === openQuestion.id) {
        graded = gradeQuestionAnswer(openQuestion, params.questionAnswer);
      }
      state = store.markQuestionAnswered(params.conversationId);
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
  const tools = getTeachingPracticeToolDefinitions(activeAgent);
  const answerForModel = graded?.modelText ?? practiceAttemptModelText;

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
  requestedMode?: ChatMode | "flashcards" | "coding" | "notes" | "draw" | "side" | undefined;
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
    params.requestedMode === "notes" ||
    params.requestedMode === "draw" ||
    params.requestedMode === "side" ||
    parseSideSlashCommand(params.latestUserMessage) !== null ||
    parseCodingSlashCommand(params.latestUserMessage) !== null ||
    parseNotesSlashCommand(params.latestUserMessage) !== null ||
    parseDrawSlashCommand(params.latestUserMessage) !== null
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
  requestedMode?: ChatMode | "flashcards" | "coding" | "notes" | "draw" | "side" | undefined;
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
    params.requestedMode === "notes" ||
    params.requestedMode === "draw" ||
    params.requestedMode === "side" ||
    parseNotesSlashCommand(params.latestUserMessage) !== null ||
    parseDrawSlashCommand(params.latestUserMessage) !== null ||
    parseSideSlashCommand(params.latestUserMessage) !== null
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

export interface ResolveNotesTurnParams {
  conversationId: string;
  latestUserMessage: string;
  requestedMode?: ChatMode | "flashcards" | "coding" | "notes" | "draw" | "side" | undefined;
  store?: SessionNotesStore | undefined;
}

export interface ResolvedNotesTurn {
  active: boolean;
  parsedCommand: SessionNotesSlashCommandPayload | null;
  systemPrompt?: string | undefined;
  tools: SessionNotesAnthropicToolDefinition[];
  metadata?: SessionNotesMetadata | undefined;
}

/**
 * Resolve the `/notes` pipeline for a chat turn:
 * 1. Detect `/notes [topic]` slash command or explicit `chatMode === "notes"`.
 * 2. Look up any active session note for the conversation to populate pill metadata.
 * 3. Compose the LearnHarness-aligned session notes system prompt and register
 *    `upsert_session_note` + `append_note_highlight` tool definitions.
 */
export function resolveNotesTurn(params: ResolveNotesTurnParams): ResolvedNotesTurn {
  if (
    params.requestedMode === "draw" ||
    params.requestedMode === "side" ||
    parseDrawSlashCommand(params.latestUserMessage) !== null ||
    parseSideSlashCommand(params.latestUserMessage) !== null
  ) {
    return {
      active: false,
      parsedCommand: null,
      tools: [],
    };
  }
  const parsedCommand = parseNotesSlashCommand(params.latestUserMessage);
  const isActive = parsedCommand !== null || params.requestedMode === "notes";
  if (!isActive) {
    return {
      active: false,
      parsedCommand: null,
      tools: [],
    };
  }

  const store = params.store ?? sessionNotesStore;
  const topic = parsedCommand?.topic || undefined;
  const metadata = store.getActiveMetadataForConversation(params.conversationId, topic);

  return {
    active: true,
    parsedCommand,
    systemPrompt: composeSessionNotesSystemPrompt(topic),
    tools: getSessionNotesToolDefinitions(),
    metadata,
  };
}

export interface ResolveDrawTurnParams {
  conversationId: string;
  latestUserMessage: string;
  requestedMode?: ChatMode | "flashcards" | "coding" | "notes" | "draw" | "side" | undefined;
  store?: DrawingPadStore | undefined;
}

export interface ResolvedDrawTurn {
  active: boolean;
  parsedCommand: DrawingSlashCommandPayload | null;
  systemPrompt?: string | undefined;
  tools: DrawingPadAnthropicToolDefinition[];
  metadata?: DrawingPadMetadata | undefined;
}

/**
 * Resolve the `/draw` pipeline for a chat turn:
 * 1. Detect `/draw [prompt]` slash command or explicit `chatMode === "draw"`.
 * 2. Look up any active drawing pose/submissions for the conversation to populate pill metadata.
 * 3. Compose the drawing-pad system prompt and register `pose_drawing_exercise` + `submit_drawing`.
 */
export function resolveDrawTurn(params: ResolveDrawTurnParams): ResolvedDrawTurn {
  if (params.requestedMode === "side" || parseSideSlashCommand(params.latestUserMessage) !== null) {
    return {
      active: false,
      parsedCommand: null,
      tools: [],
    };
  }
  const parsedCommand = parseDrawSlashCommand(params.latestUserMessage);
  const isActive = parsedCommand !== null || params.requestedMode === "draw";
  if (!isActive) {
    return {
      active: false,
      parsedCommand: null,
      tools: [],
    };
  }

  const store = params.store ?? drawingPadStore;
  const prompt = parsedCommand?.prompt || undefined;
  const metadata = store.getActiveMetadataForConversation(params.conversationId, prompt);

  const systemPrompt = prompt
    ? `${DRAWING_PAD_SYSTEM_PROMPT}\n\nRequested drawing prompt / focus: ${prompt}`
    : DRAWING_PAD_SYSTEM_PROMPT;

  return {
    active: true,
    parsedCommand,
    systemPrompt,
    tools: getDrawingPadToolDefinitions(),
    metadata,
  };
}

export interface ResolveSideTurnParams {
  conversationId: string;
  latestUserMessage: string;
  requestedMode?: ChatMode | "flashcards" | "coding" | "notes" | "draw" | "side" | undefined;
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
  parsedCommand: SideChatSlashCommandPayload | null;
  systemPrompt?: string | undefined;
  userPrompt?: string | undefined;
  modelTurns: SideModelTurn[];
  tools: readonly never[];
  metadata?: SideChatMetadata | undefined;
  mutatesActivePipelineState: false;
}

/**
 * Resolve the isolated `/side [question]` pipeline for a chat turn.
 * Strictly read-only & tool-less: NEVER mutates active `/teaching`, `/practice`,
 * `/coding`, `/flashcards`, `/notes`, or `/draw` stores, and redacts hidden
 * `modelSolution` / `referenceSolution` fields from projected context.
 */
export function resolveSideTurn(params: ResolveSideTurnParams): ResolvedSideTurn {
  const parsedCommand = parseSideSlashCommand(params.latestUserMessage);
  const isActive = parsedCommand !== null || params.requestedMode === "side";
  if (!isActive) {
    return {
      active: false,
      parsedCommand: null,
      modelTurns: [],
      tools: [],
      mutatesActivePipelineState: false,
    };
  }

  const question = parsedCommand?.question || params.latestUserMessage.trim();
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
    parsedCommand,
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
 * /teaching and /practice only work through tools (questions, plan, problems). Returns the
 * reason this request cannot run them, or null when it can, so the learner gets a clear
 * message instead of a prompt that asks for tools the model was never given.
 */
export function teachingPracticeUnavailableReason(params: {
  mode: "teaching" | "practice";
  hasConversation: boolean;
  hasApiKey: boolean;
  modelSupportsTools: boolean;
}): string | null {
  const name = params.mode === "teaching" ? "Teaching" : "Practice";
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
