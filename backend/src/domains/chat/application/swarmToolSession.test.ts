import test from "node:test";
import assert from "node:assert/strict";
import type { SwarmToolDefinition, SwarmToolExecutionResult } from "./swarmWorkspaceTools.js";
import { EvidenceLedger } from "./evidenceLedger.js";
import { SwarmToolCoalescer } from "./swarmWorkspaceTools.js";
import { withThinkingRoom } from "./specialistBudget.js";
import { parseSpecialistEnvelope } from "./specialistEnvelope.js";
import {
  createSwarmToolSession,
  SWARM_TOOL_SESSION_LIMITS,
  type SwarmToolSessionRequest,
} from "./swarmToolSession.js";
import type { SwarmToolTurnAdapter, SwarmToolTurnResult } from "./swarmToolTurnAdapter.js";
import { createAnthropicSwarmToolTurnAdapter } from "../providers/anthropicSwarmToolAdapter.js";
import { supportsSwarmTools } from "../providers/swarmToolAdapters.js";

const envelope = JSON.stringify({
  confidence: "high",
  hasBlockingGap: false,
  axisPosition: null,
  headline: "Workspace evidence supports the recommendation.",
  conclusion: "The inspected files support the bounded conclusion.",
  keyPoints: [
    { claim: "The plan file sets a clear limit.", basis: "tool_evidence", confidence: "high" },
  ],
  assumptions: [],
  gaps: [],
});

function turn(overrides: Partial<SwarmToolTurnResult> = {}): SwarmToolTurnResult {
  return {
    text: "",
    toolCalls: [],
    stopReason: "end_turn",
    usage: { inputTokens: 10, outputTokens: 2, totalTokens: 12 },
    ...overrides,
  };
}

function readTool(execute: SwarmToolDefinition["execute"]): SwarmToolDefinition {
  return {
    name: "read_file",
    capabilityId: "workspace_files",
    readOnly: true,
    description: "Read one bounded workspace file.",
    inputSchema: { type: "object", properties: { path: { type: "string" } } },
    execute,
  };
}

function request(overrides: Partial<SwarmToolSessionRequest> = {}): SwarmToolSessionRequest {
  return {
    params: { modelId: "claude-sonnet-5" },
    runId: "run-1",
    slotIndex: 0,
    messages: [{ role: "user", content: "Inspect the workspace plan." }],
    systemPrompt: "Assignment: inspect the workspace plan and return an envelope.",
    allowedCapabilities: ["workspace_files"],
    signal: new AbortController().signal,
    evidenceLedger: new EvidenceLedger(0, () => 1),
    remainingBudgetMs: () => 42_000,
    ...overrides,
  };
}

function adapter(runToolTurn: SwarmToolTurnAdapter["runToolTurn"]): SwarmToolTurnAdapter {
  return { providerId: "anthropic", modelUsed: "claude-sonnet-5", runToolTurn };
}

