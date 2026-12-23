import { authenticatedChatFetch } from "../../../app/api/chatApi";
import {
  DPDP_POLICY_VERSION,
  loadPrivacyPreferences,
  PII_REDACTION_PURPOSE,
  setPiiRedactionEnabled,
  type StorageLike,
} from "./privacyPreferences";

type AccountFetch = (path: string, init: RequestInit, userId: string) => Promise<Response>;

/**
 * "Redact PII before provider" is saved on the account, so the server redacts for every device and
 * for scheduled work. The browser keeps a copy only to know when to ask before sending images.
 */
export async function saveAccountPiiRedaction(
  userId: string,
  enabled: boolean,
  fetcher: AccountFetch = authenticatedChatFetch
): Promise<boolean> {
  try {
    const response = await fetcher(
      "/api/privacy/consent",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          purpose: PII_REDACTION_PURPOSE,
          policyVersion: DPDP_POLICY_VERSION,
          status: enabled ? "granted" : "withdrawn",
        }),
      },
      userId
    );
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * On sign-in: the account's saved choice replaces this device's copy. An account that never saved
 * one takes this device's choice, if it was on, so turning redaction on before this change still
 * counts everywhere. Returns the choice in effect, or null if the account could not be read.
 */
export async function syncPiiRedactionFromAccount(
  userId: string,
  options: { fetcher?: AccountFetch; storage?: StorageLike | null } = {}
): Promise<boolean | null> {
  const fetcher = options.fetcher ?? authenticatedChatFetch;
  let consents: Array<{ purpose: string; status: string }>;
  try {
    const response = await fetcher("/api/privacy/consent", {}, userId);
    if (!response.ok) return null;
    const data = (await response.json()) as { consents?: unknown };
    if (!Array.isArray(data.consents)) return null;
    consents = data.consents as Array<{ purpose: string; status: string }>;
  } catch {
    return null;
  }
  const local = loadPrivacyPreferences(options.storage);
  const saved = consents.find((record) => record.purpose === PII_REDACTION_PURPOSE);
  if (!saved) {
    if (local.redactPiiBeforeProvider) await saveAccountPiiRedaction(userId, true, fetcher);
    return local.redactPiiBeforeProvider;
  }
  const enabled = saved.status === "granted";
  if (enabled !== local.redactPiiBeforeProvider) {
    setPiiRedactionEnabled(local, enabled, options.storage);
  }
  return enabled;
}
