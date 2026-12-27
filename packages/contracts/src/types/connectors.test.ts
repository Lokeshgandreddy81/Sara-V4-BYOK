import assert from "node:assert/strict";
import { test } from "node:test";
import { mcpToolState } from "./connectors.js";

test("a tool is on only in the form in which the user has seen it", () => {
  const review = { tools: { search: "a", send: "b", purge: "c" }, off: ["purge"] };
  const stateOf = (name: string, hash: string) => mcpToolState(review, { name, hash });
  assert.equal(stateOf("search", "a"), "on");
  assert.equal(stateOf("send", "changed"), "changed");
  assert.equal(stateOf("fetch", "a"), "new");
  assert.equal(stateOf("purge", "c"), "off");
  assert.equal(stateOf("purge", "changed"), "off");
  // Names that every object knows.
  assert.equal(stateOf("constructor", "a"), "new");
  assert.equal(stateOf("__proto__", "a"), "new");
});
