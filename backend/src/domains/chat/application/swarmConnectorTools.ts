import type { WebSearchFn } from "./subagentBuiltinTypes.js";
import type { McpToolBinding } from "./subagentExternalAdapters.js";
import type { SwarmToolDefinition, SwarmToolExecutionResult } from "./swarmWorkspaceTools.js";

/** Remote MCP servers and search APIs answer slower than local workspace reads. */
export const SWARM_CONNECTOR_TIMEOUT_MS = 45_000;
/**
 * An MCP call can stop mid-way for the user's confirmation (Gmail before sending), which waits
 * up to the five-minute approval timeout, so its budget covers that wait too.
 */
export const SWARM_MCP_TIMEOUT_MS = SWARM_CONNECTOR_TIMEOUT_MS + 5 * 60_000;

function clip(text: string, maxChars: number): { excerpt: string; truncated: boolean } {
  if (text.length <= maxChars) return { excerpt: text, truncated: false };
  return { excerpt: `${text.slice(0, maxChars)}\n[Truncated]`, truncated: true };
}

/** `mcp_linear_create_issue` → `Linear: create issue` style label for the activity feed. */
function connectorLabel(toolName: string): string {
  return toolName
    .replace(/^mcp_+/, "")
    .replace(/_/g, " ")
    .slice(0, 60);
}

function fromMcpBinding(binding: McpToolBinding): SwarmToolDefinition {
  const name = binding.definition.name;
  return {
    name,
    capabilityId: "connectors",
    readOnly: false,
    timeoutMs: SWARM_MCP_TIMEOUT_MS,
    description: binding.definition.description,
    inputSchema: binding.definition.input_schema,
    activityLabel: () => `Using ${connectorLabel(name)}`,
    execute: async (input, ctx): Promise<SwarmToolExecutionResult> => {
      const result = await binding.execute(input, ctx.signal);
      const { excerpt, truncated } = clip(result.content, ctx.maxOutputChars);
      if (result.isError) {
        return { status: "failed", sourceLabel: name, excerpt, errorCode: "remote_error" };
      }
      return {
        status: excerpt.trim() ? "ok" : "empty",
        sourceLabel: name,
        excerpt,
        ...(truncated ? { truncated: true } : {}),
      };
    },
  };
}

function webSearchTool(webSearchFn: WebSearchFn): SwarmToolDefinition {
  return {
    name: "web_search",
    capabilityId: "connectors",
    readOnly: true,
    timeoutMs: SWARM_CONNECTOR_TIMEOUT_MS,
    description:
      "Search the web with the user's own search key. Returns titles, URLs and snippets; cite the URLs you rely on.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "The search query." },
        maxResults: { type: "number", description: "1 to 10 results (default 5)." },
      },
      required: ["query"],
    },
    activityLabel: (input) =>
      typeof input["query"] === "string"
        ? `Searching the web for “${input["query"].slice(0, 60)}”`
        : "Searching the web",
    execute: async (input, ctx): Promise<SwarmToolExecutionResult> => {
      const query = typeof input["query"] === "string" ? input["query"].trim() : "";
      if (!query) {
        return {
          status: "failed",
          sourceLabel: "web_search",
          excerpt: "",
          errorCode: "invalid_arguments",
        };
      }
      const requested = Number(input["maxResults"]);
      const maxResults = Number.isFinite(requested) ? Math.min(10, Math.max(1, requested)) : 5;
      const results = await webSearchFn(query, maxResults, ctx.signal);
      const text = results
        .map((result, index) => `${index + 1}. ${result.title}\n${result.url}\n${result.snippet}`)
        .join("\n\n");
      const { excerpt, truncated } = clip(text, ctx.maxOutputChars);
      return {
        status: results.length ? "ok" : "empty",
        sourceLabel: `web search: ${query.slice(0, 80)}`,
        excerpt,
        ...(truncated ? { truncated: true } : {}),
      };
    },
  };
}

/**
 * The user's connectors as Teamwork tools under the `connectors` capability. Every call still
 * goes through the run's permission coordinator in the tool session, and results land in the
 * evidence ledger so specialists can cite them.
 */
export function createSwarmConnectorTools(params: {
  mcpBindings: readonly McpToolBinding[];
  webSearchFn?: WebSearchFn | undefined;
}): SwarmToolDefinition[] {
  return [
    ...(params.webSearchFn ? [webSearchTool(params.webSearchFn)] : []),
    ...params.mcpBindings.map(fromMcpBinding),
  ];
}
