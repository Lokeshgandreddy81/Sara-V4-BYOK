import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import type { ChatPermissionRequest } from "@charan-interiors/contracts";
import { openChatDatabase } from "../../../platform/database/chatDatabase.js";
import { fetchProvider } from "../providers/llm.service.js";
import { SubagentRunRepository } from "../repositories/subagentRunRepository.js";
import { cancelActiveSwarmAgent, registerActiveSwarm } from "./activeSwarmRegistry.js";
import {
  PUBLIC_MOCK_PROVIDER_URLS,
  createChaosFetchMock,
  createFakeClock,
  createIsolatedChaosEnv,
} from "./chaosHarness.js";
import { createSubagentToolCoordinator } from "./subagentExecutor.js";
import { applySubagentWorkspaceExport, readSubagentPatchPreview } from "./subagentPatchPreview.js";
import {
  AUTO_PERMISSION_RULES,
  createRunPermissionCoordinator,
  type RunPermissionCoordinator,
} from "./toolPermissionGate.js";

function seedConversation(
  db: ReturnType<typeof openChatDatabase>,
  id: string,
  userId = "user-a"
): void {
  db.prepare(
    "INSERT INTO conversations (id, user_id, title, model, created_at, updated_at) VALUES (?, ?, 'P2 Matrix', 'gpt-6.2-astra', 1000, 1000)"
  ).run(id, userId);
}

