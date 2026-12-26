/**
 * MCP Deferred Tool Search (BM25 + Anthropic defer_loading) & HITL Risk Classifier
 *
 * Cuts MCP tool schema token bloat by >85% by deferring non-core tool schemas
 * behind Anthropic's native `tool_search_tool_bm25_20251119` (`defer_loading: true`)
 * or a compact zero-dependency BM25 `mcp_tool_search` meta-tool for OpenAI, Gemini,
 * and DeepSeek. Also classifies MCP tools into `read | write | destructive` risk
 * tiers for Human-in-the-Loop (HITL) approval gates.
 */

export type McpToolRiskLevel = "read" | "write" | "destructive";

export type DeferredToolProvider = "anthropic" | "openai" | "gemini" | "deepseek" | "generic";

export interface McpToolDefinition {
  name: string;
  description: string;
  serverId?: string;
  tags?: string[];
  inputSchema?: Record<string, unknown>;
  alwaysLoad?: boolean;
}

export interface DeferredToolSearchResult {
  tool: McpToolDefinition;
  score: number;
  risk: McpToolRiskLevel;
}

export interface DeferredToolCatalogOutput {
  provider: DeferredToolProvider;
  strategy: "anthropic_native_bm25" | "meta_tool_bm25";
  toolSearchTool: Record<string, unknown>;
  tools: Array<Record<string, unknown>>;
  deferredCount: number;
  alwaysLoadedCount: number;
  estimatedTokenSavingsPct: number;
}

const DESTRUCTIVE_VERBS =
  /\b(delete|remove|drop|destroy|purge|wipe|revoke|terminate|reset|force[_-]?push|refund|transfer|charge|pay|execute[_-]?sql|run[_-]?shell|bash|exec|kill|unlink|rm|truncate|bulk[_-]?delete)\b/i;

const WRITE_VERBS =
  /\b(create|write|update|edit|patch|put|post|send|publish|deploy|merge|commit|push|insert|upsert|modify|set|assign|invite|share|approve|close|reopen|move|rename|upload|schedule|book|cancel|add|append|toggle|enable|disable|reply|comment|archive)\b/i;

const READ_ONLY_NAME_VERBS =
  /\b(get|list|read|fetch|search|find|query|view|show|describe|inspect|lookup|check|count|status)\b/i;

export function classifyMcpToolRisk(toolName: string, description = ""): McpToolRiskLevel {
  const normalizedName = toolName.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_./-]+/g, " ");
  const combined = `${normalizedName} ${description}`;

  if (DESTRUCTIVE_VERBS.test(combined)) {
    return "destructive";
  }
  if (WRITE_VERBS.test(normalizedName)) {
    return "write";
  }
  if (READ_ONLY_NAME_VERBS.test(normalizedName)) {
    return "read";
  }
  if (WRITE_VERBS.test(description)) {
    return "write";
  }
  return "read";
}

export function requiresHitlConfirmation(risk: McpToolRiskLevel): boolean {
  return risk === "write" || risk === "destructive";
}

export function tokenizeForBm25(text: string): string[] {
  return text
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/gu)
    .filter((tok) => tok.length > 1)
    .map(singular);
}

/** "issues" finds "issue", "repositories" finds "repository" and "branches" finds "branch". */
function singular(word: string): string {
  if (word.length < 4) return word;
  return word.replace(/ies$/, "y").replace(/(?<=ch|sh|ss|x)es$|(?<!s)s$/, "");
}

