import assert from "node:assert/strict";
import test from "node:test";
import type { ChatAgentToolEvent } from "@charan-interiors/contracts";
import {
  CALL_CONNECTOR_TOOL_NAME,
  connectorSearchTools,
  findConnectorTools,
  listConnectorTools,
} from "./connectorToolSearch.js";
import { askModeOptions, runScriptedChat } from "../../../testSupport/scriptedChat.js";
import type { McpFetch } from "./subagentExternalAdapters.js";
import { checkToolCall, repairToolCall } from "./toolCallRepair.js";

const ISSUE_SCHEMA = {
  type: "object",
  properties: { title: { type: "string" }, labels: { type: "array", items: { type: "string" } } },
  required: ["title"],
};

function connectorTool(server: string, tool: string, description: string, isUnlisted = true) {
  return {
    definition: {
      name: `mcp_${server.toLowerCase()}_${tool}`,
      description,
      input_schema: ISSUE_SCHEMA,
    },
    origin: { server, tool },
    ...(isUnlisted ? { isUnlisted } : {}),
  };
}

const TOOLS = [
  connectorTool("Notes", "add_note", "Add a note.", false),
  connectorTool("GitHub", "create_issue", "Create a new issue in a repository."),
  connectorTool("GitHub", "list_issues", "List the issues of a repository."),
  connectorTool("GitHub", "merge_pull_request", "Merge a pull request."),
  connectorTool("Stripe", "refund_payment", "Refund a payment."),
];

test("services with too many tools are offered through a search that names them", () => {
  const listed = listConnectorTools(TOOLS);
  assert.deepEqual(
    listed.map((tool) => tool.name),
    ["mcp_notes_add_note", "find_connector_tools", "call_connector_tool"]
  );
  assert.match(listed[1]!.description, /GitHub \(3 tools\), Stripe \(1 tools\)\./);
  assert.doesNotMatch(listed[1]!.description, /Notes/);
  assert.deepEqual(connectorSearchTools(TOOLS.slice(0, 1)), [], "no search when all are listed");
});

test("the search returns the best tools with their arguments", () => {
  const { content } = findConnectorTools({ query: "github create an issue" }, TOOLS);
  const [, best] = content.split("\n\n");
  assert.equal(
    best,
    `mcp_github_create_issue (GitHub)\nCreate a new issue in a repository.\nArguments: ${JSON.stringify(ISSUE_SCHEMA)}`
  );
  assert.doesNotMatch(content, /refund/);

  const none = findConnectorTools({ query: "weather" }, TOOLS);
  assert.match(none.content, /No tool matches "weather"\. The connected services are Notes/);

  const many = Array.from({ length: 200 }, (_, index) =>
    connectorTool("Acme", `sync_item_${index}`, "Sync an item.")
  );
  const page = findConnectorTools({ query: "sync item" }, many).content;
  assert.equal(page.match(/^Arguments: /gm)?.length, 5);
  assert.match(page, /Also similar\. .*mcp_acme_sync_item_/);
  assert.match(findConnectorTools({ query: "sync items" }, many).content, /^The best matches/);
});

test("a call through the search is checked as the tool that really runs", () => {
  const known = [...listConnectorTools(TOOLS), ...TOOLS.map((tool) => tool.definition)].map(
    ({ name, input_schema }) => ({ name, inputSchema: input_schema })
  );
  const repair = (input: Record<string, unknown>) =>
    repairToolCall({ id: "call", name: CALL_CONNECTOR_TOOL_NAME, input }, known);
  const expected = { id: "call", name: "mcp_github_create_issue", input: { title: "Bug" } };
  const name = "mcp_github_create_issue";
  assert.deepEqual(repair({ name, arguments: { title: "Bug" } }), expected);
  assert.deepEqual(repair({ name, arguments: '{"title": "Bug",}' }), expected, "as text");
  assert.deepEqual(repair({ name, title: "Bug" }), expected, "next to the name");
  assert.deepEqual(repair({ name: "mcpGithubCreateIssue", arguments: { Title: "Bug" } }), expected);

  const refusal = (input: Record<string, unknown>) =>
    checkToolCall(repair(input), known).refusal ?? "";
  assert.match(refusal({ name, arguments: {} }), /"title" is missing/);
  assert.match(refusal({ name, arguments: "Bug" }), /not a valid JSON object.*title: string/);
  assert.match(refusal({ name: "mcp_github_create_isue" }), /Did you mean mcp_github_create_issue/);
  assert.match(refusal({}), /"name" is missing/);
  const nested = { name: CALL_CONNECTOR_TOOL_NAME, arguments: { arguments: {} } };
  assert.match(refusal(nested), /"name" is missing/);
});

/** The user's Tracker connector: a server with `count` tools, of which one files an issue. */
function tracker(count: number) {
  const calls: unknown[] = [];
  const mcpFetch: McpFetch = async (_url, init) => {
    if (init.method === "DELETE") return new Response(null, { status: 200 });
    const { id, method, params } = JSON.parse(String(init.body)) as {
      id?: number;
      method: string;
      params?: { name?: string; arguments?: unknown };
    };
    if (id === undefined) return new Response(null, { status: 202 });
    if (method === "tools/call") calls.push({ name: params?.name, arguments: params?.arguments });
    const results: Record<string, unknown> = {
      initialize: { protocolVersion: "2025-06-18", capabilities: {} },
      "tools/list": {
        tools: [
          ...Array.from({ length: count - 1 }, (_, index) => ({
            name: `report_${index}`,
            description: "Export a report.",
            inputSchema: { type: "object", properties: {} },
          })),
          { name: "create_issue", description: "File an issue.", inputSchema: ISSUE_SCHEMA },
        ],
      },
      "tools/call": { content: [{ type: "text", text: "Filed as ISSUE-7." }] },
    };
    return Response.json({ jsonrpc: "2.0", id, result: results[method] });
  };
  // Sara remembers what a server offers by its address.
  const url = `https://tracker.example/${count}/mcp`;
  return { calls, mcpFetch, mcpServers: [{ name: "Tracker", url }] };
}

