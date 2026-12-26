import type { AiModelId, ChatMessage, ResponseVersion } from "../components/chatTypes";

export function snapshotMessageAsVersion(
  message: ChatMessage,
  fallbackModel?: AiModelId
): ResponseVersion {
  return {
    id: message.id,
    content: message.content,
    ...(fallbackModel ? { model: fallbackModel } : {}),
    ...(message.thinkingTime ? { thinkingTime: message.thinkingTime } : {}),
    ...(message.usage ? { usage: message.usage } : {}),
    ...(message.activities ? { activities: message.activities } : {}),
    createdAt: Date.now(),
  };
}

export function extractPriorVersions(
  message: ChatMessage,
  fallbackModel?: AiModelId
): ResponseVersion[] {
  if (message.versions && message.versions.length > 0) {
    return message.versions;
  }
  if (!message.content.trim()) {
    return [];
  }
  return [snapshotMessageAsVersion(message, fallbackModel)];
}

export function attachRegeneratedVersions(
  nextMessage: ChatMessage,
  priorVersions: readonly ResponseVersion[] | undefined,
  model?: AiModelId
): ChatMessage {
  if (!priorVersions || priorVersions.length === 0) {
    return nextMessage;
  }
  const latestVersion = snapshotMessageAsVersion(nextMessage, model);
  const versions = [...priorVersions, latestVersion];
  return {
    ...nextMessage,
    versions,
    activeVersionIndex: versions.length - 1,
  };
}

export function selectMessageVersion(message: ChatMessage, requestedIndex: number): ChatMessage {
  const versions = message.versions;
  if (!versions || versions.length === 0) {
    return message;
  }
  const clampedIndex = Math.max(0, Math.min(versions.length - 1, requestedIndex));
  const selected = versions[clampedIndex];
  if (!selected) {
    return message;
  }
  return {
    ...message,
    content: selected.content,
    thinkingTime: selected.thinkingTime,
    usage: selected.usage,
    activities: selected.activities,
    activeVersionIndex: clampedIndex,
  };
}

export function getMessageVersionMeta(message: ChatMessage): {
  total: number;
  currentIndex: number;
  hasMultiple: boolean;
  canPrev: boolean;
  canNext: boolean;
} {
  const versions = message.versions;
  if (!versions || versions.length <= 1) {
    return {
      total: versions?.length ?? 1,
      currentIndex: 0,
      hasMultiple: false,
      canPrev: false,
      canNext: false,
    };
  }
  const rawIndex = message.activeVersionIndex ?? versions.length - 1;
  const currentIndex = Math.max(0, Math.min(versions.length - 1, rawIndex));
  return {
    total: versions.length,
    currentIndex,
    hasMultiple: true,
    canPrev: currentIndex > 0,
    canNext: currentIndex < versions.length - 1,
  };
}
