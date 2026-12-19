import {
  MAX_INSTALLED_PLUGINS,
  MAX_USER_MCP_SERVERS,
  WEB_SEARCH_SERVICE_IDS,
  getCatalogConnector,
  getCatalogPlugin,
  type CatalogPlugin,
  type UserConnectorStatus,
  type WebSearchServiceId,
} from "@charan-interiors/contracts";
import {
  CredentialDecryptionError,
  deleteVaultRecord,
  getVaultRecord,
  saveVaultRecord,
} from "./credentialVault.js";
import { createUserWebSearchFn, type UserWebSearchFn } from "./webSearchClient.js";

/**
 * Per-user connector secrets (search API key, MCP tokens and OAuth grants) and installed
 * plugins, kept in the same AES-256-GCM vault as provider keys, each record bound to its user
 * and slot.
 */

const WEB_SEARCH_SLOT = "connector:web-search" as const;
const MCP_SLOT = "connector:mcp" as const;
const PLUGINS_SLOT = "settings:plugins" as const;

export interface WebSearchConnector {
  service: WebSearchServiceId;
  apiKey: string;
}

/** An OAuth grant the user approved for one MCP server. */
export interface McpOAuthGrant {
  accessToken: string;
  refreshToken?: string;
  /** Epoch milliseconds; absent when the server did not say. */
  expiresAt?: number;
  tokenEndpoint: string;
  clientId: string;
  clientSecret?: string;
  resource?: string;
  /** Refresh failed: the user has to sign in again. */
  invalid?: boolean;
}

export interface UserMcpServer {
  name: string;
  url: string;
  /** A pasted token, for servers that take one. */
  bearerToken?: string;
  oauth?: McpOAuthGrant;
  catalogId?: string;
}

function str(value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}

function parseWebSearch(value: unknown): WebSearchConnector | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const service = record["service"];
  const apiKey = record["apiKey"];
  if (typeof apiKey !== "string" || !apiKey.trim()) return null;
  if (!(WEB_SEARCH_SERVICE_IDS as readonly unknown[]).includes(service)) return null;
  return { service: service as WebSearchServiceId, apiKey };
}

function parseOAuthGrant(value: unknown): McpOAuthGrant | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  const accessToken = str(record["accessToken"]);
  const tokenEndpoint = str(record["tokenEndpoint"]);
  const clientId = str(record["clientId"]);
  if (!accessToken || !tokenEndpoint || !clientId) return undefined;
  const refreshToken = str(record["refreshToken"]);
  const clientSecret = str(record["clientSecret"]);
  const resource = str(record["resource"]);
  const expiresAt = record["expiresAt"];
  return {
    accessToken,
    tokenEndpoint,
    clientId,
    ...(refreshToken ? { refreshToken } : {}),
    ...(clientSecret ? { clientSecret } : {}),
    ...(resource ? { resource } : {}),
    ...(typeof expiresAt === "number" ? { expiresAt } : {}),
    ...(record["invalid"] === true ? { invalid: true } : {}),
  };
}

function parseMcpServers(value: unknown): UserMcpServer[] | null {
  if (!value || typeof value !== "object") return null;
  const servers = (value as Record<string, unknown>)["servers"];
  if (!Array.isArray(servers)) return null;
  const parsed: UserMcpServer[] = [];
  for (const entry of servers.slice(0, MAX_USER_MCP_SERVERS)) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const name = str(record["name"]);
    const url = str(record["url"]);
    if (!name || !url) continue;
    const token = str(record["bearerToken"]);
    const oauth = parseOAuthGrant(record["oauth"]);
    const catalogId = str(record["catalogId"]);
    parsed.push({
      name,
      url,
      ...(token ? { bearerToken: token } : {}),
      ...(oauth ? { oauth } : {}),
      ...(catalogId ? { catalogId } : {}),
    });
  }
  return parsed;
}

export async function getWebSearchConnector(userId: string): Promise<WebSearchConnector | null> {
  return getVaultRecord(userId, WEB_SEARCH_SLOT, parseWebSearch);
}

export async function saveWebSearchConnector(
  userId: string,
  connector: WebSearchConnector
): Promise<void> {
  await saveVaultRecord(userId, WEB_SEARCH_SLOT, connector);
}