test("Item 20 P2 / Invariant 2: implementer refuses inherit workspace, isolates writes, and blocks unapproved, Auto-mode, stale-digest, and tampered patch applies", async () => {
  const env = createIsolatedChaosEnv("sara-item20-p2-inv2-");
  const parentWorkspaceDir = path.join(env.rootDir, "parent-repo");
  await fs.mkdir(parentWorkspaceDir, { recursive: true });
  const targetFile = path.join(parentWorkspaceDir, "app.ts");
  const originalContent = "export const version = 1;\n";
  await fs.writeFile(targetFile, originalContent, "utf8");

  const asked: ChatPermissionRequest[] = [];
  const holder: { coordinator?: RunPermissionCoordinator } = {};
  const permCoordinator = createRunPermissionCoordinator({
    runId: "run-p2-auto",
    ownerId: "user-a",
    rules: AUTO_PERMISSION_RULES,
    onAskPermission: (request) => {
      asked.push(request);
      // Deny patch apply even under Auto mode rules to prove alwaysAsk cannot be bypassed.
      queueMicrotask(() => {
        holder.coordinator?.resolvePermissionDecision({
          permissionId: request.id,
          approved: false,
        });
      });
    },
  });
  holder.coordinator = permCoordinator;

  const coordinator = createSubagentToolCoordinator({
    userId: "user-a",
    runId: "run-p2-auto",
    conversationId: "conv-p2-impl",
    upstreamModelId: "gpt-6.2-astra",
    providerId: "openai",
    apiKey: "sk-openai-user-only",
    baseUrl: PUBLIC_MOCK_PROVIDER_URLS.openai,
    sandboxBaseDir: env.sandboxBaseDir,
    parentWorkspaceDir,
    permissionCoordinator: permCoordinator,
    baseSubagentTools: [],
    writeTools: [
      {
        name: "Write",
        description: "Write a file",
        input_schema: {
          type: "object",
          properties: { path: { type: "string" }, content: { type: "string" } },
          required: ["path", "content"],
        },
      },
    ],
    executeSandboxTool: async (_name, _args) => ({ content: "ok" }),
    runToolLoop: async ({ workspaceDir }) => {
      assert.ok(workspaceDir, "implementer must run inside an isolated workspaceDir");
      assert.notEqual(
        path.resolve(workspaceDir),
        path.resolve(parentWorkspaceDir),
        "implementer workspaceDir must never equal parentWorkspaceDir"
      );
      await fs.writeFile(path.join(workspaceDir, "app.ts"), "export const version = 2;\n", "utf8");
      return { finalText: "Updated app.ts inside isolated snapshot." };
    },
  });

  try {
    // 1. Implementer MUST refuse Workspace: "inherit".
    const inheritAttempt = await coordinator.executeTool("invoke_subagent", {
      Role: "Unsafe Implementer",
      TypeName: "implementer",
      Workspace: "inherit",
      Prompt: "Edit app.ts directly in parent workspace.",
    });
    assert.equal(inheritAttempt.isError, true);
    assert.match(inheritAttempt.content, /inherit|isolated|snapshot|worktree/i);
    assert.equal(await fs.readFile(targetFile, "utf8"), originalContent);

    // 2. Isolated implementer edits snapshot and exports preview without touching parent.
    const launch = await coordinator.executeTool("invoke_subagent", {
      Role: "Isolated Implementer",
      TypeName: "implementer",
      Prompt: "Update version to 2 in app.ts.",
    });
    assert.equal(launch.isError, undefined, `Expected launch success, got: ${launch.content}`);
    const launched = JSON.parse(launch.content) as { conversationId: string };
    while (coordinator.hasActiveSubagents()) {
      await coordinator.waitForPendingWakeup();
    }

    // Parent workspace must remain untouched after implementer finishes.
    assert.equal(await fs.readFile(targetFile, "utf8"), originalContent);

    const preview = await readSubagentPatchPreview(env.sandboxBaseDir, launched.conversationId);
    assert.ok(preview, "Expected exported patch preview");
    assert.equal(preview.changedFiles.length, 1);

    // 3. Attempting apply_subagent_patch under Auto mode with user denial MUST fail closed.
    const applyAttempt = await coordinator.executeTool("manage_subagents", {
      Action: "apply",
      ConversationIds: [launched.conversationId],
    });
    assert.equal(applyAttempt.isError, true);
    assert.equal(await fs.readFile(targetFile, "utf8"), originalContent);
    assert.ok(
      asked.some((req) => req.title === "Apply previewed patch"),
      "Expected alwaysAsk permission prompt for patch apply even in Auto mode"
    );

    // 4. Host apply without approvedByUser MUST fail closed.
    const unapproved = await applySubagentWorkspaceExport({
      sandboxBaseDir: env.sandboxBaseDir,
      parentWorkspaceDir,
      subagentConversationId: launched.conversationId,
      approvedByUser: false,
      expectedDigest: preview.digest,
    });
    assert.equal(unapproved.applied, false);
    assert.equal(await fs.readFile(targetFile, "utf8"), originalContent);

    // 5. Host apply with stale digest MUST fail closed.
    const staleDigest = await applySubagentWorkspaceExport({
      sandboxBaseDir: env.sandboxBaseDir,
      parentWorkspaceDir,
      subagentConversationId: launched.conversationId,
      approvedByUser: true,
      expectedDigest: "0".repeat(64),
    });
    assert.equal(staleDigest.applied, false);
    assert.equal(await fs.readFile(targetFile, "utf8"), originalContent);

    // 6. Tampering with exported bytes after preview MUST fail SHA-256 verification before touching parent.
    const exportedFile = path.join(
      env.sandboxBaseDir,
      "subagent-exports",
      launched.conversationId,
      "files",
      "app.ts"
    );
    await fs.writeFile(exportedFile, "export const version = 999; // tampered\n", "utf8");
    const tampered = await applySubagentWorkspaceExport({
      sandboxBaseDir: env.sandboxBaseDir,
      parentWorkspaceDir,
      subagentConversationId: launched.conversationId,
      approvedByUser: true,
      expectedDigest: preview.digest,
    });
    assert.equal(tampered.applied, false);
    assert.equal(await fs.readFile(targetFile, "utf8"), originalContent);

    // Restore verified export bytes and confirm explicit matching-digest approval succeeds.
    await fs.writeFile(exportedFile, "export const version = 2;\n", "utf8");
    const approved = await applySubagentWorkspaceExport({
      sandboxBaseDir: env.sandboxBaseDir,
      parentWorkspaceDir,
      subagentConversationId: launched.conversationId,
      approvedByUser: true,
      expectedDigest: preview.digest,
    });
    assert.equal(approved.applied, true);
    assert.equal(await fs.readFile(targetFile, "utf8"), "export const version = 2;\n");
  } finally {
    await coordinator.dispose();
    env.restore();
  }
});

