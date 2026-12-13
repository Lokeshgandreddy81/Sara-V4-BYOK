import type { Request } from "express";
import {
  getModelMeta,
  MODEL_REGISTRY,
  PROVIDER_CATALOG,
  type ChatRequest,
  type ProviderId,
} from "@charan-interiors/contracts";
import {
  isValidApiKey,
  normalizeBaseUrl,
  sanitizeApiKey,
  sanitizeBaseUrl,
} from "../../../platform/config/index.js";
import {
  CredentialDecryptionError,
  getProviderCredential,
  listProviderCredentials,
} from "./credentialVault.js";
import { logEvent } from "../../../platform/observability/logger.js";

export type ProviderModelRequest = Pick<ChatRequest, "model" | "customModel" | "customProvider">;

/**
 * Optional host-configured key restricted exclusively to verified catalog Free ($0/M) models.
 * Paid and custom models remain strictly BYOK with zero server key fallback.
 */
export function getConfiguredFreeTierKey(): string | undefined {
  const candidate = process.env["OPENROUTER_FREE_API_KEY"]?.trim();
  return isValidApiKey(candidate) ? candidate : undefined;
}

export function providerForModelRequest(payload: ProviderModelRequest): ProviderId {
  return payload.model === "custom-model"
    ? payload.customProvider || "custom"
    : getModelMeta(payload.model).provider;
}

/**
 * `custom` (Sara's free OpenRouter models and custom IDs) and `openrouter` (the full OpenRouter
 * catalog) both default to OpenRouter, so one saved OpenRouter key serves both.
 */
const OPENROUTER_KEY_SIBLING: Partial<Record<ProviderId, ProviderId>> = {
  custom: "openrouter",
  openrouter: "custom",
};

function isOpenRouterEndpoint(baseUrl: string | undefined): boolean {
  if (!baseUrl?.trim()) return true;
  try {
    return (
      normalizeBaseUrl(baseUrl) === normalizeBaseUrl(PROVIDER_CATALOG.openrouter.defaultBaseUrl)
    );
  } catch {
    return false;
  }
}

/**
 * The sibling's saved key, only when both the request and the sibling credential point at
 * OpenRouter itself: a key saved for another endpoint must never be sent to OpenRouter, and an
 * OpenRouter key must never follow a caller-chosen endpoint elsewhere.
 */
async function getSiblingOpenRouterKey(
  userId: string,
  provider: ProviderId,
  requestBaseUrl: string | undefined
): Promise<string | undefined> {
  const sibling = OPENROUTER_KEY_SIBLING[provider];
  if (!sibling || !isOpenRouterEndpoint(requestBaseUrl)) return undefined;
  try {
    const credential = await getProviderCredential(userId, sibling);
    const apiKey = credential?.apiKey?.trim();
    return apiKey && isOpenRouterEndpoint(credential?.baseUrl) ? apiKey : undefined;
  } catch (error) {
    logEvent("WARN sibling OpenRouter credential unreadable", {
      userId,
      provider: sibling,
      error: error instanceof Error ? error.message : "UnknownError",
    });
    return undefined;
  }
}

export async function resolveRequestProviderCredential(
  req: Request,
  payload: ProviderModelRequest
): Promise<{ apiKey: string | undefined; baseUrl: string | undefined }> {
  const rawKey = Array.isArray(req.headers["x-provider-key"])
    ? req.headers["x-provider-key"][0]
    : req.headers["x-provider-key"];
  const rawBaseUrl = Array.isArray(req.headers["x-provider-base-url"])
    ? req.headers["x-provider-base-url"][0]
    : req.headers["x-provider-base-url"];
  const headerApiKey = sanitizeApiKey(rawKey);
  const headerBaseUrl = sanitizeBaseUrl(rawBaseUrl);
  const provider = providerForModelRequest(payload);

  let savedCredential = null;
  if (req.principal?.uid) {
    try {
      savedCredential = await getProviderCredential(req.principal.uid, provider);
    } catch (error) {
      logEvent("WARN getProviderCredential failed in resolveRequestProviderCredential", {
        userId: req.principal.uid,
        provider,
        error: error instanceof Error ? error.message : "UnknownError",
      });
      // A corrupted vault row only blocks the request when no header key can replace it.
      if (error instanceof CredentialDecryptionError && !headerApiKey) throw error;
    }
  }

  const callerBaseUrl = headerBaseUrl?.trim() || savedCredential?.baseUrl;
  const userKey =
    headerApiKey?.trim() ||
    savedCredential?.apiKey ||
    (req.principal?.uid
      ? await getSiblingOpenRouterKey(req.principal.uid, provider, callerBaseUrl)
      : undefined);
  if (userKey) return { apiKey: userKey, baseUrl: callerBaseUrl };

  const isCatalogFreeModel =
    payload.model !== "custom-model" && MODEL_REGISTRY[payload.model]?.isFree === true;
  const freeTierKey = isCatalogFreeModel ? getConfiguredFreeTierKey() : undefined;
  // The host-owned free-tier key must only ever reach OpenRouter: caller-supplied endpoints
  // (header or saved vault override) would otherwise exfiltrate it to an arbitrary host.
  if (freeTierKey) return { apiKey: freeTierKey, baseUrl: PROVIDER_CATALOG.custom.defaultBaseUrl };

  return { apiKey: undefined, baseUrl: callerBaseUrl };
}

/**
 * Loads up to 3 secondary saved BYOK provider credentials from the user's vault so the
 * swarm circuit breaker can automatically fail over across providers on sustained 429/5xx.
 */
export async function resolveCrossProviderFallbackCredentials(
  req: Request,
  payload: ProviderModelRequest
): Promise<Array<{ provider: ProviderId; apiKey: string; baseUrl?: string | undefined }>> {
  const userId = req.principal?.uid;
  if (!userId) return [];
  const primaryProvider = providerForModelRequest(payload);
  try {
    const configuredProviders = await listProviderCredentials(userId);
    const fallbacks: Array<{ provider: ProviderId; apiKey: string; baseUrl?: string | undefined }> =
      [];
    for (const provider of configuredProviders) {
      if (provider === primaryProvider || provider === "custom") continue;
      if (fallbacks.length >= 3) break;
      try {
        const cred = await getProviderCredential(userId, provider);
        if (cred?.apiKey?.trim()) {
          fallbacks.push({
            provider,
            apiKey: cred.apiKey.trim(),
            ...(cred.baseUrl?.trim() ? { baseUrl: cred.baseUrl.trim() } : {}),
          });
        }
      } catch {
        // Skip unreadable secondary credentials without interrupting primary execution.
      }
    }
    return fallbacks;
  } catch {
    return [];
  }
}
