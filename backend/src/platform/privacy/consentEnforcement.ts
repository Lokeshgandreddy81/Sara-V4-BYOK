import type { NextFunction, Request, Response } from "express";
import { logger } from "../observability/logger.js";
import { getPrivacyLedger, type PrivacyLedgerBackend } from "./privacyLedgerRepository.js";

export const DPDP_AGE_ATTESTATION_PURPOSE = "age_18_plus_attestation";
export const DPDP_BYOK_INFERENCE_PURPOSE = "byok_inference";
export const DPDP_MEMORY_STORAGE_PURPOSE = "memory_storage";

export const DPDP_UNDER_18_BLOCKED_CODE = "DPDP_UNDER_18_BLOCKED";
export const DPDP_CONSENT_REQUIRED_CODE = "DPDP_CONSENT_REQUIRED";
export const DPDP_MEMORY_CONSENT_REQUIRED_CODE = "DPDP_MEMORY_CONSENT_REQUIRED";

/**
 * Returns true only when the user explicitly has a latest status of `"withdrawn"` for `purpose`.
 * Accounts with no recorded decision (`null`) stay permitted so existing users are unaffected.
 * On transient ledger read failures, logs a warning and fails open so a brief outage does not
 * lock out all users from chat or study features.
 */
export async function isPurposeWithdrawn(
  userId: string | null | undefined,
  purpose: string,
  ledger: PrivacyLedgerBackend = getPrivacyLedger()
): Promise<boolean> {
  if (!userId) return false;
  try {
    return (await ledger.latestConsentStatus(userId, purpose)) === "withdrawn";
  } catch (error) {
    logger.warn(
      {
        event: "dpdp_consent_check_unavailable",
        purpose,
        errorType: error instanceof Error ? error.name : "UnknownError",
      },
      "Could not read DPDP consent status; continuing without blocking."
    );
    return false;
  }
}

export async function isMemoryStorageWithdrawn(
  userId: string | null | undefined,
  ledger: PrivacyLedgerBackend = getPrivacyLedger()
): Promise<boolean> {
  return isPurposeWithdrawn(userId, DPDP_MEMORY_STORAGE_PURPOSE, ledger);
}

/**
 * Express middleware factory enforcing DPDP Section 9 age gate and `byok_inference` consent on
 * cloud AI processing endpoints.
 */
export function createCloudProcessingConsentGuard(
  ledgerProvider: () => PrivacyLedgerBackend = getPrivacyLedger
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const userId = req.principal?.uid;
    if (!userId) {
      next();
      return;
    }
    const ledger = ledgerProvider();
    if (await isPurposeWithdrawn(userId, DPDP_AGE_ATTESTATION_PURPOSE, ledger)) {
      res.status(403).json({
        code: DPDP_UNDER_18_BLOCKED_CODE,
        error:
          "Under India DPDP Act 2023 Section 9, accounts marked under 18 cannot use cloud AI processing.",
        requestId: req.id,
      });
      return;
    }
    if (await isPurposeWithdrawn(userId, DPDP_BYOK_INFERENCE_PURPOSE, ledger)) {
      res.status(403).json({
        code: DPDP_CONSENT_REQUIRED_CODE,
        error:
          "BYOK AI inference consent is withdrawn. Re-grant it in Privacy settings to continue.",
        requestId: req.id,
      });
      return;
    }
    next();
  };
}

/**
 * Express middleware factory enforcing `memory_storage` consent on memory write/preview endpoints.
 * Read/list/export/delete endpoints stay open so users can always inspect or remove stored data.
 */
export function createMemoryStorageConsentGuard(
  ledgerProvider: () => PrivacyLedgerBackend = getPrivacyLedger
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const userId = req.principal?.uid;
    if (!userId) {
      next();
      return;
    }
    if (await isMemoryStorageWithdrawn(userId, ledgerProvider())) {
      res.status(403).json({
        code: DPDP_MEMORY_CONSENT_REQUIRED_CODE,
        error:
          "Workspace memory consent is withdrawn. Re-grant it in Privacy settings to save or update memories.",
        requestId: req.id,
      });
      return;
    }
    next();
  };
}

export const requireCloudProcessingConsent = createCloudProcessingConsentGuard();
export const requireMemoryStorageConsent = createMemoryStorageConsentGuard();
