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

const OFFERED = [
  { name: "invoke_subagent" },
  { name: "web_search" },
  { name: "mcp_linear_create_issue" },
  { name: "mcp__legacy_tool" },
];

test("the user's connectors reach a specialist only when the handoff grants them", () => {
  assert.deepEqual(
    filterSpecialistTools(OFFERED, ["web_search"]).map((tool) => tool.name),
    ["invoke_subagent", "web_search"]
  );
  assert.deepEqual(
    filterSpecialistTools(OFFERED, ["web_search"], true).map((tool) => tool.name),
    ["invoke_subagent", "web_search", "mcp_linear_create_issue", "mcp__legacy_tool"]
  );
  // A grant never widens non-connector tools.
  assert.equal(isSpecialistToolAllowed("web_search", [], true), false);
  assert.equal(isSpecialistToolAllowed("Bash", [], true), false);
  assert.equal(isSpecialistToolAllowed("read_file", [], true), false);
});

test("a specialist uses the web only if its type has it", () => {
  assert.equal(isSpecialistToolAllowed("web_search", ["web_search"]), true);
  assert.equal(isSpecialistToolAllowed("web_fetch", ["web_fetch"]), true);
  assert.equal(isSpecialistToolAllowed("web_search", []), false);
  assert.equal(isSpecialistToolAllowed("web_fetch", []), false);
});

test("with reading switched off, only web search comes with the user's connectors", (context) => {
  process.env["SPECIALIST_READING_ENABLED"] = "false";
  context.after(() => {
    delete process.env["SPECIALIST_READING_ENABLED"];
  });
  assert.deepEqual(
    filterSpecialistTools(OFFERED, ["web_search"]).map((tool) => tool.name),
    ["invoke_subagent"]
  );
  assert.equal(isSpecialistToolAllowed("web_search", ["web_search"], true), true);
  assert.equal(isSpecialistToolAllowed("web_fetch", ["web_fetch"], true), false);
});