test("multi-step findings wrap in a stateless envelope turn and aggregate usage", async () => {
  let executeCount = 0;
  let maxConcurrent = 0;
  let active = 0;
  const calls: Array<Parameters<SwarmToolTurnAdapter["runToolTurn"]>[0]> = [];
  const tool = readTool(async (input) => {
    executeCount += 1;
    active += 1;
    maxConcurrent = Math.max(maxConcurrent, active);
    await new Promise((resolve) => setTimeout(resolve, 5));
    active -= 1;
    return {
      status: "ok",
      sourceLabel: String(input.path),
      excerpt: `Evidence from ${String(input.path)}`,
    } satisfies SwarmToolExecutionResult;
  });
  let adapterCall = 0;
  const session = createSwarmToolSession({
    adapter: adapter(async (params) => {
      calls.push(params);
      adapterCall += 1;
      if (adapterCall === 1) {
        return turn({
          stopReason: "tool_use",
          toolCalls: [
            { id: "a", name: "read_file", input: { path: "plan.md" } },
            { id: "b", name: "read_file", input: { path: "limits.md" } },
          ],
          usage: { inputTokens: 10, outputTokens: 2, totalTokens: 12 },
        });
      }
      if (adapterCall === 2) {
        return turn({
          text: "Continue to the final result.",
          usage: { inputTokens: 20, outputTokens: 3, totalTokens: 23 },
        });
      }
      return turn({ text: envelope, usage: { inputTokens: 4, outputTokens: 1, totalTokens: 5 } });
    }),
    tools: [tool],
  });
  const modelUsage: Array<SwarmToolTurnResult["usage"]> = [];
  const result = await session.run(
    request({
      params: { modelId: "claude-sonnet-5", maxOutputTokens: 400 },
      onModelCall: (usage) => modelUsage.push(usage),
    })
  );

  assert.equal(result.text, envelope);
  assert.deepEqual(result.usage, { inputTokens: 34, outputTokens: 6, totalTokens: 40 });
  assert.deepEqual(
    modelUsage.map((usage) => usage?.inputTokens),
    [10, 20, 4]
  );
  assert.equal(executeCount, 2);
  assert.equal(maxConcurrent, 2, "parallel tool calls should execute concurrently");
  assert.equal(calls.length, 3);
  const limit = withThinkingRoom("claude-sonnet-5", 400);
  assert.deepEqual(
    calls.map((call) => call.maxOutputTokens),
    [limit, limit, limit]
  );
  assert.match(JSON.stringify(calls[1]?.messages), /evidenceId.*ev_s0_1/);
  assert.deepEqual(calls[2]?.tools, [], "final envelope turn must have no tool schemas");
  assert.equal(calls[2]?.messages.length, 1);
  assert.equal(calls[2]?.messages[0]?.role, "user");
  assert.equal(JSON.stringify(calls[2]?.messages).includes("tool_use"), false);
  assert.match(String(calls[2]?.messages[0]?.content), /Evidence ID: ev_s0_1/);
  assert.match(String(calls[2]?.messages[0]?.content), /Evidence from plan\.md/);
});

test("coalesced workspace results receive distinct slot-owned evidence records", async () => {
  let executions = 0;
  const ledger = new EvidenceLedger(0, () => 1);
  const coalescer = new SwarmToolCoalescer();
  const tool = readTool(async () => {
    executions += 1;
    await new Promise((resolve) => setTimeout(resolve, 10));
    return { status: "ok", sourceLabel: "docs/plan.md", excerpt: "Shared read-only result." };
  });
  const sessionForSlot = (slotIndex: number) =>
    createSwarmToolSession({
      adapter: adapter(async (params) =>
        params.tools.length === 0
          ? turn({ text: envelope })
          : turn({
              stopReason: "tool_use",
              toolCalls: [
                { id: `read-${slotIndex}`, name: "read_file", input: { path: "docs/plan.md" } },
              ],
            })
      ),
      tools: [tool],
      coalescer,
    });

  await Promise.all(
    [0, 1].map((slotIndex) =>
      sessionForSlot(slotIndex).run(request({ slotIndex, evidenceLedger: ledger }))
    )
  );

  assert.equal(executions, 1);
  assert.equal(ledger.forSlot(0)[0]?.id, "ev_s0_1");
  assert.equal(ledger.forSlot(1)[0]?.id, "ev_s1_1");
  assert.equal(ledger.get("ev_s1_1")?.status, "ok");
  const slotOneClaim = parseSpecialistEnvelope(
    JSON.stringify({
      confidence: "high",
      hasBlockingGap: false,
      axisPosition: null,
      headline: "Slot one found workspace evidence.",
      conclusion: "The shared read is valid evidence for this slot.",
      keyPoints: [
        {
          claim: "The plan is available.",
          basis: "tool_evidence",
          confidence: "high",
          evidenceRefs: ["ev_s1_1"],
        },
      ],
      assumptions: [],
      gaps: [],
    }),
    { slotIndex: 1, evidenceLedger: ledger }
  );
  assert.equal(slotOneClaim.keyPoints[0]?.basis, "tool_evidence");
});

