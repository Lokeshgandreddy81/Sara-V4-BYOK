import {
  MCP_OAUTH_RETURN_PATH,
  type UserConnectorStatus,
  type WebSearchServiceId,
} from "@charan-interiors/contracts";
import { authenticatedChatFetch } from "../../../app/api/chatApi";

/**
 * The signed-in user's connectors (their own web search key and MCP servers). Secrets go to the
 * account vault and are never read back: the browser only learns which connectors exist.
 */

type Fetcher = typeof authenticatedChatFetch;

async function errorFrom(response: Response, fallback: string): Promise<Error> {
  try {
    const payload = (await response.json()) as { error?: unknown };
    if (typeof payload.error === "string" && payload.error.trim()) return new Error(payload.error);
  } catch {
    // Non-JSON error body: use the fallback.
  }
  return new Error(fallback);
}

function jsonInit(method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

export async function fetchConnectors(
  userId: string,
  fetcher: Fetcher = authenticatedChatFetch
): Promise<UserConnectorStatus> {
  const response = await fetcher("/api/connectors", {}, userId);
  if (!response.ok) throw await errorFrom(response, "Could not load your connectors.");
  const payload = (await response.json()) as Partial<UserConnectorStatus>;
  return {
    webSearch: payload.webSearch ?? null,
    mcpServers: Array.isArray(payload.mcpServers) ? payload.mcpServers : [],
  };
}

export async function saveWebSearchKey(
  userId: string,
  service: WebSearchServiceId,
  apiKey: string,
  fetcher: Fetcher = authenticatedChatFetch
): Promise<void> {
  const response = await fetcher(
    "/api/connectors/web-search",
    jsonInit("PUT", { service, apiKey: apiKey.trim() }),
    userId
  );
  if (!response.ok) throw await errorFrom(response, "Could not save your search key.");
}

export async function removeWebSearchKey(
  userId: string,
  fetcher: Fetcher = authenticatedChatFetch
): Promise<void> {
  const response = await fetcher("/api/connectors/web-search", { method: "DELETE" }, userId);
  if (!response.ok) throw await errorFrom(response, "Could not remove your search key.");
}

export interface McpServerDraft {
  name: string;
  url: string;
  bearerToken?: string;
  catalogId?: string;
}

function serverBody(server: McpServerDraft): Record<string, string> {
  const token = server.bearerToken?.trim();
  return {
    name: server.name.trim(),
    url: server.url.trim(),
    ...(token ? { bearerToken: token } : {}),
    ...(server.catalogId ? { catalogId: server.catalogId } : {}),
  };
}

export async function addMcpServer(
  userId: string,
  server: McpServerDraft,
  fetcher: Fetcher = authenticatedChatFetch
): Promise<{ toolCount: number }> {
  const response = await fetcher(
    "/api/connectors/mcp",
    jsonInit("POST", serverBody(server)),
    userId
  );
  if (!response.ok) throw await errorFrom(response, "Could not connect this MCP server.");
  const payload = (await response.json()) as { toolCount?: unknown };
  return { toolCount: typeof payload.toolCount === "number" ? payload.toolCount : 0 };
}

export async function removeMcpServer(
  userId: string,
  name: string,
  fetcher: Fetcher = authenticatedChatFetch
): Promise<void> {
  const response = await fetcher(
    `/api/connectors/mcp/${encodeURIComponent(name)}`,
    { method: "DELETE" },
    userId
  );
  if (!response.ok) throw await errorFrom(response, "Could not remove this MCP server.");
}

/** Where an MCP OAuth sign-in returns: the Connectors tab of this app. */
export function mcpOAuthRedirectUri(origin: string = window.location.origin): string {
  return `${origin}${MCP_OAUTH_RETURN_PATH}`;
}

/** The server has no dynamic registration: the user must supply their own OAuth app. */
export class OAuthClientRequiredError extends Error {
  constructor(
    message: string,
    readonly redirectUri: string
  ) {
    super(message);
    this.name = "OAuthClientRequiredError";
  }
}

/** Starts OAuth sign-in to an MCP server; returns the provider's sign-in URL to open. */
export async function startMcpOAuth(
  userId: string,
  server: Omit<McpServerDraft, "bearerToken"> & { clientId?: string; clientSecret?: string },
  redirectUri: string,
  fetcher: Fetcher = authenticatedChatFetch
): Promise<string> {
  const { bearerToken: _ignored, ...body } = serverBody(server);
  const clientId = server.clientId?.trim();
  const clientSecret = server.clientSecret?.trim();
  const response = await fetcher(
    "/api/connectors/mcp/oauth/start",
    jsonInit("POST", {
      ...body,
      redirectUri,
      ...(clientId ? { clientId } : {}),
      ...(clientSecret ? { clientSecret } : {}),
    }),
    userId
  );
  if (!response.ok) {
    const payload = (await response
      .clone()
      .json()
      .catch(() => null)) as { code?: unknown; error?: unknown; redirectUri?: unknown } | null;
    if (payload?.code === "needs_oauth_client" && typeof payload.redirectUri === "string") {
      throw new OAuthClientRequiredError(
        typeof payload.error === "string" ? payload.error : "This server needs your own OAuth app.",
        payload.redirectUri
      );
    }
    throw await errorFrom(response, "Couldn't start sign-in with this server.");
  }
  const payload = (await response.json()) as { authorizeUrl?: unknown };
  if (typeof payload.authorizeUrl !== "string" || !payload.authorizeUrl.startsWith("https://")) {
    throw new Error("The server returned an invalid sign-in address.");
  }
  return payload.authorizeUrl;
}

export async function completeMcpOAuth(
  userId: string,
  code: string,
  state: string,
  fetcher: Fetcher = authenticatedChatFetch
): Promise<{ name: string; toolCount: number }> {
  const response = await fetcher(
    "/api/connectors/mcp/oauth/complete",
    jsonInit("POST", { code, state }),
    userId
  );
  if (!response.ok) throw await errorFrom(response, "Couldn't finish signing in.");
  const payload = (await response.json()) as { name?: unknown; toolCount?: unknown };
  return {
    name: typeof payload.name === "string" ? payload.name : "Server",
    toolCount: typeof payload.toolCount === "number" ? payload.toolCount : 0,
  };
}

/** OAuth return parameters on the current URL, if this page load is a sign-in return. */
export function readOAuthReturn(search: string): {
  code?: string;
  state: string;
  error?: string;
} | null {
  const params = new URLSearchParams(search);
  // Only our own redirect target counts, so other sign-in returns on /chat are left alone.
  if (params.get("view") !== "customize" || params.get("category") !== "Connectors") return null;
  const state = params.get("state");
  if (!state) return null;
  const code = params.get("code") ?? undefined;
  const error = params.get("error_description") ?? params.get("error") ?? undefined;
  if (!code && !error) return null;
  return { state, ...(code ? { code } : {}), ...(error ? { error } : {}) };
}

/** The current URL without the OAuth return parameters. */
export function stripOAuthReturn(href: string): string {
  const url = new URL(href);
  for (const key of ["code", "state", "error", "error_description", "error_uri", "iss"]) {
    url.searchParams.delete(key);
  }
  return url.pathname + (url.search ? url.search : "") + url.hash;
}

/**
 * Validates a saved chat return URL from sessionStorage: must be same-origin http(s) on `/chat`.
 * Returns a relative path so navigation can never leave this origin, or null if invalid.
 */
export function safeChatReturnUrl(raw: string | null | undefined, origin: string): string | null {
  if (!raw?.trim()) return null;
  try {
    const base = new URL(origin);
    const target = new URL(raw, base.origin);
    if (target.protocol !== "https:" && target.protocol !== "http:") return null;
    if (target.origin !== base.origin || target.pathname !== "/chat") return null;
    return target.pathname + target.search + target.hash;
  } catch {
    return null;
  }
}
