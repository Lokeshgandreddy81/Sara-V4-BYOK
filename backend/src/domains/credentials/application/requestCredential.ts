import type { Request } from "express";
import {
  catalogIdForServer,
  getModelMeta,
  MODEL_REGISTRY,
  PROVIDER_CATALOG,
  isProviderRetired,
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
import { AppError } from "../../../platform/errors/errors.js";
import {
  buildPluginInstructions,
  getInstalledPlugins,
  getUserMcpServers,
  getWebSearchConnector,
  mcpNameKey,
  saveUserMcpServers,
  type McpOAuthGrant,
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
  if (isProviderRetired(provider)) {
    throw new AppError(
      `${PROVIDER_CATALOG[provider].name} has been retired. Choose another provider.`,
      410
    );
  }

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
  /** Active installed plugin ids for executable workflow tool binding. */
  installedPluginIds?: string[];
  /**
   * Catalog connectors the user has connected, switched off for this chat or not, so Sara never
   * offers to connect one that is already there.
   */
  connectedConnectorIds?: string[];
}

const inFlightMcpRefreshes = new Map<string, Promise<McpOAuthGrant | null>>();

/**
 * Serializes OAuth token refreshes per user and MCP server within this process so concurrent
 * chat turns never race on a rotated refresh token or overwrite unrelated server edits.
 */
async function refreshMcpGrantSingleFlight(params: {
  uid: string;
  serverName: string;
  serverUrl: string;
  fetchImpl: OAuthFetch;
  requestId: string | undefined;
}): Promise<McpOAuthGrant | null> {
  const key = mcpNameKey(params.serverName);
  const lockKey = `${params.uid}:${key}`;
  const existing = inFlightMcpRefreshes.get(lockKey);
  if (existing) return existing;

  const work = (async (): Promise<McpOAuthGrant | null> => {
    const latest = await getUserMcpServers(params.uid);
    const index = latest.findIndex(
      (entry) => mcpNameKey(entry.name) === key && entry.url === params.serverUrl
    );
    const target = index >= 0 ? latest[index] : undefined;
    if (!target?.oauth) return null;
    if (target.oauth.invalid || !grantNeedsRefresh(target.oauth)) {
      return target.oauth;
    }

    let nextGrant: McpOAuthGrant;
    try {
      nextGrant = await refreshMcpOAuthGrant(target.oauth, params.fetchImpl);
    } catch {
      nextGrant = { ...target.oauth, invalid: true };
      logEvent("WARN connector oauth refresh failed", {
        requestId: params.requestId,
        connector: "mcp",
      });
    }

    // Re-read before saving so a concurrent add/remove on another server is preserved.
    const currentList = await getUserMcpServers(params.uid);
    const currentIndex = currentList.findIndex(
      (entry) => mcpNameKey(entry.name) === key && entry.url === params.serverUrl
    );
    const currentTarget = currentIndex >= 0 ? currentList[currentIndex] : undefined;
    if (!currentTarget?.oauth) return null;
    // Keep a grant that changed meanwhile (a newer sign-in, or a refresh by another instance):
    // every sign-in and refresh issues a new access token, even when the refresh token stays.
    if (currentTarget.oauth.accessToken !== target.oauth.accessToken) {
      return currentTarget.oauth;
    }
    const updated = [...currentList];
    updated[currentIndex] = { ...currentTarget, oauth: nextGrant };
    await saveUserMcpServers(params.uid, updated);
    return nextGrant;
  })();

  inFlightMcpRefreshes.set(lockKey, work);
  try {
    return await work;
  } finally {
    if (inFlightMcpRefreshes.get(lockKey) === work) {
      inFlightMcpRefreshes.delete(lockKey);
    }
  }
}

/**
 * Entry the composer sends to switch web search off for one chat. It starts with "@", which an
 * MCP server name never can, so it cannot be mistaken for a server.
 */
const WEB_SEARCH_SWITCH = "@web-search";

/**
 * Plugins and connectors the user switched off for this chat from the composer. Both lists are
 * validated by the chat request schema; anything else is ignored, and nothing is switched off by
 * default.
 */
function readToolSwitches(req: Request): {
  disabledPluginIds: Set<string>;
  disabledConnectors: Set<string>;
  webSearchOff: boolean;
} {
  const body: unknown = req.body;
  const record =
    body && typeof body === "object" && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {};
  const strings = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
  const connectors = strings(record["disabledConnectors"]);
  return {
    disabledPluginIds: new Set(strings(record["disabledPluginIds"])),
    disabledConnectors: new Set(
      connectors.filter((name) => name !== WEB_SEARCH_SWITCH).map(mcpNameKey)
    ),
    webSearchOff: connectors.includes(WEB_SEARCH_SWITCH),
  };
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
  const { disabledPluginIds, disabledConnectors, webSearchOff } = readToolSwitches(req);
  const [webSearch, storedServers, pluginIds] = await Promise.all([
    getWebSearchConnector(uid).catch((error: unknown) => skipUnreadable(req, "web-search", error)),
    getUserMcpServers(uid).catch((error: unknown) => skipUnreadable(req, "mcp", error)),
    getInstalledPlugins(uid).catch((error: unknown) => skipUnreadable(req, "plugins", error)),
  ]);

  // Servers switched off for this chat are skipped before any sign-in refresh is attempted.
  const servers = (storedServers ?? []).filter(
    (server) => !disabledConnectors.has(mcpNameKey(server.name))
  );
  const usable: UserConnectorTools["mcpServers"] = [];
  const invalidatedServerKeys = new Set<string>();
  for (const server of servers) {
    if (!server.oauth) {
      usable.push({
        name: server.name,
        url: server.url,
        ...(server.bearerToken ? { bearerToken: server.bearerToken } : {}),
      });
      continue;
    }
    let grant: McpOAuthGrant | null = server.oauth;
    if (!grant.invalid && grantNeedsRefresh(grant) && fetchImpl) {
      grant = await refreshMcpGrantSingleFlight({
        uid,
        serverName: server.name,
        serverUrl: server.url,
        fetchImpl,
        requestId: typeof req.id === "string" ? req.id : undefined,
      });
    }
    if (grant && !grant.invalid) {
      usable.push({ name: server.name, url: server.url, bearerToken: grant.accessToken });
    } else if (grant?.invalid) {
      invalidatedServerKeys.add(mcpNameKey(server.name));
    }
  }

  // "Connected" means stored and still signed in: a server whose sign-in expired (including a
  // refresh that just failed on this turn) is offered again as a reconnect card. One the user
  // switched off for this chat still counts, so Sara doesn't push a connector they just turned off.
  const connectedConnectorIds = [
    ...new Set(
      (storedServers ?? []).flatMap((server) => {
        if (server.oauth?.invalid || invalidatedServerKeys.has(mcpNameKey(server.name))) return [];
        const id = catalogIdForServer(server);
        return id ? [id] : [];
      })
    ),
  ];

  const activePluginIds = (pluginIds ?? []).filter((id) => !disabledPluginIds.has(id));
  const pluginInstructions = buildPluginInstructions(
    activePluginIds,
    // Web search switched off for this chat is still set up in the account; don't tell the user
    // to add a search key in Customize when they already have one.
    { connectedIds: connectedConnectorIds, webSearch: Boolean(webSearch) }
  );

  return {
    ...(webSearch && !webSearchOff
      ? { webSearchFn: createUserWebSearchFn(webSearch.service, webSearch.apiKey) }
      : {}),
    mcpServers: usable,
    ...(pluginInstructions ? { pluginInstructions } : {}),
    ...(activePluginIds.length ? { installedPluginIds: activePluginIds } : {}),
    ...(connectedConnectorIds.length ? { connectedConnectorIds } : {}),
  };
}

function skipUnreadable(req: Request, connector: string, error: unknown): null {
  if (!(error instanceof CredentialDecryptionError)) throw error;
  logEvent("WARN connector record unreadable", { requestId: req.id, connector });
  return null;
}
