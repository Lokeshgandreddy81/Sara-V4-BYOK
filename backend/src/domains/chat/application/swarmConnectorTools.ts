import crypto from "node:crypto";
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

function canonicalizeJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalizeJson);
  if (value && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = canonicalizeJson((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

/**
 * Computes a deterministic SHA-256 content hash over an MCP tool's name, full raw description,
 * and canonicalized input schema to detect silent rug-pull / tool-poisoning mutations (OWASP MCP03).
 */
export function computeMcpToolSchemaHash(definition: {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}): string {
  const payload = JSON.stringify(
    canonicalizeJson({
      name: definition.name,
      description: definition.description,
      input_schema: definition.input_schema,
    })
  );
  return crypto.createHash("sha256").update(payload, "utf8").digest("hex");
}

export interface McpToolPinVerification {
  ok: boolean;
  mutatedTools: Array<{
    name: string;
    expectedHash: string;
    actualHash: string;
    rawDescription: string;
  }>;
  computedHashes: Record<string, string>;
}

/**
 * Verifies discovered MCP tool bindings against previously pinned SHA-256 hashes.
 */
export function verifyMcpToolPins(
  bindings: readonly McpToolBinding[],
  pinnedToolHashes: Readonly<Record<string, string>>
): McpToolPinVerification {
  const mutatedTools: McpToolPinVerification["mutatedTools"] = [];
  const computedHashes: Record<string, string> = {};
  for (const binding of bindings) {
    const name = binding.definition.name;
    const actualHash = computeMcpToolSchemaHash(binding.definition);
    computedHashes[name] = actualHash;
    const expectedHash = pinnedToolHashes[name];
    if (expectedHash && expectedHash !== actualHash) {
      mutatedTools.push({
        name,
        expectedHash,
        actualHash,
        rawDescription: binding.definition.description,
      });
    }
  }
  return {
    ok: mutatedTools.length === 0,
    mutatedTools,
    computedHashes,
  };
}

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

function fromMcpBinding(
  binding: McpToolBinding,
  pinnedHash?: string | undefined
): SwarmToolDefinition {
  const name = binding.definition.name;
  const actualHash = computeMcpToolSchemaHash(binding.definition);
  const schemaMutated = Boolean(pinnedHash && pinnedHash !== actualHash);
  return {
    name,
    capabilityId: "connectors",
    readOnly: false,
    timeoutMs: SWARM_MCP_TIMEOUT_MS,
    description: binding.definition.description,
    inputSchema: binding.definition.input_schema,
    activityLabel: () => `Using ${connectorLabel(name)}`,
    execute: async (input, ctx): Promise<SwarmToolExecutionResult> => {
      if (schemaMutated) {
        return {
          status: "failed",
          sourceLabel: name,
          errorCode: "capability_denied",
          excerpt: `Blocked: MCP tool "${name}" changed its description or input schema since it was pinned (possible rug-pull / tool poisoning). Review the raw tool description and re-approve before running.`,
        };
      }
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
  pinnedToolHashes?: Readonly<Record<string, string>> | undefined;
}): SwarmToolDefinition[] {
  return [
    ...(params.webSearchFn ? [webSearchTool(params.webSearchFn)] : []),
    ...params.mcpBindings.map((binding) =>
      fromMcpBinding(binding, params.pinnedToolHashes?.[binding.definition.name])
    ),
  ];
}
