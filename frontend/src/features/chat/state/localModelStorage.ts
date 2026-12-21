import {
  LOCAL_MODEL_PRESETS,
  type LocalModelPresetId,
  isAllowedLoopbackUrl,
} from "../services/localModelClient";

export interface LocalModelConfig {
  enabled: boolean;
  presetId: LocalModelPresetId;
  baseUrl: string;
  model: string;
  discoveredModels: string[];
}

export const LOCAL_MODEL_STORAGE_KEY = "sara.chat.localModelConfig.v1";
export const LOCAL_MODEL_CONFIG_CHANGED_EVENT = "sara:local-model-config-changed";

export function createDefaultLocalModelConfig(
  presetId: LocalModelPresetId = "ollama-local",
): LocalModelConfig {
  const preset = LOCAL_MODEL_PRESETS[presetId] ?? LOCAL_MODEL_PRESETS["ollama-local"];
  return {
    enabled: false,
    presetId: preset.id,
    baseUrl: preset.baseUrl,
    model: preset.defaultModel,
    discoveredModels: [],
  };
}

function isLocalModelPresetId(value: unknown): value is LocalModelPresetId {
  return value === "ollama-local" || value === "lmstudio-local";
}

export function sanitizeLocalModelConfig(raw: unknown): LocalModelConfig {
  const defaults = createDefaultLocalModelConfig();
  if (!raw || typeof raw !== "object") {
    return defaults;
  }

  const candidate = raw as Partial<LocalModelConfig>;
  const presetId: LocalModelPresetId = isLocalModelPresetId(candidate.presetId)
    ? candidate.presetId
    : defaults.presetId;
  const preset = LOCAL_MODEL_PRESETS[presetId];

  const rawBaseUrl = typeof candidate.baseUrl === "string" ? candidate.baseUrl.trim() : "";
  const baseUrl = rawBaseUrl && isAllowedLoopbackUrl(rawBaseUrl) ? rawBaseUrl : preset.baseUrl;

  const rawModel = typeof candidate.model === "string" ? candidate.model.trim() : "";
  const model = rawModel || preset.defaultModel;

  const discoveredModels = Array.isArray(candidate.discoveredModels)
    ? Array.from(
        new Set(
          candidate.discoveredModels
            .filter((item): item is string => typeof item === "string")
            .map((item) => item.trim())
            .filter((item) => item.length > 0),
        ),
      ).slice(0, 64)
    : [];

  return {
    enabled: Boolean(candidate.enabled),
    presetId,
    baseUrl,
    model,
    discoveredModels,
  };
}

export function applyLocalModelPreset(
  current: LocalModelConfig,
  presetId: LocalModelPresetId,
): LocalModelConfig {
  const preset = LOCAL_MODEL_PRESETS[presetId] ?? LOCAL_MODEL_PRESETS["ollama-local"];
  return {
    ...current,
    presetId: preset.id,
    baseUrl: preset.baseUrl,
    model: preset.defaultModel,
    discoveredModels: [],
  };
}

export function resolveActiveLocalModelEndpoint(config: LocalModelConfig): {
  baseUrl: string;
  model: string;
  isValid: boolean;
} {
  const trimmedUrl = config.baseUrl.trim();
  const trimmedModel = config.model.trim();
  const isValid = isAllowedLoopbackUrl(trimmedUrl) && trimmedModel.length > 0;
  return {
    baseUrl: trimmedUrl,
    model: trimmedModel,
    isValid,
  };
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function loadLocalModelConfig(storage?: StorageLike | null): LocalModelConfig {
  const store =
    storage !== undefined
      ? storage
      : typeof window !== "undefined" && window.localStorage
        ? window.localStorage
        : null;

  if (!store) {
    return createDefaultLocalModelConfig();
  }

  try {
    const raw = store.getItem(LOCAL_MODEL_STORAGE_KEY);
    if (!raw) {
      return createDefaultLocalModelConfig();
    }
    return sanitizeLocalModelConfig(JSON.parse(raw));
  } catch {
    return createDefaultLocalModelConfig();
  }
}

export function saveLocalModelConfig(
  config: LocalModelConfig,
  storage?: StorageLike | null,
): LocalModelConfig {
  const sanitized = sanitizeLocalModelConfig(config);
  const store =
    storage !== undefined
      ? storage
      : typeof window !== "undefined" && window.localStorage
        ? window.localStorage
        : null;

  if (store) {
    try {
      store.setItem(LOCAL_MODEL_STORAGE_KEY, JSON.stringify(sanitized));
    } catch {
      // Ignore quota / privacy mode storage errors.
    }
  }

  if (storage === undefined && typeof window !== "undefined") {
    try {
      window.dispatchEvent(
        new CustomEvent(LOCAL_MODEL_CONFIG_CHANGED_EVENT, { detail: sanitized }),
      );
    } catch {
      // Ignore event dispatch errors in restricted environments.
    }
  }

  return sanitized;
}

export const LOCAL_CONVERSATIONS_STORAGE_KEY = "sara:local-model-conversations:v1";
const MAX_PERSISTED_LOCAL_CONVERSATIONS = 25;

export interface PersistedLocalMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  model?: string;
}

export interface PersistedLocalConversation {
  id: string;
  title: string;
  model: string;
  messages: PersistedLocalMessage[];
  updatedAt: number;
}

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  try {
    return typeof window !== "undefined" && window.localStorage
      ? window.localStorage
      : null;
  } catch {
    return null;
  }
}

export function loadLocalConversations(
  storage?: StorageLike | null,
): PersistedLocalConversation[] {
  const store = resolveStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(LOCAL_CONVERSATIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is PersistedLocalConversation =>
          Boolean(item) &&
          typeof item === "object" &&
          typeof (item as PersistedLocalConversation).id === "string" &&
          typeof (item as PersistedLocalConversation).title === "string" &&
          Array.isArray((item as PersistedLocalConversation).messages),
      )
      .slice(0, MAX_PERSISTED_LOCAL_CONVERSATIONS);
  } catch {
    return [];
  }
}

export function saveLocalConversations(
  conversations: readonly PersistedLocalConversation[],
  storage?: StorageLike | null,
): PersistedLocalConversation[] {
  const capped = [...conversations]
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, MAX_PERSISTED_LOCAL_CONVERSATIONS);
  const store = resolveStorage(storage);
  if (store) {
    try {
      store.setItem(LOCAL_CONVERSATIONS_STORAGE_KEY, JSON.stringify(capped));
    } catch {
      // Ignore quota errors gracefully.
    }
  }
  return capped;
}

export function upsertLocalConversation(
  conversation: PersistedLocalConversation,
  storage?: StorageLike | null,
): PersistedLocalConversation[] {
  const existing = loadLocalConversations(storage).filter(
    (item) => item.id !== conversation.id,
  );
  return saveLocalConversations([conversation, ...existing], storage);
}
