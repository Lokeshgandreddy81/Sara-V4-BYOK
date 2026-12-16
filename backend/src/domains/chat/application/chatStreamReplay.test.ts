import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  clearInMemoryReplaysForTest,
  createChatStreamReplay,
  pruneExpiredReplays,
  settleReplayDiskWritesForTest,
  subscribeChatStreamReplay,
  type BufferedSseEvent,
} from "./chatStreamReplay.js";

test("replays missed SSE events after Last-Event-ID and tails live events until finish", () => {
  const runId = `replay-live-${Date.now()}`;
  const handle = createChatStreamReplay({
    runId,
    ownerId: "user-1",
    steerToken: "secret-token-123",
  });

  const id1 = handle.record("step", { stepTitle: "Planning" });
  const id2 = handle.record("token", { delta: "Hello " });
  const id3 = handle.record("token", { delta: "world" });
  assert.deepEqual([id1, id2, id3], [1, 2, 3]);

  const liveReceived: Array<BufferedSseEvent | null> = [];
  let attached = false;
  handle.onSubscriberAttached(() => {
    attached = true;
  });

  const sub = subscribeChatStreamReplay({
    runId,
    ownerId: "user-1",
    steerToken: "secret-token-123",
    lastEventId: 1,
    onEvent: (event) => liveReceived.push(event),
  });

  assert.equal(sub.status, "ok");
  assert.equal(attached, true);
  assert.equal(sub.finished, false);
  assert.deepEqual(
    sub.replayed.map((e) => e.id),
    [2, 3]
  );

  handle.record("done", { content: "Hello world" });
  handle.finish();

  assert.equal(liveReceived.length, 2);
  assert.equal(liveReceived[0]?.event, "done");
  assert.equal(liveReceived[1], null);
  sub.unsubscribe();
});

test("enforces ownerId and steerToken isolation on replay subscriptions", () => {
  const runId = `replay-auth-${Date.now()}`;
  const handle = createChatStreamReplay({
    runId,
    ownerId: "user-owner",
    steerToken: "tok-abc",
  });
  handle.record("token", { delta: "private" });

  const wrongOwner = subscribeChatStreamReplay({
    runId,
    ownerId: "user-other",
    steerToken: "tok-abc",
    lastEventId: 0,
    onEvent: () => undefined,
  });
  assert.equal(wrongOwner.status, "unauthorized");

  const wrongToken = subscribeChatStreamReplay({
    runId,
    ownerId: "user-owner",
    steerToken: "tok-wrong",
    lastEventId: 0,
    onEvent: () => undefined,
  });
  assert.equal(wrongToken.status, "unauthorized");

  const missingRun = subscribeChatStreamReplay({
    runId: "non-existent-run",
    ownerId: "user-owner",
    steerToken: "tok-abc",
    lastEventId: 0,
    onEvent: () => undefined,
  });
  assert.equal(missingRun.status, "not_found");

  handle.finish();
});

test("replays completed runs cleanly and signals finished=true", () => {
  const runId = `replay-done-${Date.now()}`;
  const handle = createChatStreamReplay({
    runId,
    ownerId: "user-2",
    steerToken: "tok-done",
  });
  handle.record("progress", { type: "swarm_phase", phase: "spawning" });
  handle.record("done", { content: "Final synthesis" });
  handle.finish();

  const sub = subscribeChatStreamReplay({
    runId,
    ownerId: "user-2",
    steerToken: "tok-done",
    lastEventId: 1,
    onEvent: () => undefined,
  });

  assert.equal(sub.status, "ok");
  assert.equal(sub.finished, true);
  assert.equal(sub.replayed.length, 1);
  assert.equal(sub.replayed[0]?.event, "done");
});

