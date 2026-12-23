import { useCallback, useMemo, useSyncExternalStore } from "react";
import {
  SEASONAL_PREFERENCE_KEY,
  isSnowSeason,
  parseSeasonalPreference,
  resolveSeasonalEffectsEnabled,
  type SeasonalPreference,
} from "./seasonalEffects";

const listeners = new Set<() => void>();

function readPreference(): SeasonalPreference {
  try {
    return parseSeasonalPreference(window.localStorage.getItem(SEASONAL_PREFERENCE_KEY));
  } catch {
    return null;
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === SEASONAL_PREFERENCE_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function writePreference(value: "on" | "off"): void {
  try {
    window.localStorage.setItem(SEASONAL_PREFERENCE_KEY, value);
  } catch {
    // Storage unavailable: the choice lasts for this page only.
  }
  listeners.forEach((listener) => listener());
}

export interface SeasonalEffectsState {
  /** Within Dec 1 – Jan 6; the toggle is only offered then. */
  inSeason: boolean;
  enabled: boolean;
  setEnabled: (enabled: boolean) => void;
}

export function useSeasonalEffects(): SeasonalEffectsState {
  // Evaluated once per mount: a session that crosses midnight on Jan 6 keeps
  // its snow until the next load, which is harmless.
  const inSeason = useMemo(() => isSnowSeason(), []);
  const preference = useSyncExternalStore(subscribe, readPreference, () => null);
  const automated = typeof navigator !== "undefined" && navigator.webdriver === true;
  const enabled = resolveSeasonalEffectsEnabled({ inSeason, preference, automated });
  const setEnabled = useCallback((next: boolean) => writePreference(next ? "on" : "off"), []);
  return { inSeason, enabled, setEnabled };
}
