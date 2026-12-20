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

  return sanitized;
}
