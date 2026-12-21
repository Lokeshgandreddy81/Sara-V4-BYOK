/**
 * Pre-step INR/paise BYOK Spend Circuit Breaker & Default-Off Swarm Gate (P0-4 & Cut #1).
 *
 * Prevents single-click runaway multi-step / DAG Swarm burns by enforcing hard per-run,
 * daily, and monthly ceilings in paise (1 INR = 100 paise) before every upstream LLM call,
 * backed by Postgres/SQLite persistence across serverless cold starts.
 */

import { getDatabaseClient, getDatabaseDriverName, type DatabaseClient } from "../database/databaseClient.js";

export const DEFAULT_USD_TO_INR = 85;
export const DEFAULT_MONTHLY_CAP_PAISE = 50_000; // ₹500
export const DEFAULT_DAILY_CAP_PAISE = 15_000; // ₹150
export const DEFAULT_PER_RUN_CAP_PAISE = 5_000; // ₹50

export interface UserSpendLimitState {
  userId: string;
  monthlyCapPaise: number;
  dailyCapPaise: number;
  perRunCapPaise: number;
  currentMonthSpendPaise: number;
  currentDaySpendPaise: number;
  monthWindowKey: string;
  dayWindowKey: string;
  betaSwarmEnabled: boolean;
}

export type SpendReservationReason =
  | "OK"
  | "PER_RUN_CAP_EXCEEDED"
  | "DAILY_CAP_EXCEEDED"
  | "MONTHLY_CAP_EXCEEDED";

export interface SpendReservationResult {
  allowed: boolean;
  reason: SpendReservationReason;
  reservedPaise: number;
  remainingDailyPaise: number;
  remainingMonthlyPaise: number;
  remainingRunPaise: number;
}

/**
 * Returns IST (`Asia/Kolkata`, UTC+05:30) calendar keys for daily and monthly spend rollovers.
 */
export function getIstWindowKeys(nowMs = Date.now()): { monthKey: string; dayKey: string } {
  const istMs = nowMs + 330 * 60_000;
  const d = new Date(istMs);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return {
    monthKey: `${year}-${month}`,
    dayKey: `${year}-${month}-${day}`,
  };
}

/**
 * Production Swarm gate: enabled by default now that per-step INR spend caps and
 * durable step checkpointing are wired into Swarm orchestration. Operators can
 * still disable Swarm globally via `BETA_SWARM_ENABLED=false` (or per-user flag).
 */
export function isBetaSwarmEnabled(userBetaFlag?: boolean): boolean {
  if (typeof userBetaFlag === "boolean") return userBetaFlag;
  return process.env["BETA_SWARM_ENABLED"]?.trim().toLowerCase() !== "false";
}

/**
 * Deterministic pre-step cost estimator in integer paise (rounded up to prevent under-reserving).
 */
export function estimateStepCostPaise(params: {
  inputTokens: number;
  outputTokens: number;
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
  usdToInrRate?: number;
  multiplier?: number;
}): number {
  const inTok = Math.max(0, params.inputTokens);
  const outTok = Math.max(0, params.outputTokens);
  const fx =
    params.usdToInrRate && Number.isFinite(params.usdToInrRate) && params.usdToInrRate > 0
      ? params.usdToInrRate
      : DEFAULT_USD_TO_INR;
  const mult =
    params.multiplier && Number.isFinite(params.multiplier) && params.multiplier > 0
      ? params.multiplier
      : 1;

  const usd =
    ((inTok / 1_000_000) * Math.max(0, params.inputUsdPerMillion) +
      (outTok / 1_000_000) * Math.max(0, params.outputUsdPerMillion)) *
    mult;
  if (usd <= 0) return 0;
  return Math.ceil(Number((usd * fx * 100).toFixed(6)));
}

export class SpendCircuitBreaker {
  private readonly store = new Map<string, UserSpendLimitState>();

  getOrCreateUserLimits(userId: string, nowMs = Date.now()): UserSpendLimitState {
    const { monthKey, dayKey } = getIstWindowKeys(nowMs);
    const existing = this.store.get(userId);
    if (!existing) {
      const created: UserSpendLimitState = {
        userId,
        monthlyCapPaise: DEFAULT_MONTHLY_CAP_PAISE,
        dailyCapPaise: DEFAULT_DAILY_CAP_PAISE,
        perRunCapPaise: DEFAULT_PER_RUN_CAP_PAISE,
        currentMonthSpendPaise: 0,
        currentDaySpendPaise: 0,
        monthWindowKey: monthKey,
        dayWindowKey: dayKey,
        betaSwarmEnabled: false,
      };
      this.store.set(userId, created);
      return created;
    }

    if (existing.monthWindowKey !== monthKey) {
      existing.monthWindowKey = monthKey;
      existing.currentMonthSpendPaise = 0;
    }
    if (existing.dayWindowKey !== dayKey) {
      existing.dayWindowKey = dayKey;
      existing.currentDaySpendPaise = 0;
    }
    return existing;
  }

