/**
 * Pre-step INR/paise BYOK Spend Circuit Breaker & Default-Off Swarm Gate (P0-4 & Cut #1).
 *
 * Prevents single-click runaway multi-step / DAG Swarm burns by enforcing hard per-run,
 * daily, and monthly ceilings in paise (1 INR = 100 paise) before every upstream LLM call.
 */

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
 * Cut #1: DAG Swarm is default-OFF in production unless explicitly enabled via
 * `BETA_SWARM_ENABLED=true` or the user's `beta_swarm_enabled` flag.
 */
export function isBetaSwarmEnabled(userBetaFlag?: boolean): boolean {
  if (typeof userBetaFlag === "boolean") return userBetaFlag;
  return process.env["BETA_SWARM_ENABLED"]?.trim().toLowerCase() === "true";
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
}

export const defaultSpendCircuitBreaker = new SpendCircuitBreaker();