test("malformed provider arguments become a safe tool error without executing the tool", async () => {
  let toolExecutions = 0;
  let turnIndex = 0;
  let returnedToolResult: unknown;
  const toolEvents: Array<Parameters<NonNullable<SwarmToolSessionRequest["onToolEvent"]>>[0]> = [];
  const session = createSwarmToolSession({
    adapter: adapter(async (params) => {
      if (params.tools.length === 0) return turn({ text: envelope });
      turnIndex += 1;
      if (turnIndex === 1) {
        return turn({
          stopReason: "tool_use",
          toolCalls: [
            {
              id: "bad-args",
              name: "read_file",
              input: {},
              inputError: "invalid_arguments",
            },
          ],
        });
      }
      const lastMessage = params.messages.at(-1);
      returnedToolResult = Array.isArray(lastMessage?.content) ? lastMessage.content[0] : null;
      return turn();
    }),
    tools: [
      readTool(async () => {
        toolExecutions += 1;
        return { status: "ok", sourceLabel: "plan.md", excerpt: "must not execute" };
      }),
    ],
  });

  const result = await session.run(request({ onToolEvent: (event) => toolEvents.push(event) }));
  assert.equal(result.text, envelope);
  assert.equal(toolExecutions, 0);
  assert.deepEqual(JSON.parse(String((returnedToolResult as { content?: unknown })?.content)), {
    evidenceId: "ev_s0_1",
    status: "failed",
    sourceLabel: "read_file",
    excerpt: "",
    errorCode: "invalid_arguments",
    error: "Not run: the arguments are not a valid JSON object. read_file takes { path?: string }.",
  });
  assert.equal((returnedToolResult as { is_error?: unknown })?.is_error, true);
  assert.deepEqual(
    toolEvents.map(({ toolName, status, summary }) => ({ toolName, status, summary })),
    [
      { toolName: "read_file", status: "running", summary: "Tool request rejected" },
      { toolName: "read_file", status: "failed", summary: "Tool request rejected" },
    ]
  );
});

test("three tool steps force one stateless wrap-up turn", async () => {
  let toolStep = 0;
  let wrapUpSawEmptyTools = false;
  const session = createSwarmToolSession({
    adapter: adapter(async (params) => {
      if (params.tools.length === 0) {
        wrapUpSawEmptyTools = true;
        return turn({ text: envelope });
      }
      toolStep += 1;
      return turn({
        stopReason: "tool_use",
        toolCalls: [
          { id: `call-${toolStep}`, name: "read_file", input: { path: `f-${toolStep}` } },
        ],
      });
    }),
    tools: [
      readTool(async (input) => ({
        status: "ok",
        sourceLabel: String(input.path),
        excerpt: "read",
      })),
    ],
  });
  const result = await session.run(request());
  assert.equal(toolStep, SWARM_TOOL_SESSION_LIMITS.maxToolSteps);
  assert.equal(wrapUpSawEmptyTools, true);
  assert.equal(result.text, envelope);
});

test("five-call cap slices parallel tool_use blocks and pairs skipped ids", async () => {
  let executionCount = 0;
  let modelStep = 0;
  let secondTurnMessages: unknown;
  let wrapUpMessages: unknown;
  const tool = readTool(async (input) => {
    executionCount += 1;
    return { status: "ok", sourceLabel: String(input.path), excerpt: "read" };
  });
  const calls = (prefix: string) =>
    Array.from({ length: 4 }, (_, index) => ({
      id: `${prefix}-${index}`,
      name: "read_file",
      input: { path: `${prefix}-${index}.md` },
    }));
  const session = createSwarmToolSession({
    adapter: adapter(async (params) => {
      if (params.tools.length === 0) {
        wrapUpMessages = params.messages;
        return turn({ text: envelope });
      }
      modelStep += 1;
      if (modelStep === 2) secondTurnMessages = structuredClone(params.messages);
      return turn({ stopReason: "tool_use", toolCalls: calls(`turn-${modelStep}`) });
    }),
    tools: [tool],
  });
  await session.run(request());

  assert.equal(executionCount, SWARM_TOOL_SESSION_LIMITS.maxToolCallsTotal);
  const history = secondTurnMessages as Array<{ role: string; content: unknown[] }>;
  assert.equal(history.length, 3);
  assert.equal(history[1]?.role, "assistant");
  assert.equal(
    history[1]?.content.filter((block) => (block as { type?: string }).type === "tool_use").length,
    4
  );
  assert.equal(history[2]?.role, "user");
  assert.equal(
    history[2]?.content.filter((block) => (block as { type?: string }).type === "tool_result")
      .length,
    4
  );
  const finalMessages = wrapUpMessages as Array<{ content: unknown }>;
  assert.equal(finalMessages.length, 1);
  assert.equal(JSON.stringify(finalMessages).includes("tool_use"), false);
});

