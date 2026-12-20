import test from "node:test";
import assert from "node:assert/strict";
import { flushPendingTelemetry, trackPendingTelemetry } from "./serverlessFlush.js";

test("flushPendingTelemetry awaits fast telemetry promises and bounds slow ones", async () => {
  let finished = false;
  trackPendingTelemetry(
    new Promise<void>((resolve) => {
      setTimeout(() => {
        finished = true;
        resolve();
      }, 15);
    })
  );
  await flushPendingTelemetry(200);
  assert.equal(finished, true);

  const start = Date.now();
  trackPendingTelemetry(new Promise<void>(() => {})); // never resolves
  await flushPendingTelemetry(40);
  const elapsed = Date.now() - start;
  assert.ok(elapsed < 180, `Expected bounded flush under 180ms, got ${elapsed}ms`);
});
