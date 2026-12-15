import {
  PromptGeniePreferencesSchema,
  type PromptGeniePreferences,
  type PromptGeniePresetId,
} from "@charan-interiors/contracts";

export const DEFAULT_PROMPT_GENIE_PREFERENCES: PromptGeniePreferences = {
  defaultPresetId: "balanced",
  preferredModelId: null,
  preferredProviderId: null,
  customSystemTemplate: null,
  customPresets: [],
};

const MAX_HISTORY_ENTRIES = 12;

export interface PromptGenieRevisionState {
  scopeId: string;
  history: string[];
  activeIndex: number;
  isUpgrading: boolean;
  error: string | null;
  lastNotes: string[];
  appliedPresetId: PromptGeniePresetId | null;
  appliedPresetLabel: string | null;
  activePresetId: PromptGeniePresetId;
  activeCustomPresetId: string | null;
  oneOffInstruction: string;
  showingOriginalPreview: boolean;
  bannerDismissed: boolean;
}

export type PromptGenieAction =
  | { type: "START_UPGRADE"; originalDraft: string }
  | {
      type: "UPGRADE_SUCCEEDED";
      upgradedPrompt: string;
      notes?: string[] | undefined;
      appliedPresetId: PromptGeniePresetId;
      appliedPresetLabel?: string | undefined;
    }
  | { type: "UPGRADE_FAILED"; error: string }
  | { type: "UPGRADE_CANCELLED" }
  | { type: "USER_EDITED_TEXT"; nextText: string }
  | { type: "REVERT_TO_ORIGINAL" }
  | { type: "STEP_BACK" }
  | { type: "TOGGLE_ORIGINAL_PREVIEW" }
  | { type: "DISMISS_BANNER" }
  | {
      type: "SET_PRESET";
      presetId: PromptGeniePresetId;
      customPresetId?: string | null | undefined;
    }
  | { type: "SET_ONE_OFF_INSTRUCTION"; instruction: string }
  | { type: "CLEAR_ON_SUBMIT_OR_CLEAR" }
  | { type: "SWITCH_SCOPE"; scopeId: string };

export function createInitialPromptGenieState(
  scopeId: string,
  defaultPresetId: PromptGeniePresetId = "balanced",
  defaultCustomPresetId: string | null = null
): PromptGenieRevisionState {
  return {
    scopeId,
    history: [],
    activeIndex: -1,
    isUpgrading: false,
    error: null,
    lastNotes: [],
    appliedPresetId: null,
    appliedPresetLabel: null,
    activePresetId: defaultPresetId,
    activeCustomPresetId: defaultPresetId === "custom" ? defaultCustomPresetId : null,
    oneOffInstruction: "",
    showingOriginalPreview: false,
    bannerDismissed: false,
  };
}

export function canUndoPromptGenie(state: PromptGenieRevisionState): boolean {
  return state.history.length > 1 && state.activeIndex > 0;
}

export function getOriginalPromptDraft(state: PromptGenieRevisionState): string | null {
  return state.history.length > 0 ? (state.history[0] ?? null) : null;
}

export function getActivePromptGenieDraft(state: PromptGenieRevisionState): string | null {
  if (state.activeIndex < 0 || state.activeIndex >= state.history.length) return null;
  return state.history[state.activeIndex] ?? null;
}

export function hasActivePromptGenieReview(state: PromptGenieRevisionState): boolean {
  return state.history.length > 1 && !state.bannerDismissed;
}

function resetRevisionFields(
  state: PromptGenieRevisionState,
  overrides?: Partial<PromptGenieRevisionState>
): PromptGenieRevisionState {
  return {
    ...state,
    history: [],
    activeIndex: -1,
    isUpgrading: false,
    error: null,
    lastNotes: [],
    appliedPresetId: null,
    appliedPresetLabel: null,
    showingOriginalPreview: false,
    bannerDismissed: false,
    ...overrides,
  };
}

