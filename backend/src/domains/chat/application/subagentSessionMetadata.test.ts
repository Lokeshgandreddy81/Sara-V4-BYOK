import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createSubagentToolCoordinator } from "./subagentExecutor.js";
import { createSubagentUiProjector } from "./subagentUiProjection.js";
import { SubagentRunRepository } from "../repositories/subagentRunRepository.js";
import { openChatDatabase } from "../../../platform/database/chatDatabase.js";

async function setup(t: test.TestContext, label: string) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), `${label}-`));
  const parentWorkspaceDir = path.join(base, "workspace");
  await fs.mkdir(parentWorkspaceDir);
  await fs.writeFile(path.join(parentWorkspaceDir, "README.md"), "# fixture\n");
  const db = openChatDatabase(":memory:");
  const repo = new SubagentRunRepository(db);
  const userId = `${label}-user`;
  const conversationId = `${label}-conversation`;
  db.prepare(
    "INSERT INTO conversations (id, user_id, title, model, created_at, updated_at) VALUES (?, ?, 'Title', 'model', 1, 1)"
  ).run(conversationId, userId);
  t.after(async () => {
    db.close();
    await fs.rm(base, { recursive: true, force: true });
  });
  return { base, parentWorkspaceDir, repo, userId, conversationId };
}

test("a launched child records its context manifest, access, model and steering receipts", async (t) => {
  const { base, parentWorkspaceDir, repo, userId, conversationId } = await setup(t, "session-meta");
  let releaseTurn!: () => void;
  const turnGate = new Promise<void>((resolve) => {
    releaseTurn = resolve;
  });
  let turnStarted!: () => void;
  const started = new Promise<void>((resolve) => {
    turnStarted = resolve;
  });
  const deliveredNotes: string[] = [];
  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-5-5",
    providerId: "anthropic",
    conversationId,
    userId,
    apiKey: "sk-ant-test",
    sandboxBaseDir: base,
    parentWorkspaceDir,
    subagentPersistence: { userId, conversationId, repository: repo },
    baseSubagentTools: [],
    executeSandboxTool: async () => ({ content: "unused" }),
    runToolLoop: async ({ consumeSteeringNotes }) => {
      turnStarted();
      await turnGate;
      deliveredNotes.push(...(consumeSteeringNotes?.() ?? []));
      return { finalText: "Finished with the steer applied." };
    },
  });
  t.after(() => coordinator.dispose());

  const launched = JSON.parse(
    (
      await coordinator.executeTool("invoke_subagent", {
        TypeName: "research",
        Role: "Researcher",
        Prompt: "Map the README structure.",
        Workspace: "snapshot",
      })
    ).content
  ) as { conversationId: string };
  await started;
  const steer = JSON.parse(
    (
      await coordinator.executeTool("send_message", {
        Recipient: launched.conversationId,
        Message: "Focus on headings only.",
      })
    ).content
  ) as { status: string };
  assert.equal(steer.status, "steered");
  const accepted = coordinator
    .getSwarmStateSnapshot()
    ?.agents.find((agent) => agent.id === launched.conversationId)?.steeringReceipts;
  assert.deepEqual(
    accepted?.map((receipt) => receipt.status),
    ["accepted"]
  );

  releaseTurn();
  await coordinator.waitForPendingWakeup();
  assert.deepEqual(deliveredNotes, ["Focus on headings only."]);

  const node = coordinator
    .getSwarmStateSnapshot()
    ?.agents.find((agent) => agent.id === launched.conversationId);
  assert.equal(node?.contextManifest?.workspaceMode, "snapshot");
  assert.equal(node?.contextManifest?.uncommittedChanges, "copied");
  assert.equal(node?.contextManifest?.delegatedInstruction, "Map the README structure.");
  assert.ok(node?.effectiveAccess?.tools.length);
  assert.deepEqual(
    node?.steeringReceipts?.map((receipt) => receipt.status),
    ["applied"]
  );

  coordinator.finalizeUiProjection("completed");
  await coordinator.dispose();
  const stored = await repo.getRun(userId, launched.conversationId);
  assert.ok(stored);
  assert.ok(stored.metadata.modelId);
  assert.equal(stored.metadata.modelId, node?.modelId);
  assert.equal(stored.metadata.providerId, "anthropic");
  assert.equal(stored.metadata.contextManifest?.workspaceMode, "snapshot");
  assert.equal(stored.metadata.effectiveAccess?.workspace, node?.effectiveAccess?.workspace);
  assert.deepEqual(
    stored.metadata.steeringReceipts?.map((receipt) => [receipt.message, receipt.status]),
    [["Focus on headings only.", "applied"]]
  );
  assert.doesNotMatch(JSON.stringify(stored.metadata), new RegExp(base.replace(/[/\\.]/g, ".")));
  assert.doesNotMatch(JSON.stringify(stored.metadata), /basePath/);
});

