/**
 * Connectors are capabilities beyond the chat model (web search, MCP tool servers) that a user
 * unlocks with their own credentials. Sara never supplies an operator-paid key for them.
 */

export const WEB_SEARCH_SERVICE_IDS = ["tavily", "brave", "serper"] as const;

export type WebSearchServiceId = (typeof WEB_SEARCH_SERVICE_IDS)[number];

export interface WebSearchServiceMetadata {
  id: WebSearchServiceId;
  name: string;
  /** Where the user creates their own API key. */
  keyUrl: string;
}

export const WEB_SEARCH_SERVICES: Record<WebSearchServiceId, WebSearchServiceMetadata> = {
  tavily: { id: "tavily", name: "Tavily", keyUrl: "https://app.tavily.com/home" },
  brave: { id: "brave", name: "Brave Search", keyUrl: "https://api-dashboard.search.brave.com/" },
  serper: { id: "serper", name: "Serper", keyUrl: "https://serper.dev/api-key" },
};

/** Most MCP servers a user may connect; each one adds tools to every chat turn. */
export const MAX_USER_MCP_SERVERS = 10;

/**
 * Where every MCP OAuth sign-in returns, on the app's own origin. It is fixed because Sara's
 * OAuth client metadata document lists it as the exact redirect URI.
 */
export const MCP_OAUTH_RETURN_PATH = "/chat?view=customize&category=Connectors";

export interface UserMcpServerStatus {
  name: string;
  url: string;
  /** How Sara authenticates to this server with the user's credentials. */
  auth: "oauth" | "token" | "none";
  hasToken: boolean;
  /** Set when added from the connector catalog. */
  catalogId?: string;
  /** OAuth sign-in expired and could not be refreshed: the user must reconnect. */
  needsReconnect?: boolean;
}

/** What the browser may see about a user's connectors: never the secrets themselves. */
export interface UserConnectorStatus {
  webSearch: { service: WebSearchServiceId } | null;
  mcpServers: UserMcpServerStatus[];
}
