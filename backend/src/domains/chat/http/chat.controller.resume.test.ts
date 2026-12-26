import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { Request, Response } from "express";

const dir = mkdtempSync(join(tmpdir(), "resume-route-"));
process.env["CHAT_DB_PATH"] = join(dir, "chat.sqlite");
process.env["CHAT_RUN_CHECKPOINT_DIR"] = join(dir, "runs");

const { handleBuildInterruptedRunResume, handleResumeChatStream } =
  await import("./chat.controller.js");
const { createChatStreamReplay } = await import("../application/chatStreamReplay.js");
const { writeBackgroundRunCheckpoint } = await import("../application/backgroundChatRunManager.js");
const { SubagentRunRepository } = await import("../repositories/subagentRunRepository.js");
const { getChatDatabase } = await import("../../../platform/database/chatDatabase.js");

test.after(() => rmSync(dir, { recursive: true, force: true }));

function response() {
  const result: { statusCode: number; body?: Record<string, unknown> } = { statusCode: 200 };
  const res = {
    status(code: number) {
      result.statusCode = code;
      return res;
    },
    json(body: Record<string, unknown>) {
      result.body = body;
      return res;
    },
  } as unknown as Response;
  return { res, result };
}

test("resume uses the interrupted run's own children and settles its stale ones", async () => {
  getChatDatabase()
    .prepare(
      "INSERT INTO conversations (id, user_id, title, model, created_at, updated_at) VALUES ('conv-resume', 'owner', 'T', 'm', 1, 1)"
    )
    .run();
  const repo = new SubagentRunRepository();
  const child = (id: string, parentRunId: string, status: "running" | "completed") =>
    repo.upsertRun("owner", {
      id,
      conversationId: "conv-resume",
      parentRunId,
      role: id,
      status,
      ...(status === "completed" ? { summary: `${id} findings` } : {}),
      ...(status === "running" ? { workerId: "worker", leaseExpiresAt: Date.now() + 60_000 } : {}),
    });
  await child("crashed-done", "run-crashed-0001", "completed");
  await child("crashed-stuck", "run-crashed-0001", "running");
  await child("healthy-live", "run-healthy-0001", "running");
  await child("healthy-done", "run-healthy-0001", "completed");

  const now = Date.now();
  writeBackgroundRunCheckpoint({
    runId: "run-crashed-0001",
    ownerId: "owner",
    conversationId: "conv-resume",
    model: "m",
    status: "interrupted",
    phase: "interrupted",
    lastEventSeq: 3,
    processPid: 999_999,
    startedAt: now - 1_000,
    updatedAt: now,
    finishedAt: now,
    recoverable: true,
  });

  const { res, result } = response();
  await handleBuildInterruptedRunResume(
    {
      params: { runId: "run-crashed-0001" },
      headers: {},
      principal: { uid: "owner" },
    } as unknown as Request,
    res
  );

  assert.equal(result.statusCode, 200);
  assert.equal(result.body?.["recoverable"], true);
  assert.equal(result.body?.["completedSubagents"], 1);
  const prompt = String(result.body?.["resumePrompt"]);
  assert.match(prompt, /crashed-done: crashed-done findings/);
  assert.match(prompt, /crashed-stuck \(aborted\)/);
  assert.doesNotMatch(prompt, /healthy-/);

  assert.equal((await repo.getRun("owner", "crashed-stuck"))?.status, "aborted");
  assert.equal((await repo.getRun("owner", "crashed-done"))?.status, "completed");
  assert.equal((await repo.getRun("owner", "healthy-live"))?.status, "running");
  assert.equal((await repo.getRun("owner", "healthy-done"))?.status, "completed");
});

test("a run cut off by a restart is reported gone instead of leaving the client on pings", async () => {
  const runId = "run-restarted-0001";
  createChatStreamReplay({ runId, ownerId: "owner", persistDir: join(dir, "replays") }).record(
    "token",
    { delta: "Half an ans" }
  );
  const now = Date.now();
  writeBackgroundRunCheckpoint({
    runId,
    ownerId: "owner",
    model: "m",
    status: "interrupted",
    phase: "interrupted",
    lastEventSeq: 1,
    processPid: 999_999,
    startedAt: now - 1_000,
    updatedAt: now,
    finishedAt: now,
    recoverable: true,
  });

  const { res, result } = response();
  await handleResumeChatStream(
    { params: { runId }, headers: {}, principal: { uid: "owner" } } as unknown as Request,
    res
  );
  assert.equal(result.statusCode, 404);
  assert.equal(result.body?.["status"], "interrupted");
});
