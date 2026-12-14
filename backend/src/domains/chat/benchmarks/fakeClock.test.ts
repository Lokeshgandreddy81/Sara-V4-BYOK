import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_BENCHMARK_EPOCH_MS,
  DEFAULT_BENCHMARK_SEED,
  FakeBenchmarkClock,
  createSeededPrng,
} from "./fakeClock.js";

test("createSeededPrng produces identical sequences for the same seed and diverges for different seeds", () => {
  const a = createSeededPrng(DEFAULT_BENCHMARK_SEED);
  const b = createSeededPrng(DEFAULT_BENCHMARK_SEED);
  const c = createSeededPrng(DEFAULT_BENCHMARK_SEED + 1);

  const seqA = Array.from({ length: 12 }, () => a.nextInt(0, 1000));
  const seqB = Array.from({ length: 12 }, () => b.nextInt(0, 1000));
  const seqC = Array.from({ length: 12 }, () => c.nextInt(0, 1000));

  assert.deepEqual(seqA, seqB);
  assert.notDeepEqual(seqA, seqC);
});

test("FakeBenchmarkClock advances deterministically without wall-clock dependence", () => {
  const clock1 = new FakeBenchmarkClock({ epochMs: DEFAULT_BENCHMARK_EPOCH_MS, seed: 42 });
  const clock2 = new FakeBenchmarkClock({ epochMs: DEFAULT_BENCHMARK_EPOCH_MS, seed: 42 });

  const start = clock1.now();
  assert.equal(start, DEFAULT_BENCHMARK_EPOCH_MS);

  const t1a = clock1.advanceWithJitter(120, 25);
  const t2a = clock1.advance(80);
  const t1b = clock2.advanceWithJitter(120, 25);
  const t2b = clock2.advance(80);

  assert.equal(t1a, t1b);
  assert.equal(t2a, t2b);
  assert.equal(clock1.elapsedSince(start), t2a - start);

  assert.throws(() => clock1.advance(-1), RangeError);
  assert.throws(() => clock1.advance(Number.NaN), RangeError);
});