test("wrap-up reserve stops additional tool turns and retains the 10-second window", async () => {
  let remaining = 12_000;
  let providerTurns = 0;
  let toolCalls = 0;
  const session = createSwarmToolSession({
    adapter: adapter(async (params) => {
      providerTurns += 1;
      if (params.tools.length === 0) {
        assert.ok(remaining > 0, "wrap-up starts before the specialist deadline");
        remaining -= 250;
        return turn({ text: envelope });
      }
      return turn({
        stopReason: "tool_use",
        toolCalls: [{ id: "first", name: "read_file", input: { path: "plan.md" } }],
      });
    }),
    tools: [
      readTool(async () => {
        toolCalls += 1;
        remaining = SWARM_TOOL_SESSION_LIMITS.wrapUpReserveMs - 1;
        return { status: "ok", sourceLabel: "plan.md", excerpt: "plan" };
      }),
    ],
  });
  const result = await session.run(request({ remainingBudgetMs: () => remaining }));
  assert.equal(toolCalls, 1);
  assert.equal(providerTurns, 2, "one tool turn plus one final format turn");
  assert.equal(result.text, envelope);
  assert.ok(remaining > 0);
});

test("early release aborts active tool I/O and preserves earlier evidence", async () => {
  const controller = new AbortController();
  const evidenceLedger = new EvidenceLedger(0, () => 1);
  let turnIndex = 0;
  const tool = readTool(async (input, ctx) => {
    if (input.path === "slow.md") {
      await new Promise<void>((resolve) => {
        ctx.signal.addEventListener("abort", () => resolve(), { once: true });
      });
      return { status: "aborted", sourceLabel: "slow.md", excerpt: "", errorCode: "tool_aborted" };
    }
    return { status: "ok", sourceLabel: "fast.md", excerpt: "paid evidence" };
  });
  const session = createSwarmToolSession({
    adapter: adapter(async () => {
      turnIndex += 1;
      return turn({
        stopReason: "tool_use",
        toolCalls: [
          {
            id: `call-${turnIndex}`,
            name: "read_file",
            input: { path: turnIndex === 1 ? "fast.md" : "slow.md" },
          },
        ],
        usage: { inputTokens: 10, outputTokens: 3, totalTokens: 13 },
      });
    }),
    tools: [tool],
  });
  const running = session.run(
    request({
      signal: controller.signal,
      evidenceLedger,
      onToolEvent: (event) => {
        if (event.status === "running" && event.toolCallId === "call-2") {
          controller.abort(Object.assign(new Error("released"), { name: "AgentReleasedError" }));
        }
      },
    })
  );

  await assert.rejects(running, { name: "AgentReleasedError" });
  assert.equal(evidenceLedger.forSlot(0).length, 2);
  assert.equal(evidenceLedger.forSlot(0)[0]?.excerpt, "paid evidence");
  assert.equal(evidenceLedger.forSlot(0)[1]?.status, "aborted");
  assert.equal(turnIndex, 2, "no additional provider turn starts after release");
});

test("missing usage on an aborted model turn does not erase prior turn usage", async () => {
  const controller = new AbortController();
  const usages: Array<SwarmToolTurnResult["usage"]> = [];
  let turnIndex = 0;
  let markSecondTurnStarted!: () => void;
  const secondTurnStarted = new Promise<void>((resolve) => {
    markSecondTurnStarted = resolve;
  });
  const session = createSwarmToolSession({
    adapter: adapter(async ({ signal }) => {
      turnIndex += 1;
      if (turnIndex === 1) {
        return turn({
          stopReason: "tool_use",
          toolCalls: [{ id: "first", name: "read_file", input: { path: "plan.md" } }],
          usage: { inputTokens: 10, outputTokens: 3, totalTokens: 13 },
        });
      }
      markSecondTurnStarted();
      await new Promise<void>((_resolve, reject) => {
        signal.addEventListener(
          "abort",
          () => reject(Object.assign(new Error("released"), { name: "AbortError" })),
          { once: true }
        );
      });
      throw new Error("unreachable");
    }),
    tools: [readTool(async () => ({ status: "ok", sourceLabel: "plan.md", excerpt: "kept" }))],
  });
  const running = session.run(
    request({
      signal: controller.signal,
      onModelCall: (usage) => usages.push(usage),
    })
  );
  await secondTurnStarted;
  controller.abort(new DOMException("Aborted", "AbortError"));
  await assert.rejects(running, { name: "AbortError" });
  assert.deepEqual(
    usages.map((usage) => usage?.inputTokens ?? null),
    [10, null]
  );
  assert.equal(turnIndex, 2);
});

