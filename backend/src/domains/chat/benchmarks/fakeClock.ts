/**
 * Deterministic fake clock and seeded PRNG for offline multi-agent benchmarks.
 * Never reads wall-clock time (`Date.now` / `performance.now`) so repeated runs
 * with the same seed produce bit-for-bit identical timings.
 */

export const DEFAULT_BENCHMARK_EPOCH_MS = 1_765_000_000_000;
export const DEFAULT_BENCHMARK_SEED = 20_261_214;

export interface SeededPrng {
  /** Returns a deterministic float in [0, 1). */
  next(): number;
  /** Returns a deterministic integer in [min, max] inclusive. */
  nextInt(min: number, max: number): number;
}

/**
 * Mulberry32 deterministic 32-bit PRNG.
 */
export function createSeededPrng(seed: number): SeededPrng {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  return {
    next,
    nextInt(min: number, max: number): number {
      const lo = Math.ceil(Math.min(min, max));
      const hi = Math.floor(Math.max(min, max));
      if (hi <= lo) return lo;
      return lo + Math.floor(next() * (hi - lo + 1));
    },
  };
}

export class FakeBenchmarkClock {
  private readonly epochMs: number;
  private currentMs: number;
  private readonly prng: SeededPrng;

  constructor(options?: { epochMs?: number; seed?: number }) {
    this.epochMs = options?.epochMs ?? DEFAULT_BENCHMARK_EPOCH_MS;
    this.currentMs = this.epochMs;
    this.prng = createSeededPrng(options?.seed ?? DEFAULT_BENCHMARK_SEED);
  }

  now(): number {
    return this.currentMs;
  }

  advance(deltaMs: number): number {
    if (!Number.isFinite(deltaMs) || deltaMs < 0) {
      throw new RangeError(
        `FakeBenchmarkClock.advance requires a non-negative finite ms value, got ${deltaMs}`
      );
    }
    this.currentMs += Math.round(deltaMs);
    return this.currentMs;
  }

  /**
   * Advances the clock by `baseMs` plus deterministic seeded jitter in `[0, maxJitterMs]`.
   */
  advanceWithJitter(baseMs: number, maxJitterMs = 0): number {
    const jitter = maxJitterMs > 0 ? this.prng.nextInt(0, maxJitterMs) : 0;
    return this.advance(baseMs + jitter);
  }

  elapsedSince(startMs: number): number {
    return Math.max(0, this.currentMs - startMs);
  }

  randomInt(min: number, max: number): number {
    return this.prng.nextInt(min, max);
  }

  reset(): void {
    this.currentMs = this.epochMs;
  }
}
