/**
 * Live check of Sara's MCP client against real public MCP servers that need no account:
 * connect (Streamable HTTP, or the legacy HTTP+SSE fallback), list tools, convert every schema
 * for each provider, and call one read-only tool. It sends no user data and needs no keys.
 *
 *   npm run test:mcp-live --workspace=@charan-interiors/backend
 */
import { CONNECTOR_CATALOG } from "@charan-interiors/contracts";
import {
  closeMcpBindings,
  discoverMcpToolBindings,
  mcpToolName,
} from "../src/domains/chat/application/subagentExternalAdapters.js";
import {
  toGeminiToolParameters,
  toPortableToolSchema,
} from "../src/domains/chat/providers/toolSchema.js";

interface LiveCase {
  label: string;
  server: { name: string; url: string; bearerToken?: string };
  /** Left out where calling a tool needs the user's sign-in: discovery and schemas only. */
  call?: { tool: string; input: Record<string, unknown> };
}

const CASES: LiveCase[] = [
  {
    label: "DeepWiki (Streamable HTTP)",
    server: { name: "DeepWiki", url: "https://mcp.deepwiki.com/mcp" },
    call: {
      tool: "read_wiki_structure",
      input: { repoName: "modelcontextprotocol/modelcontextprotocol" },
    },
  },
  {
    // Most public servers have retired the legacy transport (DeepWiki and Cloudflare answer
    // 410); CoinGecko's public server still speaks it.
    label: "CoinGecko (legacy HTTP+SSE)",
    server: { name: "CoinGecko", url: "https://mcp.api.coingecko.com/sse" },
    call: { tool: "search_docs", input: { query: "simple price endpoint" } },
  },
  {
    label: "Context7",
    server: { name: "Context7", url: "https://mcp.context7.com/mcp" },
    call: { tool: "resolve-library-id", input: { libraryName: "react", query: "hooks" } },
  },
  {
    label: "Cloudflare Docs",
    server: { name: "Cloudflare Docs", url: "https://docs.mcp.cloudflare.com/mcp" },
    call: { tool: "search_cloudflare_documentation", input: { query: "Workers KV" } },
  },
  {
    label: "Hugging Face",
    server: { name: "Hugging Face", url: "https://huggingface.co/mcp" },
    call: { tool: "hub_repo_details", input: { repo_ids: ["openai-community/gpt2"] } },
  },
  {
    label: "Microsoft Learn",
    server: { name: "Microsoft Learn", url: "https://learn.microsoft.com/api/mcp" },
    call: { tool: "microsoft_docs_search", input: { query: "Azure Functions triggers" } },
  },
  {
    label: "AWS Knowledge (no-argument tool)",
    server: { name: "AWS Knowledge", url: "https://knowledge-mcp.global.api.aws" },
    call: { tool: "aws___list_regions", input: {} },
  },
  {
    label: "Exa",
    server: { name: "Exa", url: "https://mcp.exa.ai/mcp" },
    call: { tool: "web_search_exa", input: { query: "Model Context Protocol specification" } },
  },
  {
    label: "OpenAI Docs",
    server: { name: "OpenAI Docs", url: "https://developers.openai.com/mcp" },
    call: { tool: "list_api_endpoints", input: {} },
  },
  {
    label: "Astro Docs",
    server: { name: "Astro Docs", url: "https://mcp.docs.astro.build/mcp" },
    call: { tool: "search_astro_docs", input: { query: "content collections" } },
  },
  // GitHub needs a personal access token, so it runs only when one is provided:
  //   GITHUB_MCP_TOKEN=github_pat_... npm run test:mcp-live --workspace=@charan-interiors/backend
  ...(process.env["GITHUB_MCP_TOKEN"]
    ? [
        {
          label: "GitHub (personal access token)",
          server: {
            name: "GitHub",
            url: "https://api.githubcopilot.com/mcp/",
            bearerToken: process.env["GITHUB_MCP_TOKEN"],
          },
          call: { tool: "get_me", input: {} },
        },
      ]
    : []),
  // Calling a Google Workspace tool needs the user's Google sign-in: discovery and schemas only.
  ...CONNECTOR_CATALOG.filter((connector) => connector.category === "Google Workspace").map(
    (connector): LiveCase => ({
      label: `${connector.name} (tool list)`,
      server: { name: connector.name, url: connector.url },
    })
  ),
];

const VALID_TOOL_NAME = /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/;

// Every catalog connector that needs no account must be covered by a live case here.
const coveredUrls = new Set(CASES.map((entry) => entry.server.url));
const missingPublic = CONNECTOR_CATALOG.filter(
  (connector) => connector.auth === "none" && !coveredUrls.has(connector.url)
);
if (missingPublic.length > 0) {
  console.error(
    `FAIL  catalog coverage: missing live check for public connector(s): ${missingPublic.map((c) => c.id).join(", ")}`
  );
  process.exit(1);
}

async function runCase(entry: LiveCase): Promise<string> {
  // As in a chat: Sara declares form elicitation (every confirmation is answered "no" here).
  const bindings = await discoverMcpToolBindings(
    [entry.server],
    AbortSignal.timeout(30_000),
    undefined,
    { confirm: async () => false }
  );
  try {
    if (bindings.length === 0) throw new Error("no tools discovered");
    // Sara keeps at most 64 tools per server; hitting the cap means some were dropped.
    if (bindings.length >= 64) console.log(`WARN  ${entry.label}: tool list hit the 64-tool cap`);
    for (const binding of bindings) {
      const { name, description, input_schema: schema } = binding.definition;
      if (!VALID_TOOL_NAME.test(name)) throw new Error(`invalid tool name ${name}`);
      if (!description.trim()) throw new Error(`${name}: empty tool description`);
      const portable = toPortableToolSchema(schema);
      if (portable["type"] !== "object") throw new Error(`${name}: schema is not an object`);
      // Throws on anything the Gemini conversion cannot handle.
      toGeminiToolParameters(schema);
    }
    if (!entry.call) return `${bindings.length} tools listed with valid names and schemas`;
    const expected = mcpToolName(entry.server.name, entry.call.tool, new Set());
    const binding = bindings.find((candidate) => candidate.definition.name === expected);
    if (!binding) throw new Error(`tool ${entry.call.tool} not found`);
    const result = await binding.execute(entry.call.input, AbortSignal.timeout(60_000));
    if (result.isError) throw new Error(`tool returned an error: ${result.content.slice(0, 200)}`);
    if (result.content.trim().length < 20) throw new Error("tool returned almost nothing");
    return `${bindings.length} tools; ${entry.call.tool} returned ${result.content.length} chars`;
  } finally {
    await closeMcpBindings(bindings);
  }
}

let failures = 0;
for (const entry of CASES) {
  const started = Date.now();
  try {
    const detail = await runCase(entry);
    console.log(`PASS  ${entry.label}: ${detail} (${Date.now() - started} ms)`);
  } catch (error) {
    failures += 1;
    console.log(`FAIL  ${entry.label}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
console.log(`\n${CASES.length - failures}/${CASES.length} live MCP checks passed.`);
process.exitCode = failures ? 1 : 0;