test("Item 20 P2 / Invariant 2: unattended permission coordinator denies writes, commands, and alwaysAsk patch applies", async () => {
  const unattended = createRunPermissionCoordinator({
    runId: "run-p2-unattended",
    ownerId: "user-a",
    // No onAskPermission channel -> unattended execution.
  });

  const writeDecision = await unattended.evaluateToolCall("Write", {
    path: "secret.txt",
    content: "unauthorized",
  });
  assert.equal(writeDecision.decision, "deny");

  const bashDecision = await unattended.evaluateToolCall("Bash", {
    command: "rm -rf .",
  });
  assert.equal(bashDecision.decision, "deny");

  // Even with AUTO_PERMISSION_RULES, alwaysAsk actions (like apply_subagent_patch) MUST be denied unattended.
  const unattendedAuto = createRunPermissionCoordinator({
    runId: "run-p2-unattended-auto",
    ownerId: "user-a",
    rules: AUTO_PERMISSION_RULES,
  });
  const patchDecision = await unattendedAuto.evaluateToolCall(
    "apply_subagent_patch",
    { subagentId: "child-1" },
    { alwaysAsk: true }
  );
  assert.equal(patchDecision.decision, "deny");
});

test("Item 20 P2 / Invariant 3: cancel never reports stopped while worker is still running or unreachable, and enforces owner isolation", async (t) => {
  const env = createIsolatedChaosEnv("sara-item20-p2-inv3-");
  const clock = createFakeClock(1_760_000_300_000);
  clock.installOnDate(t);
  const db = openChatDatabase(env.dbPath);

  try {
    seedConversation(db, "conv-cancel", "user-a");
    const repo = new SubagentRunRepository(db);

    await repo.upsertRun("user-a", {
      id: "agent-in-flight",
      conversationId: "conv-cancel",
      parentRunId: "swarm-cancel-1",
      role: "Slow Analyst",
      status: "running",
      startedAt: clock.now(),
      updatedAt: clock.now(),
      workerId: "worker-node-a",
      leaseExpiresAt: clock.now() + 30_000,
    });

    // 1. Live worker registered on this node that has NOT yet acknowledged abort returns "pending" (never "cancelled").
    const unregister = registerActiveSwarm({
      swarmId: "swarm-cancel-1",
      userId: "user-a",
      conversationId: "conv-cancel",
      cancelAgent: (agentId) => (agentId === "agent-in-flight" ? "pending" : "not_found"),
    });
    try {
      assert.equal(
        cancelActiveSwarmAgent("user-a", "swarm-cancel-1", "agent-in-flight"),
        "pending"
      );
      // Cross-owner cancel attempt is rejected with null (no matching owned swarm).
      assert.equal(cancelActiveSwarmAgent("user-b", "swarm-cancel-1", "agent-in-flight"), null);
    } finally {
      unregister();
    }

    // 2. Worker on another replica (not in local activeSwarmRegistry): durable requestCancel
    // marks cancel_requested=1 and returns "pending" while status remains "running" (never "cancelled").
    assert.equal(cancelActiveSwarmAgent("user-a", "swarm-cancel-1", "agent-in-flight"), null);
    assert.equal(
      await repo.requestCancel("user-b", "swarm-cancel-1", "agent-in-flight"),
      "not_found"
    );

    const cancelStatus = await repo.requestCancel("user-a", "swarm-cancel-1", "agent-in-flight");
    assert.equal(cancelStatus, "pending");

    const rowBeforeAck = await repo.getRun("user-a", "agent-in-flight");
    assert.equal(rowBeforeAck?.status, "running");
    assert.equal(rowBeforeAck?.cancelRequested, true);
    assert.equal(rowBeforeAck?.finishedAt, null);
    assert.equal(await repo.isCancelRequested("user-a", "agent-in-flight"), true);

    const pending = await repo.pendingCancellations("user-a", "swarm-cancel-1", "conv-cancel");
    assert.deepEqual(pending, ["agent-in-flight"]);
  } finally {
    db.close();
    env.restore();
  }
});

