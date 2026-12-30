import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConversationRepository } from "../../conversations/repositories/conversationRepository.js";
import { openChatDatabase } from "../../../platform/database/chatDatabase.js";
import {
  LEGACY_UNLEASED_STALE_MS,
  MAX_SUBAGENT_TOOL_EVENTS,
  MAX_SUBAGENT_TRANSCRIPT_MESSAGES,
  SUBAGENT_INTERRUPTED_ERROR,
  SubagentRunRepository,
} from "./subagentRunRepository.js";

function parent(db: ReturnType<typeof openChatDatabase>, id: string, user = "user-a") {
  db.prepare(
    "INSERT INTO conversations (id, user_id, title, model, created_at, updated_at) VALUES (?, ?, 'Title', 'model', 1, 1)"
  ).run(id, user);
}

test("upsertRun, getRun, listByConversation, and listByParentRun use an owned conversation", async () => {
  const db = openChatDatabase(":memory:");
  const repo = new SubagentRunRepository(db);

  try {
    parent(db, "conv-1");
    const created = await repo.upsertRun("user-a", {
      id: "run-1",
      conversationId: "conv-1",
      parentRunId: "swarm-1",
      parentAgentId: "lead-1",
      role: "Security Reviewer",
      typeName: "research",
      objective: "Audit auth guards",
      status: "running",
      startedAt: 1000,
      updatedAt: 1000,
    });

    assert.equal(created.id, "run-1");
    assert.equal(created.userId, "user-a");
    assert.equal(created.conversationId, "conv-1");
    assert.equal(created.parentRunId, "swarm-1");
    assert.equal(created.parentAgentId, "lead-1");
    assert.equal(created.role, "Security Reviewer");
    assert.equal(created.typeName, "research");
    assert.equal(created.objective, "Audit auth guards");
    assert.equal(created.status, "running");
    assert.equal(created.cancelRequested, false);
    assert.deepEqual(created.toolEvents, []);
    assert.deepEqual(created.messages, []);
    assert.equal(created.summary, null);
    assert.equal(created.error, null);
    assert.equal(created.startedAt, 1000);
    assert.equal(created.updatedAt, 1000);
    assert.equal(created.finishedAt, null);

    // Defaults when optional fields are omitted
    const minimal = await repo.upsertRun("user-a", {
      id: "run-2",
      conversationId: "conv-1",
      parentRunId: "swarm-1",
      role: "Code Analyst",
      status: "queued",
      startedAt: 2000,
      updatedAt: 2000,
    });
    assert.equal(minimal.typeName, "specialist");
    assert.equal(minimal.objective, "");
    assert.equal(minimal.parentAgentId, null);

    await repo.upsertRun("user-a", {
      id: "run-3",
      conversationId: "conv-1",
      parentRunId: "swarm-2",
      role: "Verifier",
      status: "idle",
      startedAt: 3000,
      updatedAt: 3000,
    });

    // Upsert update preserves omitted fields while applying updated fields
    const updated = await repo.upsertRun("user-a", {
      id: "run-1",
      conversationId: "conv-1",
      role: "Security Reviewer",
      status: "completed",
      summary: "All routes enforce tenant scoping.",
      updatedAt: 4000,
      finishedAt: 4000,
    });

    assert.equal(updated.parentRunId, "swarm-1");
    assert.equal(updated.parentAgentId, "lead-1");
    assert.equal(updated.typeName, "research");
    assert.equal(updated.objective, "Audit auth guards");
    assert.equal(updated.startedAt, 1000);
    assert.equal(updated.updatedAt, 4000);
    assert.equal(updated.finishedAt, 4000);
    assert.equal(updated.status, "completed");
    assert.equal(updated.summary, "All routes enforce tenant scoping.");

    const fetched = await repo.getRun("user-a", "run-1");
    assert.deepEqual(fetched, updated);

    const byConversation = await repo.listByConversation("user-a", "conv-1");
    assert.deepEqual(
      byConversation.map((r) => r.id),
      ["run-1", "run-3", "run-2"]
    );

    const limited = await repo.listByConversation("user-a", "conv-1", 2);
    assert.deepEqual(
      limited.map((r) => r.id),
      ["run-1", "run-3"]
    );

    const byParent = await repo.listByParentRun("user-a", "swarm-1");
    assert.deepEqual(
      byParent.map((r) => r.id),
      ["run-1", "run-2"]
    );
  } finally {
    db.close();
  }
});

