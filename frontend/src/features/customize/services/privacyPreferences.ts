export const DPDP_POLICY_VERSION = "2026-12-20-dpdp-v1";
export const PRIVACY_PREFERENCES_STORAGE_KEY = "sara:privacy-dpdp-preferences:v1";

export interface DpdpConsentPurposes {
  byokInference: boolean;
  memoryStorage: boolean;
  analyticsTelemetry: boolean;
}

export interface PrivacyPreferences {
  redactPiiBeforeProvider: boolean;
  dpdpConsentGranted: boolean;
  dpdpConsentVersion: string;
  dpdpConsentUpdatedAt: number | null;
  purposes: DpdpConsentPurposes;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function createDefaultPrivacyPreferences(): PrivacyPreferences {
  return {
    redactPiiBeforeProvider: false,
    dpdpConsentGranted: false,
    dpdpConsentVersion: DPDP_POLICY_VERSION,
    dpdpConsentUpdatedAt: null,
    purposes: {
      byokInference: true,
      memoryStorage: true,
      analyticsTelemetry: false,
    },
  };
}

export function sanitizePrivacyPreferences(raw: unknown): PrivacyPreferences {
  const defaults = createDefaultPrivacyPreferences();
  if (!raw || typeof raw !== "object") return defaults;
  const candidate = raw as Partial<PrivacyPreferences> & {
    purposes?: Partial<DpdpConsentPurposes>;
  };

  return {
    redactPiiBeforeProvider: Boolean(candidate.redactPiiBeforeProvider),
    dpdpConsentGranted: Boolean(candidate.dpdpConsentGranted),
    dpdpConsentVersion:
      typeof candidate.dpdpConsentVersion === "string" &&
      candidate.dpdpConsentVersion.trim().length > 0
        ? candidate.dpdpConsentVersion.trim()
        : DPDP_POLICY_VERSION,
    dpdpConsentUpdatedAt:
      typeof candidate.dpdpConsentUpdatedAt === "number" &&
      Number.isFinite(candidate.dpdpConsentUpdatedAt)
        ? candidate.dpdpConsentUpdatedAt
        : null,
    purposes: {
      byokInference:
        typeof candidate.purposes?.byokInference === "boolean"
          ? candidate.purposes.byokInference
          : defaults.purposes.byokInference,
      memoryStorage:
        typeof candidate.purposes?.memoryStorage === "boolean"
          ? candidate.purposes.memoryStorage
          : defaults.purposes.memoryStorage,
      analyticsTelemetry:
        typeof candidate.purposes?.analyticsTelemetry === "boolean"
          ? candidate.purposes.analyticsTelemetry
          : defaults.purposes.analyticsTelemetry,
    },
  };
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function loadPrivacyPreferences(
  storage: StorageLike | null = getDefaultStorage()
): PrivacyPreferences {
  if (!storage) return createDefaultPrivacyPreferences();
  try {
    const raw = storage.getItem(PRIVACY_PREFERENCES_STORAGE_KEY);
    if (!raw) return createDefaultPrivacyPreferences();
    return sanitizePrivacyPreferences(JSON.parse(raw));
  } catch {
    return createDefaultPrivacyPreferences();
  }
}

export function savePrivacyPreferences(
  prefs: PrivacyPreferences,
  storage: StorageLike | null = getDefaultStorage()
): PrivacyPreferences {
  const sanitized = sanitizePrivacyPreferences(prefs);
  if (storage) {
    try {
      storage.setItem(PRIVACY_PREFERENCES_STORAGE_KEY, JSON.stringify(sanitized));
    } catch {
      // Ignore storage quota errors gracefully.
    }
  }
  return sanitized;
}

export function setPiiRedactionEnabled(
  current: PrivacyPreferences,
  enabled: boolean,
  storage: StorageLike | null = getDefaultStorage()
): PrivacyPreferences {
  return savePrivacyPreferences(
    {
      ...current,
      redactPiiBeforeProvider: enabled,
    },
    storage
  );
}

export function updateDpdpConsent(
  current: PrivacyPreferences,
  update: {
    granted: boolean;
    purposes?: Partial<DpdpConsentPurposes>;
    nowMs?: number;
  },
  storage: StorageLike | null = getDefaultStorage()
): PrivacyPreferences {
  const nextPurposes: DpdpConsentPurposes = {
    ...current.purposes,
    ...(update.purposes ?? {}),
  };
  return savePrivacyPreferences(
    {
      ...current,
      dpdpConsentGranted: update.granted,
      dpdpConsentVersion: DPDP_POLICY_VERSION,
      dpdpConsentUpdatedAt: update.nowMs ?? Date.now(),
      purposes: nextPurposes,
    },
    storage
  );
}
