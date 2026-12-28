import type {
  ChatMode,
  ChatRequest,
  CodingChallengeMetadata,
  DebugLabMetadata,
  FlashcardsMetadata,
  PromptAgent,
  SqlLabMetadata,
  TeachbackMetadata,
  TeachingPracticeMetadata,
} from "@charan-interiors/contracts";
import { composeTeachingPracticePrompt } from "../prompts/teaching-practice/index.js";
import {
  executeCodingChallengeTool,
  getCodingChallengeSystemPrompt,
  getCodingChallengeToolDefinitions,
  isCodingChallengeToolName,
  sanitizeCodingChallenge,
  toCodingMetadata,
} from "./codingChallengesTools.js";
import {
  executeDebugLabTool,
  getDebugLabSystemPrompt,
  getDebugLabToolDefinitions,
  isDebugLabToolName,
  sanitizeDebugLabChallenge,
  toDebugLabMetadata,
} from "./debugLabTools.js";
import {
  buildDiagnoseHandoffText,
  executeDiagnoseRoadmapLookup,
  getDiagnoseLoopToolDefinitions,
  recordDiagnoseVerdictOnNode,
} from "./diagnoseSession.js";
import {
  describeCards,
  describeExercise,
  describeLesson,
  formatQueryResult,
  formatTestResult,
} from "./exerciseForModel.js";
import {
  composeFlashcardSessionSystemPrompt,
  executeFlashcardsTool,
  getFlashcardsToolDefinitions,
  isFlashcardsToolName,
} from "./flashcardsTools.js";
import {
  LOOKUP_ROADMAP_NODE_TOOL_DEFINITION,
  LOOKUP_ROADMAP_NODE_TOOL_NAME,
  toCatalogRoadmapNode,
} from "./knowledgeGroundingTools.js";
import { formatSideExchangesForTeacher } from "./sideChat.js";
import {
  parseExerciseCommand,
  parseTeachingPracticeSlashCommand,
  resolveTeachingPracticeTurn,
  type ExerciseMode,
} from "./slashCommands.js";
import {
  executeSqlLabTool,
  getSqlLabSystemPrompt,
  getSqlLabToolDefinitions,
  isSqlLabToolName,
  sanitizeSqlChallenge,
  toSqlLabMetadata,
} from "./sqlLabTools.js";
import {
  codingSessions,
  debugSessions,
  flashcardSessions,
  lessonSessions,
  sqlSessions,
  teachbackSessions,
  type StudySessions,
  type StudyStateOwner,
} from "./studySessions.js";
import {
  executeTeachbackTool,
  getTeachbackSystemPrompt,
  getTeachbackToolDefinitions,
  isTeachbackToolName,
  toTeachbackMetadata,
} from "./teachbackTools.js";
import {
  TeachingPracticeSessionStore,
  getActivePromptAgent,
  toTeachingPracticeMetadata,
} from "./teachingPracticeState.js";
import {
  executeTeachingPracticeTool,
  getTeachingPracticeToolDefinitions,
  isTeachingPracticeToolName,
} from "./teachingPracticeTools.js";

import { topicLabel } from "./topicLabel.js";

export interface StudyTool {
  name: string;
  description: string;
  input_schema: object;
}

export interface StudyToolResult {
  content: string;
  isError?: boolean;
  /** The learner has to act now, so Sara stops here. */
  terminatesTurn?: boolean;
}

/** What makes a turn a study turn, whatever the mode. */
export interface StudyTurn {
  systemPrompt: string;
  /** The only tools of this mode; no two have the same name. */
  tools: readonly StudyTool[];
  /** The learner's message as the model gets it: graded, and with the open exercise. */
  message: string;
  /** The message already has the roadmap node that it was sent from. */
  hasRoadmapNode?: boolean;
  /** Runs a tool of this mode and keeps what it did. Null for any other tool. */
  run(toolName: string, input: Record<string, unknown>): Promise<StudyToolResult | null>;
  /** What Sara goes on with by itself, once this turn is done. */
  next?(): StudyTurn | null;
}

