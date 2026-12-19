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
  "read_document_pages",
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
 * The user's own connectors: web search on their search key and tools from the MCP servers
 * they connected. A specialist holds them only when the lead grants them for that handoff, and
 * every MCP call still goes through the user's approval (see `executeGuardedChildTool`).
 */
export function isConnectorToolName(toolName: string): boolean {
  return toolName === "web_search" || toolName.startsWith("mcp_") || toolName.startsWith("mcp__");
}

/**
 * Specialists get coordination tools, plus read-only workspace or document
 * tools, origin-gated browser tools, or isolated implementer tools only when
 * their type grants them (`repo-reader`, `doc-analyst`, `browser`, `implementer`).
 * The user's connectors are allowed only when `connectorsGranted` is set for the handoff.
 */
export function isSpecialistToolAllowed(
  toolName: string,
  grantedToolNames: readonly string[] = [],
  connectorsGranted = false
): boolean {
  if (isConnectorToolName(toolName)) {
    return (
      connectorsGranted && (toolName !== "web_search" || grantedToolNames.includes("web_search"))
    );
  }
  return (
    isSpecialistCoordinationTool(toolName) ||
    ((isBudgetedReadTool(toolName) ||
      GATED_BROWSER_TOOL_NAMES.has(toolName) ||
      ISOLATED_IMPLEMENTER_TOOL_NAMES.has(toolName)) &&
      grantedToolNames.includes(toolName))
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
