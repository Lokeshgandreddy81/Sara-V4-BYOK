import type { PromptGeniePresetId } from "@charan-interiors/contracts";

export const PROMPT_GENIE_TASTE_STORAGE_PREFIX = "sara.promptGenie.taste.v1:";
export const TASTE_SUGGESTION_THRESHOLD = 3;

export interface PromptGenieTasteProfile {
  enabled: boolean;
  verboseReverts: number;
  shorteningEdits: number;
  presetUsage: Partial<Record<PromptGeniePresetId, number>>;
  dismissedSuggestionIds: string[];
  approvedSuggestionIds: string[];
}

export interface PromptGenieTasteSuggestion {
  id: string;
  title: string;
  rationale: string;
  ruleText: string;
}

export interface TasteStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?: (key: string) => void;
}

const PRESET_LABELS: Record<Exclude<PromptGeniePresetId, "custom">, string> = {
  balanced: "Balanced",
  structured: "Structured",
  concise: "Concise",
  code_spec: "Code Spec",
  swarm_ready: "Swarm Ready",
};

export function createEmptyPromptGenieTasteProfile(enabled = true): PromptGenieTasteProfile {
  return {
    enabled,
    verboseReverts: 0,
    shorteningEdits: 0,
    presetUsage: {},
    dismissedSuggestionIds: [],
    approvedSuggestionIds: [],
  };
}

export function getPromptGenieTasteStorageKey(userId: string | null | undefined): string {
  const scope = userId && userId.trim() ? userId.trim() : "guest";
  return `${PROMPT_GENIE_TASTE_STORAGE_PREFIX}${scope}`;
}

function resolveStorage(storage?: TasteStorageLike): TasteStorageLike | null {
  if (storage) return storage;
  if (typeof window !== "undefined" && window.localStorage) return window.localStorage;
  return null;
}

export function loadPromptGenieTasteProfile(
  userId: string | null | undefined,
  storage?: TasteStorageLike
): PromptGenieTasteProfile {
  const target = resolveStorage(storage);
  if (!target) return createEmptyPromptGenieTasteProfile();
  try {
    const raw = target.getItem(getPromptGenieTasteStorageKey(userId));
    if (!raw) return createEmptyPromptGenieTasteProfile();
    const parsed = JSON.parse(raw) as Partial<PromptGenieTasteProfile>;
    return {
      enabled: typeof parsed.enabled === "boolean" ? parsed.enabled : true,
      verboseReverts:
        typeof parsed.verboseReverts === "number" && parsed.verboseReverts >= 0
          ? Math.floor(parsed.verboseReverts)
          : 0,
      shorteningEdits:
        typeof parsed.shorteningEdits === "number" && parsed.shorteningEdits >= 0
          ? Math.floor(parsed.shorteningEdits)
          : 0,
      presetUsage:
        parsed.presetUsage && typeof parsed.presetUsage === "object" ? parsed.presetUsage : {},
      dismissedSuggestionIds: Array.isArray(parsed.dismissedSuggestionIds)
        ? parsed.dismissedSuggestionIds.filter((item): item is string => typeof item === "string")
        : [],
      approvedSuggestionIds: Array.isArray(parsed.approvedSuggestionIds)
        ? parsed.approvedSuggestionIds.filter((item): item is string => typeof item === "string")
        : [],
    };
  } catch {
    return createEmptyPromptGenieTasteProfile();
  }
}

export function savePromptGenieTasteProfile(
  userId: string | null | undefined,
  profile: PromptGenieTasteProfile,
  storage?: TasteStorageLike
): void {
  const target = resolveStorage(storage);
  if (!target) return;
  try {
    target.setItem(getPromptGenieTasteStorageKey(userId), JSON.stringify(profile));
  } catch {
    // Ignore storage quota / privacy mode errors cleanly.
  }
}

export function setPromptGenieTasteEnabled(
  userId: string | null | undefined,
  enabled: boolean,
  storage?: TasteStorageLike
): PromptGenieTasteProfile {
  const current = loadPromptGenieTasteProfile(userId, storage);
  const next = { ...current, enabled };
  savePromptGenieTasteProfile(userId, next, storage);
  return next;
}

export function clearPromptGenieTasteProfile(
  userId: string | null | undefined,
  storage?: TasteStorageLike
): PromptGenieTasteProfile {
  const current = loadPromptGenieTasteProfile(userId, storage);
  const cleared = createEmptyPromptGenieTasteProfile(current.enabled);
  const target = resolveStorage(storage);
  if (target) {
    try {
      if (target.removeItem && cleared.enabled) {
        target.removeItem(getPromptGenieTasteStorageKey(userId));
      } else {
        target.setItem(getPromptGenieTasteStorageKey(userId), JSON.stringify(cleared));
      }
    } catch {
      // Ignore storage errors cleanly.
    }
  }
  return cleared;
}

