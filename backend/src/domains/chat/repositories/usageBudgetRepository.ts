import { randomUUID } from "node:crypto";
import type { Database as BetterSqliteDatabase } from "better-sqlite3";
import {
  asDatabaseClient,
  type DatabaseClient,
} from "../../../platform/database/databaseClient.js";
import { AppError } from "../../../platform/errors/errors.js";

export type UsageEventSource = "chat" | "scheduled" | "plugin";

export interface UsageEventInput {
  source: UsageEventSource;
  modelId: string;
  providerId: string;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd?: number | undefined;
  conversationId?: string | undefined;
  createdAt?: number | undefined;
}

export interface UserSpendBudget {
  userId: string;
  monthlyBudgetUsd: number;
  alertThresholdPct: number;
  hardCapEnabled: boolean;
  autoDowngradeEnabled: boolean;
  fallbackModelId: string | null;
  updatedAt: number;
}

export interface BudgetAwareModelResolution {
  modelId: string;
  downgraded: boolean;
  reason?: string;
}

export interface SpendAlertStatus {
  level: "ok" | "warning" | "exceeded";
  percentUsed: number;
  monthlySpendUsd: number;
  monthlyBudgetUsd: number;
  remainingUsd: number;
  message: string;
}

export interface ModelUsageBreakdown {
  modelId: string;
  providerId: string;
  runs: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
}

export interface SourceUsageBreakdown {
  source: UsageEventSource;
  runs: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
}

export interface DailyUsagePoint {
  date: string;
  runs: number;
  tokens: number;
  estimatedCostUsd: number;
}

export interface ConversationUsageBreakdown {
  conversationId: string;
  title: string | null;
  runs: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  lastRunAt: number;
}

export interface BudgetBurnForecast {
  daysElapsedInMonth: number;
  daysInMonth: number;
  daysRemainingInMonth: number;
  dailyBurnRateUsd: number;
  projectedMonthEndUsd: number;
  projectedPercentOfBudget: number;
  willExceedBudget: boolean;
}

export interface SpendSpikePoint {
  date: string;
  estimatedCostUsd: number;
  averageDailyUsd: number;
  multiplier: number;
}

export interface UsageAnalyticsSummary {
  windowDays: number;
  totalRuns: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCostUsd: number;
  budget: UserSpendBudget;
  alert: SpendAlertStatus;
  forecast: BudgetBurnForecast;
  byModel: ModelUsageBreakdown[];
  bySource: SourceUsageBreakdown[];
  byConversation: ConversationUsageBreakdown[];
  dailyTrend: DailyUsagePoint[];
  spendSpikes: SpendSpikePoint[];
}

/**
 * Estimates BYOK USD cost per 1M input/output tokens across major frontier model families.
 * Falls back to balanced mid-tier rates when a custom/unknown model ID is used.
 */
export function estimateModelCostUsd(
  modelId: string,
  inputTokens: number,
  outputTokens: number
): number {
  const id = modelId.toLowerCase();
  let inPerM = 2.0;
  let outPerM = 8.0;

  if (id.includes("opus") || id.includes("o3") || id.includes("gpt-6")) {
    inPerM = 10.0;
    outPerM = 30.0;
  } else if (id.includes("sonnet") || id.includes("gpt-5") || id.includes("gpt-4o")) {
    inPerM = 3.0;
    outPerM = 15.0;
  } else if (
    id.includes("haiku") ||
    id.includes("mini") ||
    id.includes("flash") ||
    id.includes("nano")
  ) {
    inPerM = 0.25;
    outPerM = 1.0;
  } else if (id.includes("gemini") && id.includes("pro")) {
    inPerM = 1.25;
    outPerM = 5.0;
  } else if (id.includes("deepseek") || id.includes("qwen") || id.includes("kimi")) {
    inPerM = 0.55;
    outPerM = 2.2;
  } else if (
    id.includes("free") ||
    id.includes("ollama") ||
    id.includes("gemma") ||
    id.includes("local")
  ) {
    inPerM = 0;
    outPerM = 0;
  }

  const safeIn = Math.max(0, inputTokens);
  const safeOut = Math.max(0, outputTokens);
  const raw = (safeIn * inPerM + safeOut * outPerM) / 1_000_000;
  return Math.round(raw * 1_000_000) / 1_000_000;
}

