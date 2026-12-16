import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { ChatAgentToolEvent, ChatPermissionRequest } from "@charan-interiors/contracts";
import {
  accumulateToolTurnUsage,
  isContextOverflowError,
  isTransientProviderError,
  runTurnWithResilience,
} from "./agentLoopResilience.js";
import { createDoomLoopGuard } from "./doomLoopGuard.js";
import { EvidenceLedger } from "./evidenceLedger.js";
import { runProviderToolLoop } from "./providerToolLoop.js";
import { createSwarmToolSession, SWARM_TOOL_SESSION_LIMITS } from "./swarmToolSession.js";
import type {
  SwarmToolTurnAdapter,
  SwarmToolTurnParams,
  SwarmToolTurnResult,
} from "./swarmToolTurnAdapter.js";
import type { SwarmToolDefinition } from "./swarmWorkspaceTools.js";
import { SPILL_DIR_NAME } from "./toolOutputSpill.js";
import { createRunPermissionCoordinator } from "./toolPermissionGate.js";

function makeTurnResult(overrides: Partial<SwarmToolTurnResult> = {}): SwarmToolTurnResult {
  return {
    text: "",
    toolCalls: [],
    stopReason: "end_turn",
    usage: null,
    ...overrides,
  };
}

const DUMMY_TOOLS = [
  {
    name: "read_file",
    description: "Read a workspace file.",
    inputSchema: { type: "object", properties: { path: { type: "string" } } },
  },
  {
    name: "Write",
    description: "Write a workspace file.",
    inputSchema: {
      type: "object",
      properties: { path: { type: "string" }, content: { type: "string" } },
    },
  },
  {
    name: "Bash",
    description: "Run a command.",
    inputSchema: { type: "object", properties: { command: { type: "string" } } },
  },
];