test("appendToolEvent merges updates by event.id and caps at 50 latest events", async () => {
  const db = openChatDatabase(":memory:");
  const repo = new SubagentRunRepository(db);

  try {
    parent(db, "conv-1");
    await repo.upsertRun("user-a", {
      id: "run-tools",
      conversationId: "conv-1",
      role: "Explorer",
      status: "running",
    });

    await repo.appendToolEvent("user-a", "run-tools", {
      id: "tool-1",
      agentId: "run-tools",
      toolName: "read_file",
      status: "running",
      summary: "Reading config",
    });

    await repo.appendToolEvent("user-a", "run-tools", {
      id: "tool-2",
      agentId: "run-tools",
      toolName: "grep",
      status: "running",
      summary: "Searching symbols",
    });

    // Merge update for tool-1 by id
    await repo.appendToolEvent("user-a", "run-tools", {
      id: "tool-1",
      agentId: "run-tools",
      toolName: "read_file",
      status: "completed",
      summary: "Read config (42 lines)",
      durationMs: 18,
      target: "https://example.com/page",
      input: "curl example.com",
      output: 'example.com answered "403 Forbidden" instead of the page.',
    });

    const afterMerge = await repo.getRun("user-a", "run-tools");
    assert.equal(afterMerge?.toolEvents.length, 2);
    assert.deepEqual(afterMerge?.toolEvents[0], {
      id: "tool-1",
      agentId: "run-tools",
      toolName: "read_file",
      status: "completed",
      summary: "Read config (42 lines)",
      durationMs: 18,
      target: "https://example.com/page",
      input: "curl example.com",
      output: 'example.com answered "403 Forbidden" instead of the page.',
    });
    assert.equal(afterMerge?.toolEvents[1]?.id, "tool-2");

    // Push past the 50-event cap (total 55 distinct events)
    for (let i = 3; i <= 55; i += 1) {
      await repo.appendToolEvent("user-a", "run-tools", {
        id: `tool-${i}`,
        agentId: "run-tools",
        toolName: "read_file",
        status: "completed",
        summary: `Event ${i}`,
      });
    }

    const capped = await repo.getRun("user-a", "run-tools");
    assert.equal(capped?.toolEvents.length, MAX_SUBAGENT_TOOL_EVENTS);
    assert.equal(capped?.toolEvents[0]?.id, "tool-6");
    assert.equal(capped?.toolEvents[MAX_SUBAGENT_TOOL_EVENTS - 1]?.id, "tool-55");

    // Secrets in tool event previews must be redacted before storage.
    await repo.appendToolEvent("user-a", "run-tools", {
      id: "tool-secret",
      agentId: "run-tools",
      toolName: "Bash",
      status: "failed",
      summary: "Bash failed",
      input: "Authorization: Bearer sk-ant-api03-secretvalue1234567890",
      output: "API_KEY=sk-proj-secretvalue1234567890abcdef",
    });
    const withSecret = await repo.getRun("user-a", "run-tools");
    const secretEv = withSecret?.toolEvents.find((e) => e.id === "tool-secret");
    assert.doesNotMatch(secretEv?.input ?? "", /sk-ant-api03-secretvalue/);
    assert.doesNotMatch(secretEv?.output ?? "", /sk-proj-secretvalue/);
  } finally {
    db.close();
  }
});

