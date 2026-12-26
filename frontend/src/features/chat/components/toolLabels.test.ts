import test from "node:test";
import assert from "node:assert/strict";
import { describeTool, isRawData } from "./toolLabels";
import type { LiveChatActivity } from "./thinkingProgress";

const describe = (over: Partial<LiveChatActivity>) =>
  describeTool({ id: "t", kind: "tool", summary: "", ...over });

test("a tool is described by what it is doing, did or could not do", () => {
  const labels = (["active", "completed", "failed"] as const).map(
    (status) => describe({ toolName: "web_search", status }).label
  );
  assert.deepEqual(labels, ["Searching the web", "Searched the web", "Couldn’t search the web"]);
});

test("a connector is called by the name of the app", () => {
  const found = describe({
    toolName: "mcp_github_search",
    summary: 'Connector (GitHub) -> Searching "auth" -> Done',
    status: "completed",
  });
  assert.equal(found.label, "Searched GitHub");
  assert.equal(found.target, "auth");
  const called = describe({
    summary: "Connector (Linear) -> Calling create_issue",
    status: "active",
  });
  assert.deepEqual([called.label, called.target], ["Using Linear", "create issue"]);
});

test("an unknown tool gets a readable name", () => {
  assert.equal(
    describe({ toolName: "mcp_acme_syncItems", status: "active" }).label,
    "Using acme sync items"
  );
});

test("raw data is told apart from words", () => {
  for (const data of ['{"a":1}', "[1,2]", 'result "id": 4', "<xml>"]) assert.ok(isRawData(data));
  for (const words of ["Planning the lesson", 'Searched "auth"']) assert.ok(!isRawData(words));
});
