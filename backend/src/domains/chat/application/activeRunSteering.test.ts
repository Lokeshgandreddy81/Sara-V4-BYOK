import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import {
  SAFE_RUN_ID_RE,
  cancelActiveChatRun,
  injectActiveRunSteering,
  normalizeActiveRunId,
  registerActiveChatRun,
  safeSecretEquals,
} from "./activeRunSteering.js";

/** Registers a run and sends it messages, by default as its owner. */
function startRun(context: TestContext, runId: string) {
  const owner = { ownerId: "user-1", steerToken: "secret-abc" };
  const { steering, unregister } = registerActiveChatRun({ runId, ...owner });
  context.after(unregister);
  return {
    steering,
    unregister,
    send: (note: string, sender: { ownerId?: string; steerToken?: string } = {}) =>
      injectActiveRunSteering({ runId, ...owner, ...sender, note }),
  };
}

test("only the owner of a run can send it messages", (context) => {
  const { steering, send, unregister } = startRun(context, "run-12345678");
  assert.equal(send("wrong user", { ownerId: "user-2" }), "unauthorized");
  assert.equal(send("wrong token", { steerToken: "wrong-token" }), "unauthorized");
  assert.deepEqual(steering.consumeSteeringNotes(), []);

  assert.equal(send("Focus on latency"), "injected");
  assert.deepEqual(steering.consumeSteeringNotes(), ["Focus on latency"]);
  assert.deepEqual(steering.consumeSteeringNotes(), []);

  unregister();
  assert.equal(send("Gone"), "not_found");
});

test("a run can tell that a message is waiting until it reads it", (context) => {
  const { steering, send } = startRun(context, "run-signal-1");
  const waiting = steering.steeringArrived();
  assert.equal(waiting.aborted, false);
  send("First");
  send("Second");
  assert.equal(waiting.aborted, true);
  assert.equal(steering.steeringArrived().aborted, true);
  assert.deepEqual(steering.consumeSteeringNotes(), ["First", "Second"]);
  assert.equal(steering.steeringArrived().aborted, false);
});

test("a message is never cut short, nor dropped for a newer one", (context) => {
  const { steering, send } = startRun(context, "run-limits-1");
  const long = "word ".repeat(4_000).trim();
  assert.equal(send(long), "injected");
  let outcome = send("another");
  while (outcome === "injected") outcome = send("another");
  assert.equal(outcome, "too_many_waiting");
  assert.equal(steering.consumeSteeringNotes()[0], long);
  assert.equal(send("room again"), "injected");
});

test("run IDs and secrets are compared strictly", () => {
  assert.equal(normalizeActiveRunId("run-12345678"), "run-12345678");
  assert.equal(normalizeActiveRunId("../bad"), null);
  assert.equal(SAFE_RUN_ID_RE.test(".."), false);
  assert.equal(SAFE_RUN_ID_RE.test("run.123456"), false);
  assert.equal(normalizeActiveRunId("run_12345678-AZ"), "run_12345678-AZ");
  assert.equal(safeSecretEquals("tok-secret-123", "tok-secret-123"), true);
  assert.equal(safeSecretEquals("tok-secret-123", "tok-secret-124"), false);
  assert.equal(safeSecretEquals("tok-secret-123", "short"), false);
  assert.equal(safeSecretEquals("tok-secret-123", undefined), false);
});

test("only the owner of a run can cancel it", () => {
  let cancelledFlag = false;
  const cancelHandle = registerActiveChatRun({
    runId: "cancel-token-1234",
    ownerId: "user-1",
    steerToken: "secret-cancel",
    onCancel: () => {
      cancelledFlag = true;
    },
  });
  try {
    assert.equal(
      cancelActiveChatRun({
        runId: "cancel-token-1234",
        ownerId: "user-1",
        steerToken: "wrong",
      }),
      "unauthorized"
    );
    assert.equal(cancelledFlag, false);
    assert.equal(
      cancelActiveChatRun({
        runId: "cancel-token-1234",
        ownerId: "user-1",
        steerToken: "secret-cancel",
      }),
      "cancelled"
    );
    assert.equal(cancelledFlag, true);
  } finally {
    cancelHandle.unregister();
  }
});

test("cancelActiveChatRun tombstone aborts a run that registers immediately afterward", () => {
  assert.equal(
    cancelActiveChatRun({
      runId: "pre-cancel-run-1234",
      ownerId: "user-1",
      steerToken: "tok-pre-1234",
    }),
    "cancelled"
  );

  let aborted = false;
  const handle = registerActiveChatRun({
    runId: "pre-cancel-run-1234",
    ownerId: "user-1",
    steerToken: "tok-pre-1234",
    onCancel: () => {
      aborted = true;
    },
  });
  try {
    assert.equal(aborted, true);
  } finally {
    handle.unregister();
  }
});
