import {
  CodingChallengeMetadataSchema,
  DebugLabMetadataSchema,
  DrawingPadMetadataSchema,
  FlashcardsMetadataSchema,
  GoalStateSchema,
  SessionNotesMetadataSchema,
  SideChatMetadataSchema,
  SqlLabMetadataSchema,
  TeachbackMetadataSchema,
  WorkspacePanelPayloadSchema,
  type ChatRequest,
  type CodingChallengeMetadata,
  type DebugLabMetadata,
  type DrawingPadMetadata,
  type FlashcardsMetadata,
  type GoalState,
  type SessionNotesMetadata,
  type SideChatMetadata,
  type SqlLabMetadata,
  type TeachbackMetadata,
  type TeachingPracticeMetadata,
  type WorkspacePanelPayload,
} from "@charan-interiors/contracts";
import type { ChatMessage } from "../components/chatTypes";
import { parseTeachingPracticeMetadata } from "./teachingPracticeMessage";

/** Per-mode state a reply carries for the slash-command modes (/teaching, /flashcards, ...). */
export interface ChatModeMetadata {
  teachingPractice?: TeachingPracticeMetadata;
  flashcards?: FlashcardsMetadata;
  coding?: CodingChallengeMetadata;
  debug?: DebugLabMetadata;
  teachback?: TeachbackMetadata;
  sql?: SqlLabMetadata;
  notes?: SessionNotesMetadata;
  draw?: DrawingPadMetadata;
  side?: SideChatMetadata;
  goal?: GoalState;
  workspacePanel?: WorkspacePanelPayload;
}

function parseWith<T>(
  schema: { safeParse: (raw: unknown) => { success: boolean; data?: unknown } },
  raw: unknown
): T | undefined {
  if (raw === undefined || raw === null) return undefined;
  const parsed = schema.safeParse(raw);
  return parsed.success ? (parsed.data as T) : undefined;
}

/** Validates every mode's metadata on a stream `done` event; invalid or absent entries are dropped. */
export function parseChatModeMetadata(data: Record<string, unknown>): ChatModeMetadata {
  const teachingPractice = parseTeachingPracticeMetadata(data["teachingPractice"]);
  const flashcards = parseWith<FlashcardsMetadata>(FlashcardsMetadataSchema, data["flashcards"]);
  const coding = parseWith<CodingChallengeMetadata>(CodingChallengeMetadataSchema, data["coding"]);
  const debug = parseWith<DebugLabMetadata>(DebugLabMetadataSchema, data["debug"]);
  const teachback = parseWith<TeachbackMetadata>(TeachbackMetadataSchema, data["teachback"]);
  const sql = parseWith<SqlLabMetadata>(SqlLabMetadataSchema, data["sql"]);
  const notes = parseWith<SessionNotesMetadata>(SessionNotesMetadataSchema, data["notes"]);
  const draw = parseWith<DrawingPadMetadata>(DrawingPadMetadataSchema, data["draw"]);
  const side = parseWith<SideChatMetadata>(SideChatMetadataSchema, data["side"]);
  const goal = parseWith<GoalState>(GoalStateSchema, data["goal"]);
  const workspacePanel = parseWith<WorkspacePanelPayload>(
    WorkspacePanelPayloadSchema,
    data["workspacePanel"]
  );
  return {
    ...(teachingPractice ? { teachingPractice } : {}),
    ...(flashcards ? { flashcards } : {}),
    ...(coding ? { coding } : {}),
    ...(debug ? { debug } : {}),
    ...(teachback ? { teachback } : {}),
    ...(sql ? { sql } : {}),
    ...(notes ? { notes } : {}),
    ...(draw ? { draw } : {}),
    ...(side ? { side } : {}),
    ...(goal ? { goal } : {}),
    ...(workspacePanel ? { workspacePanel } : {}),
  };
}

/** Copies only the mode metadata fields present, for message state and persistence. */
export function pickChatModeMetadata(message: ChatModeMetadata): ChatModeMetadata {
  return parseChatModeMetadata(message as Record<string, unknown>);
}

/** What an answer without text is about, as when Sara only asks a question. */
function cardText(message: ChatModeMetadata): string {
  const { teachingPractice: lesson, coding, debug, sql, teachback, flashcards } = message;
  return (
    lesson?.openQuestion?.question ??
    lesson?.activeProblem?.statement ??
    lesson?.lastConcludedProblem?.verdict ??
    (lesson?.plan && ["Learning plan", lesson.topic].filter(Boolean).join(": ")) ??
    (coding ?? debug ?? sql)?.challenge?.title ??
    teachback?.session?.topic ??
    flashcards?.deck?.title ??
    ""
  );
}

/** The text to save an answer with; a saved message needs one, also if it is only a card. */
export function textToSave(message: ChatMessage): string {
  return message.content.trim() ? message.content : cardText(message);
}

/** The text above the card of an answer, which must not say the same as the card. */
export function textBesideCard(message: ChatMessage): string {
  return message.content === cardText(message) ? "" : message.content;
}

export type StickyChatMode =
  | "teaching"
  | "practice"
  | "diagnose"
  | "flashcards"
  | "coding"
  | "debug"
  | "teachback"
  | "sql"
  | "notes"
  | "draw";

/** The slash-command modes whose state rides on `teachingPractice` metadata. */
export function isTeachingPracticeChatMode(
  mode: string
): mode is "teaching" | "practice" | "diagnose" {
  return mode === "teaching" || mode === "practice" || mode === "diagnose";
}

/**
 * The mode the conversation is in after its latest reply that reported one. Modes are
 * sticky: the client repeats it as `chatMode` so a follow-up message without the slash
 * command stays in the mode. Side questions are separate threads and never sticky.
 */
export function latestStickyChatMode(messages: readonly ChatMessage[]): {
  mode: StickyChatMode | "default";
  metadata: ChatModeMetadata;
} {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (message?.role !== "assistant") continue;
    const metadata = pickChatModeMetadata(message);
    if (metadata.draw) return { mode: "draw", metadata };
    if (metadata.notes) return { mode: "notes", metadata };
    if (metadata.sql) return { mode: "sql", metadata };
    if (metadata.teachback) return { mode: "teachback", metadata };
    if (metadata.debug) return { mode: "debug", metadata };
    if (metadata.coding) return { mode: "coding", metadata };
    if (metadata.flashcards) return { mode: "flashcards", metadata };
    const tp = metadata.teachingPractice;
    if (tp) {
      return {
        mode: isTeachingPracticeChatMode(tp.mode) ? tp.mode : "default",
        metadata,
      };
    }
  }
  return { mode: "default", metadata: {} };
}

/**
 * The `chatMode` to send with a message: leaving a mode sends "default"; a typed slash
 * command chooses its own mode, so nothing sticky is sent; otherwise the current mode.
 */
export function resolveOutgoingChatMode(params: {
  text: string;
  currentMode: StickyChatMode | "default";
  leaving: boolean;
}): ChatRequest["chatMode"] | undefined {
  if (params.leaving) return "default";
  if (params.text.trimStart().startsWith("/")) return undefined;
  return params.currentMode === "default" ? undefined : params.currentMode;
}