test("providers expose swarm tool support only through implemented adapters", () => {
  assert.equal(supportsSwarmTools("anthropic"), true);
  assert.equal(supportsSwarmTools("openai"), true);
  assert.equal(supportsSwarmTools("google"), true);
  // OpenAI-compatible providers enabled through the catalog flag share the Chat Completions adapter.
  for (const provider of [
    "openrouter",
    "groq",
    "mistral",
    "together",
    "fireworks",
    "deepseek",
    "qwen",
    "xai",
    "kimi",
  ] as const) {
    assert.equal(supportsSwarmTools(provider), true, provider);
  }
  for (const provider of ["azure", "amazon-bedrock", "google-vertex", "perplexity"] as const) {
    assert.equal(supportsSwarmTools(provider), false, provider);
  }
  assert.equal(
    createAnthropicSwarmToolTurnAdapter({
      modelId: "gemini-3.8-flash",
      injectedApiKey: "test-key-that-is-not-a-valid-provider-key",
    }),
    null
  );
});

test("zero-tool-call specialist answer uses one turn without a redundant wrap-up", async () => {
  let calls = 0;
  const session = createSwarmToolSession({
    adapter: adapter(async () => {
      calls += 1;
      return turn({ text: envelope });
    }),
    tools: [readTool(async () => ({ status: "empty", sourceLabel: "workspace", excerpt: "" }))],
  });
  const result = await session.run(request());
  assert.equal(calls, 1);
  assert.equal(result.text, envelope);
  assert.deepEqual(result.usage, { inputTokens: 10, outputTokens: 2, totalTokens: 12 });
});

test("session executes extraTools without adding workspace_files entries to evidenceLedger", async () => {
  const seenToolNames: string[] = [];
  const toolEvents: Array<{ toolName: string; status: string }> = [];
  const ledger = new EvidenceLedger(0);
  let turnIndex = 0;

  const session = createSwarmToolSession({
    adapter: adapter(async ({ tools, messages }) => {
      turnIndex += 1;
      if (turnIndex === 1) {
        seenToolNames.push(...tools.map((t) => t.name));
        return turn({
          stopReason: "tool_use",
          toolCalls: [
            {
              id: "extra-1",
              name: "post_note",
              input: { content: "Found schema mismatch", to: "All" },
            },
          ],
        });
      }
      if (turnIndex === 2) {
        const last = messages[messages.length - 1];
        assert.equal(last?.role, "user");
        assert.equal(JSON.stringify(last?.content).includes("posted"), true);
        return turn({ text: envelope });
      }
      return turn({ text: envelope });
    }),
    tools: [readTool(async () => ({ status: "empty", sourceLabel: "workspace", excerpt: "" }))],
  });

  const result = await session.run({
    ...request(),
    evidenceLedger: ledger,
    extraTools: [
      {
        name: "post_note",
        description: "Post note",
        inputSchema: { type: "object", properties: { content: { type: "string" } } },
        execute: async (input) => ({ status: "posted", content: input.content }),
      },
    ],
    onToolEvent: (event) => toolEvents.push({ toolName: event.toolName, status: event.status }),
  });

  assert.deepEqual(seenToolNames, ["read_file", "post_note"]);
  assert.deepEqual(toolEvents, [
    { toolName: "post_note", status: "running" },
    { toolName: "post_note", status: "completed" },
  ]);
  assert.equal(ledger.forSlot(0).length, 0);
  assert.equal(result.text, envelope);
  assert.equal(turnIndex, 2);
});