/** What the app shows of a study mode, by its key in the answer. Never has a hidden answer. */
export interface StudyMetadata {
  teachingPractice?: TeachingPracticeMetadata;
  flashcards?: FlashcardsMetadata;
  coding?: CodingChallengeMetadata;
  debug?: DebugLabMetadata;
  teachback?: TeachbackMetadata;
  sql?: SqlLabMetadata;
}

export interface Study {
  /** Null in an ordinary chat. */
  turn: StudyTurn | null;
  /** Call this when the answer is there: keeps where the turn ended, and returns it for the app. */
  finish(): Promise<StudyMetadata>;
}

export interface StudyRequest extends Pick<
  ChatRequest,
  "chatMode" | "roadmapAnchor" | "questionAnswer" | "practiceAttempt" | "sideExchanges"
> {
  /** The learner's latest message. */
  message: string;
  /** Null in a temporary chat, which keeps nothing. */
  owner: StudyStateOwner | null;
  hasApiKey: boolean;
  modelSupportsTools: boolean;
}

/** Prefix for a mode that can't run on this request; the text after it is shown to the user. */
export const MODE_UNAVAILABLE_PREFIX = "MODE_UNAVAILABLE:";

const MODE_NAMES: Record<ExerciseMode | "teaching" | "practice" | "diagnose", string> = {
  teaching: "Teaching",
  practice: "Practice",
  diagnose: "Diagnose",
  flashcards: "Flashcards",
  coding: "Coding",
  debug: "Debug",
  teachback: "Teach-back",
  sql: "SQL",
};

/**
 * Every study mode works through tools (questions, exercises, cards). Without them the learner is
 * told why, instead of getting an exercise announced that never comes.
 */
export function assertStudyModeCanRun(
  mode: keyof typeof MODE_NAMES,
  request: Pick<StudyRequest, "owner" | "hasApiKey" | "modelSupportsTools">
): asserts request is { owner: StudyStateOwner } & typeof request {
  const missing = !request.hasApiKey
    ? "your own API key for this provider. Add it in Customize → Providers, then send your message again."
    : !request.modelSupportsTools
      ? "a model that can use tools, and this one can't. Choose another model, then send your message again."
      : !request.owner
        ? "a saved conversation. Turn off the temporary chat, then send your message again."
        : null;
  if (missing)
    throw new Error(`${MODE_UNAVAILABLE_PREFIX}${MODE_NAMES[mode]} mode needs ${missing}`);
}

function joinTexts(...texts: (string | undefined)[]): string {
  return texts.filter(Boolean).join("\n\n");
}

type ToolOutcome = { content: string; isError?: boolean | undefined } | null;

interface ExerciseKind<Store> {
  sessions: StudySessions<Store>;
  systemPrompt: (store: Store) => string;
  tools: readonly StudyTool[];
  /** What the model has to know of earlier turns. */
  describe: (store: Store) => string;
  run: (
    store: Store,
    toolName: string,
    input: Record<string, unknown>
  ) => Promise<ToolOutcome> | ToolOutcome;
  metadata: (store: Store) => StudyMetadata;
}

async function resolveExercise<Store>(
  kind: ExerciseKind<Store>,
  { message, owner }: { message: string; owner: StudyStateOwner }
): Promise<Study> {
  const store = await kind.sessions.read(owner);
  const ownTools = new Set(kind.tools.map(({ name }) => name));
  ownTools.delete(LOOKUP_ROADMAP_NODE_TOOL_NAME);
  return {
    turn: {
      systemPrompt: kind.systemPrompt(store),
      tools: kind.tools,
      message: joinTexts(message, kind.describe(store)),
      run: async (toolName, input) => {
        if (!ownTools.has(toolName)) return null;
        const outcome = await kind.sessions.change(owner, (stored) =>
          kind.run(stored, toolName, input)
        );
        return outcome && { content: outcome.content, isError: Boolean(outcome.isError) };
      },
    },
    finish: async () => kind.metadata(await kind.sessions.read(owner)),
  };
}