export function searchDeferredMcpTools(
  catalog: readonly McpToolDefinition[],
  query: string,
  topK = 5
): DeferredToolSearchResult[] {
  const limit = Math.max(1, Math.min(50, Math.floor(topK)));
  const trimmedQuery = query.trim().toLowerCase();
  const queryTerms = tokenizeForBm25(query);

  if (catalog.length === 0 || queryTerms.length === 0) {
    return [];
  }

  const docs = catalog.map((tool) => {
    const raw = [
      tool.name,
      tool.name, // double-weight tool name
      tool.serverId ?? "",
      ...(tool.tags ?? []),
      tool.description,
    ].join(" ");
    const tokens = tokenizeForBm25(raw);
    const freq = new Map<string, number>();
    for (const tok of tokens) {
      freq.set(tok, (freq.get(tok) ?? 0) + 1);
    }
    return { tool, tokens, freq, len: tokens.length };
  });

  const N = docs.length;
  const avgDocLen = docs.reduce((sum, d) => sum + d.len, 0) / Math.max(1, N);
  const k1 = 1.5;
  const b = 0.75;

  const docFreq = new Map<string, number>();
  for (const term of new Set(queryTerms)) {
    let df = 0;
    for (const d of docs) {
      if (d.freq.has(term)) df += 1;
    }
    docFreq.set(term, df);
  }

  const scored: DeferredToolSearchResult[] = [];

  for (const d of docs) {
    let score = 0;
    for (const term of queryTerms) {
      const tf = d.freq.get(term) ?? 0;
      if (tf === 0) continue;
      const df = docFreq.get(term) ?? 0;
      const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      const denom = tf + k1 * (1 - b + (b * d.len) / Math.max(1, avgDocLen));
      score += idf * ((tf * (k1 + 1)) / denom);
    }

    const lowerName = d.tool.name.toLowerCase();
    if (lowerName === trimmedQuery) {
      score += 10;
    } else if (lowerName.includes(trimmedQuery)) {
      score += 3;
    }

    if (score > 0) {
      scored.push({
        tool: d.tool,
        score: Number(score.toFixed(4)),
        risk: classifyMcpToolRisk(d.tool.name, d.tool.description),
      });
    }
  }

  scored.sort((a, bResult) => {
    if (bResult.score !== a.score) return bResult.score - a.score;
    return a.tool.name.localeCompare(bResult.tool.name);
  });

  return scored.slice(0, limit);
}

function estimateJsonTokens(value: unknown): number {
  const bytes = JSON.stringify(value).length;
  return Math.ceil(bytes / 4);
}

export function buildDeferredToolCatalog(
  tools: readonly McpToolDefinition[],
  provider: DeferredToolProvider
): DeferredToolCatalogOutput {
  const eagerFullTokens = Math.max(
    1,
    estimateJsonTokens(
      tools.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: t.inputSchema ?? { type: "object", properties: {} },
      }))
    )
  );

  let deferredCount = 0;
  let alwaysLoadedCount = 0;
  for (const t of tools) {
    if (t.alwaysLoad) alwaysLoadedCount += 1;
    else deferredCount += 1;
  }

  if (provider === "anthropic") {
    const toolSearchTool: Record<string, unknown> = {
      type: "tool_search_tool_bm25_20251119",
      name: "tool_search_tool_bm25",
    };

    const mappedTools = tools.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.inputSchema ?? { type: "object", properties: {} },
      defer_loading: !t.alwaysLoad,
    }));

    // For Anthropic, deferred tools are not injected into the active prompt window until searched.
    const activePayload = [toolSearchTool, ...mappedTools.filter((t) => !t.defer_loading)];
    const activeTokens = estimateJsonTokens(activePayload);
    const savingsPct = Math.max(
      0,
      Math.min(99, Math.round(((eagerFullTokens - activeTokens) / eagerFullTokens) * 100))
    );

    return {
      provider,
      strategy: "anthropic_native_bm25",
      toolSearchTool,
      tools: mappedTools,
      deferredCount,
      alwaysLoadedCount,
      estimatedTokenSavingsPct: savingsPct,
    };
  }

  const toolSearchTool: Record<string, unknown> = {
    type: "function",
    function: {
      name: "mcp_tool_search",
      description:
        "Search available MCP tools by keyword or capability to load their full parameter schemas on demand.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description:
              "Natural-language or tool-name query (e.g. 'github issue', 'calendar event').",
          },
          top_k: {
            type: "integer",
            minimum: 1,
            maximum: 10,
            default: 5,
          },
        },
        required: ["query"],
      },
    },
  };

  const alwaysLoadedTools = tools
    .filter((t) => t.alwaysLoad)
    .map((t) => ({
      type: "function",
      function: {
        name: t.name,
        description: t.description,
        parameters: t.inputSchema ?? { type: "object", properties: {} },
      },
    }));

  const activeTokens = estimateJsonTokens([toolSearchTool, ...alwaysLoadedTools]);
  const savingsPct = Math.max(
    0,
    Math.min(99, Math.round(((eagerFullTokens - activeTokens) / eagerFullTokens) * 100))
  );

  return {
    provider,
    strategy: "meta_tool_bm25",
    toolSearchTool,
    tools: alwaysLoadedTools,
    deferredCount,
    alwaysLoadedCount,
    estimatedTokenSavingsPct: savingsPct,
  };
}
