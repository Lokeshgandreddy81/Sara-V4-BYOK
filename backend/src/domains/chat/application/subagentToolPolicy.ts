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

/** Reads that count against a specialist's read budget. */
export function isBudgetedReadTool(toolName: string): boolean {
  return (
    READ_ONLY_WORKSPACE_TOOL_NAMES.has(toolName) || READ_ONLY_DOCUMENT_TOOL_NAMES.has(toolName)
  );
}

/**
 * Specialists get coordination tools, plus read-only workspace or document
 * tools only when their type grants them (`repo-reader`, `doc-analyst`).
 */
export function isSpecialistToolAllowed(
  toolName: string,
  grantedToolNames: readonly string[] = []
): boolean {
  return (
    isSpecialistCoordinationTool(toolName) ||
    (isBudgetedReadTool(toolName) && grantedToolNames.includes(toolName))
  );
}

export function filterSpecialistTools<T>(
  tools: readonly T[],
  grantedToolNames: readonly string[] = []
): T[] {
  return tools.filter((tool) => {
    if (!tool || typeof tool !== "object" || !("name" in tool)) return false;
    return typeof tool.name === "string" && isSpecialistToolAllowed(tool.name, grantedToolNames);
  });
}