function startOfCurrentMonthUtc(now = Date.now()): number {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1, 0, 0, 0, 0);
}

export function computeSpendAlert(
  monthlySpendUsd: number,
  budget: UserSpendBudget
): SpendAlertStatus {
  const safeBudget = Math.max(0.01, budget.monthlyBudgetUsd);
  const pct = Math.round((monthlySpendUsd / safeBudget) * 1000) / 10;
  const remainingUsd = Math.max(0, Math.round((safeBudget - monthlySpendUsd) * 10_000) / 10_000);
  const roundedSpend = Math.round(monthlySpendUsd * 10_000) / 10_000;

  if (pct >= 100) {
    return {
      level: "exceeded",
      percentUsed: pct,
      monthlySpendUsd: roundedSpend,
      monthlyBudgetUsd: safeBudget,
      remainingUsd: 0,
      message: `Monthly BYOK spend ($${roundedSpend.toFixed(4)}) exceeded your $${safeBudget.toFixed(2)} budget (${pct}%).`,
    };
  }
  if (pct >= budget.alertThresholdPct) {
    return {
      level: "warning",
      percentUsed: pct,
      monthlySpendUsd: roundedSpend,
      monthlyBudgetUsd: safeBudget,
      remainingUsd,
      message: `Monthly BYOK spend reached ${pct}% of your $${safeBudget.toFixed(2)} budget ($${remainingUsd.toFixed(4)} remaining).`,
    };
  }
  return {
    level: "ok",
    percentUsed: pct,
    monthlySpendUsd: roundedSpend,
    monthlyBudgetUsd: safeBudget,
    remainingUsd,
    message: `Within budget: $${roundedSpend.toFixed(4)} of $${safeBudget.toFixed(2)} used this month (${pct}%).`,
  };
}

export function computeBudgetBurnForecast(
  monthlySpendUsd: number,
  budget: UserSpendBudget,
  now = Date.now()
): BudgetBurnForecast {
  const d = new Date(now);
  const daysInMonth = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  const daysElapsedInMonth = Math.max(1, d.getUTCDate());
  const daysRemainingInMonth = Math.max(0, daysInMonth - daysElapsedInMonth);
  const safeSpend = Math.max(0, monthlySpendUsd);
  const safeBudget = Math.max(0.01, budget.monthlyBudgetUsd);
  const rawDaily = safeSpend / daysElapsedInMonth;
  const dailyBurnRateUsd = Math.round(rawDaily * 10_000) / 10_000;
  const projectedMonthEndUsd = Math.round(rawDaily * daysInMonth * 10_000) / 10_000;
  const projectedPercentOfBudget = Math.round((projectedMonthEndUsd / safeBudget) * 1000) / 10;
  return {
    daysElapsedInMonth,
    daysInMonth,
    daysRemainingInMonth,
    dailyBurnRateUsd,
    projectedMonthEndUsd,
    projectedPercentOfBudget,
    willExceedBudget: projectedMonthEndUsd >= safeBudget,
  };
}

export class UsageBudgetRepository {
  private readonly db: DatabaseClient;
  private tableReady: Promise<void> | null = null;

  constructor(db?: DatabaseClient | BetterSqliteDatabase) {
    this.db = asDatabaseClient(db);
  }