test("appendTranscriptMessage appends bounded user and assistant transcript entries", async () => {
  const db = openChatDatabase(":memory:");
  const repo = new SubagentRunRepository(db);

  try {
    parent(db, "conv-1");
    await repo.upsertRun("user-a", {
      id: "run-msg",
      conversationId: "conv-1",
      role: "Researcher",
      status: "running",
    });

    await repo.appendTranscriptMessage("user-a", "run-msg", {
      role: "user",
      content: "Check schema constraints.",
      createdAt: 500,
    });
    await repo.appendTranscriptMessage("user-a", "run-msg", {
      role: "assistant",
      content: "Verified all constraints.",
    });

    const loaded = await repo.getRun("user-a", "run-msg");
    assert.equal(loaded?.messages.length, 2);
    assert.deepEqual(loaded?.messages[0], {
      role: "user",
      content: "Check schema constraints.",
      createdAt: 500,
    });
    assert.equal(loaded?.messages[1]?.role, "assistant");
    assert.equal(loaded?.messages[1]?.content, "Verified all constraints.");
    assert.equal(typeof loaded?.messages[1]?.createdAt, "number");

    // Exceed transcript bound to verify FIFO eviction of oldest messages
    for (let i = 3; i <= MAX_SUBAGENT_TRANSCRIPT_MESSAGES + 5; i += 1) {
      await repo.appendTranscriptMessage("user-a", "run-msg", {
        role: i % 2 === 0 ? "assistant" : "user",
        content: `Message ${i}`,
        createdAt: 500 + i,
      });
    }

    const capped = await repo.getRun("user-a", "run-msg");
    assert.equal(capped?.messages.length, MAX_SUBAGENT_TRANSCRIPT_MESSAGES);
    assert.equal(capped?.messages[0]?.content, "Message 6");
    assert.equal(
      capped?.messages[MAX_SUBAGENT_TRANSCRIPT_MESSAGES - 1]?.content,
      `Message ${MAX_SUBAGENT_TRANSCRIPT_MESSAGES + 5}`
    );
  } finally {
    db.close();
  }
});

test("requestCancel and isCancelRequested track cancellation durably and preserve across upsertRun", async () => {
  const db = openChatDatabase(":memory:");
  const repo = new SubagentRunRepository(db);

  try {
    assert.equal(await repo.isCancelRequested("user-a", "missing-run"), false);
    assert.equal(await repo.requestCancel("user-a", "swarm", "missing-run"), "not_found");

    parent(db, "conv-1");
    await repo.upsertRun("user-a", {
      id: "run-cancel",
      parentRunId: "swarm",
      conversationId: "conv-1",
      role: "Analyst",
      status: "running",
    });

    assert.equal(await repo.isCancelRequested("user-a", "run-cancel"), false);
    assert.equal(await repo.requestCancel("user-a", "wrong", "run-cancel"), "not_found");
    assert.equal(await repo.requestCancel("user-a", "swarm", "run-cancel"), "pending");
    const pending = await repo.getRun("user-a", "run-cancel");
    assert.equal(await repo.requestCancel("user-a", "swarm", "run-cancel"), "pending");
    assert.deepEqual(await repo.getRun("user-a", "run-cancel"), pending);
    assert.equal(await repo.isCancelRequested("user-a", "run-cancel"), true);

    // Subsequent status update without cancelRequested must preserve durable cancel flag
    const updated = await repo.upsertRun("user-a", {
      id: "run-cancel",
      parentRunId: "swarm",
      conversationId: "conv-1",
      role: "Analyst",
      status: "cancelled",
      summary: "Cancelled by user.",
      finishedAt: 9000,
    });

    assert.equal(updated.cancelRequested, true);
    assert.equal(await repo.requestCancel("user-a", "swarm", "run-cancel"), "cancelled");
    const late = await repo.upsertRun("user-a", {
      id: "run-cancel",
      conversationId: "conv-1",
      role: "Analyst",
      status: "completed",
      summary: "Late result",
    });
    assert.deepEqual(late, updated);
    assert.equal(await repo.isCancelRequested("user-a", "run-cancel"), true);
  } finally {
    db.close();
  }
});

