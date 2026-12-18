export const SIDE_CHAT_ORIGIN_MODES = [
  "default",
  "teaching",
  "practice",
  "diagnose",
  "coding",
  "flashcards",
  "notes",
  "draw",
] as const;
export type SideChatOriginMode = (typeof SIDE_CHAT_ORIGIN_MODES)[number];

export const SIDE_CHAT_ROLES = ["user", "assistant"] as const;
export type SideChatRole = (typeof SIDE_CHAT_ROLES)[number];

export const SIDE_CHAT_TURN_STATUSES = ["pending", "complete", "stopped", "error"] as const;
export type SideChatTurnStatus = (typeof SIDE_CHAT_TURN_STATUSES)[number];

/** Limits ported from `learnharness/src/core/side-chat.ts`. */
export const SIDE_CHAT_QUESTION_MAX_CHARS = 8_000;
export const SIDE_CHAT_QUOTE_MAX_CHARS = 2_000;
export const SIDE_CHAT_QUOTES_MAX = 8;
export const SIDE_CHAT_CONTEXT_MAX_MESSAGES = 24;
export const SIDE_CHAT_CONTEXT_MAX_CHARS = 24_000;

/**
 * A single user or assistant exchange inside an isolated side-chat thread.
 * Side-chat threads never mutate active `/teaching`, `/practice`, `/coding`,
 * `/flashcards`, `/notes`, or `/draw` session state.
 */
export interface SideChatTurn {
  id: string;
  role: SideChatRole;
  text: string;
  /** Highlighted passages the learner asked about (user turns only). */
  quotes?: string[] | undefined;
  /** Optional origin message / anchor metadata for UI rendering. */
  anchorMessageId?: string | undefined;
  anchorPassage?: string | undefined;
  /** Execution lifecycle state (mirrors learnharness `replyState`). */
  status?: SideChatTurnStatus | undefined;
  stopped?: boolean | undefined;
  error?: string | undefined;
  model?: string | undefined;
  /** ISO-8601 timestamp when the turn was created. */
  at: string;
}

/**
 * Parsed `/side [question]` slash command payload.
 */
export interface SideChatSlashCommandPayload {
  command: "side";
  mode: "side";
  question: string;
  rawInput: string;
  quotes?: string[] | undefined;
  anchorMessageId?: string | undefined;
  anchorPassage?: string | undefined;
}

/**
 * Projected message shape passed inside `<lesson>` to the side-chat model.
 * Hidden practice/coding solutions (`modelSolution`, `referenceSolution`) are
 * always redacted before constructing this view.
 */
export interface SideChatProjectedMessage {
  role: SideChatRole;
  content: string;
  messageId?: string | undefined;
  redacted?: boolean | undefined;
}

/**
 * Metadata persisted on conversation messages created via `/side`.
 * Never mutates the active pipeline's own metadata or session store.
 */
export interface SideChatMetadata {
  mode: "side";
  threadId: string;
  originMode: SideChatOriginMode;
  question: string;
  /** Whether hidden solution fields were stripped during context projection. */
  redactedHiddenSolutions: boolean;
  /** Number of main-thread messages included in the `<lesson>` snapshot. */
  projectedMessageCount: number;
  /** Optional anchor metadata when the side question targets a specific passage. */
  anchorMessageId?: string | undefined;
  anchorPassage?: string | undefined;
  /** Optional side-thread exchanges rendered by `SideChatCard`. */
  turns?: SideChatTurn[] | undefined;
  /** Names of redacted keys encountered (e.g., `modelSolution`, `referenceSolution`). */
  redactedFields?: string[] | undefined;
}