  updateUserLimits(
    userId: string,
    patch: Partial<
      Pick<
        UserSpendLimitState,
        "monthlyCapPaise" | "dailyCapPaise" | "perRunCapPaise" | "betaSwarmEnabled"
      >
    >,
    nowMs = Date.now()
  ): UserSpendLimitState {
    const state = this.getOrCreateUserLimits(userId, nowMs);
    if (typeof patch.monthlyCapPaise === "number" && patch.monthlyCapPaise >= 0) {
      state.monthlyCapPaise = Math.trunc(patch.monthlyCapPaise);
    }
    if (typeof patch.dailyCapPaise === "number" && patch.dailyCapPaise >= 0) {
      state.dailyCapPaise = Math.trunc(patch.dailyCapPaise);
    }
    if (typeof patch.perRunCapPaise === "number" && patch.perRunCapPaise >= 0) {
      state.perRunCapPaise = Math.trunc(patch.perRunCapPaise);
    }
    if (typeof patch.betaSwarmEnabled === "boolean") {
      state.betaSwarmEnabled = patch.betaSwarmEnabled;
    }
    return { ...state };
  }

  checkAndReserve(params: {
    userId: string;
    estimatedPaise: number;
    runSpentPaise?: number;
    nowMs?: number;
  }): SpendReservationResult {
    const estimated = Math.max(0, Math.ceil(params.estimatedPaise));
    const runSpent = Math.max(0, Math.trunc(params.runSpentPaise ?? 0));
    const state = this.getOrCreateUserLimits(params.userId, params.nowMs);

    if (runSpent + estimated > state.perRunCapPaise) {
      return {
        allowed: false,
        reason: "PER_RUN_CAP_EXCEEDED",
        reservedPaise: 0,
        remainingDailyPaise: Math.max(0, state.dailyCapPaise - state.currentDaySpendPaise),
        remainingMonthlyPaise: Math.max(0, state.monthlyCapPaise - state.currentMonthSpendPaise),
        remainingRunPaise: Math.max(0, state.perRunCapPaise - runSpent),
      };
    }

    if (state.currentDaySpendPaise + estimated > state.dailyCapPaise) {
      return {
        allowed: false,
        reason: "DAILY_CAP_EXCEEDED",
        reservedPaise: 0,
        remainingDailyPaise: Math.max(0, state.dailyCapPaise - state.currentDaySpendPaise),
        remainingMonthlyPaise: Math.max(0, state.monthlyCapPaise - state.currentMonthSpendPaise),
        remainingRunPaise: Math.max(0, state.perRunCapPaise - runSpent),
      };
    }

    if (state.currentMonthSpendPaise + estimated > state.monthlyCapPaise) {
      return {
        allowed: false,
        reason: "MONTHLY_CAP_EXCEEDED",
        reservedPaise: 0,
        remainingDailyPaise: Math.max(0, state.dailyCapPaise - state.currentDaySpendPaise),
        remainingMonthlyPaise: Math.max(0, state.monthlyCapPaise - state.currentMonthSpendPaise),
        remainingRunPaise: Math.max(0, state.perRunCapPaise - runSpent),
      };
    }

    state.currentDaySpendPaise += estimated;
    state.currentMonthSpendPaise += estimated;

    return {
      allowed: true,
      reason: "OK",
      reservedPaise: estimated,
      remainingDailyPaise: Math.max(0, state.dailyCapPaise - state.currentDaySpendPaise),
      remainingMonthlyPaise: Math.max(0, state.monthlyCapPaise - state.currentMonthSpendPaise),
      remainingRunPaise: Math.max(0, state.perRunCapPaise - (runSpent + estimated)),
    };
  }

  private tableReady: Promise<void> | null = null;

  private ensureSqliteTable(db: DatabaseClient): Promise<void> {
    if (getDatabaseDriverName() === "postgres") return Promise.resolve();
    if (!this.tableReady) {
      this.tableReady = db
        .run(
          `CREATE TABLE IF NOT EXISTS user_spend_limits (
             user_id TEXT PRIMARY KEY,
             monthly_cap_paise BIGINT NOT NULL DEFAULT 50000,
             daily_cap_paise BIGINT NOT NULL DEFAULT 15000,
             per_run_cap_paise BIGINT NOT NULL DEFAULT 5000,
             current_month_spend_paise BIGINT NOT NULL DEFAULT 0,
             current_day_spend_paise BIGINT NOT NULL DEFAULT 0,
             month_window_key TEXT NOT NULL,
             day_window_key TEXT NOT NULL,
             beta_swarm_enabled INTEGER NOT NULL DEFAULT 0,
             updated_at BIGINT NOT NULL
           )`
        )
        .then(() => undefined)
        .catch((err) => {
          this.tableReady = null;
          throw err;
        });
    }
    return this.tableReady;
  }