test("owner isolation blocks cross-user read, list, append, cancel, and overwrite", async () => {
  const db = openChatDatabase(":memory:");
  const repo = new SubagentRunRepository(db);

  try {
    parent(db, "conv-shared-id");
    parent(db, "conv-owner-b", "user-b");
    await repo.upsertRun("user-a", {
      id: "run-secret",
      conversationId: "conv-shared-id",
      parentRunId: "swarm-shared-id",
      role: "Private Agent",
      objective: "Sensitive task",
      status: "running",
      summary: "Owner-only summary",
    });

    assert.equal(await repo.getRun("user-b", "run-secret"), null);
    assert.deepEqual(await repo.listByConversation("user-b", "conv-shared-id"), []);
    assert.deepEqual(await repo.listByParentRun("user-b", "swarm-shared-id"), []);
    assert.equal(await repo.isCancelRequested("user-b", "run-secret"), false);
    assert.equal(await repo.requestCancel("user-b", "swarm-shared-id", "run-secret"), "not_found");

    await repo.appendToolEvent("user-b", "run-secret", {
      id: "hijack-tool",
      agentId: "run-secret",
      toolName: "bash",
      status: "completed",
      summary: "Should not be appended",
    });
    await repo.appendTranscriptMessage("user-b", "run-secret", {
      role: "user",
      content: "Should not be appended",
    });

    await assert.rejects(
      () =>
        repo.upsertRun("user-b", {
          id: "run-secret",
          conversationId: "conv-owner-b",
          role: "Hijacked",
          status: "failed",
        }),
      /owned by another user/i
    );

    const ownerRun = await repo.getRun("user-a", "run-secret");
    assert.equal(ownerRun?.role, "Private Agent");
    assert.equal(ownerRun?.status, "running");
    assert.equal(ownerRun?.cancelRequested, false);
    assert.deepEqual(ownerRun?.toolEvents, []);
    assert.deepEqual(ownerRun?.messages, []);
  } finally {
    db.close();
  }
});

test("deleting an active conversation removes children and rejects late writes after reload", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "subagent-delete-"));
  const filename = join(dir, "chat.sqlite");
  let db = openChatDatabase(filename);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const conversations = new ConversationRepository(db);
  const repo = new SubagentRunRepository(db);
  const conversation = await conversations.create("user-a", "Running", "model");
  const running = {
    id: "active",
    conversationId: conversation.id,
    role: "Reader",
    status: "running" as const,
  };
  await assert.rejects(repo.upsertRun("user-b", running), /conversation not found/i);
  await repo.upsertRun("user-a", running);
  assert.equal(await conversations.delete("user-b", conversation.id), false);
  assert.ok(await repo.getRun("user-a", running.id));
  assert.equal(await conversations.delete("user-a", conversation.id), true);
  assert.deepEqual(await repo.listByConversation("user-a", conversation.id), []);
  db.close();

  db = openChatDatabase(filename);
  const reopened = new SubagentRunRepository(db);
  await assert.rejects(
    reopened.upsertRun("user-a", { ...running, status: "completed" }),
    /conversation not found/i
  );
  await reopened.appendTranscriptMessage("user-a", running.id, {
    role: "assistant",
    content: "late",
  });
  assert.equal(await reopened.getRun("user-a", running.id), null);
  assert.equal(db.prepare("SELECT 1 FROM subagent_runs").get(), undefined);
});

test("what an agent read belongs to its run, and a chat keeps it for the newest agents", async (t) => {
  const db = openChatDatabase(":memory:");
  t.after(() => db.close());
  parent(db, "chat");
  const repo = new SubagentRunRepository(db);
  const save = async (runId: string, savedAt: number, user = "user-a") => {
    const messages = [{ role: "user" as const, content: [{ type: "text", text: runId }] }];
    await repo.saveThread(user, { conversationId: "chat", runId, keep: 2 }, { messages, savedAt });
    return { messages, savedAt };
  };
  for (const id of ["a", "b", "c"]) {
    await repo.upsertRun("user-a", {
      id,
      conversationId: "chat",
      role: "Reader",
      status: "completed",
    });
  }
  await save("a", 1);
  await save("b", 2);
  const again = await save("a", 3);
  assert.deepEqual(await repo.loadThread("user-a", "chat", "a"), again);
  const newest = await save("c", 4);
  assert.equal(await repo.loadThread("user-a", "chat", "b"), null);

  await save("c", 5, "user-b");
  await save("not-a-run", 6);
  assert.deepEqual(await repo.loadThread("user-a", "chat", "c"), newest);
  assert.equal(await repo.loadThread("user-b", "chat", "c"), null);
  assert.equal(await repo.loadThread("user-a", "chat", "not-a-run"), null);

  db.exec("DELETE FROM conversations");
  assert.equal(db.prepare("SELECT 1 FROM subagent_threads").get(), undefined);
});

