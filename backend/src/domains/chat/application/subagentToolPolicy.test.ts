import test from "node:test";
import assert from "node:assert/strict";
import {
  filterSpecialistCoordinationTools,
  filterSpecialistTools,
  isSpecialistCoordinationTool,
  isSpecialistToolAllowed,
} from "./subagentToolPolicy.js";

test("specialist release policy keeps workforce coordination and excludes general tools", () => {
  for (const name of [
    "define_subagent",
    "invoke_subagent",
    "send_message",
    "manage_subagents",
    "post_note",
    "read_board",
    "write_scratch",
    "read_scratch",
    "list_scratch",
  ]) {
    assert.equal(isSpecialistCoordinationTool(name), true, name);
  }

  for (const name of [
    "Read",
    "Glob",
    "list_files",
    "read_file",
    "search_files",
    "web_search",
    "browser_navigate",
    "generate_image",
    "Write",
    "Bash",
    "mcp_remote_tool",
    "run_workflow",
  ]) {
    assert.equal(isSpecialistCoordinationTool(name), false, name);
  }

  assert.deepEqual(
    filterSpecialistCoordinationTools([
      { name: "invoke_subagent" },
      { name: "list_files" },
      { name: "send_message" },
    ]).map((tool) => tool.name),
    ["invoke_subagent", "send_message"]
  );
});

test("the user's connectors reach a specialist only when the handoff grants them", () => {
  const tools = [
    { name: "invoke_subagent" },
    { name: "web_search" },
    { name: "mcp_linear_create_issue" },
    { name: "mcp__legacy_tool" },
  ];
  // Default: context-only.
  assert.deepEqual(
    filterSpecialistTools(tools, ["web_search"]).map((tool) => tool.name),
    ["invoke_subagent"]
  );
  // Granted for this handoff: MCP tools, plus web search when the run has a search key.
  assert.deepEqual(
    filterSpecialistTools(tools, ["web_search"], true).map((tool) => tool.name),
    ["invoke_subagent", "web_search", "mcp_linear_create_issue", "mcp__legacy_tool"]
  );
  assert.equal(isSpecialistToolAllowed("web_search", [], true), false);
  // A grant never widens non-connector tools.
  assert.equal(isSpecialistToolAllowed("Bash", [], true), false);
  assert.equal(isSpecialistToolAllowed("read_file", [], true), false);
});
