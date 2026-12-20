import assert from "node:assert/strict";
import test from "node:test";
import {
  ANTHROPIC_EPHEMERAL_CACHE_CONTROL,
  planAnthropicCacheBreakpoints,
} from "./promptCachePlanner.js";

test("PromptCachePlanner leaves tiny single-turn payloads untouched", () => {
  const result = planAnthropicCacheBreakpoints({
    system: "Be concise.",
    tools: [{ name: "read_file", description: "Read a file.", input_schema: { type: "object" } }],
    messages: [{ role: "user", content: "Hello" }],
  });

  assert.equal(result.breakpointsPlaced, 0);
  assert.equal(result.system, "Be concise.");
  assert.equal(result.tools?.[0]?.["cache_control"], undefined);
  assert.deepEqual(result.messages, [{ role: "user", content: "Hello" }]);
});

test("PromptCachePlanner places up to 3 ephemeral breakpoints across tools, system, and multi-turn history", () => {
  const longSystem = "S".repeat(1400);
  const longToolDesc = "T".repeat(1200);
  const longHistory = "H".repeat(1200);

  const result = planAnthropicCacheBreakpoints({
    system: longSystem,
    tools: [
      { name: "tool_a", description: "First tool", input_schema: { type: "object" } },
      { name: "tool_b", description: longToolDesc, input_schema: { type: "object" } },
    ],
    messages: [
      { role: "user", content: longHistory },
      {
        role: "assistant",
        content: [{ type: "tool_use", id: "call_1", name: "tool_a", input: {} }],
      },
      {
        role: "user",
        content: [{ type: "tool_result", tool_use_id: "call_1", content: "ok" }],
      },
    ],
  });

  assert.equal(result.breakpointsPlaced, 3);
  assert.equal(result.tools?.[0]?.["cache_control"], undefined);
  assert.deepEqual(result.tools?.[1]?.["cache_control"], ANTHROPIC_EPHEMERAL_CACHE_CONTROL);

  assert.ok(Array.isArray(result.system));
  assert.deepEqual(result.system[0], {
    type: "text",
    text: longSystem,
    cache_control: ANTHROPIC_EPHEMERAL_CACHE_CONTROL,
  });

  // Penultimate message (index 1) gets breakpoint on its last block; latest message (index 2) stays uncached
  const penultimateContent = result.messages[1]?.content as Array<Record<string, unknown>>;
  assert.deepEqual(penultimateContent[0]?.["cache_control"], ANTHROPIC_EPHEMERAL_CACHE_CONTROL);
  const latestContent = result.messages[2]?.content as Array<Record<string, unknown>>;
  assert.equal(latestContent[0]?.["cache_control"], undefined);
});

test("PromptCachePlanner converts string penultimate message to text block with cache_control", () => {
  const result = planAnthropicCacheBreakpoints({
    system: "Short",
    messages: [
      { role: "user", content: "A".repeat(1100) },
      { role: "assistant", content: "Previous assistant reply." },
      { role: "user", content: "Follow-up question" },
    ],
  });

  assert.equal(result.breakpointsPlaced, 1);
  assert.deepEqual(result.messages[1]?.content, [
    {
      type: "text",
      text: "Previous assistant reply.",
      cache_control: ANTHROPIC_EPHEMERAL_CACHE_CONTROL,
    },
  ]);
  assert.equal(result.messages[2]?.content, "Follow-up question");
});