test("legacy orphans survive schema upgrade but remain invisible to child operations", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "subagent-orphan-"));
  const filename = join(dir, "chat.sqlite");
  let db = openChatDatabase(filename);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  parent(db, "old");
  await new SubagentRunRepository(db).upsertRun("user-a", {
    id: "orphan",
    conversationId: "old",
    role: "Researcher",
    parentRunId: "run",
    status: "running",
  });
  db.exec("DROP TRIGGER conversations_delete_subagent_runs; DELETE FROM conversations");
  db.close();

  db = openChatDatabase(filename);
  const repo = new SubagentRunRepository(db);
  assert.equal(await repo.getRun("user-a", "orphan"), null);
  assert.deepEqual(await repo.listByConversation("user-a", "old"), []);
  assert.deepEqual(await repo.listByParentRun("user-a", "run"), []);
  assert.equal(await repo.requestCancel("user-a", "run", "orphan"), "not_found");
  await repo.appendTranscriptMessage("user-a", "orphan", { role: "assistant", content: "late" });
  assert.deepEqual(
    db.prepare("SELECT messages_json, cancel_requested FROM subagent_runs WHERE id='orphan'").get(),
    { messages_json: "[]", cancel_requested: 0 }
  );
});

test("upsertRun cannot move a run to another conversation owned by the same user", async (t) => {
  const db = openChatDatabase(":memory:");
  t.after(() => db.close());
  parent(db, "a");
  parent(db, "b");
  const repo = new SubagentRunRepository(db);
  const run = { id: "immutable", role: "Reader", status: "completed" as const };
  const original = await repo.upsertRun("user-a", {
    ...run,
    conversationId: "a",
    summary: "original",
  });
  await assert.rejects(
    repo.upsertRun("user-a", { ...run, conversationId: "b", summary: "replaced" }),
    /another user or conversation/i
  );
  assert.deepEqual(await repo.getRun("user-a", run.id), original);
  assert.deepEqual(await repo.listByConversation("user-a", "b"), []);
});

test("interruption recovery settles only the crashed attempt's active children", async (t) => {
  const db = openChatDatabase(":memory:");
  t.after(() => db.close());
  const repo = new SubagentRunRepository(db);
  parent(db, "conv-1");
  const now = 1_000_000;
  const child = (
    id: string,
    parentRunId: string,
    status: "running" | "completed",
    lease?: number
  ) =>
    repo.upsertRun("user-a", {
      id,
      conversationId: "conv-1",
      parentRunId,
      role: id,
      status,
      startedAt: now - 60_000,
      updatedAt: now - 60_000,
      ...(status === "completed" ? { summary: `${id} done`, finishedAt: now - 50_000 } : {}),
      ...(lease !== undefined ? { workerId: "worker-a", leaseExpiresAt: lease } : {}),
    });

  // Two attempts in one conversation: the crashed worker's lease lapsed, the
  // healthy worker's lease is still current.
  await child("crashed-active", "run-crashed", "running", now - 1);
  await child("crashed-settled", "run-crashed", "completed");
  await child("healthy-active", "run-healthy", "running", now + 20_000);
  await child("healthy-settled", "run-healthy", "completed");
  const settledBefore = await repo.getRun("user-a", "crashed-settled");

  assert.equal(await repo.reconcileStaleActiveRuns({ now }), 1);

  const crashed = await repo.getRun("user-a", "crashed-active");
  assert.equal(crashed?.status, "aborted");
  assert.equal(crashed?.error, SUBAGENT_INTERRUPTED_ERROR);
  assert.equal(crashed?.finishedAt, now);
  assert.deepEqual(await repo.getRun("user-a", "crashed-settled"), settledBefore);
  assert.equal((await repo.getRun("user-a", "healthy-active"))?.status, "running");
  assert.equal((await repo.getRun("user-a", "healthy-settled"))?.status, "completed");
  assert.deepEqual(
    (await repo.listByParentRun("user-a", "run-crashed")).map((run) => run.id).sort(),
    ["crashed-active", "crashed-settled"]
  );

  // A renewed lease keeps the healthy attempt alive past its original expiry.
  assert.equal(
    await repo.renewLeases("user-a", "run-healthy", "conv-1", "worker-a", now + 60_000),
    1
  );
  assert.equal(await repo.reconcileStaleActiveRuns({ now: now + 30_000 }), 0);
  assert.equal((await repo.getRun("user-a", "healthy-active"))?.status, "running");

  // A parent run known to be interrupted settles its active children at once,
  // lease or not, and only for its owner.
  assert.equal(
    await repo.reconcileStaleActiveRuns({ userId: "user-b", parentRunId: "run-healthy" }),
    0
  );
  assert.equal(
    await repo.reconcileStaleActiveRuns({ userId: "user-a", parentRunId: "run-healthy" }),
    1
  );
  assert.equal((await repo.getRun("user-a", "healthy-active"))?.status, "aborted");
  assert.equal((await repo.getRun("user-a", "healthy-settled"))?.status, "completed");
});

