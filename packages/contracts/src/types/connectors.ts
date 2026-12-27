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
/** Tools with a longer name are left out. */
export const MAX_MCP_TOOL_NAME_LENGTH = 256;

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
  /** The catalog entry whose address it has. Servers without one are added by address. */
  catalogId?: string;
  /** OAuth sign-in expired and could not be refreshed: the user must reconnect. */
  needsReconnect?: boolean;
  /** Only for a server that was added by address. Missing until it was used or reviewed. */
  tools?: {
    on: number;
    /** Off, because they are new or have changed since the user looked at them. */
    waiting: number;
  };
}

/** What the user has decided about the tools of a server that was added by address. */
export interface McpToolReview {
  /** Every tool that they have seen, by name, with the hash of its definition. */
  tools: Readonly<Record<string, string>>;
  /** The names of those that they left off. */
  off: readonly string[];
}

export type McpToolState = "on" | "off" | "new" | "changed";

/** Whether a tool may be used. One that has changed since the user saw it may not. */
export function mcpToolState(
  { tools, off }: McpToolReview,
  { name, hash }: { name: string; hash: string }
): McpToolState {
  if (off.includes(name)) return "off";
  if (!Object.hasOwn(tools, name)) return "new";
  return tools[name] === hash ? "on" : "changed";
}

/** A tool as its server offers it now, for the user to decide about. */
export interface McpToolOffer {
  name: string;
  /** Changes with everything in the definition. */
  hash: string;
  state: McpToolState;
  /** Characters that nobody can see are written as codes. */
  description: string;
  /** What Sara can send along: a JSON schema, with codes as well. */
  input: string;
  /** Whether it is known to only read. */
  isReading: boolean;
  /** What stands out in the texts of the definition. */
  warnings: Array<{ title: string; excerpt: string }>;
}

export interface McpServerTools {
  tools: McpToolOffer[];
  isInScheduledTasks: boolean;
}

/** What the browser may see about a user's connectors: never the secrets themselves. */
export interface UserConnectorStatus {
  webSearch: { service: WebSearchServiceId } | null;
  mcpServers: UserMcpServerStatus[];
}
