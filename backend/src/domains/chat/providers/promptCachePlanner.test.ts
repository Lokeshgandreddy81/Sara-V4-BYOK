import assert from "node:assert/strict";
import test from "node:test";
import {
  ANTHROPIC_EPHEMERAL_CACHE_CONTROL,
  MAX_ANTHROPIC_CACHE_BREAKPOINTS,
  planAnthropicCacheBreakpoints,
  resolveMinCacheableChars,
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

  const penultimateContent = result.messages[1]?.content as Array<Record<string, unknown>>;
  assert.deepEqual(penultimateContent[0]?.["cache_control"], ANTHROPIC_EPHEMERAL_CACHE_CONTROL);
  const latestContent = result.messages[2]?.content as Array<Record<string, unknown>>;
  assert.equal(latestContent[0]?.["cache_control"], undefined);
});

test("PromptCachePlanner uses 4th mid-history breakpoint on long threads and respects Haiku floor", () => {
  const longText = "X".repeat(1200);
  const result = planAnthropicCacheBreakpoints({
    modelId: "claude-sonnet-5-5",
    system: longText,
    tools: [{ name: "search", description: longText, input_schema: { type: "object" } }],
    messages: [
      { role: "user", content: longText },
      { role: "assistant", content: "Reply 1" },
      { role: "user", content: "Turn 2" },
      { role: "assistant", content: "Reply 2" },
      { role: "user", content: "Turn 3" },
      { role: "assistant", content: "Reply 3" },
      { role: "user", content: "Latest turn" },
    ],
  });

  assert.equal(result.breakpointsPlaced, MAX_ANTHROPIC_CACHE_BREAKPOINTS);
  assert.equal(resolveMinCacheableChars("claude-haiku-5-5"), 4096);
  assert.equal(resolveMinCacheableChars("claude-sonnet-5-5"), 1024);

  // Haiku with 1500-char system prompt stays below its 4096-char floor
  const haikuSmall = planAnthropicCacheBreakpoints({
    modelId: "claude-haiku-5-5",
    system: "H".repeat(1500),
    messages: [{ role: "user", content: "Hi" }],
  });
  assert.equal(haikuSmall.breakpointsPlaced, 0);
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

test("the files of a chat are cached on their own, whatever the questions around them", () => {
  const files = `<files>\n\n${"Text of the file. ".repeat(100)}\n\n</files>`;
  const plan = (messages: Array<{ role: "user" | "assistant"; content: string }>) =>
    planAnthropicCacheBreakpoints({
      system: "S".repeat(1400),
      tools: [{ name: "search", description: "T".repeat(1200), input_schema: {} }],
      messages,
    });
  const cached = { type: "text", text: files, cache_control: ANTHROPIC_EPHEMERAL_CACHE_CONTROL };

  const first = plan([
    { role: "user", content: `${files}\n\n<passages>For this one.</passages>\n\nWhy?` },
  ]);
  assert.equal(first.breakpointsPlaced, 3);
  assert.deepEqual(first.messages[0]?.content, [
    cached,
    { type: "text", text: "<passages>For this one.</passages>\n\nWhy?" },
  ]);

  const history = Array.from({ length: 4 }, () => [
    { role: "assistant" as const, content: "Because." },
    { role: "user" as const, content: "And then?" },
  ]).flat();
  const later = plan([{ role: "user", content: `${files}\n\nWhy?` }, ...history]);
  assert.equal(later.breakpointsPlaced, MAX_ANTHROPIC_CACHE_BREAKPOINTS);
  assert.deepEqual(later.messages[0]?.content, [cached, { type: "text", text: "Why?" }]);
  assert.equal(JSON.stringify(later).match(/cache_control/g)?.length, 4);
});