test("leases clear on settle, and unleased legacy rows reconcile only once idle", async (t) => {
  const db = openChatDatabase(":memory:");
  t.after(() => db.close());
  const repo = new SubagentRunRepository(db);
  parent(db, "conv-1");
  const now = 5_000_000;
  const lease = () =>
    db.prepare("SELECT worker_id, lease_expires_at FROM subagent_runs WHERE id = 'leased'").get();

  await repo.upsertRun("user-a", {
    id: "leased",
    conversationId: "conv-1",
    parentRunId: "run-1",
    role: "Researcher",
    status: "running",
    workerId: "worker-a",
    leaseExpiresAt: now,
  });
  assert.deepEqual(lease(), { worker_id: "worker-a", lease_expires_at: now });
  await repo.upsertRun("user-a", {
    id: "leased",
    conversationId: "conv-1",
    role: "Researcher",
    status: "completed",
  });
  assert.deepEqual(lease(), { worker_id: "worker-a", lease_expires_at: null });

  const legacy = (id: string, updatedAt: number) =>
    repo.upsertRun("user-a", {
      id,
      conversationId: "conv-1",
      parentRunId: "conv-1",
      role: id,
      status: "running",
      updatedAt,
    });
  await legacy("legacy-idle", now - LEGACY_UNLEASED_STALE_MS - 1);
  await legacy("legacy-recent", now - 1_000);
  assert.equal(await repo.reconcileStaleActiveRuns({ now }), 1);
  assert.equal((await repo.getRun("user-a", "legacy-idle"))?.status, "aborted");
  assert.equal((await repo.getRun("user-a", "legacy-recent"))?.status, "running");
  assert.equal((await repo.getRun("user-a", "leased"))?.status, "completed");
});

test("schema upgrade adds lease columns to an existing subagent_runs table", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "subagent-lease-"));
  const filename = join(dir, "chat.sqlite");
  let db = openChatDatabase(filename);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  db.exec(
    "DROP INDEX IF EXISTS idx_subagent_runs_active_lease; ALTER TABLE subagent_runs DROP COLUMN lease_expires_at; ALTER TABLE subagent_runs DROP COLUMN heartbeat_at; ALTER TABLE subagent_runs DROP COLUMN worker_id"
  );
  db.close();
  db = openChatDatabase(filename);
  const columns = (db.pragma("table_info(subagent_runs)") as Array<{ name: string }>).map(
    (column) => column.name
  );
  for (const name of ["worker_id", "heartbeat_at", "lease_expires_at"]) {
    assert.ok(columns.includes(name), `missing ${name}`);
  }
});

