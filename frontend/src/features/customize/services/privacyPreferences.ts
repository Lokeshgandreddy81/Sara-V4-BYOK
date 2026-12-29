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

/** This device's copy of "Redact PII before provider" ("1" or "0"); the account's setting decides. */
export const PII_REDACTION_HEADER = "X-Sara-Redact-Pii";
/** Shown when the user declines to send images while redaction is on. */
export const UNREDACTED_IMAGES_DECLINED_MESSAGE =
  "Nothing was sent: PII redaction is on and images can't be redacted. Remove the images, or turn redaction off in Privacy settings, and try again.";

/** Sent after the user agrees to send images, which can't be redacted. */
export const UNREDACTED_IMAGES_CONSENT_HEADER = "X-Sara-Allow-Unredacted-Images";

export function applyPiiRedactionHeader(
  headers: Headers,
  storage: StorageLike | null = getDefaultStorage()
): void {
  // "0" is sent too: if the server can't read the account's setting, this copy is what it goes by.
  headers.set(
    PII_REDACTION_HEADER,
    loadPrivacyPreferences(storage).redactPiiBeforeProvider ? "1" : "0"
  );
}

/** Account privacy-ledger purpose that stores the redaction choice, so it holds on every device. */
export const PII_REDACTION_PURPOSE = "pii_redaction_before_provider";

/** Images the user already agreed to send unredacted, by attachment id (bounded). */
const approvedImageIds = new Set<string>();
const MAX_APPROVED_IMAGE_IDS = 200;

type ImageToSend = { id?: string };

/** Whether an image may go to the provider without asking the user about it. */
export function mayBeSent(image: ImageToSend): boolean {
  return (
    !loadPrivacyPreferences().redactPiiBeforeProvider ||
    Boolean(image.id && approvedImageIds.has(image.id))
  );
}

/**
 * Images are sent to the provider as they are: redaction covers text only. With redaction on, asks
 * before a request carries images and, if the user agrees, marks the request so the server lets it
 * through. `images` may be the images themselves: ones the user already approved (by attachment
 * id, in the composer) are not asked about again. Returns false when the user declines, so the
 * caller must not send.
 */
export function confirmUnredactedImages(
  headers: Headers,
  images: number | readonly ImageToSend[],
  options: {
    /** What is being sent, when it isn't simply "this image" / "these N images". */
    subject?: string;
    storage?: StorageLike | null;
    confirm?: (message: string) => boolean;
  } = {}
): boolean {
  const storage = options.storage === undefined ? getDefaultStorage() : options.storage;
  const total = typeof images === "number" ? images : images.length;
  if (total <= 0 || !loadPrivacyPreferences(storage).redactPiiBeforeProvider) return true;
  const unapproved =
    typeof images === "number"
      ? images
      : images.filter((image) => !image.id || !approvedImageIds.has(image.id)).length;
  if (unapproved > 0) {
    const subject =
      options.subject ?? (unapproved === 1 ? "this image" : `these ${unapproved} images`);
    if (!askToSendUnredactedImages(headers, subject, options.confirm)) return false;
    if (typeof images !== "number") {
      for (const image of images) if (image.id) approvedImageIds.add(image.id);
      while (approvedImageIds.size > MAX_APPROVED_IMAGE_IDS) {
        approvedImageIds.delete(approvedImageIds.values().next().value as string);
      }
    }
  }
  headers.set(UNREDACTED_IMAGES_CONSENT_HEADER, "1");
  return true;
}

/**
 * Asks whatever this device's copy of the setting says: for when the server reports redaction is
 * on. Sets the consent header if the user agrees.
 */
export function askToSendUnredactedImages(
  headers: Headers,
  subject: string,
  confirm: (message: string) => boolean = (message) => window.confirm(message)
): boolean {
  const agreed = confirm(
    `PII redaction is on, but images can't be redacted. Send ${subject} to your provider unredacted?`
  );
  if (agreed) headers.set(UNREDACTED_IMAGES_CONSENT_HEADER, "1");
  return agreed;
}

/**
 * Before sending images while this device's copy says redaction is off: the account may have had
 * it turned on elsewhere, so check the account first (then ask, if it is on).
 */
export function shouldCheckAccountBeforeSendingImages(
  imageCount: number,
  storage: StorageLike | null = getDefaultStorage()
): boolean {
  return imageCount > 0 && !loadPrivacyPreferences(storage).redactPiiBeforeProvider;
}

/** The server reported redaction on (set on another device): update this device's copy. */
export function rememberPiiRedactionOn(storage: StorageLike | null = getDefaultStorage()): void {
  const current = loadPrivacyPreferences(storage);
  if (!current.redactPiiBeforeProvider) setPiiRedactionEnabled(current, true, storage);
}

/** The server's answer when a redacting request needs images the user has not agreed to send. */
export function isUnredactedImagesConsentRequired(body: unknown): boolean {
  return (
    typeof body === "object" &&
    body !== null &&
    (body as { code?: unknown }).code === "PII_IMAGES_NEED_CONSENT"
  );
}