test("Item 20 P2 / Invariant 3: cancel racing completion preserves completed outcome, and live abort halts further provider billing", async (t) => {
  const env = createIsolatedChaosEnv("sara-item20-p2-race-");
  const clock = createFakeClock(1_760_000_400_000);
  clock.installOnDate(t);
  const db = openChatDatabase(env.dbPath);

  try {
    seedConversation(db, "conv-race", "user-a");
    const repo = new SubagentRunRepository(db);

    // Part A: Cancel racing completion — worker settles to "completed" just before cancel arrives.
    await repo.upsertRun("user-a", {
      id: "agent-raced",
      conversationId: "conv-race",
      parentRunId: "swarm-race-1",
      role: "Fast Finisher",
      status: "running",
      startedAt: clock.now(),
      updatedAt: clock.now(),
    });
    clock.advance(1_000);
    await repo.upsertRun("user-a", {
      id: "agent-raced",
      conversationId: "conv-race",
      parentRunId: "swarm-race-1",
      role: "Fast Finisher",
      status: "completed",
      summary: "Settled right before cancel.",
      startedAt: clock.now() - 1_000,
      updatedAt: clock.now(),
      finishedAt: clock.now(),
    });

    const raceResult = await repo.requestCancel("user-a", "swarm-race-1", "agent-raced");
    assert.equal(raceResult, "already_settled");
    const afterRace = await repo.getRun("user-a", "agent-raced");
    assert.equal(afterRace?.status, "completed");
    assert.equal(afterRace?.summary, "Settled right before cancel.");
    assert.equal(afterRace?.cancelRequested, false);

    // Part B: Live worker abort stops further provider billing (zero additional fetchProvider calls).
    const harness = createChaosFetchMock(
      [
        { kind: "openai_json_ok", content: "Turn 1 partial", model: "gpt-6.2-astra" },
        { kind: "openai_json_ok", content: "Turn 2 must NEVER be billed", model: "gpt-6.2-astra" },
      ],
      { clock }
    );
    harness.install(t);

    let markFirstCallStarted: (() => void) | undefined;
    const firstCallStarted = new Promise<void>((resolve) => {
      markFirstCallStarted = resolve;
    });
    let observedAbort = false;

    const coordinator = createSubagentToolCoordinator({
      userId: "user-a",
      runId: "swarm-race-2",
      conversationId: "conv-race",
      upstreamModelId: "gpt-6.2-astra",
      providerId: "openai",
      apiKey: "sk-openai-user-only",
      baseUrl: PUBLIC_MOCK_PROVIDER_URLS.openai,
      sandboxBaseDir: env.sandboxBaseDir,
      subagentPersistence: {
        repository: repo,
        userId: "user-a",
        conversationId: "conv-race",
      },
      baseSubagentTools: [],
      executeSandboxTool: async () => ({ content: "ok" }),
      runToolLoop: async ({ baseUrl, model, signal }) => {
        assert.ok(signal, "Expected abort signal in subagent tool loop");
        // Call 1 (in-flight when user requests stop).
        await fetchProvider(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model, messages: [{ role: "user", content: "step 1" }] }),
          signal,
        });
        markFirstCallStarted?.();

        // Wait deterministically for abort signal; never proceed to call 2 once aborted.
        await new Promise<void>((_resolve, reject) => {
          if (signal.aborted) {
            observedAbort = true;
            reject(new DOMException("Aborted", "AbortError"));
            return;
          }
          signal.addEventListener(
            "abort",
            () => {
              observedAbort = true;
              reject(new DOMException("Aborted", "AbortError"));
            },
            { once: true }
          );
        });

        // Must never execute after cancel.
        await fetchProvider(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model, messages: [{ role: "user", content: "step 2" }] }),
          signal,
        });
        return { finalText: "Should not reach" };
      },
    });

    let childId = "";
    try {
      const launch = await coordinator.executeTool("invoke_subagent", {
        Role: "Billed Worker",
        Prompt: "Do two steps.",
        Model: "inherit",
      });
      assert.equal(launch.isError, undefined);
      childId = (JSON.parse(launch.content) as { conversationId: string }).conversationId;

      await firstCallStarted;
      const killResult = await coordinator.executeTool("manage_subagents", {
        Action: "kill",
        ConversationIds: [childId],
      });
      assert.equal(killResult.isError, undefined);

      while (coordinator.hasActiveSubagents()) {
        await coordinator.waitForPendingWakeup();
      }

      assert.equal(observedAbort, true);
      assert.equal(harness.calls.length, 1, "Zero provider calls may be billed after stop");
    } finally {
      await coordinator.dispose();
    }
    const cancelledRow = await repo.getRun("user-a", childId);
    assert.equal(cancelledRow?.status, "cancelled");
    assert.notEqual(cancelledRow?.finishedAt, null);
  } finally {
    db.close();
    env.restore();
  }
});