test("metadata merges across status updates, appendSteeringReceipt updates status, and listAttempts returns ordered chain", async (t) => {
  const db = openChatDatabase(":memory:");
  t.after(() => db.close());
  const repo = new SubagentRunRepository(db);
  parent(db, "conv-meta");

  await repo.upsertRun("user-a", {
    id: "sub-root",
    conversationId: "conv-meta",
    parentRunId: "swarm-meta",
    role: "Repo Reader",
    typeName: "repo-reader",
    objective: "Check routing",
    status: "running",
    startedAt: 1000,
    updatedAt: 1000,
    metadata: {
      modelId: "claude-sonnet-5.5",
      providerId: "anthropic",
      modelTier: "pro",
      contextManifest: {
        workspaceMode: "worktree",
        baseRevision: "deadbeef1234",
        uncommittedChanges: "excluded",
        attachedDocuments: ["design.md"],
      },
      effectiveAccess: {
        tools: ["list_files", "read_file"],
        workspace: "read-only",
        canWriteFiles: false,
      },
      steeringReceipts: [
        {
          id: "steer-1",
          message: "Also check mobile layout.",
          status: "accepted",
          createdAt: 1050,
        },
      ],
    },
  });

  // Subsequent status settle without metadata must preserve recorded metadata.
  const settled = await repo.upsertRun("user-a", {
    id: "sub-root",
    conversationId: "conv-meta",
    role: "Repo Reader",
    status: "completed",
    summary: "Checked routing cleanly.",
    updatedAt: 2000,
    finishedAt: 2000,
  });
  assert.equal(settled.metadata.modelId, "claude-sonnet-5.5");
  assert.equal(settled.metadata.contextManifest?.workspaceMode, "worktree");
  assert.deepEqual(settled.metadata.effectiveAccess?.tools, ["list_files", "read_file"]);
  assert.equal(settled.metadata.steeringReceipts?.[0]?.status, "accepted");

  // Updating receipt status by ID preserves original createdAt while recording applied state.
  await repo.appendSteeringReceipt("user-a", "sub-root", {
    id: "steer-1",
    message: "Also check mobile layout.",
    status: "applied",
    createdAt: 1800,
    updatedAt: 1800,
    detail: "Applied before final answer.",
  });

  // Follow-up row links to sub-root via parentAgentId and joins listAttempts chronologically.
  await repo.upsertRun("user-a", {
    id: "followup-1",
    conversationId: "conv-meta",
    parentRunId: "swarm-meta",
    parentAgentId: "sub-root",
    role: "Repo Reader",
    typeName: "repo-reader",
    objective: "Check routing",
    status: "completed",
    summary: "Mobile layout verified.",
    startedAt: 3000,
    updatedAt: 3500,
    finishedAt: 3500,
  });

  // A member of a team that was run again.
  await repo.upsertRun("user-a", {
    id: "rerun-1",
    conversationId: "conv-meta",
    parentRunId: "swarm-meta",
    parentAgentId: "sub-root",
    role: "Repo Reader",
    status: "completed",
    startedAt: 4000,
    updatedAt: 4500,
  });

  // An agent that sub-root started is work of its own, not another attempt.
  await repo.upsertRun("user-a", {
    id: "sub-helper",
    conversationId: "conv-meta",
    parentRunId: "swarm-meta",
    parentAgentId: "sub-root",
    role: "Helper",
    status: "completed",
  });

  const attempts = await repo.listAttempts("user-a", "conv-meta", "sub-root");
  assert.deepEqual(
    attempts.map((a) => a.id),
    ["sub-root", "followup-1", "rerun-1"]
  );
  assert.equal(attempts[0]?.metadata.steeringReceipts?.length, 1);
  assert.equal(attempts[0]?.metadata.steeringReceipts?.[0]?.status, "applied");
  assert.equal(attempts[0]?.metadata.steeringReceipts?.[0]?.createdAt, 1050);

  // Other user receives nothing.
  assert.deepEqual(await repo.listAttempts("user-b", "conv-meta", "sub-root"), []);
});