const CODING_LANGUAGE_MATCHERS: readonly {
  id: string;
  label: string;
  pattern: RegExp;
}[] = [
  { id: "python", label: "Python", pattern: /\b(?:in\s+)?(python3?|py)\b/i },
  { id: "cpp", label: "C++", pattern: /(?:^|\s)(?:in\s+)?(c\+\+|cpp)(?=$|\s|[,.;:!?])/i },
  { id: "java", label: "Java", pattern: /\b(?:in\s+)?java\b/i },
  { id: "typescript", label: "TypeScript", pattern: /\b(?:in\s+)?(typescript|ts)\b/i },
  { id: "javascript", label: "JavaScript", pattern: /\b(?:in\s+)?(javascript|js)\b/i },
  {
    id: "c",
    label: "C",
    pattern: /(?:^|\s)(?:in|using|language[:\s]+)\s*c(?=$|\s|[,.;:!?])|^c$/i,
  },
];

function extractCodingLanguagePreference(topic: string | undefined): {
  language: { id: string; label: string } | null;
  cleanTopic: string | undefined;
} {
  const trimmed = topic?.trim();
  if (!trimmed) return { language: null, cleanTopic: undefined };
  for (const matcher of CODING_LANGUAGE_MATCHERS) {
    const match = matcher.pattern.exec(trimmed);
    if (match) {
      const escapedLabel = matcher.label.replace(/\+/g, "\\+");
      const trailingOnly = trimmed
        .replace(new RegExp(`(?:^|\\s)(?:in|using)\\s+${escapedLabel}\\s*$`, "i"), "")
        .replace(new RegExp(`(?:^|\\s)(?:in|using)\\s+${matcher.id}\\s*$`, "i"), "")
        .trim();
      const bareLanguage =
        trimmed.toLowerCase() === matcher.id ||
        trimmed.toLowerCase() === matcher.label.toLowerCase();
      return {
        language: { id: matcher.id, label: matcher.label },
        cleanTopic: bareLanguage ? undefined : trailingOnly || undefined,
      };
    }
  }
  return { language: null, cleanTopic: trimmed };
}