test("session works without workspace_files capability and forwards extraTool notes on forced wrap-up", async () => {
  let seenToolNames: string[] = [];
  let wrapUpPromptText = "";
  let turnIndex = 0;

  const session = createSwarmToolSession({
    adapter: adapter(async ({ tools, messages }) => {
      turnIndex += 1;
      if (tools.length === 0) {
        wrapUpPromptText = String(messages[0]?.content ?? "");
        return turn({ text: envelope });
      }
      seenToolNames = tools.map((t) => t.name);
      return turn({
        stopReason: "tool_use",
        toolCalls: [{ id: `extra-${turnIndex}`, name: "read_board", input: {} }],
      });
    }),
    tools: [readTool(async () => ({ status: "ok", sourceLabel: "plan.md", excerpt: "ignored" }))],
  });

  const result = await session.run({
    ...request({ allowedCapabilities: [] }),
    extraTools: [
      {
        name: "read_board",
        description: "Read board",
        inputSchema: { type: "object", properties: {} },
        execute: async () => ({ messages: [{ from: "Lead", content: "Focus on latency." }] }),
      },
    ],
  });

  assert.deepEqual(seenToolNames, ["read_board"]);
  assert.equal(wrapUpPromptText.includes("Focus on latency."), true);
  assert.equal(result.text, envelope);
});

test("specialist output respects the remaining budget below the explorer and caller limits", async () => {
  const captured: number[] = [];
  const session = createSwarmToolSession({
    adapter: adapter(async (params) => {
      captured.push(params.maxOutputTokens!);
      return turn({ text: envelope });
    }),
    tools: [],
  });
  await session.run(
    request({
      params: { modelId: "claude-sonnet-5", maxOutputTokens: Math.min(900, 400) },
      reserveModelCall: (requested) => {
        assert.equal(requested, 400);
        return { maxOutputTokens: 175, finish: () => {} };
      },
    })
  );
  assert.deepEqual(captured, [175]);
  await assert.rejects(
    session.run(request({ params: { modelId: "claude-sonnet-5", maxOutputTokens: 0 } })),
    /allocation/
  );
  assert.deepEqual(captured, [175]);
});

test("a steering note queued during a tool call reaches the next model call exactly once", async () => {
  const queue: string[] = [];
  const calls: Array<Parameters<SwarmToolTurnAdapter["runToolTurn"]>[0]> = [];
  const tool = readTool(async () => {
    queue.push("Focus on the rollback limit.");
    return { status: "ok", sourceLabel: "plan.md", excerpt: "Rollback limit: 5 minutes." };
  });
  const session = createSwarmToolSession({
    adapter: adapter(async (input) => {
      calls.push({ ...input, messages: [...input.messages] });
      if (calls.length === 1)
        return turn({
          stopReason: "tool_use",
          toolCalls: [{ id: "read-1", name: "read_file", input: { path: "plan.md" } }],
        });
      return turn({ text: envelope });
    }),
    tools: [tool],
    coalescer: new SwarmToolCoalescer(),
  });

  await session.run(request({ consumeSteeringNotes: () => queue.splice(0, queue.length) }));

  const guidance = (index: number) =>
    JSON.stringify(calls[index]?.messages ?? []).split("Focus on the rollback limit.").length - 1;
  assert.equal(guidance(0), 0);
  assert.equal(guidance(1), 1);
  assert.ok(calls.slice(2).every((_, offset) => guidance(offset + 2) <= 1));
  assert.deepEqual(queue, []);
});

test("attached images reach the specialist's tool turns alongside its tools", async () => {
  const seen: Array<Parameters<SwarmToolTurnAdapter["runToolTurn"]>[0]> = [];
  const session = createSwarmToolSession({
    adapter: adapter(async (params) => {
      seen.push(params);
      return turn({ text: envelope });
    }),
    tools: [readTool(async () => ({ status: "ok", sourceLabel: "a", excerpt: "a" }))],
  });
  await session.run(
    request({
      messages: [{ role: "user", content: "What does this screenshot show?" }],
      images: [{ mimeType: "image/png", base64Data: "iVBORw0KGgo=" }],
    })
  );
  const first = seen[0]!;
  assert.deepEqual(
    first.tools.map((tool) => tool.name),
    ["read_file"],
    "tools stay on with an image"
  );
  const lastUser = first.messages[first.messages.length - 1]!;
  assert.ok(Array.isArray(lastUser.content));
  assert.deepEqual(lastUser.content, [
    { type: "text", text: "What does this screenshot show?" },
    { type: "image", source: { type: "base64", media_type: "image/png", data: "iVBORw0KGgo=" } },
  ]);
});
