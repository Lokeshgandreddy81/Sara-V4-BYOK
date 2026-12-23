import { createHmac } from "node:crypto";
import { getEncryptionKey } from "../../domains/credentials/application/credentialVault.js";
import { logEvent } from "../observability/logger.js";
import { getPrivacyLedger, type PrivacyLedgerBackend } from "./privacyLedgerRepository.js";
import { runWithProviderPiiVault, type ProviderPiiVault } from "./providerPiiBoundary.js";
import { createEphemeralPiiVault } from "./streamingPiiDetokenizer.js";

/**
 * "Redact PII before provider" is saved on the account as a privacy-ledger record with this
 * purpose (granted = on, withdrawn = off), so it holds on every device and for work that runs with
 * no request in flight, such as scheduled tasks.
 */
export const PII_REDACTION_PURPOSE = "pii_redaction_before_provider";

/** "unknown": the ledger could not be read, so nobody can say the user turned redaction off. */
export type AccountPiiRedaction = "on" | "off" | "unknown";

/** One ledger read per user at a time: concurrent requests share it. Nothing is kept afterwards. */
const inFlight = new Map<string, Promise<AccountPiiRedaction>>();

/**
 * Per-user placeholder key: the same value gets the same placeholder on every request, so prompts
 * that hold PII (memories, profile) stay byte-identical across turns and keep provider prompt-cache
 * hits. Derived from the server's master key, so a provider cannot reverse a placeholder.
 */
function placeholderKeyForUser(userId: string): Buffer {
  return createHmac("sha256", getEncryptionKey())
    .update(`sara-pii-placeholder-v1:${userId}`)
    .digest();
}

export function createProviderPiiVault(userId: string | undefined): ProviderPiiVault {
  return createEphemeralPiiVault(userId ? { placeholderKey: placeholderKeyForUser(userId) } : {});
}

/**
 * The account's current setting, read fresh for every request so a change made on any device or
 * server instance applies to the next request everywhere.
 */
export function accountPiiRedaction(
  userId: string,
  ledger: PrivacyLedgerBackend = getPrivacyLedger()
): Promise<AccountPiiRedaction> {
  const pending = inFlight.get(userId);
  if (pending) return pending;
  const lookup = ledger
    .latestConsentStatus(userId, PII_REDACTION_PURPOSE)
    .then((status): AccountPiiRedaction => (status === "granted" ? "on" : "off"))
    .catch((error: unknown): AccountPiiRedaction => {
      logEvent("Could not read the account PII redaction setting; redacting to be safe", {
        errorType: error instanceof Error ? error.name : "UnknownError",
      });
      return "unknown";
    })
    .finally(() => inFlight.delete(userId));
  inFlight.set(userId, lookup);
  return lookup;
}

/**
 * Runs `fn` redacted unless the account has redaction off: for provider calls made with no request
 * in flight. Images are never consented here, so a provider call carrying one fails.
 */
export async function runInAccountPiiScope<T>(
  userId: string,
  fn: () => Promise<T>,
  ledger?: PrivacyLedgerBackend
): Promise<T> {
  if ((await accountPiiRedaction(userId, ledger)) === "off") return await fn();
  return await runWithProviderPiiVault(createProviderPiiVault(userId), fn);
}
