import test from "node:test";
import assert from "node:assert/strict";
import {
  buildDeferredToolCatalog,
  classifyMcpToolRisk,
  requiresHitlConfirmation,
  searchDeferredMcpTools,
  type McpToolDefinition,
} from "./deferredToolSearch.js";

test("classifyMcpToolRisk distinguishes read, write, and destructive MCP tools", () => {
  assert.equal(classifyMcpToolRisk("github_list_issues", "List open issues"), "read");
  assert.equal(classifyMcpToolRisk("calendar_get_events", "Fetch schedule"), "read");
  assert.equal(classifyMcpToolRisk("github_create_issue", "Create a new issue"), "write");
  assert.equal(classifyMcpToolRisk("gmail_send_message", "Send an email"), "write");
  assert.equal(classifyMcpToolRisk("postgres_drop_table", "Drop SQL table"), "destructive");
  assert.equal(classifyMcpToolRisk("stripe_refund_charge", "Issue full refund"), "destructive");

  assert.equal(requiresHitlConfirmation("read"), false);
  assert.equal(requiresHitlConfirmation("write"), true);
  assert.equal(requiresHitlConfirmation("destructive"), true);
});

test("searchDeferredMcpTools ranks exact and relevant BM25 matches first", () => {
  const catalog: McpToolDefinition[] = [
    {
      name: "github_list_pull_requests",
      description: "List pull requests in a GitHub repository",
      serverId: "github",
      tags: ["git", "pr", "code"],
    },
    {
      name: "github_create_issue",
      description: "Create a new GitHub issue with title and body",
      serverId: "github",
      tags: ["git", "bug", "issue"],
    },
    {
      name: "stripe_refund_payment",
      description: "Refund a customer payment on Stripe",
      serverId: "stripe",
      tags: ["billing", "money"],
    },
  ];

  const issueMatches = searchDeferredMcpTools(catalog, "create github issue", 2);
  assert.equal(issueMatches.length, 2);
  assert.equal(issueMatches[0]?.tool.name, "github_create_issue");
  assert.equal(issueMatches[0]?.risk, "write");

  const refundMatches = searchDeferredMcpTools(catalog, "stripe_refund_payment", 3);
  assert.equal(refundMatches[0]?.tool.name, "stripe_refund_payment");
  assert.equal(refundMatches[0]?.risk, "destructive");

  assert.deepEqual(searchDeferredMcpTools(catalog, "   "), []);
});

test("buildDeferredToolCatalog cuts schema token bloat by >85% for Anthropic and OpenAI/Gemini", () => {
  const largeCatalog: McpToolDefinition[] = Array.from({ length: 30 }, (_, i) => ({
    name: `workspace_tool_${i}`,
    description: `Executes specialized workspace operation #${i} with full structured filter and pagination support.`,
    alwaysLoad: i === 0,
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: { type: "string", description: "Target workspace UUID" },
        query: { type: "string", description: "Search filter expression" },
        limit: { type: "integer", description: "Max items per page" },
        includeArchived: { type: "boolean", description: "Include archived items" },
      },
      required: ["workspaceId"],
    },
  }));

  const anthropicOut = buildDeferredToolCatalog(largeCatalog, "anthropic");
  assert.equal(anthropicOut.strategy, "anthropic_native_bm25");
  assert.equal(anthropicOut.toolSearchTool["type"], "tool_search_tool_bm25_20251119");
  assert.equal(anthropicOut.deferredCount, 29);
  assert.equal(anthropicOut.alwaysLoadedCount, 1);
  assert.equal(anthropicOut.tools[0]?.["defer_loading"], false);
  assert.equal(anthropicOut.tools[1]?.["defer_loading"], true);
  assert.ok(
    anthropicOut.estimatedTokenSavingsPct >= 85,
    `Expected >=85% token savings, got ${anthropicOut.estimatedTokenSavingsPct}%`,
  );

  const openaiOut = buildDeferredToolCatalog(largeCatalog, "openai");
  assert.equal(openaiOut.strategy, "meta_tool_bm25");
  assert.equal(openaiOut.tools.length, 1);
  assert.ok(
    openaiOut.estimatedTokenSavingsPct >= 85,
    `Expected >=85% token savings, got ${openaiOut.estimatedTokenSavingsPct}%`,
  );
});
