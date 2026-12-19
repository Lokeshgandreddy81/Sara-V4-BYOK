import test from "node:test";
import assert from "node:assert/strict";
import { createAnthropicSwarmToolTurnAdapter } from "./anthropicSwarmToolAdapter.js";
import type { SwarmToolDefinition } from "../application/swarmWorkspaceTools.js";

test("Anthropic swarm adapter makes one abortable request and preserves every tool block and usage", async (context) => {
  let requestBody: Record<string, unknown> | undefined;
  let requestSignal: AbortSignal | null | undefined;
  context.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(String(input), "https://1.1.1.1/v1/messages");
    requestSignal = init?.signal;
    requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return new Response(
      JSON.stringify({
        content: [
          { type: "text", text: "Checking two files." },
          { type: "tool_use", id: "call-a", name: "read_file", input: { path: "a.md" } },
          { type: "tool_use", id: "call-b", name: "read_file", input: { path: "b.md" } },
        ],
        stop_reason: "tool_use",
        usage: { input_tokens: 91, output_tokens: 17 },
      }),
      { headers: { "Content-Type": "application/json" } }
    );
  });

  const tool: SwarmToolDefinition = {
    name: "read_file",
    capabilityId: "workspace_files",
    readOnly: true,
    description: "Read file contents.",
    inputSchema: { type: "object", properties: { path: { type: "string" } } },
    execute: async () => ({ status: "empty", sourceLabel: ".", excerpt: "" }),
  };
  const adapter = createAnthropicSwarmToolTurnAdapter({
    modelId: "claude-sonnet-5.5",
    injectedApiKey: "fixture-anthropic-key",
    injectedBaseUrl: "https://1.1.1.1/v1",
  });
  assert.ok(adapter);
  const signal = new AbortController().signal;
  const result = await adapter.runToolTurn({
    messages: [{ role: "user", content: "Inspect two files." }],
    systemPrompt: "Use the supplied read-only tool.",
    tools: [tool],
    signal,
    maxOutputTokens: 2_048,
  });

  assert.equal(result.stopReason, "tool_use");
  assert.equal(result.text, "Checking two files.");
  assert.deepEqual(result.toolCalls, [
    { id: "call-a", name: "read_file", input: { path: "a.md" } },
    { id: "call-b", name: "read_file", input: { path: "b.md" } },
  ]);
  assert.deepEqual(result.usage, { inputTokens: 91, outputTokens: 17, totalTokens: 108 });
  assert.equal(requestSignal, signal);
  assert.deepEqual(requestBody?.tools, [
    { name: "read_file", description: "Read file contents.", input_schema: tool.inputSchema },
  ]);
});

test("Anthropic swarm adapter strips thoughtSignature, reasoningContent, and empty text blocks", async (context) => {
  let requestBody: Record<string, unknown> | undefined;
  context.mock.method(
    globalThis,
    "fetch",
    async (_input: RequestInfo | URL, init?: RequestInit) => {
      requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          content: [{ type: "text", text: "Done." }],
          stop_reason: "end_turn",
        }),
        { headers: { "Content-Type": "application/json" } }
      );
    }
  );

  const adapter = createAnthropicSwarmToolTurnAdapter({
    modelId: "claude-sonnet-5.5",
    injectedApiKey: "fixture-anthropic-key",
    injectedBaseUrl: "https://1.1.1.1/v1",
  });
  assert.ok(adapter);
  await adapter.runToolTurn({
    messages: [
      { role: "user", content: "Check files." },
      {
        role: "assistant",
        content: [
          { type: "text", text: "" },
          {
            type: "tool_use",
            id: "call-1",
            name: "read_file",
            input: { path: "a.md" },
            thoughtSignature: "gemini-sig",
            reasoningContent: "deepseek-thought",
          },
        ],
      },
      {
        role: "user",
        content: [{ type: "tool_result", tool_use_id: "call-1", content: "ok" }],
      },
    ],
    systemPrompt: "Be concise.",
    tools: [],
    signal: new AbortController().signal,
  });

  const sentMessages = requestBody?.messages as Array<{ content: Array<Record<string, unknown>> }>;
  assert.deepEqual(sentMessages[1]?.content, [
    { type: "tool_use", id: "call-1", name: "read_file", input: { path: "a.md" } },
  ]);
});

test("Anthropic swarm adapter flags malformed non-streaming tool input as invalid_arguments", async (context) => {
  context.mock.method(globalThis, "fetch", async () => {
    return new Response(
      JSON.stringify({
        content: [
          { type: "tool_use", id: "bad-array", name: "read_file", input: ["not", "an", "object"] },
          { type: "tool_use", id: "bad-null", name: "read_file", input: null },
          { type: "tool_use", id: "empty-ok", name: "list_files" },
        ],
        stop_reason: "tool_use",
      }),
      { headers: { "Content-Type": "application/json" } }
    );
  });

  const adapter = createAnthropicSwarmToolTurnAdapter({
    modelId: "claude-sonnet-5.5",
    injectedApiKey: "fixture-anthropic-key",
    injectedBaseUrl: "https://1.1.1.1/v1",
  });
  assert.ok(adapter);
  const result = await adapter.runToolTurn({
    messages: [{ role: "user", content: "Inspect files." }],
    systemPrompt: "Use tools.",
    tools: [],
    signal: new AbortController().signal,
  });

  assert.deepEqual(result.toolCalls, [
    { id: "bad-array", name: "read_file", input: {}, inputError: "invalid_arguments" },
    { id: "bad-null", name: "read_file", input: {}, inputError: "invalid_arguments" },
    { id: "empty-ok", name: "list_files", input: {} },
  ]);
});