  private ensureTables(): Promise<void> {
    if (!this.tableReady) {
      this.tableReady = (async () => {
        await this.db.run(
          `CREATE TABLE IF NOT EXISTS usage_events (
             id TEXT PRIMARY KEY,
             user_id TEXT NOT NULL,
             source TEXT NOT NULL DEFAULT 'chat' CHECK(source IN ('chat', 'scheduled', 'plugin')),
             model_id TEXT NOT NULL,
             provider_id TEXT NOT NULL,
             input_tokens INTEGER NOT NULL DEFAULT 0,
             output_tokens INTEGER NOT NULL DEFAULT 0,
             estimated_cost_usd DOUBLE PRECISION NOT NULL DEFAULT 0,
             conversation_id TEXT,
             created_at BIGINT NOT NULL
           )`
        );
        await this.db.run(
          `CREATE INDEX IF NOT EXISTS idx_usage_events_user_created
             ON usage_events (user_id, created_at DESC)`
        );
        await this.db.run(
          `CREATE TABLE IF NOT EXISTS user_spend_budgets (
             user_id TEXT PRIMARY KEY,
             monthly_budget_usd DOUBLE PRECISION NOT NULL DEFAULT 25.0,
             alert_threshold_pct INTEGER NOT NULL DEFAULT 80,
             hard_cap_enabled INTEGER NOT NULL DEFAULT 0,
             auto_downgrade_enabled INTEGER NOT NULL DEFAULT 0,
             fallback_model_id TEXT,
             updated_at BIGINT NOT NULL
           )`
        );
      })().catch((err) => {
        this.tableReady = null;
        throw err;
      });
    }
    return this.tableReady;
  }

