import type { Request } from "express";
import {
  getModelMeta,
  MODEL_REGISTRY,
  PROVIDER_CATALOG,
  type ChatRequest,
  type ProviderId,
  type TeamPreset,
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

export interface ResolvedTeamMemberCredential {
  memberId: string;
  name: string;
  typeName: string;
  role: string;
  providerId: ProviderId;
  upstreamModelId: string;
  catalogModelId?: string;
  apiKey: string;
  baseUrl: string;
  inheritedParent: boolean;
}

export type TeamPresetCredentialResolution =
  | { ok: true; routes: ResolvedTeamMemberCredential[] }
  | { ok: false; status: 400 | 401; error: string };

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

/**
 * Resolves and validates BYOK provider credentials for every member of a saved team preset
 * before any upstream provider call runs. Never falls back to another provider when a
 * member's configured provider has no key.
 */
export async function resolveTeamPresetMemberCredentials(params: {
  userId: string;
  teamPreset: TeamPreset;
  primaryPayload: ProviderModelRequest;
  primaryCredential: { apiKey: string; baseUrl: string | undefined };
}): Promise<TeamPresetCredentialResolution> {
  const { userId, teamPreset, primaryPayload, primaryCredential } = params;
  const primaryProvider = providerForModelRequest(primaryPayload);
  const primaryCatalogModelId =
    primaryPayload.model !== "custom-model" && MODEL_REGISTRY[primaryPayload.model]
      ? primaryPayload.model
      : undefined;
  const primaryUpstreamModelId =
    primaryPayload.model === "custom-model"
      ? primaryPayload.customModel?.trim() || getModelMeta(primaryPayload.model).upstreamModelId
      : getModelMeta(primaryPayload.model).upstreamModelId;
  const primaryBaseUrl =
    primaryCredential.baseUrl?.trim() || PROVIDER_CATALOG[primaryProvider].defaultBaseUrl;

  const vaultCache = new Map<ProviderId, Awaited<ReturnType<typeof getProviderCredential>>>();
  const loadSavedCredential = async (provider: ProviderId) => {
    if (vaultCache.has(provider)) return vaultCache.get(provider) ?? null;
    const saved = await getProviderCredential(userId, provider);
    vaultCache.set(provider, saved);
    return saved;
  };

  const routes: ResolvedTeamMemberCredential[] = [];

  for (const member of teamPreset.members) {
    const hasExplicitRoute = Boolean(member.providerId || member.modelId || member.customModel);
    if (!hasExplicitRoute) {
      routes.push({
        memberId: member.id,
        name: member.name,
        typeName: member.typeName,
        role: member.role,
        providerId: primaryProvider,
        upstreamModelId: primaryUpstreamModelId,
        ...(primaryCatalogModelId ? { catalogModelId: primaryCatalogModelId } : {}),
        apiKey: primaryCredential.apiKey,
        baseUrl: primaryBaseUrl,
        inheritedParent: true,
      });
      continue;
    }

    let provider: ProviderId;
    let upstreamModelId: string;
    let catalogModelId: string | undefined;

    if (member.modelId === "custom-model" || member.customModel) {
      if (!member.providerId || !member.customModel?.trim()) {
        return {
          ok: false,
          status: 400,
          error: `MISSING_CUSTOM_MODEL:Team member "${member.name}" requires both providerId and customModel.`,
        };
      }
      provider = member.providerId;
      upstreamModelId = member.customModel.trim();
      catalogModelId = undefined;
    } else if (member.modelId) {
      const meta = MODEL_REGISTRY[member.modelId];
      if (!meta) {
        return {
          ok: false,
          status: 400,
          error: `UNKNOWN_MODEL:Team member "${member.name}" references unknown model "${member.modelId}".`,
        };
      }
      if (member.providerId && member.providerId !== meta.provider) {
        return {
          ok: false,
          status: 400,
          error: `Team member "${member.name}" specifies provider "${member.providerId}" which does not match model "${member.modelId}" (${meta.provider}).`,
        };
      }
      provider = meta.provider;
      upstreamModelId = meta.upstreamModelId;
      catalogModelId = meta.id;
    } else {
      // Only providerId was specified: inherit primary model if same provider, else pick a verified tool-capable model.
      provider = member.providerId!;
      if (provider === primaryProvider) {
        upstreamModelId = primaryUpstreamModelId;
        catalogModelId = primaryCatalogModelId;
      } else {
        const candidate = Object.values(MODEL_REGISTRY).find(
          (entry) =>
            entry.provider === provider &&
            entry.isChatModel === true &&
            entry.catalogStatus === "verified" &&
            entry.supportsTools !== false
        );
        if (!candidate) {
          return {
            ok: false,
            status: 400,
            error: `Team member "${member.name}" specifies provider "${provider}" without a modelId and no verified tool-capable default model is available.`,
          };
        }
        upstreamModelId = candidate.upstreamModelId;
        catalogModelId = candidate.id;
      }
    }

    const providerMeta = PROVIDER_CATALOG[provider];
    if (!providerMeta.supportsSwarmTools) {
      return {
        ok: false,
        status: 400,
        error: `Team member "${member.name}" uses provider "${providerMeta.name}", which does not support specialist tool runs.`,
      };
    }

    let apiKey: string | undefined;
    let baseUrl: string;
    if (provider === primaryProvider) {
      apiKey = primaryCredential.apiKey;
      baseUrl = primaryBaseUrl;
    } else {
      const saved = await loadSavedCredential(provider);
      const savedBaseUrl = saved?.baseUrl?.trim();
      const siblingKey = saved?.apiKey?.trim()
        ? undefined
        : await getSiblingOpenRouterKey(userId, provider, savedBaseUrl);
      const userKey = saved?.apiKey?.trim() || siblingKey;
      if (userKey) {
        apiKey = userKey;
        baseUrl = savedBaseUrl || providerMeta.defaultBaseUrl;
      } else {
        const isCatalogFree = Boolean(catalogModelId && MODEL_REGISTRY[catalogModelId]?.isFree);
        const freeTierKey = isCatalogFree ? getConfiguredFreeTierKey() : undefined;
        if (freeTierKey) {
          apiKey = freeTierKey;
          baseUrl = PROVIDER_CATALOG.custom.defaultBaseUrl;
        } else {
          baseUrl = savedBaseUrl || providerMeta.defaultBaseUrl;
        }
      }
    }

    if (!isValidApiKey(apiKey)) {
      return {
        ok: false,
        status: 401,
        error: `MISSING_API_KEY:${provider}:Team member "${member.name}" requires your own ${providerMeta.name} API key in Customize → Providers.`,
      };
    }

    routes.push({
      memberId: member.id,
      name: member.name,
      typeName: member.typeName,
      role: member.role,
      providerId: provider,
      upstreamModelId,
      ...(catalogModelId ? { catalogModelId } : {}),
      apiKey,
      baseUrl,
      inheritedParent: false,
    });
  }

  return { ok: true, routes };
}
