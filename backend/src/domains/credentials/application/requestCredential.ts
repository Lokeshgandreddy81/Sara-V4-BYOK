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
  getSiblingOpenRouterKey,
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

/** A saved key is never implicit consent to send work to another provider. */
export async function resolveCrossProviderFallbackCredentials(
  req: Request,
  payload: ProviderModelRequest & Pick<ChatRequest, "approvedFallbacks">
): Promise<Array<{ provider: ProviderId; apiKey: string; baseUrl: string }>> {
  const userId = req.principal?.uid;
  if (!userId || !payload.approvedFallbacks?.length) return [];
  const seen = new Set<ProviderId>([providerForModelRequest(payload), "custom"]);
  const fallbacks: Array<{ provider: ProviderId; apiKey: string; baseUrl: string }> = [];
  for (const { provider, baseUrl } of payload.approvedFallbacks.slice(0, 3)) {
    if (seen.has(provider)) continue;
    seen.add(provider);
    const catalog = PROVIDER_CATALOG[provider];
    if (!catalog.supportsSwarmTools && provider !== "google") continue;
    try {
      const approved = normalizeBaseUrl(baseUrl);
      const saved = await getProviderCredential(userId, provider);
      if (!saved?.apiKey?.trim()) continue;
      const destination = normalizeBaseUrl(saved.baseUrl?.trim() || catalog.defaultBaseUrl);
      if (destination !== approved) continue;
      fallbacks.push({ provider, apiKey: saved.apiKey.trim(), baseUrl: destination });
    } catch {
      // Invalid, changed or unreadable destinations are unavailable for this run.
    }
  }
  return fallbacks;
}