test("a steer still waiting when the child is stopped is recorded as failed", async (t) => {
  const { base, parentWorkspaceDir, repo, userId, conversationId } = await setup(t, "session-stop");
  let turnStarted!: () => void;
  const started = new Promise<void>((resolve) => {
    turnStarted = resolve;
  });
  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-5-5",
    providerId: "anthropic",
    conversationId,
    userId,
    apiKey: "sk-ant-test",
    sandboxBaseDir: base,
    parentWorkspaceDir,
    subagentPersistence: { userId, conversationId, repository: repo },
    baseSubagentTools: [],
    executeSandboxTool: async () => ({ content: "unused" }),
    runToolLoop: async ({ signal }) => {
      turnStarted();
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true })
      );
      throw new Error("aborted");
    },
  });
  t.after(() => coordinator.dispose());

  const launched = JSON.parse(
    (
      await coordinator.executeTool("invoke_subagent", {
        TypeName: "research",
        Role: "Researcher",
        Prompt: "Wait for steering.",
      })
    ).content
  ) as { conversationId: string };
  await started;
  await coordinator.executeTool("send_message", {
    Recipient: launched.conversationId,
    Message: "Never delivered.",
  });
  await coordinator.executeTool("manage_subagents", {
    Action: "kill",
    ConversationIds: [launched.conversationId],
  });
  await coordinator.dispose();

  const stored = await repo.getRun(userId, launched.conversationId);
  assert.deepEqual(
    stored?.metadata.steeringReceipts?.map((receipt) => receipt.status),
    ["failed"]
  );
});

test("projection strips server paths and drops invalid session details field by field", async () => {
  const updates: unknown[] = [];
  const projector = createSubagentUiProjector({
    swarmId: "projection-details",
    onProgress: (event) => {
      if (event.type === "swarm_agent_update") updates.push(event.agent);
    },
  });
  projector.upsertAgent({
    id: "child-1",
    name: "Reader",
    role: "repo-reader",
    objective: "Read",
    status: "running",
    contextManifest: {
      workspaceMode: "worktree",
      baseRevision: "abc123",
      basePath: "/srv/secret/workspace",
    } as never,
    effectiveAccess: { tools: "not-an-array" } as never,
  });
  const node = projector.getSnapshot()?.agents[0];
  assert.deepEqual(node?.contextManifest, { workspaceMode: "worktree", baseRevision: "abc123" });
  assert.equal(node?.effectiveAccess, undefined);
  assert.doesNotMatch(JSON.stringify(updates), /\/srv\/secret/);

  projector.recordSteeringReceipt("child-1", {
    id: "steer-1",
    message: "Look at src/",
    status: "accepted",
    createdAt: 10,
  });
  projector.recordSteeringReceipt("child-1", {
    id: "steer-1",
    message: "Look at src/",
    status: "delivered",
    createdAt: 20,
    updatedAt: 20,
  });
  assert.deepEqual(projector.getSnapshot()?.agents[0]?.steeringReceipts, [
    { id: "steer-1", message: "Look at src/", status: "delivered", createdAt: 10, updatedAt: 20 },
  ]);
});