test("agentLoopResilience classifies overflow vs rate-limit TPM, transient errors, and usage sums", async () => {
  assert.equal(
    isContextOverflowError(new Error("prompt is too long: 210000 tokens > 200000")),
    true
  );
  assert.equal(
    isContextOverflowError(
      Object.assign(new Error("This model's maximum context length is 128000 tokens."), {
        status: 400,
      })
    ),
    true
  );
  assert.equal(
    isContextOverflowError(
      new Error("The input token count (1050000) exceeds the maximum number of tokens allowed.")
    ),
    true
  );
  assert.equal(
    isContextOverflowError(
      Object.assign(new Error("Rate limit reached for tokens per min (TPM)"), { status: 429 })
    ),
    false
  );
  assert.equal(isContextOverflowError(new Error("too many tokens per minute")), false);

  assert.equal(isTransientProviderError(new Error("HTTP 429: Too Many Requests")), true);
  assert.equal(
    isTransientProviderError(Object.assign(new Error("Service unavailable"), { status: 503 })),
    true
  );
  assert.equal(isTransientProviderError(new Error("fetch failed: ECONNRESET")), true);
  assert.equal(
    isTransientProviderError(new Error("Provider returned malformed streaming data.")),
    true
  );
  assert.equal(
    isTransientProviderError(Object.assign(new Error("invalid api key"), { status: 401 })),
    false
  );
  assert.equal(isTransientProviderError(new Error("prompt is too long")), false);

  assert.equal(accumulateToolTurnUsage([]), undefined);
  assert.equal(accumulateToolTurnUsage([null, undefined]), undefined);
  assert.deepEqual(
    accumulateToolTurnUsage([
      { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
      null,
      { inputTokens: 20, outputTokens: 8, totalTokens: 28 },
    ]),
    { inputTokens: 30, outputTokens: 13, totalTokens: 43 }
  );
  assert.deepEqual(
    accumulateToolTurnUsage(
      { inputTokens: 10, outputTokens: 5, totalTokens: 15, cachedTokens: 4 },
      { inputTokens: 20, outputTokens: 8, totalTokens: 28 }
    ),
    { inputTokens: 30, outputTokens: 13, totalTokens: 43, cachedTokens: 4 }
  );

  // runTurnWithResilience skips retry if output was already emitted
  let emittedAttempts = 0;
  await assert.rejects(
    runTurnWithResilience({
      maxTransientRetries: 2,
      hasEmittedOutput: () => true,
      sleep: async () => undefined,
      invoke: async () => {
        emittedAttempts += 1;
        throw new Error("fetch failed");
      },
    }),
    /fetch failed/
  );
  assert.equal(emittedAttempts, 1);
});

test("streaming tool turn dispatches tool_call_ready concurrently before stream finishes and preserves order", async () => {
  const timeline: string[] = [];
  const streamedDeltas: string[] = [];
  const toolEvents: ChatAgentToolEvent[] = [];

  let markSlowStarted!: () => void;
  const slowStarted = new Promise<void>((resolve) => {
    markSlowStarted = resolve;
  });

  let releaseSlowTool!: () => void;
  const slowToolGate = new Promise<void>((resolve) => {
    releaseSlowTool = resolve;
  });

  let turnIdx = 0;
  const adapter: SwarmToolTurnAdapter = {
    providerId: "anthropic",
    modelUsed: "claude-sonnet-5-5",
    async runToolTurn() {
      throw new Error("runToolTurn should not be called when streamToolTurn exists");
    },
    async streamToolTurn(_params, onEvent) {
      turnIdx += 1;
      if (turnIdx === 1) {
        onEvent({ type: "text_delta", delta: "Checking " });
        onEvent({ type: "tool_call_start", id: "call-slow", name: "read_file" });
        onEvent({
          type: "tool_call_ready",
          toolCall: { id: "call-slow", name: "read_file", input: { path: "slow.md" } },
        });
        // Prove tool execution started BEFORE remaining deltas or stream completion!
        await Promise.race([
          slowStarted,
          new Promise((_, reject) =>
            setTimeout(() => reject(new Error("tool_call_ready was not dispatched early")), 500)
          ),
        ]);
        timeline.push("stream_after_tool_dispatch");
        onEvent({ type: "text_delta", delta: "files..." });
        onEvent({ type: "tool_call_start", id: "call-fast", name: "read_file" });
        onEvent({
          type: "tool_call_ready",
          toolCall: { id: "call-fast", name: "read_file", input: { path: "fast.md" } },
        });
        releaseSlowTool();
        const result = makeTurnResult({
          text: "Checking files...",
          stopReason: "tool_use",
          toolCalls: [
            { id: "call-slow", name: "read_file", input: { path: "slow.md" } },
            { id: "call-fast", name: "read_file", input: { path: "fast.md" } },
          ],
          usage: { inputTokens: 100, outputTokens: 20, totalTokens: 120, cachedTokens: 40 },
        });
        onEvent({ type: "finish", result });
        return result;
      }

      onEvent({ type: "text_delta", delta: "Final " });
      onEvent({ type: "text_delta", delta: "answer." });
      const result = makeTurnResult({
        text: "Final answer.",
        stopReason: "end_turn",
        usage: { inputTokens: 140, outputTokens: 15, totalTokens: 155, cachedTokens: 60 },
      });
      onEvent({ type: "finish", result });
      return result;
    },
  };

  const result = await runProviderToolLoop({
    adapter,
    messages: [{ role: "user", content: "Inspect slow.md and fast.md" }],
    systemInstruction: "Be concise.",
    conversationId: "conv-stream-early",
    tools: DUMMY_TOOLS,
    agentId: "lead-agent",
    onDelta: (delta) => streamedDeltas.push(delta),
    onToolEvent: (ev) => toolEvents.push(ev),
    executeCustomTool: async (_name, input) => {
      if (input["path"] === "slow.md") {
        timeline.push("slow_started");
        markSlowStarted();
        await slowToolGate;
        await new Promise((r) => setTimeout(r, 15));
        timeline.push("slow_finished");
        return { content: "slow-content" };
      }
      timeline.push("fast_finished");
      return { content: "fast-content" };
    },
  });

  assert.equal(result.streamedDelta, true);
  assert.equal(result.finalText, "Final answer.");
  assert.equal(result.finalText.includes("Checking files..."), false);
  assert.deepEqual(streamedDeltas, ["Checking ", "files...", "Final ", "answer."]);
  assert.deepEqual(result.usage, {
    inputTokens: 240,
    outputTokens: 35,
    totalTokens: 275,
    cachedTokens: 100,
  });

  assert.equal(timeline[0], "slow_started");
  assert.equal(timeline[1], "stream_after_tool_dispatch");
  assert.equal(
    timeline.indexOf("fast_finished") < timeline.indexOf("slow_finished"),
    true,
    "fast tool completes before slow tool"
  );
  // Original turn.toolCalls ordering [call-slow, call-fast] must be preserved in toolTraces!
  assert.deepEqual(
    result.toolTraces.map((t) => t.output),
    ["slow-content", "fast-content"]
  );
  assert.ok(
    toolEvents.some(
      (e) => e.id === "call-slow" && e.agentId === "lead-agent" && e.status === "running"
    )
  );
  assert.ok(
    toolEvents.some(
      (e) =>
        e.id === "call-slow" &&
        e.agentId === "lead-agent" &&
        e.status === "completed" &&
        typeof e.durationMs === "number"
    )
  );
});

test("permissionCoordinator enforces deny and ask suspension, and doomLoopGuard breaks repetitive and error loops", async () => {
  const askRequests: ChatPermissionRequest[] = [];
  const coordinator = createRunPermissionCoordinator({
    runId: "run-perm-1",
    ownerId: "user-1",
    denyRules: [{ action: "sandbox_exec", resource: "rm -rf *", effect: "deny" }],
    onAskPermission: (req) => {
      askRequests.push(req);
      queueMicrotask(() => {
        coordinator.resolvePermissionDecision({
          permissionId: req.id,
          approved: req.target === "notes.md",
          rememberScope: "once",
        });
      });
    },
  });

  const executed: string[] = [];
  let turnIndex = 0;

  const adapter: SwarmToolTurnAdapter = {
    providerId: "openai",
    modelUsed: "gpt-6.2-sol",
    async runToolTurn() {
      turnIndex += 1;
      if (turnIndex === 1) {
        return makeTurnResult({
          stopReason: "tool_use",
          toolCalls: [
            { id: "p-deny", name: "Bash", input: { command: "rm -rf /tmp/x" } },
            { id: "p-ask-allow", name: "Write", input: { path: "notes.md", content: "hi" } },
            { id: "p-ask-deny", name: "Write", input: { path: "secret.md", content: "no" } },
          ],
        });
      }
      if (turnIndex <= 5) {
        // Call read_file("same.md") in turns 2, 3, 4 (3 allowed) -> turn 5 blocked by doomLoopGuard!
        return makeTurnResult({
          stopReason: "tool_use",
          toolCalls: [{ id: `dup-${turnIndex}`, name: "read_file", input: { path: "same.md" } }],
        });
      }
      if (turnIndex <= 8) {
        // Call read_file("broken.md") failing consecutively in turns 6, 7 -> turn 8 blocked by doomLoopGuard!
        return makeTurnResult({
          stopReason: "tool_use",
          toolCalls: [{ id: `err-${turnIndex}`, name: "read_file", input: { path: "broken.md" } }],
        });
      }
      return makeTurnResult({ text: "Guards verified." });
    },
  };

  try {
    const result = await runProviderToolLoop({
      adapter,
      messages: [{ role: "user", content: "Test permissions and doom loop" }],
      systemInstruction: "Test.",
      conversationId: "conv-perm-doom",
      tools: DUMMY_TOOLS,
      permissionCoordinator: coordinator,
      doomLoopGuard: createDoomLoopGuard({ maxIdenticalCalls: 3, maxConsecutiveErrors: 2 }),
      executeCustomTool: async (name, input) => {
        const label = `${name}:${String(input["path"] ?? input["command"] ?? "")}`;
        executed.push(label);
        if (input["path"] === "broken.md") {
          return { content: "Error: file missing", isError: true };
        }
        return { content: `ok:${label}` };
      },
    });

    assert.equal(result.finalText, "Guards verified.");
    assert.equal(askRequests.length, 2);

    // Denied Bash + declined Write("secret.md") never executed; approved Write("notes.md") executed once
    assert.equal(executed.includes("Bash:rm -rf /tmp/x"), false);
    assert.equal(executed.includes("Write:secret.md"), false);
    assert.equal(executed.includes("Write:notes.md"), true);

    // Identical read_file("same.md") ran 3 times, 4th was blocked
    assert.equal(executed.filter((e) => e === "read_file:same.md").length, 3);
    assert.equal(result.toolTraces[6]?.isError, true);
    assert.match(result.toolTraces[6]?.output ?? "", /Blocked repetitive call/);

    // Failing read_file("broken.md") ran 2 times, 3rd was blocked
    assert.equal(executed.filter((e) => e === "read_file:broken.md").length, 2);
    assert.equal(result.toolTraces[9]?.isError, true);
    assert.match(result.toolTraces[9]?.output ?? "", /Blocked repeated failing call/);
  } finally {
    coordinator.dispose();
  }
});

test("workspaceDir spills oversized tool outputs and prunes stale tool results on older turns", async () => {
  const workspaceDir = await fs.mkdtemp(path.join(os.tmpdir(), "provider-loop-spill-"));
  const seenTurnMessages: Array<SwarmToolTurnParams["messages"]> = [];
  let turnIndex = 0;

  try {
    const hugeOutput = Array.from(
      { length: 220 },
      (_, i) => `LINE_${i + 1}: ${"x".repeat(40)}`
    ).join("\n");
    const mediumOutput = "M".repeat(1_200);

    const adapter: SwarmToolTurnAdapter = {
      providerId: "anthropic",
      modelUsed: "claude-sonnet-5-5",
      async runToolTurn(params) {
        seenTurnMessages.push(structuredClone(params.messages));
        turnIndex += 1;
        if (turnIndex === 1) {
          return makeTurnResult({
            stopReason: "tool_use",
            toolCalls: [{ id: "t1", name: "read_file", input: { path: "huge.log" } }],
          });
        }
        if (turnIndex === 2) {
          return makeTurnResult({
            stopReason: "tool_use",
            toolCalls: [{ id: "t2", name: "read_file", input: { path: "medium.log" } }],
          });
        }
        if (turnIndex === 3) {
          return makeTurnResult({
            stopReason: "tool_use",
            toolCalls: [{ id: "t3", name: "read_file", input: { path: "recent.log" } }],
          });
        }
        return makeTurnResult({ text: "Pruned and spilled cleanly." });
      },
    };

    const result = await runProviderToolLoop({
      adapter,
      messages: [{ role: "user", content: "Inspect logs" }],
      systemInstruction: "Inspect.",
      conversationId: "conv-spill-prune",
      tools: DUMMY_TOOLS,
      workspaceDir,
      pruneKeepRecentTurns: 2,
      executeCustomTool: async (_name, input) => {
        if (input["path"] === "huge.log") return { content: hugeOutput };
        if (input["path"] === "medium.log") return { content: mediumOutput };
        return { content: "short recent output" };
      },
    });

    assert.equal(result.finalText, "Pruned and spilled cleanly.");
    // Turn 1 output spilled to .sara-tool-outputs/
    const firstTraceOutput = result.toolTraces[0]?.output ?? "";
    assert.match(firstTraceOutput, /saved to "\.sara-tool-outputs\//);
    const match = firstTraceOutput.match(/\.sara-tool-outputs\/[a-zA-Z0-9._-]+/);
    assert.ok(match, "expected relative spill path in trace output");
    const saved = await fs.readFile(path.join(workspaceDir, match[0]), "utf8");
    assert.equal(saved, hugeOutput);
    const dirEntries = await fs.readdir(path.join(workspaceDir, SPILL_DIR_NAME));
    assert.equal(dirEntries.length, 1);

    // By turn 4 (after 3 assistant turns), turn 1's >900-char spilled preview is pruned with receipt
    const turn4Messages = seenTurnMessages[3]!;
    const turn1ToolResultMsg = turn4Messages[2]!;
    const turn1ToolResultBlock = (turn1ToolResultMsg.content as Array<Record<string, unknown>>)[0]!;
    assert.match(String(turn1ToolResultBlock["content"]), /^\[Pruned tool output:/);
    assert.match(String(turn1ToolResultBlock["content"]), /saved: \.sara-tool-outputs\//);

    // Turn 2 & Turn 3 (within keepRecentTurns: 2) remain unpruned!
    const turn2ToolResultMsg = turn4Messages[4]!;
    const turn2ToolResultBlock = (turn2ToolResultMsg.content as Array<Record<string, unknown>>)[0]!;
    assert.equal(turn2ToolResultBlock["content"], mediumOutput);
  } finally {
    await fs.rm(workspaceDir, { recursive: true, force: true });
  }
});

test("recovers from 429 retries, reactive context overflow pruning & compaction, and max_tokens continuations", async () => {
  const sleepCalls: number[] = [];
  const compactCalls: number[] = [];
  let modelAttempts = 0;

  // Scenario A: 429 retry -> context overflow recovered by aggressive pruning -> max_tokens 3-part continuation
  const adapterA: SwarmToolTurnAdapter = {
    providerId: "openai",
    modelUsed: "gpt-6.2-sol",
    async runToolTurn(params) {
      modelAttempts += 1;
      if (modelAttempts === 1) {
        return makeTurnResult({
          text: "Let me check old output.",
          stopReason: "tool_use",
          toolCalls: [{ id: "c1", name: "read_file", input: { path: "a.txt" } }],
        });
      }
      if (modelAttempts === 2) {
        return makeTurnResult({
          text: "Checking b.txt next.",
          stopReason: "tool_use",
          toolCalls: [{ id: "c2", name: "read_file", input: { path: "b.txt" } }],
        });
      }
      if (modelAttempts === 3) {
        throw Object.assign(new Error("Rate limit reached"), { status: 429 });
      }
      if (modelAttempts === 4) {
        // Turn 1 had a 450-char tool_result (below default minPruneChars=900, so not pruned yet).
        // Aggressive overflow pruning uses keepRecentTurns=1, minPruneChars=300 and prunes Turn 1!
        throw new Error("prompt is too long: input exceeds context window");
      }
      if (modelAttempts === 5) {
        // Verify aggressive pruning happened before this retry
        const oldToolMsg = params.messages[2];
        const block = Array.isArray(oldToolMsg?.content)
          ? (oldToolMsg.content[0] as Record<string, unknown>)
          : undefined;
        assert.match(String(block?.["content"] ?? ""), /^\[Pruned tool output:/);
        return makeTurnResult({
          text: "Part 1 ",
          stopReason: "max_tokens",
          usage: { inputTokens: 50, outputTokens: 100, totalTokens: 150 },
        });
      }
      if (modelAttempts === 6) {
        return makeTurnResult({
          text: "Part 2 ",
          stopReason: "max_tokens",
          usage: { inputTokens: 70, outputTokens: 100, totalTokens: 170 },
        });
      }
      return makeTurnResult({
        text: "Part 3.",
        stopReason: "end_turn",
        usage: { inputTokens: 90, outputTokens: 20, totalTokens: 110 },
      });
    },
  };

  const resA = await runProviderToolLoop({
    adapter: adapterA,
    messages: [{ role: "user", content: "Summarize a.txt" }],
    systemInstruction: "Summarize.",
    conversationId: "conv-resilience-a",
    tools: DUMMY_TOOLS,
    maxOutputContinuations: 2,
    sleep: async (ms) => {
      sleepCalls.push(ms);
    },
    onContextOverflowCompact: async (history) => {
      compactCalls.push(history.length);
      return null;
    },
    executeCustomTool: async (_name, input) =>
      input["path"] === "a.txt" ? { content: "Z".repeat(450) } : { content: "short" },
  });

  assert.equal(sleepCalls.length, 1);
  assert.ok(sleepCalls[0]! > 0);
  assert.equal(compactCalls.length, 0, "aggressive pruning freed context before callback needed");
  assert.equal(resA.finalText, "Part 1 Part 2 Part 3.");
  assert.equal(resA.finalText.includes("Let me check old output."), false);
  assert.deepEqual(resA.usage, { inputTokens: 210, outputTokens: 220, totalTokens: 430 });

  // Scenario B: when pruning changes nothing, onContextOverflowCompact callback compacts history once and retries
  let compactAttempts = 0;
  let bCalls = 0;
  const adapterB: SwarmToolTurnAdapter = {
    providerId: "anthropic",
    modelUsed: "claude-sonnet-5-5",
    async runToolTurn(params) {
      bCalls += 1;
      if (bCalls === 1) {
        throw Object.assign(new Error("context_length_exceeded"), { status: 400 });
      }
      assert.equal(params.messages.length, 1);
      assert.equal(params.messages[0]?.content, "Compacted summary");
      return makeTurnResult({ text: "Recovered via compaction." });
    },
  };

  const resB = await runProviderToolLoop({
    adapter: adapterB,
    messages: [
      { role: "user", content: "Long chat msg 1" },
      { role: "assistant", content: "Long reply 1" },
      { role: "user", content: "Long chat msg 2" },
    ],
    systemInstruction: "Reply.",
    conversationId: "conv-resilience-b",
    tools: DUMMY_TOOLS,
    onContextOverflowCompact: async () => {
      compactAttempts += 1;
      return [{ role: "user", content: "Compacted summary" }];
    },
    executeCustomTool: async () => ({ content: "unused" }),
  });

  assert.equal(compactAttempts, 1);
  assert.equal(resB.finalText, "Recovered via compaction.");
});

test("swarmToolSession supports custom budgetLimits (>3 steps), transient retry, extraTool spill, and guards", async () => {
  const workspaceDir = await fs.mkdtemp(path.join(os.tmpdir(), "swarm-session-m4-"));
  const sleepCalls: number[] = [];
  let modelTurns = 0;
  let wrapUpReason: string | undefined;
  const seenToolCalls: string[] = [];

  const readTool: SwarmToolDefinition = {
    name: "read_file",
    capabilityId: "workspace_files",
    readOnly: true,
    description: "Read file",
    inputSchema: { type: "object", properties: { path: { type: "string" } } },
    execute: async (input) => {
      seenToolCalls.push(String(input["path"]));
      return {
        status: "ok",
        sourceLabel: String(input["path"]),
        excerpt: `Excerpt for ${String(input["path"])}`,
      };
    },
  };

  const adapter: SwarmToolTurnAdapter = {
    providerId: "anthropic",
    modelUsed: "claude-sonnet-5-5",
    async runToolTurn(params) {
      if (params.tools.length === 0) {
        return makeTurnResult({
          text: JSON.stringify({
            confidence: "high",
            hasBlockingGap: false,
            axisPosition: null,
            headline: "Completed 5 custom steps.",
            conclusion: "All 5 steps succeeded cleanly.",
            keyPoints: [],
            assumptions: [],
            gaps: [],
          }),
          usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
        });
      }

      modelTurns += 1;
      if (modelTurns === 1) {
        throw Object.assign(new Error("429 Too Many Requests"), { status: 429 });
      }
      // Run 5 distinct steps (> SWARM_TOOL_SESSION_LIMITS.maxToolSteps === 3)
      const stepNumber = modelTurns - 1;
      if (stepNumber === 1) {
        return makeTurnResult({
          stopReason: "tool_use",
          toolCalls: [{ id: "extra-big", name: "big_note", input: {} }],
          usage: { inputTokens: 12, outputTokens: 4, totalTokens: 16, cachedTokens: 3 },
        });
      }
      return makeTurnResult({
        stopReason: "tool_use",
        toolCalls: [
          { id: `step-${stepNumber}`, name: "read_file", input: { path: `file-${stepNumber}.ts` } },
        ],
        usage: { inputTokens: 10, outputTokens: 2, totalTokens: 12 },
      });
    },
  };

  const session = createSwarmToolSession({ adapter, tools: [readTool] });
  const hugeExtraOutput = Array.from({ length: 180 }, (_, idx) => `NOTE_${idx + 1}`).join("\n");

  try {
    const result = await session.run({
      params: { modelId: "claude-sonnet-5-5" },
      runId: "run-custom-budget",
      slotIndex: 0,
      messages: [{ role: "user", content: "Inspect 5 steps" }],
      systemPrompt: "Inspect.",
      allowedCapabilities: ["workspace_files"],
      extraTools: [
        {
          name: "big_note",
          description: "Returns large board payload",
          inputSchema: { type: "object", properties: {} },
          execute: async () => hugeExtraOutput,
        },
      ],
      signal: new AbortController().signal,
      evidenceLedger: new EvidenceLedger(0, () => 1),
      remainingBudgetMs: () => 20_000,
      budgetLimits: {
        maxToolSteps: 5,
        maxToolCallsTotal: 8,
        wrapUpReserveMs: 1_000,
      },
      workspaceDir,
      sleep: async (ms) => {
        sleepCalls.push(ms);
      },
      onWrapUp: (reason) => {
        wrapUpReason = reason;
      },
    });

    assert.equal(SWARM_TOOL_SESSION_LIMITS.maxToolSteps, 3);
    assert.equal(sleepCalls.length, 1);
    assert.equal(wrapUpReason, "step_limit");
    assert.deepEqual(seenToolCalls, ["file-2.ts", "file-3.ts", "file-4.ts", "file-5.ts"]);
    assert.deepEqual(result.usage, {
      inputTokens: 62,
      outputTokens: 17,
      totalTokens: 79,
      cachedTokens: 3,
    });

    const spilledFiles = await fs.readdir(path.join(workspaceDir, SPILL_DIR_NAME));
    assert.equal(spilledFiles.length, 1);
  } finally {
    await fs.rm(workspaceDir, { recursive: true, force: true });
  }
});

test("runProviderToolLoop recovers empty post-tool turns instead of emitting Task completed while stopping cleanly once ask_question runs", async () => {
  let turnCalls = 0;
  const seenUserPrompts: string[] = [];
  const adapter: SwarmToolTurnAdapter = {
    providerId: "custom",
    modelUsed: "thinkingmachines/inkling-2-mini",
    async runToolTurn(params) {
      turnCalls += 1;
      for (const message of params.messages) {
        if (message.role === "user" && typeof message.content === "string") {
          seenUserPrompts.push(message.content);
        }
      }
      if (turnCalls === 1) {
        return makeTurnResult({
          stopReason: "tool_use",
          toolCalls: [
            {
              id: "call_todo",
              name: "todowrite",
              input: {
                todos: [
                  { id: "step-1", content: "Create teaching plan", status: "completed" },
                  { id: "step-2", content: "Ask user depth", status: "in_progress" },
                ],
              },
            },
          ],
        });
      }
      if (turnCalls === 2) {
        // Reproduces empty post-tool end_turn where a model finishes without text or next tool call.
        return makeTurnResult({ text: "", stopReason: "end_turn" });
      }
      if (turnCalls === 3) {
        // After nudge, model invokes ask_question cleanly.
        return makeTurnResult({
          stopReason: "tool_use",
          toolCalls: [
            {
              id: "call_ask",
              name: "ask_question",
              input: { questions: [{ question: "Depth?", options: ["Visual", "Deep"] }] },
            },
          ],
        });
      }
      // Once ask_question completed cleanly, pausing without extra text does NOT trigger another nudge.
      return makeTurnResult({ text: "", stopReason: "end_turn" });
    },
  };

  const result = await runProviderToolLoop({
    adapter,
    messages: [{ role: "user", content: "Plan with todowrite then ask_question." }],
    systemInstruction: "Use tools.",
    conversationId: "conv-empty-post-tool",
    tools: [
      {
        name: "todowrite",
        description: "Track plan",
        inputSchema: { type: "object", properties: { todos: { type: "array" } } },
      },
      {
        name: "ask_question",
        description: "Ask clarification",
        inputSchema: { type: "object", properties: { questions: { type: "array" } } },
      },
    ],
    executeCustomTool: async (name) =>
      name === "ask_question"
        ? { content: JSON.stringify({ status: "clarification_requested" }) }
        : { content: "Todos updated: 1/2 completed, 1 in progress." },
  });

  assert.equal(turnCalls, 4);
  assert.equal(result.finalText, "");
  assert.equal(result.awaitingClarification, true);
  assert.deepEqual(
    result.toolTraces.map((trace) => trace.toolName),
    ["todowrite", "ask_question"]
  );
  assert.ok(
    seenUserPrompts.some((prompt) => prompt.includes("in-progress or pending items")),
    "expected recovery nudge reminding about open todowrite items and next tool calls"
  );
});

test("runProviderToolLoop max_tokens recovery with empty turn.text omits blank assistant turns", async () => {
  let callCount = 0;
  let capturedTurn2Messages: Array<{ role: string; content: unknown }> = [];
  const adapter: SwarmToolTurnAdapter = {
    providerId: "custom",
    modelUsed: "thinkingmachines/inkling-2-mini",
    async runToolTurn(params) {
      callCount += 1;
      if (callCount === 1) {
        return makeTurnResult({ text: "", stopReason: "max_tokens" });
      }
      capturedTurn2Messages = params.messages;
      return makeTurnResult({ text: "Recovered final explanation.", stopReason: "end_turn" });
    },
  };

  const result = await runProviderToolLoop({
    adapter,
    messages: [{ role: "user", content: "Explain LLM inference." }],
    systemInstruction: "Explain clearly.",
    conversationId: "conv-empty-max-tokens",
    tools: DUMMY_TOOLS,
    executeCustomTool: async () => ({ content: "unused" }),
  });

  assert.equal(callCount, 2);
  assert.equal(result.finalText, "Recovered final explanation.");
  assert.equal(
    capturedTurn2Messages.some(
      (msg) =>
        msg.role === "assistant" && typeof msg.content === "string" && msg.content.trim() === ""
    ),
    false
  );
});

test("runProviderToolLoop recovers empty post-tool turn even when an earlier iteration emitted preamble text", async () => {
  let turnCalls = 0;
  const adapter: SwarmToolTurnAdapter = {
    providerId: "google",
    modelUsed: "gemini-3.5-flash-lite",
    async runToolTurn() {
      turnCalls += 1;
      if (turnCalls === 1) {
        return makeTurnResult({
          text: "Let me plan this first.",
          stopReason: "tool_use",
          toolCalls: [
            {
              id: "call_todo",
              name: "todowrite",
              input: { todos: [{ id: "s1", content: "Explain topic", status: "in_progress" }] },
            },
          ],
        });
      }
      if (turnCalls === 2) {
        return makeTurnResult({ text: "", stopReason: "end_turn" });
      }
      return makeTurnResult({
        text: "Complete architecture explanation.",
        stopReason: "end_turn",
      });
    },
  };

  const result = await runProviderToolLoop({
    adapter,
    messages: [{ role: "user", content: "Plan and explain." }],
    systemInstruction: "Be thorough.",
    conversationId: "conv-preamble-empty-post-tool",
    tools: DUMMY_TOOLS,
    executeCustomTool: async () => ({ content: "Todos updated: 0/1 completed, 1 in progress." }),
  });

  assert.equal(turnCalls, 3);
  assert.equal(result.finalText, "Complete architecture explanation.");
});

test("runProviderToolLoop never fabricates Task completed on incomplete empty post-tool or max-iteration exits", async () => {
  // Case 1: Model runs todowrite then keeps returning empty text even after recovery nudges.
  const emptyPostToolResult = await runProviderToolLoop({
    adapter: {
      providerId: "custom",
      modelUsed: "thinkingmachines/inkling-2-mini",
      async runToolTurn({ messages }) {
        if (messages.length === 1) {
          return makeTurnResult({
            stopReason: "tool_use",
            toolCalls: [
              {
                id: "call_todo_open",
                name: "todowrite",
                input: { todos: [{ id: "step-1", content: "Create plan", status: "in_progress" }] },
              },
            ],
          });
        }
        return makeTurnResult({ text: "", stopReason: "end_turn" });
      },
    },
    messages: [{ role: "user", content: "Plan and ask me." }],
    systemInstruction: "Be accurate.",
    conversationId: "conv-incomplete-empty",
    tools: DUMMY_TOOLS,
    executeCustomTool: async () => ({ content: "Todos updated." }),
  });

  assert.notEqual(emptyPostToolResult.finalText, "Task completed.");
  assert.match(emptyPostToolResult.finalText, /stopped before completing/i);

  // Case 2: Model hits maxIterations on a tool_use turn without producing final prose.
  const maxIterResult = await runProviderToolLoop({
    adapter: {
      providerId: "openai",
      modelUsed: "gpt-4o",
      async runToolTurn() {
        return makeTurnResult({
          stopReason: "tool_use",
          toolCalls: [{ id: "call_step", name: "todowrite", input: { todos: [] } }],
        });
      },
    },
    messages: [{ role: "user", content: "Loop." }],
    systemInstruction: "Loop.",
    conversationId: "conv-max-iter",
    maxIterations: 2,
    tools: DUMMY_TOOLS,
    executeCustomTool: async () => ({ content: "ok" }),
  });

  assert.notEqual(maxIterResult.finalText, "Task completed.");
  assert.match(maxIterResult.finalText, /step limit/i);

  // Case 3: Zero tools executed and empty text returns "" (not "Task completed.").
  const zeroToolEmptyResult = await runProviderToolLoop({
    adapter: {
      providerId: "openai",
      modelUsed: "gpt-4o",
      async runToolTurn() {
        return makeTurnResult({ text: "", stopReason: "end_turn" });
      },
    },
    messages: [{ role: "user", content: "Say hi." }],
    systemInstruction: "Respond.",
    conversationId: "conv-zero-empty",
    tools: [],
    executeCustomTool: async () => ({ content: "unused" }),
  });

  assert.equal(zeroToolEmptyResult.finalText, "");
});

test("tool slots: a queued call never narrates as executing, and an approval wait frees its slot", async () => {
  let turnIndex = 0;
  const adapter: SwarmToolTurnAdapter = {
    providerId: "openai",
    modelUsed: "gpt-6.2-sol",
    async runToolTurn() {
      turnIndex += 1;
      if (turnIndex === 1) {
        return makeTurnResult({
          stopReason: "tool_use",
          toolCalls: [
            { id: "gated", name: "Write", input: { path: "a.md", content: "a" } },
            { id: "sibling", name: "read_file", input: { path: "b.md" } },
          ],
        });
      }
      return makeTurnResult({ text: "Both done." });
    },
  };

  const timeline: string[] = [];
  const toolEvents: ChatAgentToolEvent[] = [];
  let releaseApproval!: () => void;
  const approval = new Promise<void>((resolve) => {
    releaseApproval = resolve;
  });

  const result = await runProviderToolLoop({
    adapter,
    messages: [{ role: "user", content: "Write a.md and read b.md." }],
    systemInstruction: "Test",
    conversationId: "conv-slots",
    tools: DUMMY_TOOLS,
    maxConcurrentTools: 1,
    onActivity: (summary) => timeline.push(`activity:${summary}`),
    onToolEvent: (event) => toolEvents.push(event),
    executeCustomTool: async (name, _input, _signal, context) => {
      timeline.push(`start:${name}`);
      if (name === "Write") {
        assert.ok(context, "the loop must hand each tool its execution context");
        // The sibling can only finish while this call waits outside its slot.
        await context.withoutToolSlot(async () => {
          timeline.push("approval:waiting");
          await approval;
        });
      } else {
        releaseApproval();
      }
      timeline.push(`end:${name}`);
      return { content: `${name} ok` };
    },
  });

  assert.equal(result.finalText, "Both done.");
  // read_file queues as soon as Write takes the only slot, and runs only once Write steps out.
  assert.deepEqual(timeline, [
    "activity:Queued read_file",
    "activity:Executing Write",
    "start:Write",
    "approval:waiting",
    "activity:Executing read_file",
    "start:read_file",
    "end:read_file",
    "end:Write",
  ]);
  assert.deepEqual(
    toolEvents
      .filter((event) => event.id === "sibling" && event.status === "running")
      .map((event) => event.summary),
    ["Running read_file", "Queued read_file", "Running read_file"]
  );
});
