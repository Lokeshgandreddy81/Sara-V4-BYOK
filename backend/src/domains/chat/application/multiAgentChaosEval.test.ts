import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import test from "node:test";
import {
  clearInMemoryReplaysForTest,
  createChatStreamReplay,
  settleReplayDiskWritesForTest,
  subscribeChatStreamReplay,
} from "./chatStreamReplay.js";
import { SharedArtifactStore, createSharedArtifactTools } from "./sharedArtifactStore.js";
import { estimateRunCostUsd, resolveSameProviderFallbackModel } from "./swarmModelTier.js";
import {
  buildBatchConvergenceBrief,
  buildStructuredHandoffBlock,
  validateAndRepairHandoffContract,
} from "./unifiedHandoffBridge.js";
import type { ChatPermissionRequest, ChatRequest } from "@charan-interiors/contracts";
import {
  runDynamicLeadOrchestrator,
  type DynamicLeadTelemetry,
} from "./dynamicLeadOrchestrator.js";
import { EvidenceLedger } from "./evidenceLedger.js";
import { SwarmBudgetClock } from "./swarmBudgetClock.js";
import type { SwarmToolTurnAdapter, SwarmToolTurnResult } from "./swarmToolTurnAdapter.js";
import { SwarmToolCoalescer } from "./swarmWorkspaceTools.js";
import { createRunPermissionCoordinator } from "./toolPermissionGate.js";
import { resolveDefaultSubagentTier, type SubagentRecord } from "./subagentPrimitives.js";
import { createSubagentToolCoordinator } from "./subagentExecutor.js";
import {
  buildInterruptedRunResumePrompt,
  createDecoupledChatRun,
  getBackgroundRunCheckpoint,
  recoverInterruptedBackgroundRuns,
  resolveBackgroundRunTimeoutMs,
  writeBackgroundRunCheckpoint,
} from "./backgroundChatRunManager.js";
import {
  ProviderCircuitBreaker,
  resolveCrossProviderFallbackTarget,
} from "./providerCircuitBreaker.js";
import {
  CANONICAL_SWARM_EVAL_TASKS,
  scoreSwarmEvalRun,
} from "../../../../scripts/swarmLiveEvalCore.js";

function makeChaosRecord(
  overrides: Partial<SubagentRecord> & { conversationId: string; role: string }
): SubagentRecord {
  return {
    parentConversationId: "chaos-parent",
    parentAgentId: null,
    typeName: "research",
    modelTier: "inherit",
    resolvedModel: "claude-sonnet-4-6",
    workspaceMode: "inherit",
    workspaceDir: "/tmp/chaos",
    status: "completed",
    depth: 1,
    startedAt: 1_000,
    updatedAt: 2_000,
    descendantIds: [],
    logs: [],
    ...overrides,
  };
}