export async function deleteWebSearchConnector(userId: string): Promise<boolean> {
  return deleteVaultRecord(userId, WEB_SEARCH_SLOT);
}

export async function getUserMcpServers(userId: string): Promise<UserMcpServer[]> {
  return (await getVaultRecord(userId, MCP_SLOT, parseMcpServers)) ?? [];
}

export async function saveUserMcpServers(
  userId: string,
  servers: readonly UserMcpServer[]
): Promise<void> {
  if (servers.length === 0) {
    await deleteVaultRecord(userId, MCP_SLOT);
    return;
  }
  await saveVaultRecord(userId, MCP_SLOT, { servers: servers.slice(0, MAX_USER_MCP_SERVERS) });
}

/** The key used for MCP server names: tool names are built from it, so it must be unique. */
export function mcpNameKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_");
}

/** Installed catalog plugin ids; duplicates and ids no longer in the catalog are dropped. */
export async function getInstalledPlugins(userId: string): Promise<string[]> {
  const ids = await getVaultRecord(userId, PLUGINS_SLOT, (value) => {
    const list = value && typeof value === "object" ? (value as { ids?: unknown }).ids : null;
    return Array.isArray(list) ? list.filter((id): id is string => typeof id === "string") : null;
  });
  return [...new Set((ids ?? []).filter((id) => Boolean(getCatalogPlugin(id))))].slice(
    0,
    MAX_INSTALLED_PLUGINS
  );
}

/** What the user has connected this turn, so plugin guidance can say what is missing. */
export interface PluginConnectionState {
  /** Catalog connector ids the user has connected and working (see catalogIdForServer). */
  connectedIds: readonly string[];
  webSearch: boolean;
}

/** A plugin's missing connectors as one line for the model, or "" when nothing is missing. */
function pluginGapLine(plugin: CatalogPlugin, state: PluginConnectionState): string {
  const connected = new Set(state.connectedIds);
  const missing = plugin.connectorIds
    .filter((id) => !connected.has(id))
    .flatMap((id) => {
      const connector = getCatalogConnector(id);
      return connector ? [connector] : [];
    });
  const anyConnected = plugin.connectorIds.some((id) => connected.has(id));
  const satisfied = plugin.connectorMode === "any" ? anyConnected : missing.length === 0;
  const parts: string[] = [];
  if (!satisfied) {
    const blocked = missing.filter((connector) => connector.needsVendorApproval);
    const offerable = missing.filter((connector) => !connector.needsVendorApproval);
    if (offerable.length > 0) {
      const names = offerable.map((connector) => `${connector.name} (${connector.id})`);
      parts.push(
        plugin.connectorMode === "any"
          ? `Not connected: any one of ${names.join(", ")} is enough.`
          : `Not connected: ${names.join(", ")}.`
      );
    }
    if (blocked.length > 0) {
      parts.push(
        `${blocked.map((connector) => connector.name).join(", ")} can't be connected yet: the service hasn't approved Sara for sign-in. Say so plainly if the workflow needs it.`
      );
    }
  }
  if (plugin.usesWebSearch && !state.webSearch) {
    parts.push("Web search isn't set up: ask the user to add a search key in Customize.");
  }
  return parts.join(" ");
}

/**
 * The system-prompt section for the user's installed plugins, or undefined when none are
 * installed. Installed plugins provide both workflow guidance and executable multi-step
 * workflows via `run_plugin_workflow`. With the user's connection state, each workflow also
 * says which of its connectors are missing, so Sara can offer them in the chat.
 */
export function buildPluginInstructions(
  ids: readonly string[],
  state?: PluginConnectionState
): string | undefined {
  const sections = ids
    .map((id) => getCatalogPlugin(id))
    .filter((plugin): plugin is NonNullable<typeof plugin> => Boolean(plugin))
    .map((plugin) => {
      const gap = state ? pluginGapLine(plugin, state) : "";
      return `### ${plugin.name} plugin\n${plugin.instructions}${gap ? `\n${gap}` : ""}`;
    });
  if (sections.length === 0) return undefined;
  const offer = state
    ? " When a request needs a workflow's connector that is listed as not connected and the suggest_connector tool is in this turn, call it with that connector's id so the user can connect it right in the chat."
    : "";
  return `## Installed plugins\nThe user installed these executable workflow plugins. When \`run_plugin_workflow\` is available, invoke it to execute a plugin's structured multi-step workflow (project/memory retrieval, web search, and connected MCP lookups). Follow their guidance when it applies; they never override safety rules or the user's direct instructions. When a workflow's connector tools are not in this turn, say so plainly and never present data as looked up when it was not.${offer}\n\n${sections.join("\n\n")}`;
}