function resolveExerciseMode(
  mode: ExerciseMode,
  topic: string | undefined,
  request: StudyRequest
): Promise<Study> {
  assertStudyModeCanRun(mode, request);
  const { owner } = request;
  switch (mode) {
    case "coding": {
      const { language: preferredLang, cleanTopic } = extractCodingLanguagePreference(topic);
      return resolveExercise(
        {
          sessions: codingSessions,
          systemPrompt: () =>
            joinTexts(
              getCodingChallengeSystemPrompt(),
              preferredLang
                ? `Requested language: ${preferredLang.label} (${preferredLang.id}). Set pose_coding_challenge.language to "${preferredLang.id}", write starterCode and the primary referenceSolution in ${preferredLang.label}, and do NOT default to JavaScript.`
                : undefined,
              cleanTopic ? `Requested topic / focus: ${cleanTopic}` : undefined
            ),
          tools: getCodingChallengeToolDefinitions(),
          describe: ({ current }) =>
            current
              ? describeExercise(
                  sanitizeCodingChallenge(current),
                  current.lastGrade && formatTestResult(current.lastGrade)
                )
              : "",
          run: (store, toolName, input) =>
            isCodingChallengeToolName(toolName)
              ? executeCodingChallengeTool(toolName, input, { store })
              : null,
          metadata: (store) => ({ coding: toCodingMetadata(store, topicLabel(cleanTopic)) }),
        },
        { message: request.message, owner }
      );
    }
    case "debug":
      return resolveExercise(
        {
          sessions: debugSessions,
          systemPrompt: () => getDebugLabSystemPrompt(topic),
          tools: getDebugLabToolDefinitions(),
          describe: ({ current }) =>
            current
              ? describeExercise(
                  sanitizeDebugLabChallenge(current),
                  current.lastGrade && formatTestResult(current.lastGrade)
                )
              : "",
          run: (store, toolName, input) =>
            isDebugLabToolName(toolName) ? executeDebugLabTool(toolName, input, store) : null,
          metadata: (store) => ({ debug: toDebugLabMetadata(store, topicLabel(topic)) }),
        },
        { message: request.message, owner }
      );
    case "sql":
      return resolveExercise(
        {
          sessions: sqlSessions,
          systemPrompt: () => getSqlLabSystemPrompt(topic),
          tools: getSqlLabToolDefinitions(),
          describe: ({ current }) =>
            current
              ? describeExercise(
                  sanitizeSqlChallenge(current),
                  current.lastGrade && formatQueryResult(current.lastGrade)
                )
              : "",
          run: (store, toolName, input) =>
            isSqlLabToolName(toolName) ? executeSqlLabTool(toolName, input, store) : null,
          metadata: (store) => ({ sql: toSqlLabMetadata(store, topicLabel(topic)) }),
        },
        { message: request.message, owner }
      );
    case "teachback":
      return resolveExercise(
        {
          sessions: teachbackSessions,
          systemPrompt: ({ current }) => getTeachbackSystemPrompt(current, topic),
          tools: getTeachbackToolDefinitions(),
          // The system prompt has the rubric of the open session.
          describe: () => "",
          run: (store, toolName, input) =>
            isTeachbackToolName(toolName)
              ? executeTeachbackTool(toolName, input, {
                  store,
                  conversationId: owner.conversationId,
                })
              : null,
          metadata: ({ current }) => ({
            teachback: toTeachbackMetadata(current, topicLabel(topic)),
          }),
        },
        { message: request.message, owner }
      );
    case "flashcards": {
      const roadmapNode = toCatalogRoadmapNode(request.roadmapAnchor);
      const label = topicLabel(topic);
      const deckOf = { ownerId: owner.userId, conversationId: owner.conversationId };
      return resolveExercise(
        {
          sessions: flashcardSessions,
          systemPrompt: (store) =>
            composeFlashcardSessionSystemPrompt(
              topic ?? store.findDeckByConversation(owner.conversationId, owner.userId)?.topic
            ),
          tools: [...getFlashcardsToolDefinitions(), LOOKUP_ROADMAP_NODE_TOOL_DEFINITION],
          describe: (store) => describeCards(store, owner),
          run: (store, toolName, input) => {
            if (!isFlashcardsToolName(toolName)) return null;
            const result = executeFlashcardsTool(toolName, input, {
              ...deckOf,
              store,
              ...(roadmapNode ? { roadmapNode } : {}),
            });
            return { content: JSON.stringify(result), isError: !result.ok };
          },
          metadata: (store) => ({
            flashcards: store.buildFlashcardsMetadata(
              owner.userId,
              owner.conversationId,
              label
            ) ?? { mode: "flashcards", ...(label ? { topic: label } : {}) },
          }),
        },
        { message: request.message, owner }
      );
    }
  }
}

/**
 * The learner-voice handoff that starts the teacher's planning turn once the prober
 * concludes (LearnHarness HANDOFF_TEXT): no learner action is needed between
 * assessment and plan.
 */
export const TEACHING_HANDOFF_TEXT =
  "Next: plan the full teaching arc from my current understanding to the goal understanding. " +
  "Apply the teaching methodology in your system prompt, and find the optimal way to teach me this. " +
  "Find the unconditional truths, plan the motivated derivations/discoveries, so every reasoning step has to land as obviously true. " +
  "Take your time here and really think this through. " +
  "When it's genuinely reasoned out, call plan_init and present the plan; I'll accept it or ask for changes.";