export function promptGenieReducer(
  state: PromptGenieRevisionState,
  action: PromptGenieAction
): PromptGenieRevisionState {
  switch (action.type) {
    case "START_UPGRADE": {
      const hasOriginal = state.history.length > 0;
      const nextHistory = hasOriginal ? state.history : [action.originalDraft];
      const nextActiveIndex = hasOriginal ? state.activeIndex : 0;
      return {
        ...state,
        history: nextHistory,
        activeIndex: nextActiveIndex,
        isUpgrading: true,
        error: null,
        showingOriginalPreview: false,
        bannerDismissed: false,
      };
    }

    case "UPGRADE_SUCCEEDED": {
      const baseHistory =
        state.activeIndex >= 0
          ? state.history.slice(0, state.activeIndex + 1)
          : state.history.slice(0, 1);
      let nextHistory = [...baseHistory, action.upgradedPrompt];
      if (nextHistory.length > MAX_HISTORY_ENTRIES) {
        // Always keep history[0] (the user's original raw draft) pinned.
        const original = nextHistory[0]!;
        nextHistory = [original, ...nextHistory.slice(-(MAX_HISTORY_ENTRIES - 1))];
      }
      return {
        ...state,
        history: nextHistory,
        activeIndex: nextHistory.length - 1,
        isUpgrading: false,
        error: null,
        lastNotes: action.notes?.slice(0, 3) ?? [],
        appliedPresetId: action.appliedPresetId,
        appliedPresetLabel: action.appliedPresetLabel ?? null,
        showingOriginalPreview: false,
        bannerDismissed: false,
      };
    }

    case "UPGRADE_FAILED": {
      const hadPriorUpgrade = state.history.length > 1;
      return {
        ...state,
        history: hadPriorUpgrade ? state.history : [],
        activeIndex: hadPriorUpgrade ? state.activeIndex : -1,
        isUpgrading: false,
        error: action.error,
      };
    }

    case "UPGRADE_CANCELLED": {
      const hadPriorUpgrade = state.history.length > 1;
      return {
        ...state,
        history: hadPriorUpgrade ? state.history : [],
        activeIndex: hadPriorUpgrade ? state.activeIndex : -1,
        isUpgrading: false,
        error: null,
      };
    }

    case "USER_EDITED_TEXT": {
      if (!action.nextText.trim()) {
        return resetRevisionFields(state);
      }
      if (state.history.length <= 1 || state.activeIndex <= 0) {
        return state.error ? { ...state, error: null } : state;
      }
      const nextHistory = [...state.history];
      nextHistory[state.activeIndex] = action.nextText;
      return {
        ...state,
        history: nextHistory,
        error: null,
      };
    }

    case "REVERT_TO_ORIGINAL": {
      if (state.history.length === 0) return state;
      return resetRevisionFields(state);
    }

    case "STEP_BACK": {
      if (state.activeIndex <= 0 || state.history.length <= 1) {
        return state;
      }
      const nextIndex = state.activeIndex - 1;
      if (nextIndex === 0) {
        return resetRevisionFields(state);
      }
      return {
        ...state,
        activeIndex: nextIndex,
        showingOriginalPreview: false,
        error: null,
      };
    }

    case "TOGGLE_ORIGINAL_PREVIEW": {
      if (state.history.length <= 1) return state;
      return {
        ...state,
        showingOriginalPreview: !state.showingOriginalPreview,
      };
    }

    case "DISMISS_BANNER": {
      return {
        ...state,
        bannerDismissed: true,
        showingOriginalPreview: false,
        error: null,
      };
    }

    case "SET_PRESET": {
      return {
        ...state,
        activePresetId: action.presetId,
        activeCustomPresetId: action.presetId === "custom" ? (action.customPresetId ?? null) : null,
      };
    }

    case "SET_ONE_OFF_INSTRUCTION": {
      return {
        ...state,
        oneOffInstruction: action.instruction,
      };
    }

    case "CLEAR_ON_SUBMIT_OR_CLEAR": {
      return resetRevisionFields(state);
    }

    case "SWITCH_SCOPE": {
      if (action.scopeId === state.scopeId) return state;
      return resetRevisionFields(state, { scopeId: action.scopeId });
    }

    default:
      return state;
  }
}

const PREFS_STORAGE_PREFIX = "sara:prompt-genie:prefs:v1:";

function prefsStorageKey(userId: string | null | undefined): string {
  return `${PREFS_STORAGE_PREFIX}${userId?.trim() || "guest"}`;
}

export function loadLocalPromptGeniePreferences(
  userId?: string | null,
  storage?: Pick<Storage, "getItem">
): PromptGeniePreferences {
  const store = storage ?? (typeof window !== "undefined" ? window.localStorage : undefined);
  if (!store) return { ...DEFAULT_PROMPT_GENIE_PREFERENCES, customPresets: [] };
  try {
    const raw = store.getItem(prefsStorageKey(userId));
    if (!raw) return { ...DEFAULT_PROMPT_GENIE_PREFERENCES, customPresets: [] };
    const parsed = PromptGeniePreferencesSchema.safeParse(JSON.parse(raw));
    if (parsed.success) return parsed.data;
  } catch {
    // Ignore malformed local storage entries.
  }
  return { ...DEFAULT_PROMPT_GENIE_PREFERENCES, customPresets: [] };
}

export function saveLocalPromptGeniePreferences(
  userId: string | null | undefined,
  prefs: PromptGeniePreferences,
  storage?: Pick<Storage, "setItem">
): void {
  const store = storage ?? (typeof window !== "undefined" ? window.localStorage : undefined);
  if (!store) return;
  try {
    const validated = PromptGeniePreferencesSchema.parse(prefs);
    store.setItem(prefsStorageKey(userId), JSON.stringify(validated));
  } catch {
    // Ignore storage quota or serialization errors.
  }
}
