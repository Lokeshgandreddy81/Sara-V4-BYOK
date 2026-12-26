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

test("a finished run always replays its ending, even to a client that already has it", () => {
  for (const ending of ["done", "error"]) {
    const runId = `replay-ending-${ending}-${Date.now()}`;
    const handle = createChatStreamReplay({ runId, ownerId: "user-2" });
    handle.record("progress", { type: "status", summary: "Thinking" });
    handle.record("token", { delta: "Answer" });
    const endingId = handle.record(ending, { content: "Answer" });
    handle.finish();

    for (const lastEventId of [endingId - 1, endingId]) {
      const sub = subscribeChatStreamReplay({
        runId,
        ownerId: "user-2",
        lastEventId,
        rehydrateProgress: true,
        onEvent: () => undefined,
      });
      assert.equal(sub.status, "ok");
      if (sub.status !== "ok") return;
      assert.deepEqual(
        sub.replayed.map((event) => event.event),
        ["progress", ending]
      );
    }
  }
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

test("heartbeats reach resume streams of a live run without being recorded or moving the cursor", () => {
  const runId = `replay-heartbeat-${Date.now()}`;
  const handle = createChatStreamReplay({ runId, ownerId: "user-1" });
  handle.record("step", { stepTitle: "Thinking" });

  let heartbeats = 0;
  const live: Array<BufferedSseEvent | null> = [];
  const sub = subscribeChatStreamReplay({
    runId,
    ownerId: "user-1",
    lastEventId: 1,
    onEvent: (event) => live.push(event),
    onHeartbeat: () => {
      heartbeats += 1;
    },
  });
  assert.equal(sub.status, "ok");

  handle.heartbeat();
  handle.heartbeat();
  assert.equal(heartbeats, 2);
  assert.deepEqual(live, [], "heartbeats are not replayable events");
  assert.equal(handle.record("token", { delta: "Hi" }), 2, "heartbeats never consume an event id");

  if (sub.status === "ok") sub.unsubscribe();
  handle.heartbeat();
  assert.equal(heartbeats, 2, "an unsubscribed stream stops receiving heartbeats");
  handle.finish();
});

test("a run rebuilt from disk has no producer, so its resume stream never heartbeats", () => {
  const persistDir = fs.mkdtempSync(path.join(os.tmpdir(), "replay-heartbeat-zombie-"));
  const runId = `replay-zombie-${Date.now()}`;
  try {
    const handle = createChatStreamReplay({ runId, ownerId: "user-1", persistDir });
    handle.record("progress", { type: "status", summary: "Thinking" });
    // Simulate a restart: the producer is gone and the run is rebuilt from its log.
    clearInMemoryReplaysForTest();

    let heartbeats = 0;
    const sub = subscribeChatStreamReplay({
      runId,
      ownerId: "user-1",
      lastEventId: 0,
      persistDir,
      onEvent: () => undefined,
      onHeartbeat: () => {
        heartbeats += 1;
      },
    });
    assert.equal(sub.status, "ok");
    if (sub.status === "ok") assert.equal(sub.finished, false);
    // The stale handle no longer owns the rebuilt entry.
    handle.heartbeat();
    assert.equal(heartbeats, 0);
    if (sub.status === "ok") sub.unsubscribe();
  } finally {
    clearInMemoryReplaysForTest();
    fs.rmSync(persistDir, { recursive: true, force: true });
  }
});

test("resuming inside coalesced token events replays exactly the unseen text, never a repeat", () => {
  const runId = `replay-coalesce-${Date.now()}`;
  const handle = createChatStreamReplay({ runId, ownerId: "user-1" });
  const deltas: string[] = [];
  handle.record("step", { stepTitle: "Answering" });
  // Well past the buffer cap, so the oldest tokens are coalesced several times over.
  for (let i = 0; i < 1_800; i += 1) {
    const delta = `<${i}>`;
    deltas.push(delta);
    handle.record("token", { delta });
  }
  // Token i has event id i + 2 (the step is id 1).
  const textAfter = (cursor: number) => deltas.slice(Math.max(0, cursor - 1)).join("");

  for (const cursor of [0, 1, 2, 3, 50, 64, 65, 66, 129, 300, 1_000, 1_700, 1_801]) {
    const sub = subscribeChatStreamReplay({
      runId,
      ownerId: "user-1",
      lastEventId: cursor,
      onEvent: () => undefined,
    });
    assert.equal(sub.status, "ok");
    if (sub.status !== "ok") continue;
    const replayedText = sub.replayed
      .filter((event) => event.event === "token")
      .map((event) => (event.data as { delta: string }).delta)
      .join("");
    assert.equal(replayedText, textAfter(cursor), `cursor ${cursor}`);
    sub.unsubscribe();
  }
  handle.finish();
});

test("a long thought is kept whole, apart from the answer and from other thoughts", () => {
  const runId = `replay-thought-${Date.now()}`;
  const handle = createChatStreamReplay({ runId, ownerId: "user-1" });
  const thought = (id: string, delta: string) => ({
    type: "activity",
    kind: "thought",
    id,
    status: "active",
    summary: "Thinking",
    delta,
  });
  const words = Array.from({ length: 900 }, (_, i) => `w${i} `);
  for (const word of words) handle.record("progress", thought("one", word));
  handle.record("token", { delta: "Let me look." });
  for (const word of words) handle.record("progress", thought("two", word));

  const replay = (lastEventId: number, rehydrateProgress: boolean) => {
    const sub = subscribeChatStreamReplay({
      runId,
      ownerId: "user-1",
      lastEventId,
      rehydrateProgress,
      onEvent: () => undefined,
    });
    assert.equal(sub.status, "ok");
    if (sub.status !== "ok") return () => "";
    sub.unsubscribe();
    return (id?: string) =>
      sub.replayed
        .map((event) => event.data as { id?: string; delta: string })
        .filter((data) => data.id === id)
        .map((data) => data.delta)
        .join("");
  };
  // Word i of the first thought has event id i + 1; the cursor falls inside a coalesced event.
  assert.equal(replay(30, false)("one"), words.slice(30).join(""));
  const rebuilt = replay(30, true);
  assert.equal(rebuilt("one"), words.join(""));
  assert.equal(rebuilt(), "Let me look.");
  assert.equal(rebuilt("two"), words.join(""));
  handle.finish();
});

test("a long run rebuilt from disk after a restart still replays its whole answer", async () => {
  const persistDir = fs.mkdtempSync(path.join(os.tmpdir(), "replay-long-hydrate-"));
  const runId = `replay-long-hydrate-${Date.now()}`;
  try {
    const handle = createChatStreamReplay({ runId, ownerId: "user-1", persistDir });
    const deltas: string[] = [];
    for (let i = 0; i < 1_800; i += 1) {
      deltas.push(`<${i}>`);
      handle.record("token", { delta: `<${i}>` });
    }
    handle.finish();
    await settleReplayDiskWritesForTest();
    clearInMemoryReplaysForTest();

    const sub = subscribeChatStreamReplay({
      runId,
      ownerId: "user-1",
      lastEventId: 0,
      persistDir,
      onEvent: () => undefined,
    });
    assert.equal(sub.status, "ok");
    if (sub.status !== "ok") return;
    const replayedText = sub.replayed
      .map((event) => (event.data as { delta: string }).delta)
      .join("");
    assert.equal(replayedText, deltas.join(""));
  } finally {
    clearInMemoryReplaysForTest();
    fs.rmSync(persistDir, { recursive: true, force: true });
  }
});