test("listWorkspaceRuns filters by projectId, unassigned, wildcard-escaped query, and owner isolation", async (t) => {
  const db = openChatDatabase(":memory:");
  t.after(() => db.close());
  const repo = new SubagentRunRepository(db);

  db.prepare(
    "INSERT INTO conversations (id, user_id, title, model, project_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
  ).run("conv-p1", "user-a", "Alpha Rollout", "claude-sonnet-5.5", "proj-alpha", 100, 100);
  db.prepare(
    "INSERT INTO conversations (id, user_id, title, model, project_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
  ).run("conv-none", "user-a", "Adhoc Investigation", "claude-sonnet-5.5", null, 200, 200);
  db.prepare(
    "INSERT INTO conversations (id, user_id, title, model, project_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
  ).run("conv-other", "user-b", "Alpha Rollout", "claude-sonnet-5.5", "proj-alpha", 300, 300);

  await repo.upsertRun("user-a", {
    id: "sub-alpha",
    conversationId: "conv-p1",
    parentRunId: "run-1",
    role: "Implementer",
    objective: "Handle 50% discount",
    status: "completed",
    updatedAt: 500,
  });
  await repo.upsertRun("user-a", {
    id: "sub-none",
    conversationId: "conv-none",
    parentRunId: "run-2",
    role: "Explorer",
    objective: "Handle 500 items",
    status: "running",
    updatedAt: 600,
  });
  await repo.upsertRun("user-b", {
    id: "sub-other",
    conversationId: "conv-other",
    parentRunId: "run-b",
    role: "Implementer",
    objective: "Other user task",
    status: "completed",
    updatedAt: 700,
  });

  const allA = await repo.listWorkspaceRuns("user-a");
  assert.deepEqual(
    allA.map((entry) => ({
      id: entry.run.id,
      projectId: entry.projectId,
      conversationTitle: entry.conversationTitle,
    })),
    [
      { id: "sub-none", projectId: null, conversationTitle: "Adhoc Investigation" },
      { id: "sub-alpha", projectId: "proj-alpha", conversationTitle: "Alpha Rollout" },
    ]
  );

  const projOnly = await repo.listWorkspaceRuns("user-a", { projectId: "proj-alpha" });
  assert.deepEqual(
    projOnly.map((e) => e.run.id),
    ["sub-alpha"]
  );

  const unassignedOnly = await repo.listWorkspaceRuns("user-a", { projectId: null });
  assert.deepEqual(
    unassignedOnly.map((e) => e.run.id),
    ["sub-none"]
  );

  // Wildcard literal % matches only "50%", not "500".
  const pctQuery = await repo.listWorkspaceRuns("user-a", { query: "50%" });
  assert.deepEqual(
    pctQuery.map((e) => e.run.id),
    ["sub-alpha"]
  );
});

test("schema upgrade adds conversations.project_id and subagent_runs.metadata_json cleanly", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "workspace-meta-upgrade-"));
  const filename = join(dir, "chat.sqlite");
  let db = openChatDatabase(filename);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  db.exec(
    "DROP INDEX IF EXISTS conversations_user_project_updated; ALTER TABLE conversations DROP COLUMN project_id; ALTER TABLE subagent_runs DROP COLUMN metadata_json"
  );
  db.close();

  db = openChatDatabase(filename);
  const convCols = (db.pragma("table_info(conversations)") as Array<{ name: string }>).map(
    (c) => c.name
  );
  const subCols = (db.pragma("table_info(subagent_runs)") as Array<{ name: string }>).map(
    (c) => c.name
  );
  assert.ok(convCols.includes("project_id"));
  assert.ok(subCols.includes("metadata_json"));
});

test("waiting_approval persists as a leased running row so heartbeats and recovery still own it", async (t) => {
  const db = openChatDatabase(":memory:");
  t.after(() => db.close());
  const repo = new SubagentRunRepository(db);
  parent(db, "conv-1");
  const now = 2_000_000;

  const stored = await repo.upsertRun("user-a", {
    id: "gated-child",
    conversationId: "conv-1",
    parentRunId: "run-1",
    role: "Deployer",
    status: "waiting_approval",
    startedAt: now,
    updatedAt: now,
    workerId: "worker-a",
    leaseExpiresAt: now + 30_000,
  });

  assert.equal(stored.status, "running");
  assert.equal(await repo.renewLeases("user-a", "run-1", "conv-1", "worker-a", now + 90_000), 1);
  assert.equal(await repo.reconcileStaleActiveRuns({ now: now + 60_000 }), 0);
  assert.equal(await repo.reconcileStaleActiveRuns({ now: now + 120_000 }), 1);
  assert.equal((await repo.getRun("user-a", "gated-child"))?.status, "aborted");
});