test("chaos: durable disk-backed SSE replay survives in-memory restart and preserves Last-Event-ID", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sara-replay-chaos-"));
  try {
    const runId = `chaos-restart-${Date.now()}`;
    const handle = createChatStreamReplay({
      runId,
      ownerId: "user-chaos",
      steerToken: "chaos-token-xyz",
      persistDir: tmpDir,
    });
    handle.record("step", { stepTitle: "Launching 8 specialists" });
    handle.record("progress", { type: "swarm_phase", phase: "spawning" });
    handle.record("token", { delta: "Executive report: " });
    handle.record("done", { content: "Executive report: complete." });
    handle.finish();

    // Simulate process restart wiping all in-memory state once queued disk writes have landed.
    await settleReplayDiskWritesForTest();
    clearInMemoryReplaysForTest();

    const resumed = subscribeChatStreamReplay({
      runId,
      ownerId: "user-chaos",
      steerToken: "chaos-token-xyz",
      lastEventId: 2,
      persistDir: tmpDir,
      onEvent: () => undefined,
    });

    assert.equal(resumed.status, "ok");
    assert.equal(resumed.finished, true);
    assert.deepEqual(
      resumed.replayed.map((e) => e.event),
      ["token", "done"]
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("chaos: typed shared artifacts detect concurrent write conflicts instead of silent overwrite", async () => {
  const store = new SharedArtifactStore();
  const [publishA] = createSharedArtifactTools({ store, author: "API Auditor" });
  const [publishB, readB] = createSharedArtifactTools({ store, author: "Chaos Reviewer" });

  const first = (await publishA!.execute(
    {
      key: "audit/streaming",
      title: "Streaming Audit",
      kind: "markdown",
      content: "SSE with Last-Event-ID is preferred.",
      expectedVersion: 0,
    },
    { signal: new AbortController().signal, runId: "r1", slotIndex: 0 }
  )) as Record<string, unknown>;
  assert.equal(first["status"], "published");
  assert.equal(first["version"], 1);

  const staleWrite = (await publishB!.execute(
    {
      key: "audit/streaming",
      title: "Streaming Audit",
      kind: "markdown",
      content: "WebSockets are preferred.",
      expectedVersion: 0,
    },
    { signal: new AbortController().signal, runId: "r1", slotIndex: 1 }
  )) as Record<string, unknown>;
  assert.equal(staleWrite["status"], "version_conflict");
  assert.equal(staleWrite["currentVersion"], 1);

  const mergedWrite = (await publishB!.execute(
    {
      key: "audit/streaming",
      title: "Streaming Audit",
      kind: "markdown",
      content: "SSE with Last-Event-ID + WebSocket upgrade for duplex voice.",
      expectedVersion: 1,
    },
    { signal: new AbortController().signal, runId: "r1", slotIndex: 1 }
  )) as Record<string, unknown>;
  assert.equal(mergedWrite["status"], "published");
  assert.equal(mergedWrite["version"], 2);

  const readResult = (await readB!.execute(
    { key: "audit/streaming" },
    { signal: new AbortController().signal, runId: "r1", slotIndex: 1 }
  )) as Record<string, unknown>;
  assert.equal(readResult["status"], "ok");
});

test("chaos: 8-specialist fan-out with 2 429s, 1 timeout, and 1 cancel preserves surviving attribution and dissent", () => {
  const records: SubagentRecord[] = [
    makeChaosRecord({
      conversationId: "s1",
      role: "API Auditor",
      summary: "SSE replay verified; caveat: proxy buffering must be disabled.",
    }),
    makeChaosRecord({
      conversationId: "s2",
      role: "BYOK Auditor",
      summary: "AES-256-GCM key vault verified.",
    }),
    makeChaosRecord({
      conversationId: "s3",
      role: "DB Modeler",
      summary: "Row locks prevent race conditions.",
    }),
    makeChaosRecord({
      conversationId: "s4",
      role: "UX Architect",
      summary: "Split panes hold 60fps with 8 agents.",
    }),
    makeChaosRecord({
      conversationId: "s5",
      role: "Cost Analyst",
      summary: "Per-agent token attribution active.",
    }),
    makeChaosRecord({
      conversationId: "s6",
      role: "Chaos Reviewer",
      status: "failed",
      error: "Provider rate limit reached (429)",
    }),
    makeChaosRecord({
      conversationId: "s7",
      role: "Load Tester",
      status: "failed",
      error: "Subagent aborted or timed out.",
    }),
    makeChaosRecord({
      conversationId: "s8",
      role: "Compliance Checker",
      status: "killed",
    }),
  ];

  const byId = new Map(records.map((r) => [r.conversationId, r]));
  const handoff = buildStructuredHandoffBlock({
    handoffIds: records.map((r) => r.conversationId),
    getRecord: (id) => byId.get(id),
    allowPartial: true,
  });
  assert.equal(handoff.ok, true);
  assert.equal(handoff.resolvedIds.length, 5);
  assert.equal(handoff.missingIds.length, 3);

  const brief = buildBatchConvergenceBrief(records);
  assert.match(brief, /Completed \(5\/8\)/);
  assert.match(brief, /Conflict & Dissent Signals:/);
  assert.match(brief, /Coverage Gaps \/ Failed \(3\)/);
});

test("chaos: cost estimation and same-provider failover stay deterministic", () => {
  const cost = estimateRunCostUsd({
    modelId: "claude-sonnet-4-6",
    inputTokens: 100_000,
    outputTokens: 20_000,
  });
  assert.ok(cost >= 0);

  const sibling = resolveSameProviderFallbackModel({
    currentModelId: "claude-opus-4-6",
    provider: "anthropic",
  });
  assert.ok(sibling && sibling !== "claude-opus-4-6");
});

test("chaos: SharedArtifactStore persists typed artifacts to disk and hydrates across reloads", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sara-artifacts-chaos-"));
  const persistPath = path.join(tmpDir, "shared-artifacts.json");
  try {
    const firstStore = new SharedArtifactStore({ persistPath });
    const pub = firstStore.publish({
      key: "audit/persistence",
      title: "Persistence Check",
      kind: "finding",
      content: "Artifacts survive reload.",
      author: "DB Modeler",
      expectedVersion: 0,
    });
    assert.equal(pub.status, "published");

    // Simulate reload / next turn with a fresh store instance pointed at the same conversation path.
    const reloadedStore = new SharedArtifactStore({ persistPath });
    const loaded = reloadedStore.read("audit/persistence");
    assert.ok(loaded);
    assert.equal(loaded.version, 1);
    assert.equal(loaded.author, "DB Modeler");
    assert.equal(loaded.content, "Artifacts survive reload.");

    // Optimistic version check still guards against stale writes after reload.
    const conflict = reloadedStore.publish({
      key: "audit/persistence",
      title: "Persistence Check",
      kind: "finding",
      content: "Stale overwrite",
      author: "Other Agent",
      expectedVersion: 0,
    });
    assert.equal(conflict.status, "version_conflict");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("chaos: opt-out fast-tier routing defaults read-only explorers to flash and respects opt-out", () => {
  assert.equal(resolveDefaultSubagentTier({ typeName: "research", env: {} }), "flash");
  assert.equal(resolveDefaultSubagentTier({ typeName: "planner", env: {} }), "flash");
  assert.equal(resolveDefaultSubagentTier({ typeName: "ai-architect", env: {} }), "inherit");
  assert.equal(
    resolveDefaultSubagentTier({
      typeName: "research",
      env: { SARA_SUBAGENT_AUTO_FAST_TIER: "false" },
    }),
    "inherit"
  );
});

test("chaos: publish_artifact broadcasts live mid-turn updates into running peer steeringQueue", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sara-live-peer-"));
  let peerBSteering: string[] = [];
  let releasePeerB: (() => void) | null = null;
  const peerBReady = new Promise<void>((resolve) => {
    releasePeerB = resolve;
  });
  let releasePeerA: (() => void) | null = null;
  const peerADone = new Promise<void>((resolve) => {
    releasePeerA = resolve;
  });

  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-4-6",
    providerId: "anthropic",
    conversationId: "chaos-live-peer",
    apiKey: "test-key",
    sandboxBaseDir: tmpDir,
    baseSubagentTools: [],
    executeSandboxTool: async () => ({ content: "ok" }),
    runToolLoop: async (loopParams) => {
      if (loopParams.systemInstruction.includes("API Auditor")) {
        await peerBReady;
        await loopParams.executeCustomTool?.("publish_artifact", {
          key: "audit/live-signal",
          title: "Live Signal",
          kind: "finding",
          content: "Auth middleware skips rate-limit on /replay.",
        });
        releasePeerA?.();
        return { finalText: "Published live finding." };
      }
      releasePeerB?.();
      await peerADone;
      peerBSteering = loopParams.consumeSteeringNotes?.() ?? [];
      return { finalText: "Consumed live peer update." };
    },
  });

  try {
    await Promise.all([
      coordinator.executeTool("invoke_subagent", {
        TypeName: "self",
        Role: "UX Reviewer",
        Prompt: "Review UX while listening for peer artifacts.",
      }),
      coordinator.executeTool("invoke_subagent", {
        TypeName: "self",
        Role: "API Auditor",
        Prompt: "Audit API and publish finding.",
      }),
    ]);
    while (coordinator.hasActiveSubagents()) {
      await coordinator.waitForPendingWakeup();
    }
    assert.ok(
      peerBSteering.some((note) => note.includes("audit/live-signal")),
      `Expected live peer update in steeringQueue, got: ${JSON.stringify(peerBSteering)}`
    );
  } finally {
    await coordinator.dispose();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("chaos: decoupled background run checkpoints persist progress and recover stale PIDs on restart", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sara-bg-run-"));
  try {
    assert.equal(resolveBackgroundRunTimeoutMs({}), 600_000);
    assert.equal(
      resolveBackgroundRunTimeoutMs({ CHAT_BACKGROUND_RUN_TIMEOUT_MS: "900000" }),
      900_000
    );

    const run = createDecoupledChatRun({
      runId: "bg-run-active-01",
      ownerId: "user-1",
      conversationId: "conv-1",
      model: "claude-sonnet-4-6",
      steerToken: "tok-secret-1",
      checkpointDir: tmpDir,
    });
    run.updateProgress({ phase: "deliberating", lastEventSeq: 12 });
    run.markTerminal("completed", { lastEventSeq: 24 });

    const loaded = getBackgroundRunCheckpoint({
      runId: "bg-run-active-01",
      ownerId: "user-1",
      steerToken: "tok-secret-1",
      checkpointDir: tmpDir,
    });
    assert.equal(loaded.status, "ok");
    assert.equal(
      getBackgroundRunCheckpoint({
        runId: "bg-run-active-01",
        ownerId: "user-1",
        steerToken: "wrong",
        checkpointDir: tmpDir,
      }).status,
      "unauthorized"
    );
    assert.equal(
      getBackgroundRunCheckpoint({
        runId: "bg-run-active-01",
        ownerId: "user-1",
        checkpointDir: tmpDir,
      }).status,
      "unauthorized"
    );
    if (loaded.status === "ok") {
      assert.equal(loaded.checkpoint.status, "completed");
      assert.equal(loaded.checkpoint.lastEventSeq, 24);
    }

    writeBackgroundRunCheckpoint(
      {
        runId: "bg-run-orphan-02",
        ownerId: "user-1",
        conversationId: "conv-1",
        model: "claude-sonnet-4-6",
        status: "running",
        phase: "deliberating",
        lastEventSeq: 9,
        processPid: process.pid + 99_999,
        startedAt: Date.now() - 10_000,
        updatedAt: Date.now() - 5_000,
      },
      tmpDir
    );

    const recovered = recoverInterruptedBackgroundRuns({ checkpointDir: tmpDir });
    assert.equal(recovered.length, 1);
    assert.equal(recovered[0]?.runId, "bg-run-orphan-02");
    assert.equal(recovered[0]?.status, "interrupted");
    assert.equal(recovered[0]?.recoverable, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("chaos: decoupled background run recovery skips running checkpoints owned by live processes", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sara-bg-run-"));
  const child = spawn("sleep", ["30"], { stdio: "ignore" });
  const livePid = child.pid ?? 0;
  try {
    fs.writeFileSync(
      path.join(tmpDir, "bg-run-live-03.run.json"),
      JSON.stringify({
        runId: "bg-run-live-03",
        ownerId: "user-1",
        conversationId: "conv-1",
        model: "claude-sonnet-4-6",
        status: "running",
        phase: "deliberating",
        lastEventSeq: 3,
        processPid: livePid,
        startedAt: Date.now() - 10_000,
        updatedAt: Date.now() - 5_000,
      }),
      "utf8"
    );
    const recoveredLive = recoverInterruptedBackgroundRuns({
      checkpointDir: tmpDir,
      currentPid: process.pid,
    });
    assert.equal(recoveredLive.length, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    if (child.pid) child.kill("SIGKILL");
  }
});

test("chaos: hard cumulative token and USD cost caps block new subagents while preserving completed findings", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sara-budget-cap-"));
  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-4-6",
    providerId: "anthropic",
    conversationId: "chaos-budget-cap",
    apiKey: "test-key",
    sandboxBaseDir: tmpDir,
    maxRunTokens: 1_000,
    maxRunCostUsd: 5.0,
    baseSubagentTools: [],
    executeSandboxTool: async () => ({ content: "ok" }),
    runToolLoop: async () => ({
      finalText: "Settled audit finding from first specialist.",
      usage: { inputTokens: 800, outputTokens: 400, totalTokens: 1_200 },
    }),
  });

  try {
    const first = await coordinator.executeTool("invoke_subagent", {
      TypeName: "self",
      Role: "Cost Auditor",
      Prompt: "Audit token consumption.",
    });
    assert.equal(first.isError, undefined);
    while (coordinator.hasActiveSubagents()) {
      await coordinator.waitForPendingWakeup();
    }

    const snap = coordinator.getBudgetSnapshot();
    assert.equal(snap.tokensUsed, 1_200);
    assert.equal(snap.maxTokens, 1_000);
    assert.equal(snap.exhausted, true);
    assert.match(snap.reason ?? "", /Token cap reached/);

    const blocked = await coordinator.executeTool("invoke_subagent", {
      TypeName: "self",
      Role: "Extra Specialist",
      Prompt: "Should be blocked by budget cap.",
    });
    assert.equal(blocked.isError, true);
    assert.match(blocked.content, /Run budget limit reached/);

    const completed = coordinator.listDirectRecords();
    assert.equal(completed.length, 1);
    assert.equal(completed[0]?.status, "completed");
    assert.match(completed[0]?.summary ?? "", /Settled audit finding/);
  } finally {
    await coordinator.dispose();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("chaos: deterministic axis-conflict and stall detection surfaces opposing positions and blocking gaps", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sara-axis-conflict-"));
  const axis = {
    axisId: "transport",
    question: "Which streaming transport should Sara standardize on?",
    allowedPositions: ["sse", "websocket"],
  };
  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-4-6",
    providerId: "anthropic",
    conversationId: "chaos-axis-conflict",
    apiKey: "test-key",
    sandboxBaseDir: tmpDir,
    baseSubagentTools: [],
    executeSandboxTool: async () => ({ content: "ok" }),
    runToolLoop: async (loopParams) => {
      if (loopParams.systemInstruction.includes("API Auditor")) {
        return {
          finalText:
            "SSE works reliably behind corporate proxies.\nAxis Position: sse\nConfidence: high\nBlocking Gap: none",
        };
      }
      return {
        finalText:
          "WebSocket reduces round-trip latency for duplex voice.\nAxis Position: websocket\nConfidence: high\nBlocking Gap: Proxy idle timeout policy unverified",
      };
    },
  });

  try {
    await Promise.all([
      coordinator.executeTool("invoke_subagent", {
        TypeName: "self",
        Role: "API Auditor",
        Prompt: "Evaluate streaming transport.",
        DecisionAxis: axis,
      }),
      coordinator.executeTool("invoke_subagent", {
        TypeName: "self",
        Role: "Realtime Architect",
        Prompt: "Evaluate streaming transport.",
        DecisionAxis: axis,
      }),
    ]);

    const notifications: string[] = [];
    while (coordinator.hasActiveSubagents()) {
      const batch = await coordinator.waitForPendingWakeup();
      if (batch) notifications.push(...batch);
    }
    notifications.push(...coordinator.consumePendingNotifications());

    const diagnostics = coordinator.getDecisionDiagnostics();
    assert.equal(diagnostics.axisConflicts.length, 1);
    assert.equal(diagnostics.axisConflicts[0]?.axisId, "transport");
    assert.equal(diagnostics.axisConflicts[0]?.isContested, true);
    assert.equal(diagnostics.axisConflicts[0]?.positions.length, 2);
    assert.equal(diagnostics.blockingGaps.length, 1);
    assert.match(diagnostics.blockingGaps[0]?.reason ?? "", /Proxy idle timeout/);
    assert.equal(diagnostics.stalled, true);
    assert.match(diagnostics.stallReason ?? "", /High-confidence deadlock/);

    const combinedWakeup = notifications.join("\n");
    assert.match(combinedWakeup, /Deterministic Axis Conflicts:/);
    assert.match(combinedWakeup, /Blocking Gaps:/);
    assert.match(combinedWakeup, /\[Convergence Stall Alert\]/);
  } finally {
    await coordinator.dispose();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("chaos: provider circuit breaker opens on sustained 429s and fails over across BYOK providers", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sara-cross-provider-"));
  const breaker = new ProviderCircuitBreaker({ failureThreshold: 2, cooldownMs: 30_000 });
  const seenCalls: Array<{ provider: string | undefined; apiKey: string; model: string }> = [];

  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-4-6",
    providerId: "anthropic",
    conversationId: "chaos-cross-provider",
    apiKey: "anthropic-primary-key",
    sandboxBaseDir: tmpDir,
    providerCircuitBreaker: breaker,
    crossProviderFallbacks: [
      {
        provider: "openai",
        apiKey: "openai-secondary-key",
        modelId: "gpt-4o-mini",
      },
    ],
    baseSubagentTools: [],
    executeSandboxTool: async () => ({ content: "ok" }),
    runToolLoop: async (loopParams) => {
      seenCalls.push({
        provider: loopParams.provider,
        apiKey: loopParams.apiKey,
        model: loopParams.model,
      });
      if (loopParams.provider === "anthropic") {
        throw new Error("429 rate limit exceeded for anthropic account");
      }
      return {
        finalText: `Completed on fallback provider ${loopParams.provider} (${loopParams.model}).`,
        usage: { inputTokens: 100, outputTokens: 50, totalTokens: 150 },
      };
    },
  });

  try {
    await coordinator.executeTool("invoke_subagent", {
      TypeName: "self",
      Role: "Resilience Auditor",
      Prompt: "Verify cross-provider failover.",
    });
    while (coordinator.hasActiveSubagents()) {
      await coordinator.waitForPendingWakeup();
    }

    assert.equal(breaker.isOpen("anthropic"), true);
    const firstRecord = coordinator.listDirectRecords()[0];
    assert.equal(firstRecord?.status, "completed");
    assert.match(firstRecord?.summary ?? "", /fallback provider openai/);

    // Second specialist should route directly to openai without hitting anthropic while breaker is open.
    const callsBeforeSecond = seenCalls.length;
    await coordinator.executeTool("invoke_subagent", {
      TypeName: "self",
      Role: "Second Auditor",
      Prompt: "Confirm open circuit breaker skips unhealthy primary.",
    });
    while (coordinator.hasActiveSubagents()) {
      await coordinator.waitForPendingWakeup();
    }
    const secondCalls = seenCalls.slice(callsBeforeSecond);
    assert.equal(secondCalls.length, 1);
    assert.equal(secondCalls[0]?.provider, "openai");
    assert.equal(secondCalls[0]?.apiKey, "openai-secondary-key");

    const target = resolveCrossProviderFallbackTarget({
      primaryProvider: "anthropic",
      candidates: [{ provider: "openai", apiKey: "openai-secondary-key" }],
      circuitBreaker: breaker,
    });
    assert.equal(target?.provider, "openai");
  } finally {
    await coordinator.dispose();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("chaos: live swarm eval rubric scores 4/6/8-specialist canonical tasks deterministically", () => {
  assert.equal(CANONICAL_SWARM_EVAL_TASKS.length, 3);
  assert.deepEqual(
    CANONICAL_SWARM_EVAL_TASKS.map((t) => t.targetSpecialistCount),
    [4, 6, 8]
  );

  const task = CANONICAL_SWARM_EVAL_TASKS[0]!;
  const card = scoreSwarmEvalRun({
    task,
    modelId: "claude-sonnet-4-6",
    finalContent:
      "API Auditor and Realtime Architect contrasted SSE vs WebSocket trade-offs; Security Auditor and Cost Analyst confirmed caveat mitigation.",
    agents: [
      {
        name: "API Auditor",
        status: "completed",
        usage: { inputTokens: 1_000, outputTokens: 300, totalTokens: 1_300 },
      },
      {
        name: "Realtime Architect",
        status: "completed",
        usage: { inputTokens: 1_000, outputTokens: 300, totalTokens: 1_300 },
      },
      {
        name: "Security Auditor",
        status: "completed",
        usage: { inputTokens: 1_000, outputTokens: 300, totalTokens: 1_300 },
      },
      {
        name: "Cost Analyst",
        status: "completed",
        usage: { inputTokens: 1_000, outputTokens: 300, totalTokens: 1_300 },
      },
    ],
    handoffCount: 2,
    latencyMs: 4_200,
  });

  assert.equal(card.handoffRetentionScore, 100);
  assert.equal(card.conflictReconciliationScore, 100);
  assert.equal(card.overallScore, 100);
  assert.equal(card.totalTokens, 5_200);
  assert.ok(card.estimatedCostUsd >= 0);
  assert.equal(card.passed, true);
});

test("chaos: interrupted background run resume prompt preserves settled specialists without re-running them", () => {
  const resumePrompt = buildInterruptedRunResumePrompt({
    checkpoint: {
      runId: "bg-run-interrupted-99",
      ownerId: "user-1",
      conversationId: "conv-99",
      model: "claude-sonnet-4-6",
      status: "interrupted",
      phase: "deliberating",
      lastEventSeq: 18,
      processPid: 99999,
      startedAt: 1_000,
      updatedAt: 5_000,
      recoverable: true,
    },
    settledSubagents: [
      { role: "API Auditor", status: "completed", summary: "SSE replay verified." },
      { role: "Load Tester", status: "running", summary: null },
    ],
  });
  assert.match(resumePrompt, /do NOT re-run these specialists/);
  assert.match(resumePrompt, /API Auditor: SSE replay verified\./);
  assert.match(resumePrompt, /Load Tester \(running\)/);
});

function chaosLeadTelemetry(): DynamicLeadTelemetry {
  return {
    totalModelCalls: 0,
    usage: {
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      callsWithUsage: 0,
      callsMissingUsage: 0,
    },
    tools: {
      callsAttempted: 0,
      callsSucceeded: 0,
      callsEmpty: 0,
      callsFailed: 0,
      callsAborted: 0,
      coalescedHits: 0,
      toolElapsedTotalMs: 0,
    },
  };
}

function leadTurn(overrides: Partial<SwarmToolTurnResult> = {}): SwarmToolTurnResult {
  return { text: "", toolCalls: [], stopReason: "tool_use", usage: null, ...overrides };
}

function leadToolResults(messages: unknown): Array<Record<string, unknown>> {
  const rows = JSON.parse(JSON.stringify(messages)) as Array<{
    content?: Array<{ type: string; content?: string }>;
  }>;
  return rows
    .flatMap((message) => message.content ?? [])
    .filter((block) => block.type === "tool_result")
    .map((block) => JSON.parse(block.content ?? "{}") as Record<string, unknown>);
}

/** Drives the dynamic lead through a fixed script of lead turns; returns every tool result seen. */
async function runScriptedLead(options: {
  swarmId: string;
  script: SwarmToolTurnResult[];
  telemetry: DynamicLeadTelemetry;
  limits?: Parameters<typeof runDynamicLeadOrchestrator>[0]["limits"];
  beforeTurn?: (turnNumber: number) => void;
  runAgentSession?: Parameters<typeof runDynamicLeadOrchestrator>[0]["runAgentSession"];
}) {
  let calls = 0;
  let lastResults: Array<Record<string, unknown>> = [];
  const adapter: SwarmToolTurnAdapter = {
    providerId: "google",
    modelUsed: "gemini-3.8-flash",
    async runToolTurn({ messages }) {
      calls += 1;
      options.beforeTurn?.(calls);
      lastResults = leadToolResults(messages);
      return options.script[calls - 1] ?? leadTurn({ text: "Done.", stopReason: "end_turn" });
    },
  };
  const result = await runDynamicLeadOrchestrator({
    adapter,
    payload: {
      model: "gemini-3.8-flash",
      messages: [{ role: "user", content: "Coordinate the change." }],
    } satisfies ChatRequest,
    baseParams: { modelId: "gemini-3.8-flash" },
    systemInstruction: "You are Sara.",
    goal: "Coordinate the change",
    swarmId: options.swarmId,
    signal: new AbortController().signal,
    budgetClock: new SwarmBudgetClock(),
    workspaceTools: [
      {
        name: "read_file",
        capabilityId: "workspace_files",
        readOnly: true,
        description: "Read a file",
        inputSchema: { type: "object" },
        execute: async () => ({ status: "ok", sourceLabel: "fixture.md", excerpt: "Fixture." }),
      },
    ],
    workspaceToolsEnabled: true,
    coalescer: new SwarmToolCoalescer(),
    generateChat: async () => ({
      text: "{}",
      modelUsed: "gemini-3.8-flash",
      providerUsed: "google",
    }),
    generateChatStream: async (_params, onDelta) => {
      onDelta("Final answer.");
      return { text: "Final answer.", modelUsed: "gemini-3.8-flash", providerUsed: "google" };
    },
    runAgentSession:
      options.runAgentSession ??
      (async ({ evidenceLedger, slotIndex }) => {
        const item = evidenceLedger.register({
          toolName: "read_file",
          slotIndex,
          capabilityId: "workspace_files",
          sourceLabel: `slot-${slotIndex}.md`,
          excerpt: `Observation ${slotIndex}.`,
          status: "ok",
        });
        return {
          text: JSON.stringify({
            confidence: "high",
            hasBlockingGap: false,
            headline: `Slot ${slotIndex} reviewed.`,
            conclusion: `Slot ${slotIndex} is verified.`,
            keyPoints: [
              {
                claim: `Slot ${slotIndex} observation`,
                basis: "tool_evidence",
                confidence: "high",
                evidenceRefs: [item.id],
              },
            ],
            assumptions: [],
            gaps: [],
          }),
          modelUsed: "gemini-3.8-flash",
          providerUsed: "google",
        };
      }),
    ...(options.limits ? { limits: options.limits } : {}),
    telemetry: options.telemetry,
  });
  return { result, lastResults: () => lastResults };
}

function spawnCall(id: string, input: Record<string, unknown>) {
  return { id, name: "spawn_agent", input: { useWorkspaceTools: true, ...input } };
}

test("invariant: overlapping writeScopes are rejected while the owner is live, then released", async () => {
  let releaseWriters!: () => void;
  const writersGate = new Promise<void>((resolve) => {
    releaseWriters = resolve;
  });
  const telemetry = chaosLeadTelemetry();
  const { result, lastResults } = await runScriptedLead({
    swarmId: "swarm-scope",
    telemetry,
    limits: { maxConcurrentAgents: 3, maxTotalSpawns: 4 },
    script: [
      leadTurn({
        toolCalls: [
          spawnCall("a", {
            title: "Chat writer",
            objective: "Edit the chat route.",
            writeScopes: ["src/api/chat.ts"],
          }),
        ],
      }),
      leadTurn({
        toolCalls: [
          spawnCall("b", {
            title: "API writer",
            objective: "Refactor the API folder.",
            writeScopes: ["./src/api/"],
          }),
          spawnCall("c", {
            title: "Docs writer",
            objective: "Update the docs.",
            writeScopes: ["docs"],
          }),
        ],
      }),
      leadTurn({ toolCalls: [{ id: "wait", name: "wait_agent", input: { mode: "all" } }] }),
      leadTurn({
        toolCalls: [
          spawnCall("d", {
            title: "Chat follow-up writer",
            objective: "Polish the chat route.",
            writeScopes: ["src/api/chat.ts"],
          }),
        ],
      }),
      leadTurn({ toolCalls: [{ id: "wait-d", name: "wait_agent", input: {} }] }),
    ],
    beforeTurn: (turnNumber) => {
      if (turnNumber === 3) {
        releaseWriters();
      }
    },
    runAgentSession: async ({ slotIndex }) => {
      await writersGate;
      return {
        text: JSON.stringify({
          confidence: "medium",
          hasBlockingGap: false,
          headline: `Writer ${slotIndex} finished.`,
          conclusion: `Writer ${slotIndex} finished.`,
          keyPoints: [],
          assumptions: [],
          gaps: [],
        }),
        modelUsed: "gemini-3.8-flash",
        providerUsed: "google",
      };
    },
  });

  const rejection = lastResults().find((item) => item["reason"] === "write_scope_conflict");
  assert.equal(rejection?.["conflictingAgentId"], "swarm-scope-dynamic-1");
  assert.equal(rejection?.["conflictingScope"], "src/api");
  assert.deepEqual(
    result.swarmState.agents.map((agent) => agent.name),
    ["Chat writer", "Docs writer", "Chat follow-up writer"]
  );
  // Three accepted spawns: the conflict consumed no slot, and the scope freed once its owner settled.
  assert.equal(telemetry.dynamicSpawns, 3);
});

test("invariant: write_scope_conflict names the owning agent and the overlapping scope", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const { lastResults } = await runScriptedLead({
    swarmId: "swarm-conflict",
    telemetry: chaosLeadTelemetry(),
    script: [
      leadTurn({
        toolCalls: [
          spawnCall("a", { title: "Owner", objective: "Own src.", writeScopes: ["src/api"] }),
        ],
      }),
      leadTurn({
        toolCalls: [
          spawnCall("b", {
            title: "Intruder",
            objective: "Touch a nested file.",
            writeScopes: ["src/api/chat.ts"],
          }),
        ],
      }),
    ],
    beforeTurn: (turnNumber) => {
      if (turnNumber === 3) release();
    },
    runAgentSession: async () => {
      await gate;
      return {
        text: '{"confidence":"low","hasBlockingGap":false,"headline":"Done","conclusion":"Done","keyPoints":[],"assumptions":[],"gaps":[]}',
        modelUsed: "gemini-3.8-flash",
        providerUsed: "google",
      };
    },
    limits: { maxConcurrentAgents: 3, maxTotalSpawns: 4 },
  });
  const conflict = lastResults().find((item) => item["reason"] === "write_scope_conflict");
  assert.ok(conflict, "the nested scope must conflict with its live parent scope");
  assert.equal(conflict["status"], "rejected");
  assert.equal(conflict["conflictingAgentId"], "swarm-conflict-dynamic-1");
  assert.equal(conflict["conflictingScope"], "src/api/chat.ts");
});

test("invariant: inherited evidence never counts as the downstream slot's own observations", () => {
  const ledger = new EvidenceLedger(1_000, () => 1_050);
  const verified = ledger.register({
    slotIndex: 0,
    capabilityId: "workspace_files",
    toolName: "read_file",
    sourceLabel: "backend/src/server.ts",
    excerpt: "PORT=3001",
    status: "ok",
  });
  const empty = ledger.register({
    slotIndex: 0,
    capabilityId: "workspace_files",
    toolName: "read_file",
    sourceLabel: "missing.ts",
    excerpt: "",
    status: "empty",
  });

  assert.deepEqual(
    ledger.inheritForSlot(1, [verified.id, empty.id, "ev_s9_404"]).map((record) => record.id),
    [verified.id]
  );
  assert.equal(ledger.forSlot(1).length, 0);
  assert.deepEqual(
    ledger.inheritedForSlot(1).map((record) => record.id),
    [verified.id]
  );
  assert.deepEqual(ledger.inheritForSlot(1, [verified.id]), [], "inheritance is idempotent");
});

test("invariant: handoff validation strips unbacked citations and flags or rejects ungrounded claims", () => {
  const ledger = new EvidenceLedger(1_000, () => 1_010);
  const backed = ledger.register({
    slotIndex: 0,
    capabilityId: "workspace_files",
    toolName: "read_file",
    sourceLabel: "config.json",
    excerpt: "timeoutMs=5000",
    status: "ok",
  });

  const repaired = validateAndRepairHandoffContract(
    {
      goal: "Check timeouts",
      findings: ["TBD"],
      verifiedFacts: ["timeoutMs=5000 in config.json"],
      openQuestions: [],
      artifacts: [],
      citations: [backed.id, "ev_s4_404"],
      confidence: "high",
      nextOwner: "Verifier",
    },
    { evidenceLedger: ledger }
  );
  assert.equal(repaired.repaired, true);
  assert.equal(repaired.valid, true);
  assert.deepEqual(repaired.contract.citations, [backed.id]);
  assert.deepEqual(repaired.contract.findings, ["Verified: timeoutMs=5000 in config.json"]);

  const ungrounded = {
    goal: "Unverified",
    findings: ["Done."],
    verifiedFacts: [],
    openQuestions: [],
    artifacts: [],
    citations: ["ev_s4_999"],
    confidence: "high" as const,
    nextOwner: "Verifier",
  };
  const flagged = validateAndRepairHandoffContract(ungrounded, { evidenceLedger: ledger });
  assert.equal(flagged.valid, true, "without strict grounding the handoff passes, flagged");
  assert.equal(flagged.contract.confidence, "low");
  assert.deepEqual(flagged.contract.citations, []);
  assert.match(flagged.contract.openQuestions[0] ?? "", /lacked grounded findings/);

  const rejected = validateAndRepairHandoffContract(ungrounded, {
    evidenceLedger: ledger,
    strictGrounding: true,
  });
  assert.equal(rejected.valid, false);
});

test("invariant: an approval gate pauses only the gated subagent and restores it on every settle path", async () => {
  const asked: ChatPermissionRequest[] = [];
  const coordinator = createRunPermissionCoordinator({
    runId: "perm-chaos-1",
    ownerId: "user-1",
    onAskPermission: (request) => {
      asked.push(request);
    },
  });
  const gatedStates: string[] = [];
  const siblingStates: string[] = [];
  const gatedOptions = (signal?: AbortSignal) => ({
    subagentId: "agent-gated",
    subagentName: "Writer",
    onApprovalStateChange: (state: "waiting_approval" | "running") => gatedStates.push(state),
    ...(signal ? { signal } : {}),
  });

  const approvedPromise = coordinator.evaluateToolCall(
    "Write",
    { path: "notes.md", content: "hi" },
    gatedOptions()
  );
  const sibling = await coordinator.evaluateToolCall(
    "read_file",
    { path: "README.md" },
    {
      subagentId: "agent-sibling",
      subagentName: "Reader",
      onApprovalStateChange: (state) => siblingStates.push(state),
    }
  );
  // The sibling settles while the gated call is still waiting on the user.
  assert.equal(sibling.decision, "allow");
  assert.deepEqual(siblingStates, []);
  assert.deepEqual(gatedStates, ["waiting_approval"]);
  assert.equal(asked.length, 1);
  assert.equal(asked[0]?.subagentId, "agent-gated");
  assert.equal(asked[0]?.subagentName, "Writer");

  coordinator.resolvePermissionDecision({ permissionId: asked[0]!.id, approved: true });
  assert.equal((await approvedPromise).decision, "allow");
  assert.deepEqual(gatedStates, ["waiting_approval", "running"]);

  const deniedPromise = coordinator.evaluateToolCall(
    "Write",
    { path: "secret.md", content: "no" },
    gatedOptions()
  );
  coordinator.resolvePermissionDecision({ permissionId: asked[1]!.id, approved: false });
  assert.equal((await deniedPromise).decision, "deny");

  const controller = new AbortController();
  const abortedPromise = coordinator.evaluateToolCall(
    "Write",
    { path: "later.md", content: "x" },
    gatedOptions(controller.signal)
  );
  controller.abort();
  assert.equal((await abortedPromise).decision, "deny");
  assert.deepEqual(gatedStates, [
    "waiting_approval",
    "running",
    "waiting_approval",
    "running",
    "waiting_approval",
    "running",
  ]);
  coordinator.dispose();
});

test("invariant: lead telemetry counts each accepted or refused handoff once, and rework rounds", async () => {
  const telemetry = chaosLeadTelemetry();
  const upstream = "swarm-tele-dynamic-1";
  await runScriptedLead({
    swarmId: "swarm-tele",
    telemetry,
    limits: { maxConcurrentAgents: 1, maxTotalSpawns: 4 },
    script: [
      leadTurn({ toolCalls: [spawnCall("a", { title: "Upstream", objective: "Inspect gate." })] }),
      leadTurn({ toolCalls: [{ id: "wait-a", name: "wait_agent", input: {} }] }),
      // Refused by the concurrency limit: the handoff was never delivered, so it is not counted.
      leadTurn({
        toolCalls: [
          spawnCall("b1", {
            title: "Downstream",
            objective: "Extend the gate review.",
            handoffFrom: [upstream],
          }),
        ],
      }),
      leadTurn({
        toolCalls: [{ id: "close-a", name: "close_agent", input: { agentId: upstream } }],
      }),
      leadTurn({
        toolCalls: [
          spawnCall("b2", {
            title: "Downstream",
            objective: "Extend the gate review.",
            handoffFrom: [upstream],
          }),
        ],
      }),
      leadTurn({ toolCalls: [{ id: "wait-b", name: "wait_agent", input: {} }] }),
      leadTurn({
        toolCalls: [
          spawnCall("c", {
            title: "Orphan",
            objective: "Build on a missing specialist.",
            handoffFrom: ["swarm-tele-dynamic-404"],
          }),
        ],
      }),
    ],
  });

  const completeness = telemetry.handoffCompleteness!;
  assert.equal(completeness.total, 2);
  assert.equal(completeness.valid + completeness.repaired, 1);
  assert.equal(completeness.rejected, 1);
  assert.equal(telemetry.verifierReworkRounds, 0);
});