export function recordPromptGenieRevertSignal(
  userId: string | null | undefined,
  originalDraft: string,
  upgradedDraft: string,
  storage?: TasteStorageLike
): PromptGenieTasteProfile {
  const current = loadPromptGenieTasteProfile(userId, storage);
  if (!current.enabled) return current;
  const origLen = originalDraft.trim().length;
  const upgLen = upgradedDraft.trim().length;
  if (origLen > 0 && upgLen >= Math.max(origLen * 1.5, origLen + 60)) {
    const next: PromptGenieTasteProfile = {
      ...current,
      verboseReverts: current.verboseReverts + 1,
    };
    savePromptGenieTasteProfile(userId, next, storage);
    return next;
  }
  return current;
}

export function recordPromptGenieSubmitSignal(
  userId: string | null | undefined,
  presetId: PromptGeniePresetId | null,
  upgradedDraft: string | null,
  finalSubmittedDraft: string,
  storage?: TasteStorageLike
): PromptGenieTasteProfile {
  const current = loadPromptGenieTasteProfile(userId, storage);
  if (!current.enabled) return current;

  let changed = false;
  let shorteningEdits = current.shorteningEdits;
  const presetUsage = { ...current.presetUsage };

  if (presetId && presetId !== "custom") {
    presetUsage[presetId] = (presetUsage[presetId] ?? 0) + 1;
    changed = true;
  }

  if (upgradedDraft) {
    const upgLen = upgradedDraft.trim().length;
    const finalLen = finalSubmittedDraft.trim().length;
    if (upgLen >= 80 && finalLen > 0 && finalLen <= upgLen * 0.75) {
      shorteningEdits += 1;
      changed = true;
    }
  }

  if (!changed) return current;
  const next: PromptGenieTasteProfile = {
    ...current,
    shorteningEdits,
    presetUsage,
  };
  savePromptGenieTasteProfile(userId, next, storage);
  return next;
}

export function dismissPromptGenieTasteSuggestion(
  userId: string | null | undefined,
  suggestionId: string,
  storage?: TasteStorageLike
): PromptGenieTasteProfile {
  const current = loadPromptGenieTasteProfile(userId, storage);
  if (current.dismissedSuggestionIds.includes(suggestionId)) return current;
  const next: PromptGenieTasteProfile = {
    ...current,
    dismissedSuggestionIds: [...current.dismissedSuggestionIds, suggestionId],
  };
  savePromptGenieTasteProfile(userId, next, storage);
  return next;
}

export function approvePromptGenieTasteSuggestion(
  userId: string | null | undefined,
  suggestionId: string,
  storage?: TasteStorageLike
): PromptGenieTasteProfile {
  const current = loadPromptGenieTasteProfile(userId, storage);
  if (current.approvedSuggestionIds.includes(suggestionId)) return current;
  const next: PromptGenieTasteProfile = {
    ...current,
    approvedSuggestionIds: [...current.approvedSuggestionIds, suggestionId],
  };
  savePromptGenieTasteProfile(userId, next, storage);
  return next;
}

export function derivePromptGenieTasteSuggestions(
  profile: PromptGenieTasteProfile
): PromptGenieTasteSuggestion[] {
  const suggestions: PromptGenieTasteSuggestion[] = [];
  const blocked = new Set([...profile.dismissedSuggestionIds, ...profile.approvedSuggestionIds]);

  const conciseId = "concise-no-preamble";
  if (
    !blocked.has(conciseId) &&
    (profile.verboseReverts >= TASTE_SUGGESTION_THRESHOLD ||
      profile.shorteningEdits >= TASTE_SUGGESTION_THRESHOLD)
  ) {
    const rationale =
      profile.verboseReverts >= TASTE_SUGGESTION_THRESHOLD
        ? `You reverted verbose upgrades ${profile.verboseReverts} times.`
        : `You trimmed upgraded prompts ${profile.shorteningEdits} times before sending.`;
    suggestions.push({
      id: conciseId,
      title: "Keep upgrades crisp without filler preamble",
      rationale,
      ruleText:
        "Keep upgraded prompts concise and direct without filler preamble or redundant boilerplate.",
    });
  }

  const presetEntries = Object.entries(profile.presetUsage) as Array<
    [PromptGeniePresetId, number | undefined]
  >;
  for (const [presetId, count] of presetEntries) {
    if (presetId === "balanced" || presetId === "custom") continue;
    if (typeof count !== "number" || count < TASTE_SUGGESTION_THRESHOLD) continue;
    const suggestionId = `prefer-preset-${presetId}`;
    if (blocked.has(suggestionId)) continue;
    const label = PRESET_LABELS[presetId];
    suggestions.push({
      id: suggestionId,
      title: `Prefer ${label} structure by default`,
      rationale: `You used ${label} ${count} times recently.`,
      ruleText: `Prefer a ${label.toLowerCase()} prompt structure with clear deliverables.`,
    });
  }

  return suggestions.slice(0, 3);
}

export function appendTasteRuleToTemplate(currentTemplate: string, ruleText: string): string {
  const cleanRule = ruleText.trim();
  if (!cleanRule) return currentTemplate;
  if (currentTemplate.includes(cleanRule)) return currentTemplate;
  const trimmed = currentTemplate.trimEnd();
  return trimmed ? `${trimmed}\n- ${cleanRule}` : `- ${cleanRule}`;
}
