import type { ChatConversation } from "../components/chatTypes";

export interface PersistedSideLink {
  sideParentId: string;
  sideParentMessageCount: number;
}

export interface PersistedLearningState {
  sideLinks: Record<string, PersistedSideLink>;
  deliveredSideMessages: Record<string, number>;
}

const STORAGE_PREFIX = "sara.chat.learningState.v1";

function getStorageKey(userId?: string | null): string {
  return `${STORAGE_PREFIX}:${userId?.trim() || "guest"}`;
}

function getSafeLocalStorage(): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

export function createEmptyLearningState(): PersistedLearningState {
  return {
    sideLinks: {},
    deliveredSideMessages: {},
  };
}

function sanitizeSideLinks(value: unknown): Record<string, PersistedSideLink> {
  if (!value || typeof value !== "object") return {};
  const result: Record<string, PersistedSideLink> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!key.trim() || !entry || typeof entry !== "object") continue;
    const candidate = entry as Record<string, unknown>;
    const sideParentId =
      typeof candidate.sideParentId === "string" ? candidate.sideParentId.trim() : "";
    const count = candidate.sideParentMessageCount;
    if (!sideParentId || typeof count !== "number" || !Number.isFinite(count) || count < 0) {
      continue;
    }
    result[key] = {
      sideParentId,
      sideParentMessageCount: Math.floor(count),
    };
  }
  return result;
}

function sanitizeDeliveredSideMessages(value: unknown): Record<string, number> {
  if (!value || typeof value !== "object") return {};
  const result: Record<string, number> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!key.trim()) continue;
    if (typeof entry === "number" && Number.isFinite(entry) && entry >= 0) {
      result[key] = Math.floor(entry);
    }
  }
  return result;
}

export function loadPersistedLearningState(userId?: string | null): PersistedLearningState {
  const storage = getSafeLocalStorage();
  if (!storage) return createEmptyLearningState();
  try {
    const raw = storage.getItem(getStorageKey(userId));
    if (!raw) return createEmptyLearningState();
    const parsed = JSON.parse(raw) as Partial<PersistedLearningState>;
    return {
      sideLinks: sanitizeSideLinks(parsed?.sideLinks),
      deliveredSideMessages: sanitizeDeliveredSideMessages(parsed?.deliveredSideMessages),
    };
  } catch {
    return createEmptyLearningState();
  }
}

export function savePersistedLearningState(
  userId: string | null | undefined,
  state: PersistedLearningState
): void {
  const storage = getSafeLocalStorage();
  if (!storage) return;
  const key = getStorageKey(userId);
  const payload: PersistedLearningState = {
    sideLinks: sanitizeSideLinks(state.sideLinks),
    deliveredSideMessages: sanitizeDeliveredSideMessages(state.deliveredSideMessages),
  };
  try {
    storage.setItem(key, JSON.stringify(payload));
  } catch {
    /* ignore storage quota or private-mode errors */
  }
}

export function resolveConversationSideLink(
  conversation: Pick<ChatConversation, "id" | "sideParentId" | "sideParentMessageCount">,
  sideLinks: Readonly<Record<string, PersistedSideLink>>
): PersistedSideLink | null {
  if (conversation.sideParentId) {
    return {
      sideParentId: conversation.sideParentId,
      sideParentMessageCount: conversation.sideParentMessageCount ?? 0,
    };
  }
  return sideLinks[conversation.id] ?? null;
}

export function hydrateConversationWithSideLink(
  conversation: ChatConversation,
  sideLinks: Readonly<Record<string, PersistedSideLink>>
): ChatConversation {
  const link = resolveConversationSideLink(conversation, sideLinks);
  if (!link) return conversation;
  if (
    conversation.sideParentId === link.sideParentId &&
    conversation.sideParentMessageCount === link.sideParentMessageCount
  ) {
    return conversation;
  }
  return {
    ...conversation,
    sideParentId: link.sideParentId,
    sideParentMessageCount: link.sideParentMessageCount,
    isSideQuestion: conversation.isSideQuestion ?? true,
  };
}
