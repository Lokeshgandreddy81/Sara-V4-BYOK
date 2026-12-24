import test from "node:test";
import assert from "node:assert/strict";
import {
  DurableStepRunner,
  InMemoryCheckpointStore,
  buildTracePropagationHeaders,
  createTraceparent,
  deriveChildTraceparent,
  parseTraceparent,
  verifyCronDispatchEnvelope,
} from "./durableStepRunner.js";

test("W3C traceparent parsing, generation, and child span derivation preserve traceId", () => {
  const root = createTraceparent(true);
  const parsedRoot = parseTraceparent(root);
  assert.ok(parsedRoot);
  assert.equal(parsedRoot.version, "00");
  assert.equal(parsedRoot.sampled, true);

  const child = deriveChildTraceparent(root);
  const parsedChild = parseTraceparent(child);
  assert.ok(parsedChild);
  assert.equal(parsedChild.traceId, parsedRoot.traceId);
  assert.notEqual(parsedChild.spanId, parsedRoot.spanId);

  assert.equal(parseTraceparent("00-00000000000000000000000000000000-1111111111111111-01"), null);
  assert.equal(parseTraceparent("invalid"), null);

  const headers = buildTracePropagationHeaders({
    parentTraceparent: root,
    runId: "run_42",
    stepId: "node_research",
    tracestate: "sara=v4",
  });
  assert.equal(parseTraceparent(headers["traceparent"])?.traceId, parsedRoot.traceId);
  assert.equal(headers["X-Sara-Run-Id"], "run_42");
  assert.equal(headers["X-Sara-Step-Id"], "node_research");
  assert.equal(headers["tracestate"], "sara=v4");
});

test("DurableStepRunner retries transient failures and memoizes completed steps across replays", async () => {
  const checkpoints = new InMemoryCheckpointStore();
  const rootTrace = createTraceparent(true);
  const delays: number[] = [];

  const runner1 = new DurableStepRunner({
    runId: "swarm_run_1",
    parentTraceparent: rootTrace,
    checkpoints,
    sleepImpl: async (ms) => {
      delays.push(ms);
    },
  });

  let callCount = 0;
  let capturedTraceId = "";
  const firstResult = await runner1.run(
    "fetch_docs",
    async (ctx) => {
      callCount += 1;
      capturedTraceId = parseTraceparent(ctx.traceparent)?.traceId ?? "";
      if (callCount < 3) {
        throw new Error(`transient_error_${callCount}`);
      }
      return { chunks: 12 };
    },
    { maxAttempts: 3, baseDelayMs: 50 }
  );

  assert.deepEqual(firstResult, { chunks: 12 });
  assert.equal(callCount, 3);
  assert.deepEqual(delays, [50, 100]);
  assert.equal(capturedTraceId, parseTraceparent(rootTrace)?.traceId);

  // Replay with a new runner sharing the checkpoint store: must not re-execute fn
  const runner2 = new DurableStepRunner({
    runId: "swarm_run_1",
    parentTraceparent: rootTrace,
    checkpoints,
  });

  const replayedResult = await runner2.run("fetch_docs", async () => {
    callCount += 1;
    return { chunks: 999 };
  });

  assert.deepEqual(replayedResult, { chunks: 12 });
  assert.equal(callCount, 3);
  assert.equal(runner2.getTelemetry()[0]?.cached, true);
});

test("verifyCronDispatchEnvelope enforces anti-replay timestamp skew bounds", () => {
  const nowMs = 1_760_000_000_000;
  const nowSec = Math.floor(nowMs / 1_000);

  const ok = verifyCronDispatchEnvelope({
    dispatchedAtUnixSec: nowSec - 45,
    nowMs,
    maxSkewSeconds: 300,
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.skewSeconds, 45);

  const stale = verifyCronDispatchEnvelope({
    dispatchedAtUnixSec: nowSec - 900,
    nowMs,
    maxSkewSeconds: 300,
  });
  assert.equal(stale.valid, false);
  assert.equal(stale.reason, "TIMESTAMP_SKEW_EXCEEDED");
});
