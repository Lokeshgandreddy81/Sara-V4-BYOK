import { CONNECTOR_SEARCH_TOOL_NAMES } from "./connectorToolSearch.js";
import { WEB_FETCH_TOOL_NAME, WEB_SEARCH_TOOL_NAME } from "./webTools.js";

const SPECIALIST_COORDINATION_TOOLS = new Set([
  "define_subagent",
  "invoke_subagent",
  "send_message",
  "manage_subagents",
  "swarm",
  "swarm_board_post",
  "swarm_board_read",
  "post_note",
  "read_board",
  "write_scratch",
  "read_scratch",
  "list_scratch",
  "publish_artifact",
  "read_artifact",
  "lookup_roadmap_node",
  "lookup_benchmark_data",
]);

export function isSpecialistCoordinationTool(toolName: string): boolean {
  return SPECIALIST_COORDINATION_TOOLS.has(toolName);
}

export function filterSpecialistCoordinationTools<T>(tools: readonly T[]): T[] {
  return tools.filter((tool) => {
    if (!tool || typeof tool !== "object" || !("name" in tool)) return false;
    return typeof tool.name === "string" && isSpecialistCoordinationTool(tool.name);
  });
}

/** Read-only workspace tools a specialist type may be granted explicitly. */
export const READ_ONLY_WORKSPACE_TOOL_NAMES: ReadonlySet<string> = new Set([
  "list_files",
  "read_file",
  "search_files",
]);

/** Read-only tools over the documents attached to the chat turn. */
export const READ_ONLY_DOCUMENT_TOOL_NAMES: ReadonlySet<string> = new Set([
  "list_documents",
  "search_documents",
  "read_document_pages",
]);

/**
 * Whether general specialists may look things up themselves: read the workspace and the attached
 * documents, and use the web. `SPECIALIST_READING_ENABLED=false` turns this off; they then work
 * from what the lead passes on.
 */
export function isSpecialistReadingEnabled(
  setting = process.env["SPECIALIST_READING_ENABLED"]
): boolean {
  return setting?.trim().toLowerCase() !== "false";
}

/** Search on the user's own key, and reading public pages. Neither changes anything. */
export const WEB_TOOL_NAMES: ReadonlySet<string> = new Set([
  WEB_SEARCH_TOOL_NAME,
  WEB_FETCH_TOOL_NAME,
]);

/**
 * Browser tools the gated `browser` specialist may hold. Every origin it opens
 * or reads needs the user's approval first (see `approveBrowserOrigin`).
 * Uploads and screenshots stay off: both touch the workspace.
 */
export const GATED_BROWSER_TOOL_NAMES: ReadonlySet<string> = new Set([
  "browser_navigate",
  "browser_snapshot",
  "browser_click",
  "browser_type",
]);

/**
 * Write and command tools the preview-gated `implementer` specialist may hold.
 * They are allowed only inside an isolated (`snapshot` or `worktree`) workspace;
 * never in `inherit` mode.
 */
export const ISOLATED_IMPLEMENTER_TOOL_NAMES: ReadonlySet<string> = new Set([
  "Write",
  "Edit",
  "Bash",
]);

/** Reads that count against a specialist's read budget. */
export function isBudgetedReadTool(toolName: string): boolean {
  return (
    READ_ONLY_WORKSPACE_TOOL_NAMES.has(toolName) || READ_ONLY_DOCUMENT_TOOL_NAMES.has(toolName)
  );
}

/**
 * Tools from the MCP servers the user connected, and the two that reach the ones too many to
 * list. A specialist holds them only when the lead grants them for that handoff, and every call to
 * a server still goes through the user's approval (see `executeGuardedChildTool`).
 */
export function isMcpToolName(toolName: string): boolean {
  return (
    toolName.startsWith("mcp_") ||
    toolName.startsWith("mcp__") ||
    CONNECTOR_SEARCH_TOOL_NAMES.has(toolName)
  );
}

/**
 * Specialists get coordination tools, plus the reading, browser and implementer tools that their
 * type grants. `connectorsGranted` is set for one handoff: it opens the user's connectors, and
 * web search for a type that has it, also while reading is turned off.
 */
export function isSpecialistToolAllowed(
  toolName: string,
  grantedToolNames: readonly string[] = [],
  connectorsGranted = false
): boolean {
  if (isMcpToolName(toolName)) return connectorsGranted;
  if (isSpecialistCoordinationTool(toolName)) return true;
  if (!grantedToolNames.includes(toolName)) return false;
  if (WEB_TOOL_NAMES.has(toolName)) {
    return isSpecialistReadingEnabled() || (connectorsGranted && toolName === WEB_SEARCH_TOOL_NAME);
  }
  return (
    isBudgetedReadTool(toolName) ||
    GATED_BROWSER_TOOL_NAMES.has(toolName) ||
    ISOLATED_IMPLEMENTER_TOOL_NAMES.has(toolName)
  );
}

export function filterSpecialistTools<T>(
  tools: readonly T[],
  grantedToolNames: readonly string[] = [],
  connectorsGranted = false
): T[] {
  return tools.filter((tool) => {
    if (!tool || typeof tool !== "object" || !("name" in tool)) return false;
    return (
      typeof tool.name === "string" &&
      isSpecialistToolAllowed(tool.name, grantedToolNames, connectorsGranted)
    );
  });
}