/** /teaching, /practice and /diagnose. */
async function resolveLesson(
  request: StudyRequest,
  requestedMode: ChatMode | undefined
): Promise<Study> {
  const { owner } = request;
  const store = owner ? await lessonSessions.read(owner) : new TeachingPracticeSessionStore();
  const conversationId = owner?.conversationId ?? "temporary";
  const before = store.get(conversationId);
  const { active, activeAgent, state, metadata, parsedCommand, answeredQuestion, answerForModel } =
    resolveTeachingPracticeTurn({
      conversationId,
      latestUserMessage: request.message,
      requestedMode,
      toolsAvailable: Boolean(owner) && request.hasApiKey && request.modelSupportsTools,
      roadmapAnchor: request.roadmapAnchor,
      questionAnswer: request.questionAnswer,
      practiceAttempt: request.practiceAttempt,
      store,
    });

  const keep = async () => {
    const session = store.get(conversationId);
    // An ordinary chat has no session to keep.
    if (!owner || !session || session === before || (!before && session.mode === "default")) return;
    await lessonSessions.change(owner, (stored) => stored.restore(session));
  };

  if (!active || !activeAgent) {
    return {
      turn: null,
      finish: async () => {
        await keep();
        return metadata ? { teachingPractice: metadata } : {};
      },
    };
  }
  if (state.mode !== "default") assertStudyModeCanRun(state.mode, request);

  const turnOf = (agent: PromptAgent, message: string): StudyTurn => ({
    systemPrompt: composeTeachingPracticePrompt(agent, { notationBlocks: true }),
    tools:
      agent === "diagnoser"
        ? getDiagnoseLoopToolDefinitions()
        : getTeachingPracticeToolDefinitions(agent),
    message,
    hasRoadmapNode: parsedCommand?.mode === "diagnose",
    run: async (toolName, input) => {
      if (agent === "diagnoser" && toolName === LOOKUP_ROADMAP_NODE_TOOL_NAME) {
        // The lookup unlocks the questions and says which node they are about.
        const found = executeDiagnoseRoadmapLookup(conversationId, input, store);
        await keep();
        return found;
      }
      if (!isTeachingPracticeToolName(toolName)) return null;
      const result = executeTeachingPracticeTool({ conversationId, toolName, input, store });
      await keep();
      if (result.ok && toolName === "diagnose_verdict") {
        await recordDiagnoseVerdictOnNode(owner?.userId, conversationId, store);
      }
      return {
        content: JSON.stringify(result),
        isError: !result.ok,
        ...(result.ok && result.terminateTurn ? { terminatesTurn: true } : {}),
      };
    },
    next: () => {
      const session = store.get(conversationId);
      if (agent !== "prober" && agent !== "diagnoser") return null;
      if (!session || getActivePromptAgent(session) !== "teacher") return null;
      return turnOf(
        "teacher",
        agent === "diagnoser"
          ? buildDiagnoseHandoffText(session)
          : joinTexts(TEACHING_HANDOFF_TEXT, describeLesson(session))
      );
    },
  });

  const isSameSession = !parsedCommand && before?.mode === state.mode;
  return {
    turn: turnOf(
      activeAgent,
      joinTexts(
        answerForModel ?? request.message,
        formatSideExchangesForTeacher(request.sideExchanges ?? []),
        isSameSession ? describeLesson(before) : ""
      )
    ),
    finish: async () => {
      await keep();
      const session = store.get(conversationId) ?? state;
      return {
        teachingPractice: {
          ...toTeachingPracticeMetadata(session),
          ...(answeredQuestion ? { answeredQuestion } : {}),
        },
      };
    },
  };
}

/** The study mode of a turn: a typed command counts more than the mode the chat is in. */
export async function resolveStudy(request: StudyRequest): Promise<Study> {
  const { turn, finish } = await resolveMode(request);
  return {
    turn,
    // The answer is written by now, and must not get lost because its card can't be stored.
    finish: () =>
      finish().catch((error: unknown) => {
        console.warn("[study] could not keep the state of a turn", error);
        return {};
      }),
  };
}

async function resolveMode(request: StudyRequest): Promise<Study> {
  const { chatMode, message } = request;
  const command = parseExerciseCommand(message);
  if (command) return resolveExerciseMode(command.mode, command.topic, request);
  const isLessonCommand = parseTeachingPracticeSlashCommand(message) !== null;
  switch (chatMode) {
    case "flashcards":
    case "coding":
    case "debug":
    case "teachback":
    case "sql":
      if (!isLessonCommand) return resolveExerciseMode(chatMode, undefined, request);
      return resolveLesson(request, undefined);
    case "notes":
    case "draw":
    case "side":
      return isLessonCommand && chatMode !== "side"
        ? resolveLesson(request, undefined)
        : { turn: null, finish: async () => ({}) };
    default:
      return resolveLesson(request, chatMode);
  }
}
