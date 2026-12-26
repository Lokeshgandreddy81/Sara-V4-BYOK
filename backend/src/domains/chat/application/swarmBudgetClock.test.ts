import assert from "node:assert/strict";
import test from "node:test";
import { SwarmBudgetClock, answerReserveMs, runWithPhaseLease } from "./swarmBudgetClock.js";

test("the time kept for the answer grows with the run, in whole milliseconds", () => {
  assert.equal(answerReserveMs(600_000), 90_000);
  assert.equal(answerReserveMs(600_000, "Max"), 180_000);
  assert.equal(answerReserveMs(60_000), 20_000);
  assert.equal(answerReserveMs(30_000), 15_000);
  // Timers refuse fractions, and a specialist's limit is what its lead has left.
  assert.ok([152_937, 30_001].every((budgetMs) => Number.isInteger(answerReserveMs(budgetMs))));
});

test("budget clock reserves synthesis time and derives remaining windows from the deadline", () => {
  let now = 1_000;
  const clock = new SwarmBudgetClock(() => now, 90_000, 25_000, now);

  assert.equal(clock.remainingPreSynthesisMs(), 65_000);
  assert.equal(clock.remainingTotalMs(), 90_000);
  now += 18_000;
  assert.equal(clock.remainingPreSynthesisMs(), 47_000);
  assert.equal(clock.remainingTotalMs(), 72_000);
  now = 100_000;
  assert.equal(clock.remainingPreSynthesisMs(), 0);
  assert.equal(clock.remainingTotalMs(), 0);
});

test("phase lease exposes its remaining phase window from the injected clock", () => {
  let now = 500;
  const lease = new SwarmBudgetClock(() => now, 90_000, 25_000, now).leasePhase(
    undefined,
    42_000,
    "specialists"
  );
  assert.equal(lease.remainingMs(), 42_000);
  now += 32_000;
  assert.equal(lease.remainingMs(), 10_000);
  now += 12_000;
  assert.equal(lease.remainingMs(), 0);
  lease.dispose();
});

test("phase lease links parent abort and clears its timer on disposal", (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  let now = 0;
  const clock = new SwarmBudgetClock(() => now, 100, 25, now);
  const parent = new AbortController();
  const lease = clock.leasePhase(parent.signal, 50, "planning");

  parent.abort("client_disconnected");
  assert.equal(lease.signal.aborted, true);
  assert.equal(lease.signal.reason, "client_disconnected");
  assert.equal(lease.didPhaseTimeout(), false);
  lease.dispose();

  const second = clock.leasePhase(undefined, 50, "specialists");
  second.dispose();
  context.mock.timers.tick(60);
  now = 60;
  assert.equal(second.didPhaseTimeout(), false);
});

test("phase deadline aborts pending provider work and reports timeout state", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  let now = 0;
  const clock = new SwarmBudgetClock(() => now, 100, 25, now);
  const lease = clock.leasePhase(undefined, 10, "planning");
  const pending = runWithPhaseLease(new Promise<string>(() => undefined), lease);
  const rejection = assert.rejects(pending, (error: Error) => error.name === "AbortError");

  context.mock.timers.tick(10);
  now = 10;
  await rejection;
  assert.equal(lease.didPhaseTimeout(), true);
  lease.dispose();
});
