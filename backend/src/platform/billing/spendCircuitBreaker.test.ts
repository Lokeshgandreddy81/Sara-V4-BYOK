import test from "node:test";
import assert from "node:assert/strict";
import {
  SpendCircuitBreaker,
  estimateStepCostPaise,
  getIstWindowKeys,
  isBetaSwarmEnabled,
} from "./spendCircuitBreaker.js";

test("isBetaSwarmEnabled defaults to true and honors BETA_SWARM_ENABLED=false kill-switch", () => {
  const prev = process.env["BETA_SWARM_ENABLED"];
  delete process.env["BETA_SWARM_ENABLED"];
  try {
    assert.equal(isBetaSwarmEnabled(), true);
    assert.equal(isBetaSwarmEnabled(false), false);
    assert.equal(isBetaSwarmEnabled(true), true);
    process.env["BETA_SWARM_ENABLED"] = "false";
    assert.equal(isBetaSwarmEnabled(), false);
    process.env["BETA_SWARM_ENABLED"] = "true";
    assert.equal(isBetaSwarmEnabled(), true);
  } finally {
    if (prev === undefined) delete process.env["BETA_SWARM_ENABLED"];
    else process.env["BETA_SWARM_ENABLED"] = prev;
  }
});

test("estimateStepCostPaise rounds up to integer paise cleanly", () => {
  // 100k input @ $3/M = $0.30; 10k output @ $15/M = $0.15 => $0.45 * 85 INR = ₹38.25 = 3825 paise
  const paise = estimateStepCostPaise({
    inputTokens: 100_000,
    outputTokens: 10_000,
    inputUsdPerMillion: 3,
    outputUsdPerMillion: 15,
    usdToInrRate: 85,
  });
  assert.equal(paise, 3825);
});

test("SpendCircuitBreaker enforces per-run, daily, and monthly ceilings and rolls over IST days", () => {
  const breaker = new SpendCircuitBreaker();
  breaker.updateUserLimits("user-1", {
    perRunCapPaise: 500,
    dailyCapPaise: 800,
    monthlyCapPaise: 1200,
  });

  const day1 = Date.UTC(2026, 11, 20, 6, 0, 0); // 11:30 IST Dec 20
  const day2 = Date.UTC(2026, 11, 21, 6, 0, 0); // 11:30 IST Dec 21

  const r1 = breaker.checkAndReserve({ userId: "user-1", estimatedPaise: 400, nowMs: day1 });
  assert.equal(r1.allowed, true);
  assert.equal(r1.remainingDailyPaise, 400);

  // Exceeds per-run cap (400 + 200 > 500)
  const r2 = breaker.checkAndReserve({
    userId: "user-1",
    estimatedPaise: 200,
    runSpentPaise: 400,
    nowMs: day1,
  });
  assert.equal(r2.allowed, false);
  assert.equal(r2.reason, "PER_RUN_CAP_EXCEEDED");

  // New run on same day: 400 + 400 = 800 (hits daily cap)
  const r3 = breaker.checkAndReserve({ userId: "user-1", estimatedPaise: 400, nowMs: day1 });
  assert.equal(r3.allowed, true);
  assert.equal(r3.remainingDailyPaise, 0);

  // Next step on day 1 exceeds daily cap
  const r4 = breaker.checkAndReserve({ userId: "user-1", estimatedPaise: 10, nowMs: day1 });
  assert.equal(r4.allowed, false);
  assert.equal(r4.reason, "DAILY_CAP_EXCEEDED");

  // Next IST day resets daily spend but preserves monthly spend (800 used of 1200)
  const r5 = breaker.checkAndReserve({ userId: "user-1", estimatedPaise: 450, nowMs: day2 });
  assert.equal(r5.allowed, false);
  assert.equal(r5.reason, "MONTHLY_CAP_EXCEEDED");

  const r6 = breaker.checkAndReserve({ userId: "user-1", estimatedPaise: 400, nowMs: day2 });
  assert.equal(r6.allowed, true);
  assert.equal(r6.remainingMonthlyPaise, 0);

  assert.notEqual(getIstWindowKeys(day1).dayKey, getIstWindowKeys(day2).dayKey);
});

test("SpendCircuitBreaker.checkAndReservePersistent calls atomic Postgres RPC when driver is postgres", async () => {
  const breaker = new SpendCircuitBreaker();
  const calls: Array<{ sql: string; params: readonly unknown[] | undefined }> = [];
  const mockDb = {
    get: async <Row extends object>(sql: string, params?: readonly unknown[]) => {
      calls.push({ sql, params });
      return {
        allowed: true,
        reason: "OK",
        remaining_daily_paise: "14500",
        remaining_monthly_paise: "49500",
        remaining_run_paise: "4500",
      } as unknown as Row;
    },
    run: async () => ({ changes: 0 }),
    all: async () => [],
    prepare: () => {
      throw new Error("not used");
    },
    exec: async () => undefined,
    transaction: async <T>(fn: () => Promise<T>) => fn(),
  };

  const day1 = Date.UTC(2026, 11, 20, 6, 0, 0);
  const res = await breaker.checkAndReservePersistent(
    { userId: "pg-user-1", estimatedPaise: 500, runSpentPaise: 0, nowMs: day1 },
    mockDb as unknown as import("../database/databaseClient.js").DatabaseClient,
    "postgres"
  );

  assert.equal(res.allowed, true);
  assert.equal(res.reason, "OK");
  assert.equal(res.reservedPaise, 500);
  assert.equal(res.remainingDailyPaise, 14500);
  assert.equal(res.remainingMonthlyPaise, 49500);
  assert.equal(res.remainingRunPaise, 4500);
  assert.equal(calls.length, 1);
  assert.match(calls[0]!.sql, /check_and_reserve_spend_paise/);
  assert.deepEqual(calls[0]!.params, ["pg-user-1", 500, 0, "2026-12", "2026-12-20"]);
});