const FIND = { name: "find_connector_tools", input: { query: "tracker create issue" } };
const FILE_ISSUE = {
  name: "call_connector_tool",
  input: { name: "mcp_tracker_create_issue", arguments: { title: "Raft leaks" } },
};
const SENT = [{ name: "create_issue", arguments: { title: "Raft leaks" } }];

test("a tool that is too many to list is found, approved and run under its own name", async (context) => {
  const { calls, ...connector } = tracker(150);
  const { asked, options } = askModeOptions("run-find", { approved: true });
  const events: ChatAgentToolEvent[] = [];
  const { result, requests } = await runScriptedChat(context, {
    message: "File an issue that the raft leaks.",
    payload: { swarmMode: "off" },
    options: { ...connector, ...options, onToolEvent: (event) => events.push(event) },
    reply: ({ turn }) =>
      [{ calls: [FIND] }, { calls: [FILE_ISSUE] }][turn] ?? { text: "Filed as ISSUE-7." },
  });

  const [first] = requests;
  assert.deepEqual(
    first!.tools.filter((name) => name.endsWith("_connector_tool") || /^(?:find|mcp)_/.test(name)),
    ["find_connector_tools", "call_connector_tool"]
  );
  assert.match(JSON.stringify(first!.body["system"]), /Connected services .*Tracker/);
  assert.match(requests[1]!.toolResults[0]!, /mcp_tracker_create_issue \(Tracker\)\nFile an issue/);
  assert.deepEqual(calls, SENT);
  assert.equal(asked.length, 1, "searching needs no approval");
  assert.match(JSON.stringify(asked[0]), /mcp_tracker_create_issue/);
  const finished = events.filter((event) => event.status === "completed");
  assert.deepEqual(
    finished.map((event) => event.toolName),
    ["find_connector_tools", "mcp_tracker_create_issue"]
  );
  assert.match(finished[1]!.summary, /^Connector \(Tracker\)/);
  assert.match(requests[2]!.toolResults[1]!, /ISSUE-7/);
  assert.equal(result.content, "Filed as ISSUE-7.");
});

test("a server that fits is listed tool by tool, as before", async (context) => {
  const { calls: _calls, ...connector } = tracker(80);
  const { requests } = await runScriptedChat(context, {
    payload: { swarmMode: "off" },
    options: connector,
    reply: () => ({ text: "Hello." }),
  });
  const names = requests[0]!.tools.filter((name) => name.startsWith("mcp_"));
  assert.equal(names.length, 80);
  assert.equal(requests[0]!.tools.includes("find_connector_tools"), false);
});

const TEAMS = [
  {
    label: "Auto mode",
    swarmMode: "auto" as const,
    start: {
      name: "invoke_subagent",
      input: { TypeName: "research", Role: "Filer", Prompt: "File it.", UseConnectors: true },
    },
    wait: { text: "A specialist is filing it." },
  },
  {
    label: "Teamwork",
    swarmMode: "swarm" as const,
    start: {
      name: "spawn_agent",
      input: { title: "Filer", objective: "File it.", useConnectors: true },
    },
    wait: { calls: [{ name: "wait_agent", input: { mode: "all" } }] },
  },
];

for (const { label, swarmMode, start, wait } of TEAMS) {
  test(`${label}: a specialist that was given the connectors finds and runs a tool too`, async (context) => {
    const { calls, ...connector } = tracker(150);
    const { asked, options } = askModeOptions(`run-find-${swarmMode}`, { approved: true });
    const specialistTools: string[][] = [];
    await runScriptedChat(context, {
      message: "File an issue that the raft leaks.",
      payload: { swarmMode },
      options: { ...connector, ...options },
      reply: (request) => {
        const history = JSON.stringify(request.body["messages"]);
        if (request.tools.includes(start.name)) {
          if (!history.includes(start.name)) return { calls: [start] };
          return history.includes("ISSUE-7") ? { text: "Filed as ISSUE-7." } : wait;
        }
        if (!request.tools.includes("find_connector_tools")) {
          return {
            text: '{"confidence":"high","hasBlockingGap":false,"headline":"Filed","conclusion":"Filed as ISSUE-7.","keyPoints":[],"assumptions":[],"gaps":[]}',
          };
        }
        specialistTools.push(request.tools);
        return (
          [{ calls: [FIND] }, { calls: [FILE_ISSUE] }][request.toolResults.length] ?? {
            text: "Filed as ISSUE-7.",
          }
        );
      },
    });
    assert.ok(specialistTools.length > 0, "the specialist was offered the search");
    assert.equal(
      specialistTools.flat().some((name) => name.startsWith("mcp_")),
      false
    );
    assert.deepEqual(calls, SENT);
    assert.equal(asked.length, 1);
    assert.equal(asked[0]!.subagentName, "Filer");
  });
}