  async recordUsageEvent(userId: string, input: UsageEventInput): Promise<string> {
    await this.ensureTables();
    const id = `use_${randomUUID().slice(0, 12)}`;
    const inputTokens = Math.max(0, Math.floor(input.inputTokens));
    const outputTokens = Math.max(0, Math.floor(input.outputTokens));
    const estimatedCostUsd =
      typeof input.estimatedCostUsd === "number" && Number.isFinite(input.estimatedCostUsd)
        ? Math.max(0, input.estimatedCostUsd)
        : estimateModelCostUsd(input.modelId, inputTokens, outputTokens);
    const createdAt = input.createdAt ?? Date.now();

    await this.db.run(
      `INSERT INTO usage_events (
         id, user_id, source, model_id, provider_id,
         input_tokens, output_tokens, estimated_cost_usd, conversation_id, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        userId,
        input.source,
        input.modelId,
        input.providerId,
        inputTokens,
        outputTokens,
        estimatedCostUsd,
        input.conversationId ?? null,
        createdAt,
      ]
    );
    return id;
  }

  async getBudget(userId: string): Promise<UserSpendBudget> {
    await this.ensureTables();
    const row = await this.db.get<{
      user_id: string;
      monthly_budget_usd: number | string;
      alert_threshold_pct: number | string;
      hard_cap_enabled: number | string;
      auto_downgrade_enabled: number | string;
      fallback_model_id: string | null;
      updated_at: number | string;
    }>(
      `SELECT user_id, monthly_budget_usd, alert_threshold_pct, hard_cap_enabled,
              auto_downgrade_enabled, fallback_model_id, updated_at
       FROM user_spend_budgets WHERE user_id = ?`,
      [userId]
    );

    if (!row) {
      return {
        userId,
        monthlyBudgetUsd: 25.0,
        alertThresholdPct: 80,
        hardCapEnabled: false,
        autoDowngradeEnabled: false,
        fallbackModelId: null,
        updatedAt: 0,
      };
    }

    return {
      userId: row.user_id,
      monthlyBudgetUsd: Number(row.monthly_budget_usd),
      alertThresholdPct: Number(row.alert_threshold_pct),
      hardCapEnabled: Boolean(Number(row.hard_cap_enabled)),
      autoDowngradeEnabled: Boolean(Number(row.auto_downgrade_enabled)),
      fallbackModelId: row.fallback_model_id?.trim() ? row.fallback_model_id.trim() : null,
      updatedAt: Number(row.updated_at),
    };
  }

  async setBudget(
    userId: string,
    input: {
      monthlyBudgetUsd: number;
      alertThresholdPct: number;
      hardCapEnabled?: boolean | undefined;
      autoDowngradeEnabled?: boolean | undefined;
      fallbackModelId?: string | null | undefined;
    }
  ): Promise<UserSpendBudget> {
    await this.ensureTables();
    const existing = await this.getBudget(userId);
    const monthlyBudgetUsd = Math.max(1, Math.min(100_000, Number(input.monthlyBudgetUsd)));
    const alertThresholdPct = Math.max(
      10,
      Math.min(100, Math.round(Number(input.alertThresholdPct)))
    );
    const hardCapEnabled =
      typeof input.hardCapEnabled === "boolean" ? input.hardCapEnabled : existing.hardCapEnabled;
    const autoDowngradeEnabled =
      typeof input.autoDowngradeEnabled === "boolean"
        ? input.autoDowngradeEnabled
        : existing.autoDowngradeEnabled;
    const fallbackModelId =
      input.fallbackModelId !== undefined
        ? input.fallbackModelId?.trim()
          ? input.fallbackModelId.trim().slice(0, 120)
          : null
        : existing.fallbackModelId;
    const updatedAt = Date.now();

    await this.db.run(
      `INSERT INTO user_spend_budgets (
         user_id, monthly_budget_usd, alert_threshold_pct, hard_cap_enabled,
         auto_downgrade_enabled, fallback_model_id, updated_at
       )
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         monthly_budget_usd = excluded.monthly_budget_usd,
         alert_threshold_pct = excluded.alert_threshold_pct,
         hard_cap_enabled = excluded.hard_cap_enabled,
         auto_downgrade_enabled = excluded.auto_downgrade_enabled,
         fallback_model_id = excluded.fallback_model_id,
         updated_at = excluded.updated_at`,
      [
        userId,
        monthlyBudgetUsd,
        alertThresholdPct,
        hardCapEnabled ? 1 : 0,
        autoDowngradeEnabled ? 1 : 0,
        fallbackModelId,
        updatedAt,
      ]
    );

    return {
      userId,
      monthlyBudgetUsd,
      alertThresholdPct,
      hardCapEnabled,
      autoDowngradeEnabled,
      fallbackModelId,
      updatedAt,
    };
  }

  private async getMonthToDateSpend(userId: string, now = Date.now()): Promise<number> {
    const monthStartTs = startOfCurrentMonthUtc(now);
    const mtdRow = await this.db.get<{ total: number | string }>(
      `SELECT COALESCE(SUM(estimated_cost_usd), 0) AS total
       FROM usage_events
       WHERE user_id = ? AND created_at >= ?`,
      [userId, monthStartTs]
    );
    return Number(mtdRow?.total ?? 0);
  }

  /**
   * Resolves the effective model for a request, automatically downgrading paid requests
   * to the user's configured economy/free fallback model when auto-downgrade is enabled
   * and month-to-date spend crosses the alert threshold or monthly budget.
   */
  async resolveBudgetAwareModel(
    userId: string,
    requestedModelId: string,
    now = Date.now()
  ): Promise<BudgetAwareModelResolution> {
    const budget = await this.getBudget(userId);
    if (!budget.autoDowngradeEnabled || !budget.fallbackModelId) {
      return { modelId: requestedModelId, downgraded: false };
    }
    if (requestedModelId === budget.fallbackModelId) {
      return { modelId: requestedModelId, downgraded: false };
    }
    // Never downgrade already-free/local models
    if (estimateModelCostUsd(requestedModelId, 1_000_000, 1_000_000) <= 0) {
      return { modelId: requestedModelId, downgraded: false };
    }

    const mtdSpend = await this.getMonthToDateSpend(userId, now);
    const alert = computeSpendAlert(mtdSpend, budget);
    if (alert.level === "warning" || alert.level === "exceeded") {
      return {
        modelId: budget.fallbackModelId,
        downgraded: true,
        reason: `Auto-downgraded from ${requestedModelId} to ${budget.fallbackModelId} (${alert.percentUsed}% of $${budget.monthlyBudgetUsd.toFixed(2)} monthly budget used).`,
      };
    }

    return { modelId: requestedModelId, downgraded: false };
  }

  /**
   * Enforces the user's optional hard monthly budget cap before calling paid BYOK providers.
   * Free/local models (e.g. ollama or :free) are always exempt so local workflows keep working.
   */
  async assertWithinHardBudgetCap(
    userId: string,
    modelId: string,
    now = Date.now()
  ): Promise<void> {
    const budget = await this.getBudget(userId);
    if (!budget.hardCapEnabled) return;
    if (estimateModelCostUsd(modelId, 1_000_000, 1_000_000) <= 0) return;

    const mtdSpend = await this.getMonthToDateSpend(userId, now);
    if (mtdSpend >= budget.monthlyBudgetUsd) {
      throw new AppError(
        `Monthly BYOK hard budget cap ($${budget.monthlyBudgetUsd.toFixed(2)}) reached ($${mtdSpend.toFixed(4)} spent this month). Increase your budget or disable hard cap in Customize -> Usage, or switch to a free/local model.`,
        402
      );
    }
  }

  async getUsageSummary(
    userId: string,
    options: { days?: number; providerId?: string; source?: UsageEventSource; now?: number } = {}
  ): Promise<UsageAnalyticsSummary> {
    await this.ensureTables();
    const now = options.now ?? Date.now();
    const windowDays = Math.max(1, Math.min(90, Math.floor(options.days ?? 30)));
    const sinceTs = now - windowDays * 24 * 60 * 60 * 1000;
    const providerId = options.providerId?.trim() || undefined;
    const sourceFilter = options.source;
    const summaryParams: unknown[] = [userId, sinceTs];
    const extraClauses: string[] = [];
    if (providerId) {
      extraClauses.push("u.provider_id = ?");
      summaryParams.push(providerId);
    }
    if (sourceFilter) {
      extraClauses.push("u.source = ?");
      summaryParams.push(sourceFilter);
    }
    const extraSql = extraClauses.length > 0 ? ` AND ${extraClauses.join(" AND ")}` : "";

    const rows = await this.db.all<{
      source: UsageEventSource;
      model_id: string;
      provider_id: string;
      input_tokens: number | string;
      output_tokens: number | string;
      estimated_cost_usd: number | string;
      conversation_id: string | null;
      conversation_title: string | null;
      created_at: number | string;
    }>(
      `SELECT u.source, u.model_id, u.provider_id, u.input_tokens, u.output_tokens, u.estimated_cost_usd, u.conversation_id, u.created_at, c.title AS conversation_title
       FROM usage_events u
       LEFT JOIN conversations c ON c.id = u.conversation_id AND c.user_id = u.user_id
       WHERE u.user_id = ? AND u.created_at >= ?${extraSql}
       ORDER BY u.created_at ASC`,
      summaryParams
    );

    const [budget, mtdSpend] = await Promise.all([
      this.getBudget(userId),
      this.getMonthToDateSpend(userId, now),
    ]);
    const alert = computeSpendAlert(mtdSpend, budget);
    const forecast = computeBudgetBurnForecast(mtdSpend, budget, now);

    let totalInputTokens = 0;
    let totalOutputTokens = 0;
    let totalCostUsd = 0;

    const modelMap = new Map<string, ModelUsageBreakdown>();
    const sourceMap = new Map<UsageEventSource, SourceUsageBreakdown>();
    const convMap = new Map<string, ConversationUsageBreakdown>();
    const dayMap = new Map<string, DailyUsagePoint>();

    for (const row of rows) {
      const inTokens = Number(row.input_tokens);
      const outTokens = Number(row.output_tokens);
      const costUsd = Number(row.estimated_cost_usd);
      const createdAt = Number(row.created_at);

      totalInputTokens += inTokens;
      totalOutputTokens += outTokens;
      totalCostUsd += costUsd;

      const modelKey = `${row.provider_id}::${row.model_id}`;
      const existingModel = modelMap.get(modelKey) ?? {
        modelId: row.model_id,
        providerId: row.provider_id,
        runs: 0,
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostUsd: 0,
      };
      existingModel.runs += 1;
      existingModel.inputTokens += inTokens;
      existingModel.outputTokens += outTokens;
      existingModel.estimatedCostUsd =
        Math.round((existingModel.estimatedCostUsd + costUsd) * 1_000_000) / 1_000_000;
      modelMap.set(modelKey, existingModel);

      const existingSource = sourceMap.get(row.source) ?? {
        source: row.source,
        runs: 0,
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostUsd: 0,
      };
      existingSource.runs += 1;
      existingSource.inputTokens += inTokens;
      existingSource.outputTokens += outTokens;
      existingSource.estimatedCostUsd =
        Math.round((existingSource.estimatedCostUsd + costUsd) * 1_000_000) / 1_000_000;
      sourceMap.set(row.source, existingSource);

      const dayKey = new Date(createdAt).toISOString().slice(0, 10);
      const existingDay = dayMap.get(dayKey) ?? {
        date: dayKey,
        runs: 0,
        tokens: 0,
        estimatedCostUsd: 0,
      };
      existingDay.runs += 1;
      existingDay.tokens += inTokens + outTokens;
      existingDay.estimatedCostUsd =
        Math.round((existingDay.estimatedCostUsd + costUsd) * 1_000_000) / 1_000_000;
      dayMap.set(dayKey, existingDay);

      if (row.conversation_id) {
        const existingConv = convMap.get(row.conversation_id) ?? {
          conversationId: row.conversation_id,
          title: row.conversation_title ?? null,
          runs: 0,
          inputTokens: 0,
          outputTokens: 0,
          estimatedCostUsd: 0,
          lastRunAt: createdAt,
        };
        existingConv.runs += 1;
        existingConv.inputTokens += inTokens;
        existingConv.outputTokens += outTokens;
        existingConv.estimatedCostUsd =
          Math.round((existingConv.estimatedCostUsd + costUsd) * 1_000_000) / 1_000_000;
        if (createdAt > existingConv.lastRunAt) existingConv.lastRunAt = createdAt;
        convMap.set(row.conversation_id, existingConv);
      }
    }

    return {
      windowDays,
      totalRuns: rows.length,
      totalInputTokens,
      totalOutputTokens,
      totalCostUsd: Math.round(totalCostUsd * 1_000_000) / 1_000_000,
      budget,
      alert,
      forecast,
      byModel: [...modelMap.values()].sort((a, b) => b.estimatedCostUsd - a.estimatedCostUsd),
      bySource: [...sourceMap.values()].sort((a, b) => b.estimatedCostUsd - a.estimatedCostUsd),
      byConversation: [...convMap.values()]
        .sort((a, b) => b.estimatedCostUsd - a.estimatedCostUsd)
        .slice(0, 25),
      dailyTrend: [...dayMap.values()].sort((a, b) => a.date.localeCompare(b.date)),
      spendSpikes: (() => {
        const trend = [...dayMap.values()].sort((a, b) => a.date.localeCompare(b.date));
        const activeDays = trend.filter((d) => d.estimatedCostUsd > 0);
        if (activeDays.length < 2) return [];
        const totalDaily = activeDays.reduce((s, d) => s + d.estimatedCostUsd, 0);
        const avgDaily = totalDaily / activeDays.length;
        if (avgDaily <= 0) return [];
        return activeDays
          .filter((d) => d.estimatedCostUsd >= avgDaily * 2)
          .map((d) => ({
            date: d.date,
            estimatedCostUsd: d.estimatedCostUsd,
            averageDailyUsd: Math.round(avgDaily * 1_000_000) / 1_000_000,
            multiplier: Math.round((d.estimatedCostUsd / avgDaily) * 10) / 10,
          }))
          .sort((a, b) => b.multiplier - a.multiplier);
      })(),
    };
  }

  async getConversationUsage(
    userId: string,
    conversationId: string
  ): Promise<{
    conversationId: string;
    runs: number;
    inputTokens: number;
    outputTokens: number;
    estimatedCostUsd: number;
    byModel: ModelUsageBreakdown[];
  }> {
    await this.ensureTables();
    const rows = await this.db.all<{
      model_id: string;
      provider_id: string;
      input_tokens: number | string;
      output_tokens: number | string;
      estimated_cost_usd: number | string;
    }>(
      `SELECT model_id, provider_id, input_tokens, output_tokens, estimated_cost_usd
       FROM usage_events
       WHERE user_id = ? AND conversation_id = ?`,
      [userId, conversationId]
    );
    let inputTokens = 0;
    let outputTokens = 0;
    let estimatedCostUsd = 0;
    const modelMap = new Map<string, ModelUsageBreakdown>();
    for (const r of rows) {
      const inTokens = Number(r.input_tokens);
      const outTokens = Number(r.output_tokens);
      const costUsd = Number(r.estimated_cost_usd);
      inputTokens += inTokens;
      outputTokens += outTokens;
      estimatedCostUsd += costUsd;
      const key = `${r.provider_id}::${r.model_id}`;
      const cur = modelMap.get(key) ?? {
        modelId: r.model_id,
        providerId: r.provider_id,
        runs: 0,
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostUsd: 0,
      };
      cur.runs += 1;
      cur.inputTokens += inTokens;
      cur.outputTokens += outTokens;
      cur.estimatedCostUsd = Math.round((cur.estimatedCostUsd + costUsd) * 1_000_000) / 1_000_000;
      modelMap.set(key, cur);
    }
    return {
      conversationId,
      runs: rows.length,
      inputTokens,
      outputTokens,
      estimatedCostUsd: Math.round(estimatedCostUsd * 1_000_000) / 1_000_000,
      byModel: [...modelMap.values()].sort((a, b) => b.estimatedCostUsd - a.estimatedCostUsd),
    };
  }

  async listUsageEvents(
    userId: string,
    options: {
      days?: number;
      limit?: number;
      providerId?: string;
      source?: UsageEventSource;
      now?: number;
    } = {}
  ): Promise<
    Array<{
      id: string;
      createdAt: number;
      source: UsageEventSource;
      providerId: string;
      modelId: string;
      inputTokens: number;
      outputTokens: number;
      estimatedCostUsd: number;
      conversationId: string | null;
      conversationTitle: string | null;
    }>
  > {
    const now = options.now ?? Date.now();
    await this.ensureTables();
    const windowDays = Math.max(1, Math.min(90, Math.floor(options.days ?? 30)));
    const limit = Math.max(1, Math.min(2000, Math.floor(options.limit ?? 500)));
    const sinceTs = now - windowDays * 24 * 60 * 60 * 1000;
    const providerId = options.providerId?.trim() || undefined;
    const sourceFilter = options.source;
    const eventParams: unknown[] = [userId, sinceTs];
    const extraClauses: string[] = [];
    if (providerId) {
      extraClauses.push("u.provider_id = ?");
      eventParams.push(providerId);
    }
    if (sourceFilter) {
      extraClauses.push("u.source = ?");
      eventParams.push(sourceFilter);
    }
    const extraSql = extraClauses.length > 0 ? ` AND ${extraClauses.join(" AND ")}` : "";
    eventParams.push(limit);
    const rows = await this.db.all<{
      id: string;
      created_at: number | string;
      source: UsageEventSource;
      provider_id: string;
      model_id: string;
      input_tokens: number | string;
      output_tokens: number | string;
      estimated_cost_usd: number | string;
      conversation_id: string | null;
      conversation_title: string | null;
    }>(
      `SELECT u.id, u.created_at, u.source, u.provider_id, u.model_id,
              u.input_tokens, u.output_tokens, u.estimated_cost_usd,
              u.conversation_id, c.title AS conversation_title
       FROM usage_events u
       LEFT JOIN conversations c ON c.id = u.conversation_id AND c.user_id = u.user_id
       WHERE u.user_id = ? AND u.created_at >= ?${extraSql}
       ORDER BY u.created_at DESC
       LIMIT ?`,
      eventParams
    );

    return rows.map((r) => ({
      id: r.id,
      createdAt: Number(r.created_at),
      source: r.source,
      providerId: r.provider_id,
      modelId: r.model_id,
      inputTokens: Number(r.input_tokens),
      outputTokens: Number(r.output_tokens),
      estimatedCostUsd: Number(r.estimated_cost_usd),
      conversationId: r.conversation_id,
      conversationTitle: r.conversation_title ?? null,
    }));
  }

  async pruneUsageEvents(
    userId: string,
    olderThanDays?: number | null,
    now = Date.now()
  ): Promise<{ deletedCount: number }> {
    await this.ensureTables();
    if (typeof olderThanDays === "number" && Number.isFinite(olderThanDays) && olderThanDays > 0) {
      const cutoff = now - Math.floor(olderThanDays) * 24 * 60 * 60 * 1000;
      const res = await this.db.run(
        "DELETE FROM usage_events WHERE user_id = ? AND created_at < ?",
        [userId, cutoff]
      );
      return { deletedCount: Number(res.changes ?? 0) };
    }
    const res = await this.db.run("DELETE FROM usage_events WHERE user_id = ?", [userId]);
    return { deletedCount: Number(res.changes ?? 0) };
  }
}
