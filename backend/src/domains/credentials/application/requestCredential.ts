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
import {
  buildPluginInstructions,
  getInstalledPlugins,
  getUserMcpServers,
  getWebSearchConnector,
  saveUserMcpServers,
} from "./connectorVault.js";
import { grantNeedsRefresh, refreshMcpOAuthGrant, type OAuthFetch } from "./mcpOAuth.js";
import { createUserWebSearchFn, type UserWebSearchFn } from "./webSearchClient.js";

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

/** Whether `requested` is the endpoint a saved credential already uses (its own or the default). */
export function sameEndpoint(
  requested: string,
  savedBaseUrl: string | undefined,
  provider: ProviderId
): boolean {
  try {
    return (
      normalizeBaseUrl(requested) ===
      normalizeBaseUrl(savedBaseUrl?.trim() || PROVIDER_CATALOG[provider].defaultBaseUrl)
    );
  } catch {
    return false;
  }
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
  if (headerApiKey?.trim()) return { apiKey: headerApiKey.trim(), baseUrl: callerBaseUrl };

  // A vault key only ever goes to the endpoint saved with it. Letting a request header choose
  // the destination would turn any stolen session into a way to read the stored key.
  const savedKey = savedCredential?.apiKey?.trim();
  if (savedKey) {
    if (headerBaseUrl?.trim() && !sameEndpoint(headerBaseUrl, savedCredential?.baseUrl, provider)) {
      logEvent("WARN x-provider-base-url ignored for a saved vault key", {
        userId: req.principal?.uid,
        provider,
      });
    }
    return { apiKey: savedKey, baseUrl: savedCredential?.baseUrl };
  }

  const siblingKey = req.principal?.uid
    ? await getSiblingOpenRouterKey(req.principal.uid, provider, callerBaseUrl)
    : undefined;
  if (siblingKey) return { apiKey: siblingKey, baseUrl: callerBaseUrl };

  // Strictly BYOK: Sara has no server-owned provider key for any model, free ones included.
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
      // The contract requires a model whenever a member sets a provider; stored rows that
      // predate that rule fail clearly instead of guessing a model from registry order.
      return {
        ok: false,
        status: 400,
        error: `Team member "${member.name}" sets provider "${member.providerId}" without a model. Choose a model for this member.`,
      };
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
      apiKey = userKey;
      baseUrl = savedBaseUrl || providerMeta.defaultBaseUrl;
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

export interface UserConnectorTools {
  /** web_search billed to the user's own search account; absent until they connect one. */
  webSearchFn?: UserWebSearchFn;
  /** MCP servers the user connected, each with the user's own token or OAuth access token. */
  mcpServers: Array<{ name: string; url: string; bearerToken?: string }>;
  /** Workflow guidance from the user's installed plugins, for the system prompt. */
  pluginInstructions?: string;
}

/**
 * The signed-in user's own connectors and plugins for this turn. OAuth access tokens about to
 * expire are refreshed first (through `fetchImpl`, which callers bind to the SSRF-guarded
 * fetch); a server whose sign-in cannot be refreshed is marked for reconnect and left out. An
 * unreadable record is skipped (and logged) rather than failing the chat turn.
 */
export async function resolveUserConnectorTools(
  req: Request,
  fetchImpl?: OAuthFetch
): Promise<UserConnectorTools> {
  const uid = req.principal?.uid;
  if (!uid) return { mcpServers: [] };
  const [webSearch, storedServers, pluginIds] = await Promise.all([
    getWebSearchConnector(uid).catch((error: unknown) => skipUnreadable(req, "web-search", error)),
    getUserMcpServers(uid).catch((error: unknown) => skipUnreadable(req, "mcp", error)),
    getInstalledPlugins(uid).catch((error: unknown) => skipUnreadable(req, "plugins", error)),
  ]);

  const servers = storedServers ?? [];
  let changed = false;
  const usable: UserConnectorTools["mcpServers"] = [];
  for (const [index, server] of servers.entries()) {
    if (!server.oauth) {
      usable.push({
        name: server.name,
        url: server.url,
        ...(server.bearerToken ? { bearerToken: server.bearerToken } : {}),
      });
      continue;
    }
    let grant = server.oauth;
    if (!grant.invalid && grantNeedsRefresh(grant) && fetchImpl) {
      try {
        grant = await refreshMcpOAuthGrant(grant, fetchImpl);
      } catch {
        grant = { ...grant, invalid: true };
        logEvent("WARN connector oauth refresh failed", { requestId: req.id, connector: "mcp" });
      }
      servers[index] = { ...server, oauth: grant };
      changed = true;
    }
    if (!grant.invalid) {
      usable.push({ name: server.name, url: server.url, bearerToken: grant.accessToken });
    }
  }
  if (changed) await saveUserMcpServers(uid, servers);

  const pluginInstructions = buildPluginInstructions(pluginIds ?? []);

  return {
    ...(webSearch
      ? { webSearchFn: createUserWebSearchFn(webSearch.service, webSearch.apiKey) }
      : {}),
    mcpServers: usable,
    ...(pluginInstructions ? { pluginInstructions } : {}),
  };
}

function skipUnreadable(req: Request, connector: string, error: unknown): null {
  if (!(error instanceof CredentialDecryptionError)) throw error;
  logEvent("WARN connector record unreadable", { requestId: req.id, connector });
  return null;
}