  /**
   * Serverless-safe persistent spend reservation backed by Postgres/SQLite.
   * On Postgres, invokes the atomic `FOR UPDATE` RPC `public.check_and_reserve_spend_paise(...)`
   * (compatible with `TIMESTAMPTZ` `updated_at` and Supavisor transaction pooling).
   * On SQLite, hydrates the latest IST window spend before checking caps and persists.
   */
  async checkAndReservePersistent(
    params: {
      userId: string;
      estimatedPaise: number;
      runSpentPaise?: number;
      nowMs?: number;
    },
    db?: DatabaseClient,
    driverOverride?: "postgres" | "sqlite"
  ): Promise<SpendReservationResult> {
    const nowMs = params.nowMs ?? Date.now();
    const estimated = Math.max(0, Math.ceil(params.estimatedPaise));
    const runSpent = Math.max(0, Math.trunc(params.runSpentPaise ?? 0));
    const { monthKey, dayKey } = getIstWindowKeys(nowMs);
    const driver = driverOverride ?? getDatabaseDriverName();

    try {
      const client = db ?? getDatabaseClient();

      if (driver === "postgres") {
        const rpcRow = await client.get<{
          allowed: boolean;
          reason: SpendReservationReason;
          remaining_daily_paise: number | string;
          remaining_monthly_paise: number | string;
          remaining_run_paise: number | string;
        }>(
          `SELECT allowed, reason, remaining_daily_paise, remaining_monthly_paise, remaining_run_paise
           FROM public.check_and_reserve_spend_paise(?, ?, ?, ?, ?)`,
          [params.userId, estimated, runSpent, monthKey, dayKey]
        );
        if (rpcRow) {
          const allowed = Boolean(rpcRow.allowed);
          return {
            allowed,
            reason: rpcRow.reason,
            reservedPaise: allowed ? estimated : 0,
            remainingDailyPaise: Math.max(0, Number(rpcRow.remaining_daily_paise)),
            remainingMonthlyPaise: Math.max(0, Number(rpcRow.remaining_monthly_paise)),
            remainingRunPaise: Math.max(0, Number(rpcRow.remaining_run_paise)),
          };
        }
      }

      await this.ensureSqliteTable(client);
      const row = await client.get<{
        monthly_cap_paise: number | string;
        daily_cap_paise: number | string;
        per_run_cap_paise: number | string;
        current_month_spend_paise: number | string;
        current_day_spend_paise: number | string;
        month_window_key: string;
        day_window_key: string;
        beta_swarm_enabled: boolean | number | string;
      }>(
        `SELECT monthly_cap_paise, daily_cap_paise, per_run_cap_paise,
                current_month_spend_paise, current_day_spend_paise,
                month_window_key, day_window_key, beta_swarm_enabled
         FROM user_spend_limits WHERE user_id = ?`,
        [params.userId]
      );
      if (row) {
        this.store.set(params.userId, {
          userId: params.userId,
          monthlyCapPaise: Number(row.monthly_cap_paise),
          dailyCapPaise: Number(row.daily_cap_paise),
          perRunCapPaise: Number(row.per_run_cap_paise),
          currentMonthSpendPaise:
            row.month_window_key === monthKey ? Number(row.current_month_spend_paise) : 0,
          currentDaySpendPaise:
            row.day_window_key === dayKey ? Number(row.current_day_spend_paise) : 0,
          monthWindowKey: monthKey,
          dayWindowKey: dayKey,
          betaSwarmEnabled: Boolean(
            Number(row.beta_swarm_enabled ?? 0) || row.beta_swarm_enabled === true
          ),
        });
      }

      const result = this.checkAndReserve({ ...params, nowMs });
      if (result.allowed) {
        const latest = this.getOrCreateUserLimits(params.userId, nowMs);
        await client.run(
          `INSERT INTO user_spend_limits (
             user_id, monthly_cap_paise, daily_cap_paise, per_run_cap_paise,
             current_month_spend_paise, current_day_spend_paise,
             month_window_key, day_window_key, beta_swarm_enabled, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (user_id) DO UPDATE SET
             monthly_cap_paise = excluded.monthly_cap_paise,
             daily_cap_paise = excluded.daily_cap_paise,
             per_run_cap_paise = excluded.per_run_cap_paise,
             current_month_spend_paise = excluded.current_month_spend_paise,
             current_day_spend_paise = excluded.current_day_spend_paise,
             month_window_key = excluded.month_window_key,
             day_window_key = excluded.day_window_key,
             beta_swarm_enabled = excluded.beta_swarm_enabled,
             updated_at = excluded.updated_at`,
          [
            latest.userId,
            latest.monthlyCapPaise,
            latest.dailyCapPaise,
            latest.perRunCapPaise,
            latest.currentMonthSpendPaise,
            latest.currentDaySpendPaise,
            latest.monthWindowKey,
            latest.dayWindowKey,
            latest.betaSwarmEnabled ? 1 : 0,
            nowMs,
          ]
        );
      }
      return result;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      process.emitWarning(`SpendCircuitBreaker DB fallback (${driver}): ${msg}`);
      return this.checkAndReserve({ ...params, nowMs });
    }
  }
}

export const defaultSpendCircuitBreaker = new SpendCircuitBreaker();
