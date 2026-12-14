import type { AiModelId, ChatConversation, ChatMessage } from "../components/chatTypes";

const FORK_TITLE_SUFFIX = " (Fork)";
const MAX_FORK_TITLE_LENGTH = 120;
const DEFAULT_FORK_BASE_TITLE = "Untitled chat";

export interface StoredConversationMessageInput {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: number;
  sequence: number;
  metadata: Record<string, unknown>;
}

export interface StoredConversationInput {
  id: string;
  title: string;
  model: string;
  projectId?: string | null;
  isPinned?: boolean;
  isArchived?: boolean;
  updatedAt?: number;
  checkpoint?: { summary: string; coveredThroughSequence: number; createdAt: number } | null;
  messages?: ReadonlyArray<StoredConversationMessageInput>;
}

export interface BuildClientForkConversationInput {
  sourceTitle: string;
  model: AiModelId;
  projectId?: string | null;
  messages: readonly ChatMessage[];
  checkpoint: ChatConversation["checkpoint"];
  throughMessageId: string;
  newId: string;
}

function defaultForkMessageId(index: number): string {
  return `msg-fork-${index}-${Math.random().toString(36).slice(2, 8)}`;
}

function cloneMessageForFork(
  message: ChatMessage,
  index: number,
  idFactory: (index: number) => string
): ChatMessage {
  return {
    ...message,
    id: idFactory(index),
    ...(message.attachments
      ? { attachments: message.attachments.map((attachment) => ({ ...attachment })) }
      : {}),
    ...(message.retryPayload
      ? {
          retryPayload: {
            ...message.retryPayload,
            attachments: message.retryPayload.attachments.map((attachment) => ({ ...attachment })),
          },
        }
      : {}),
  };
}

/** Formats a forked conversation title with " (Fork)" once and bounds it to 120 chars. */
export function formatForkTitle(sourceTitle: string): string {
  const trimmed = sourceTitle.trim() || DEFAULT_FORK_BASE_TITLE;
  const withoutSuffix = trimmed.endsWith(FORK_TITLE_SUFFIX)
    ? trimmed.slice(0, trimmed.length - FORK_TITLE_SUFFIX.length).trimEnd()
    : trimmed;
  const maxBaseLength = MAX_FORK_TITLE_LENGTH - FORK_TITLE_SUFFIX.length;
  const base = (withoutSuffix || DEFAULT_FORK_BASE_TITLE).slice(0, maxBaseLength).trimEnd();
  return `${base || DEFAULT_FORK_BASE_TITLE}${FORK_TITLE_SUFFIX}`;
}

/** Maps a stored conversation payload from the API into a client ChatConversation. */
export function mapStoredConversationToChatConversation(
  stored: StoredConversationInput,
  selectModel: (model: string) => AiModelId
): ChatConversation {
  const messages: ChatMessage[] = (stored.messages ?? []).map((message) => {
    const attachments = message.metadata["attachments"];
    return {
      ...message.metadata,
      id: message.id,
      role: message.role,
      content: message.content,
      timestamp: new Date(message.createdAt).toISOString(),
      sequence: message.sequence,
      ...(attachments ? { attachments } : {}),
    } as ChatMessage;
  });

  return {
    id: stored.id,
    title: stored.title,
    model: selectModel(stored.model),
    projectId: stored.projectId ?? null,
    lastUpdated: new Date(stored.updatedAt ?? Date.now()).toISOString(),
    isPinned: Boolean(stored.isPinned),
    isArchived: Boolean(stored.isArchived),
    checkpoint: stored.checkpoint ?? null,
    messages,
  };
}

/** Builds a client-side branched conversation prefix up through `throughMessageId`, or null if missing. */
export function buildClientForkConversation(
  input: BuildClientForkConversationInput,
  idFactory: (index: number) => string = defaultForkMessageId
): ChatConversation | null {
  const targetIndex = input.messages.findIndex((message) => message.id === input.throughMessageId);
  if (targetIndex < 0) return null;

  const target = input.messages[targetIndex]!;
  const shouldKeepCheckpoint = Boolean(
    input.checkpoint &&
    target.sequence !== undefined &&
    input.checkpoint.coveredThroughSequence <= target.sequence
  );

  return {
    id: input.newId,
    title: formatForkTitle(input.sourceTitle),
    model: input.model,
    projectId: input.projectId ?? null,
    lastUpdated: new Date().toISOString(),
    isPinned: false,
    isArchived: false,
    checkpoint: shouldKeepCheckpoint && input.checkpoint ? { ...input.checkpoint } : null,
    messages: input.messages
      .slice(0, targetIndex + 1)
      .map((message, index) => cloneMessageForFork(message, index, idFactory)),
  };
}