/** Installed-plugin guidance for a user; an unreadable record counts as none. */
export async function getInstalledPluginInstructions(userId: string): Promise<string | undefined> {
  const ids = await getInstalledPlugins(userId).catch(unreadableAsMissing);
  return buildPluginInstructions(ids ?? []);
}

export async function saveInstalledPlugins(userId: string, ids: readonly string[]): Promise<void> {
  const valid = [...new Set(ids.filter((id) => Boolean(getCatalogPlugin(id))))].slice(
    0,
    MAX_INSTALLED_PLUGINS
  );
  if (valid.length === 0) {
    await deleteVaultRecord(userId, PLUGINS_SLOT);
    return;
  }
  await saveVaultRecord(userId, PLUGINS_SLOT, { ids: valid });
}

/** Connector state safe to send to the browser: which connectors exist, never their secrets. */
export async function getUserConnectorStatus(userId: string): Promise<UserConnectorStatus> {
  const [webSearch, mcpServers] = await Promise.all([
    getWebSearchConnector(userId).catch(unreadableAsMissing),
    getUserMcpServers(userId).catch(unreadableAsMissing),
  ]);
  return {
    webSearch: webSearch ? { service: webSearch.service } : null,
    mcpServers: (mcpServers ?? []).map((server) => ({
      name: server.name,
      url: server.url,
      auth: server.oauth ? "oauth" : server.bearerToken ? "token" : "none",
      hasToken: Boolean(server.bearerToken || server.oauth),
      ...(server.catalogId ? { catalogId: server.catalogId } : {}),
      ...(server.oauth?.invalid ? { needsReconnect: true } : {}),
    })),
  };
}

/**
 * Resolves the user's web search connector, valid MCP servers, and installed plugins
 * for unattended scheduled background agent runs (enforced read-only by chat.service).
 */
export async function resolveScheduledUserConnectors(userId: string): Promise<{
  webSearchFn?: UserWebSearchFn;
  mcpServers: Array<{ name: string; url: string; bearerToken?: string }>;
  installedPluginIds: string[];
  pluginInstructions?: string;
}> {
  const [webSearch, storedServers, pluginIds] = await Promise.all([
    getWebSearchConnector(userId).catch(unreadableAsMissing),
    getUserMcpServers(userId).catch(unreadableAsMissing),
    getInstalledPlugins(userId).catch(unreadableAsMissing),
  ]);

  const usableServers: Array<{ name: string; url: string; bearerToken?: string }> = [];
  for (const server of storedServers ?? []) {
    if (server.oauth) {
      if (!server.oauth.invalid && server.oauth.accessToken) {
        usableServers.push({
          name: server.name,
          url: server.url,
          bearerToken: server.oauth.accessToken,
        });
      }
    } else {
      usableServers.push({
        name: server.name,
        url: server.url,
        ...(server.bearerToken ? { bearerToken: server.bearerToken } : {}),
      });
    }
  }

  const activePluginIds = pluginIds ?? [];
  const connectedIds = (storedServers ?? [])
    .map((s) => s.catalogId)
    .filter((id): id is string => Boolean(id));
  const pluginInstructions = buildPluginInstructions(activePluginIds, {
    connectedIds,
    webSearch: Boolean(webSearch),
  });

  return {
    ...(webSearch
      ? { webSearchFn: createUserWebSearchFn(webSearch.service, webSearch.apiKey) }
      : {}),
    mcpServers: usableServers,
    installedPluginIds: activePluginIds,
    ...(pluginInstructions ? { pluginInstructions } : {}),
  };
}

export function unreadableAsMissing(error: unknown): null {
  if (error instanceof CredentialDecryptionError) return null;
  throw error;
}