test("enforces 0700/0600 permissions, prunes expired jsonl files, and shares runId validation", () => {
  const persistDir = fs.mkdtempSync(path.join(os.tmpdir(), "replay-perms-test-"));
  const subDir = path.join(persistDir, "nested");
  try {
    clearInMemoryReplaysForTest();
    const runId = "replay-perms-123456";
    const handle = createChatStreamReplay({
      runId,
      ownerId: "user-sec",
      persistDir: subDir,
    });
    handle.record("token", { delta: "secret" });
    handle.finish();

    const filePath = path.join(subDir, `${runId}.jsonl`);
    assert.equal(fs.existsSync(filePath), true);
    if (process.platform !== "win32") {
      assert.equal(fs.statSync(subDir).mode & 0o777, 0o700);
      assert.equal(fs.statSync(filePath).mode & 0o777, 0o600);
    }

    // Unsafe or mismatched run IDs must never write files to disk.
    for (const invalidId of ["short", "..", "run-1234.with-dot", "../escape-run"]) {
      const bad = createChatStreamReplay({
        runId: invalidId,
        ownerId: "user-sec",
        persistDir: subDir,
      });
      bad.record("token", { delta: "x" });
      bad.finish();
    }
    assert.deepEqual(fs.readdirSync(subDir), [`${runId}.jsonl`]);

    // Write an orphaned expired jsonl file whose mtime is beyond TTL.
    const orphanPath = path.join(subDir, "orphan-expired-9999.jsonl");
    fs.writeFileSync(orphanPath, '{"kind":"meta"}\n', { encoding: "utf8", mode: 0o600 });
    const oldSec = (Date.now() - 200_000) / 1000;
    fs.utimesSync(orphanPath, oldSec, oldSec);

    pruneExpiredReplays(Date.now() + 200_000, subDir);
    assert.equal(fs.existsSync(filePath), false);
    assert.equal(fs.existsSync(orphanPath), false);
  } finally {
    clearInMemoryReplaysForTest();
    fs.rmSync(persistDir, { recursive: true, force: true });
  }
});

test("progress rehydration resends retained progress before the cursor but never earlier tokens", () => {
  const runId = `replay-rehydrate-${Date.now()}`;
  const handle = createChatStreamReplay({ runId, ownerId: "user-1" });
  handle.record("progress", { type: "swarm_started", swarmId: "s" });
  handle.record("token", { delta: "Hello " });
  handle.record("progress", { type: "swarm_agent_update", swarmId: "s" });
  handle.record("token", { delta: "world" });
  handle.record("progress", { type: "swarm_tool_update", swarmId: "s" });

  const ids = (rehydrateProgress: boolean) => {
    const sub = subscribeChatStreamReplay({
      runId,
      ownerId: "user-1",
      lastEventId: 3,
      rehydrateProgress,
      onEvent: () => undefined,
    });
    assert.equal(sub.status, "ok");
    if (sub.status !== "ok") return [];
    sub.unsubscribe();
    return sub.replayed.map((event) => `${event.id}:${event.event}`);
  };

  assert.deepEqual(ids(false), ["4:token", "5:progress"]);
  assert.deepEqual(ids(true), ["1:progress", "3:progress", "4:token", "5:progress"]);
  handle.finish();
  clearInMemoryReplaysForTest();
});

test("coalesces adjacent token events beyond 1500 events without dropping middle text", () => {
  const runId = `replay-coalesce-${Date.now()}`;
  const handle = createChatStreamReplay({ runId, ownerId: "user-1" });
  const expectedChunks: string[] = [];
  for (let i = 0; i < 2_000; i += 1) {
    if (i % 500 === 0) {
      handle.record("progress", { type: "swarm_phase", phase: `p-${i}` });
    }
    const chunk = `[${i}]`;
    expectedChunks.push(chunk);
    handle.record("token", { delta: chunk });
  }
  handle.finish();

  const sub = subscribeChatStreamReplay({
    runId,
    ownerId: "user-1",
    lastEventId: 0,
    onEvent: () => undefined,
  });
  assert.equal(sub.status, "ok");
  if (sub.status === "ok") {
    assert.ok(sub.replayed.length <= 1_500);
    const reconstructed = sub.replayed
      .filter((item) => item.event === "token")
      .map((item) => (item.data as { delta: string }).delta)
      .join("");
    assert.equal(reconstructed, expectedChunks.join(""));
  }
  clearInMemoryReplaysForTest();
});

test("terminal done and finish lines never land on disk before earlier queued events", async () => {
  const persistDir = fs.mkdtempSync(path.join(os.tmpdir(), "replay-order-test-"));
  try {
    clearInMemoryReplaysForTest();
    const runId = "replay-order-123456";
    const handle = createChatStreamReplay({ runId, ownerId: "user-1", persistDir });
    // A full batch starts an async append; the terminal lines arrive while it is in flight.
    for (let i = 0; i < 64; i += 1) handle.record("progress", { type: "status", summary: `s${i}` });
    handle.record("done", { ok: true });
    handle.finish();

    await settleReplayDiskWritesForTest();
    const lines = fs
      .readFileSync(path.join(persistDir, `${runId}.jsonl`), "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { kind: string; id?: number; event?: string });

    const events = lines.filter((line) => line.kind === "event");
    assert.equal(events.length, 65);
    assert.deepEqual(
      events.map((line) => line.id),
      [...events.map((line) => line.id!)].sort((a, b) => a - b)
    );
    assert.equal(events.at(-1)?.event, "done");
    assert.equal(lines.at(-1)?.kind, "finish");
  } finally {
    clearInMemoryReplaysForTest();
    fs.rmSync(persistDir, { recursive: true, force: true });
  }
});
