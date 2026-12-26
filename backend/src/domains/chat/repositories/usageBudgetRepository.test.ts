import assert from "node:assert/strict";
import test from "node:test";
import { openChatDatabase } from "../../../platform/database/chatDatabase.js";
import { AppError } from "../../../platform/errors/errors.js";
import {
  UsageBudgetRepository,
  computeSpendAlert,
  estimateModelCostUsd,
} from "./usageBudgetRepository.js";

test("estimateModelCostUsd computes realistic tiered BYOK costs", () => {
  const opusCost = estimateModelCostUsd("claude-opus-5.5", 100_000, 50_000);
  const haikuCost = estimateModelCostUsd("claude-haiku-4.5", 100_000, 50_000);
  const localCost = estimateModelCostUsd("ollama/llama3", 100_000, 50_000);

  assert.ok(opusCost > haikuCost);
  assert.equal(localCost, 0);
});

test("UsageBudgetRepository tracks chat and scheduled runs, isolates users, and triggers spend alerts", async () => {
  const db = openChatDatabase(":memory:");
  try {
    const repo = new UsageBudgetRepository(db);
    const now = Date.now();

    // Default budget is $25 / 80% / hardCapEnabled: false
    const defaultBudget = await repo.getBudget("user-spend");
    assert.equal(defaultBudget.monthlyBudgetUsd, 25);
    assert.equal(defaultBudget.alertThresholdPct, 80);
    assert.equal(defaultBudget.hardCapEnabled, false);

    // Lower budget to $10 with 75% warning threshold
    const updated = await repo.setBudget("user-spend", {
      monthlyBudgetUsd: 10,
      alertThresholdPct: 75,
    });
    assert.equal(updated.monthlyBudgetUsd, 10);
    assert.equal(updated.alertThresholdPct, 75);
    assert.equal(updated.hardCapEnabled, false);

    // Record chat + scheduled runs for user-spend, plus an event for another user
    await repo.recordUsageEvent("user-spend", {
      source: "chat",
      modelId: "claude-opus-5.5",
      providerId: "anthropic",
      inputTokens: 200_000,
      outputTokens: 100_000,
      estimatedCostUsd: 5.0,
      conversationId: "conv-1",
      createdAt: now - 1000,
    });
    await repo.recordUsageEvent("user-spend", {
      source: "scheduled",
      modelId: "gpt-5-mini",
      providerId: "openai",
      inputTokens: 100_000,
      outputTokens: 50_000,
      estimatedCostUsd: 3.0,
      conversationId: "conv-sched",
      createdAt: now,
    });
    await repo.recordUsageEvent("user-other", {
      source: "chat",
      modelId: "claude-opus-5.5",
      providerId: "anthropic",
      inputTokens: 500_000,
      outputTokens: 500_000,
      estimatedCostUsd: 50.0,
      createdAt: now,
    });

    const summary = await repo.getUsageSummary("user-spend", { days: 30, now });
    assert.equal(summary.totalRuns, 2);
    assert.equal(summary.totalInputTokens, 300_000);
    assert.equal(summary.totalOutputTokens, 150_000);
    assert.equal(summary.totalCostUsd, 8);
    assert.equal(summary.byModel.length, 2);
    assert.equal(summary.bySource.length, 2);
    assert.equal(summary.alert.level, "warning");
    assert.equal(summary.alert.percentUsed, 80);
    assert.match(summary.alert.message, /80%/);

    // Push past $10 -> exceeded alert
    await repo.recordUsageEvent("user-spend", {
      source: "chat",
      modelId: "claude-opus-5.5",
      providerId: "anthropic",
      inputTokens: 100_000,
      outputTokens: 100_000,
      estimatedCostUsd: 3.5,
      createdAt: now,
    });
    const exceeded = await repo.getUsageSummary("user-spend", { days: 30, now });
    assert.equal(exceeded.alert.level, "exceeded");
    assert.equal(exceeded.alert.remainingUsd, 0);
    assert.match(exceeded.alert.message, /more than your \$10\.00 budget/);
  } finally {
    db.close();
  }
});

test("UsageBudgetRepository enforces optional hard monthly budget cap on paid models while exempting free/local models", async () => {
  const db = openChatDatabase(":memory:");
  try {
    const repo = new UsageBudgetRepository(db);
    const now = Date.now();

    const saved = await repo.setBudget("user-cap", {
      monthlyBudgetUsd: 5,
      alertThresholdPct: 80,
      hardCapEnabled: true,
    });
    assert.equal(saved.hardCapEnabled, true);
    assert.equal((await repo.getBudget("user-cap")).hardCapEnabled, true);

    // Below cap: paid model is allowed
    await repo.recordUsageEvent("user-cap", {
      source: "chat",
      modelId: "claude-sonnet-4.5",
      providerId: "anthropic",
      inputTokens: 50_000,
      outputTokens: 20_000,
      estimatedCostUsd: 2.0,
      createdAt: now - 1000,
    });
    await assert.doesNotReject(() =>
      repo.assertWithinHardBudgetCap("user-cap", "claude-sonnet-4.5", now)
    );

    // Reach/exceed $5 cap: paid model throws 402 AppError
    await repo.recordUsageEvent("user-cap", {
      source: "chat",
      modelId: "claude-sonnet-4.5",
      providerId: "anthropic",
      inputTokens: 100_000,
      outputTokens: 50_000,
      estimatedCostUsd: 3.5,
      createdAt: now,
    });

    await assert.rejects(
      () => repo.assertWithinHardBudgetCap("user-cap", "claude-sonnet-4.5", now),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.statusCode, 402);
        assert.match(err.message, /monthly budget that you set \(\$5\.50 of \$5\.00 spent\)/);
        return true;
      }
    );

    // Free and local Ollama models remain exempt even when hard cap is exceeded
    await assert.doesNotReject(() =>
      repo.assertWithinHardBudgetCap("user-cap", "ollama/llama3", now)
    );
    await assert.doesNotReject(() =>
      repo.assertWithinHardBudgetCap("user-cap", "openrouter/meta-llama:free", now)
    );

    // Disabling hardCapEnabled immediately unblocks paid models
    await repo.setBudget("user-cap", {
      monthlyBudgetUsd: 5,
      alertThresholdPct: 80,
      hardCapEnabled: false,
    });
    await assert.doesNotReject(() =>
      repo.assertWithinHardBudgetCap("user-cap", "claude-sonnet-4.5", now)
    );
  } finally {
    db.close();
  }
});

test("UsageBudgetRepository auto-downgrades paid models to configured fallback at alert threshold and lets free fallback pass hard cap", async () => {
  const db = openChatDatabase(":memory:");
  try {
    const repo = new UsageBudgetRepository(db);
    const now = Date.now();

    const saved = await repo.setBudget("user-downgrade", {
      monthlyBudgetUsd: 10,
      alertThresholdPct: 80,
      hardCapEnabled: true,
      autoDowngradeEnabled: true,
      fallbackModelId: "gemma-4-31b",
    });
    assert.equal(saved.autoDowngradeEnabled, true);
    assert.equal(saved.fallbackModelId, "gemma-4-31b");

    // Below threshold ($3 / $10 = 30%): no downgrade
    await repo.recordUsageEvent("user-downgrade", {
      source: "chat",
      modelId: "claude-opus-5.5",
      providerId: "anthropic",
      inputTokens: 100_000,
      outputTokens: 50_000,
      estimatedCostUsd: 3.0,
      createdAt: now - 1000,
    });
    const okRoute = await repo.resolveBudgetAwareModel("user-downgrade", "claude-opus-5.5", now);
    assert.equal(okRoute.downgraded, false);
    assert.equal(okRoute.modelId, "claude-opus-5.5");

    // Cross warning threshold ($8.5 / $10 = 85%): paid model auto-downgrades to gemma-4-31b
    await repo.recordUsageEvent("user-downgrade", {
      source: "chat",
      modelId: "claude-opus-5.5",
      providerId: "anthropic",
      inputTokens: 100_000,
      outputTokens: 50_000,
      estimatedCostUsd: 5.5,
      createdAt: now,
    });
    const warnRoute = await repo.resolveBudgetAwareModel("user-downgrade", "claude-opus-5.5", now);
    assert.equal(warnRoute.downgraded, true);
    assert.equal(warnRoute.modelId, "gemma-4-31b");
    assert.ok(warnRoute.reason);

    // Already-free/local model is never downgraded
    const localRoute = await repo.resolveBudgetAwareModel("user-downgrade", "ollama/llama3", now);
    assert.equal(localRoute.downgraded, false);
    assert.equal(localRoute.modelId, "ollama/llama3");

    // Exceed hard cap ($11 / $10): downgraded free fallback model passes hard cap without 402
    await repo.recordUsageEvent("user-downgrade", {
      source: "chat",
      modelId: "claude-opus-5.5",
      providerId: "anthropic",
      inputTokens: 50_000,
      outputTokens: 50_000,
      estimatedCostUsd: 2.5,
      createdAt: now,
    });
    const exceededRoute = await repo.resolveBudgetAwareModel(
      "user-downgrade",
      "claude-opus-5.5",
      now
    );
    assert.equal(exceededRoute.downgraded, true);
    assert.equal(exceededRoute.modelId, "gemma-4-31b");
    await assert.doesNotReject(() =>
      repo.assertWithinHardBudgetCap("user-downgrade", exceededRoute.modelId, now)
    );
  } finally {
    db.close();
  }
});

test("computeSpendAlert classifies ok, warning, and exceeded states accurately", () => {
  const budget = {
    userId: "u1",
    monthlyBudgetUsd: 20,
    alertThresholdPct: 80,
    hardCapEnabled: false,
    autoDowngradeEnabled: false,
    fallbackModelId: null,
    updatedAt: 0,
  };
  assert.equal(computeSpendAlert(5, budget).level, "ok");
  assert.equal(computeSpendAlert(16, budget).level, "warning");
  assert.equal(computeSpendAlert(21, budget).level, "exceeded");
});

test("UsageBudgetRepository aggregates per-conversation cost breakdown and supports owner-scoped getConversationUsage", async () => {
  const db = openChatDatabase(":memory:");
  try {
    const repo = new UsageBudgetRepository(db);
    const now = Date.now();

    await repo.recordUsageEvent("user-conv", {
      source: "chat",
      modelId: "claude-opus-5.5",
      providerId: "anthropic",
      inputTokens: 100_000,
      outputTokens: 50_000,
      estimatedCostUsd: 2.5,
      conversationId: "conv-expensive",
      createdAt: now - 1000,
    });
    await repo.recordUsageEvent("user-conv", {
      source: "chat",
      modelId: "gpt-5.4-mini",
      providerId: "openai",
      inputTokens: 40_000,
      outputTokens: 20_000,
      estimatedCostUsd: 0.2,
      conversationId: "conv-cheap",
      createdAt: now,
    });

    const summary = await repo.getUsageSummary("user-conv", { days: 30, now });
    assert.equal(summary.byConversation.length, 2);
    assert.equal(summary.byConversation[0]?.conversationId, "conv-expensive");
    assert.equal(summary.byConversation[0]?.estimatedCostUsd, 2.5);
    assert.equal(summary.byConversation[1]?.conversationId, "conv-cheap");

    const single = await repo.getConversationUsage("user-conv", "conv-expensive");
    assert.equal(single.runs, 1);
    assert.equal(single.estimatedCostUsd, 2.5);
    assert.equal(single.byModel.length, 1);

    // Tenant isolation
    const other = await repo.getConversationUsage("user-other", "conv-expensive");
    assert.equal(other.runs, 0);
    assert.equal(other.estimatedCostUsd, 0);
  } finally {
    db.close();
  }
});

test("UsageBudgetRepository computes monthly burn-rate forecast and over-budget projection", async () => {
  const db = openChatDatabase(":memory:");
  try {
    const repo = new UsageBudgetRepository(db);
    // Mid-month timestamp: 2026-06-10T12:00:00Z (day 10 of 30-day month)
    const now = Date.UTC(2026, 5, 10, 12, 0, 0);
    await repo.setBudget("user-burn", { monthlyBudgetUsd: 20, alertThresholdPct: 80 });
    await repo.recordUsageEvent("user-burn", {
      source: "chat",
      modelId: "claude-opus-5.5",
      providerId: "anthropic",
      inputTokens: 100_000,
      outputTokens: 50_000,
      estimatedCostUsd: 10.0,
      createdAt: now - 3600_000,
    });

    const summary = await repo.getUsageSummary("user-burn", { days: 30, now });
    assert.ok(summary.forecast, "forecast should be returned in usage summary");
    assert.equal(summary.forecast.daysElapsedInMonth, 10);
    assert.equal(summary.forecast.daysInMonth, 30);
    assert.equal(summary.forecast.daysRemainingInMonth, 20);
    assert.equal(summary.forecast.dailyBurnRateUsd, 1.0);
    assert.equal(summary.forecast.projectedMonthEndUsd, 30.0);
    assert.equal(summary.forecast.projectedPercentOfBudget, 150);
    assert.equal(summary.forecast.willExceedBudget, true);

    // Raise budget to $50 -> projectedMonthEndUsd ($30) is under budget
    await repo.setBudget("user-burn", { monthlyBudgetUsd: 50, alertThresholdPct: 80 });
    const underBudget = await repo.getUsageSummary("user-burn", { days: 30, now });
    assert.equal(underBudget.forecast.projectedPercentOfBudget, 60);
    assert.equal(underBudget.forecast.willExceedBudget, false);
  } finally {
    db.close();
  }
});

test("UsageBudgetRepository coerces Postgres string BIGINT/FLOAT values to JS numbers", async () => {
  const createdAt = String(Date.UTC(2026, 5, 10, 10, 0, 0));
  const client = {
    prepare: () => ({
      all: async () => [],
      get: async () => undefined,
      run: async () => ({ changes: 0 }),
    }),
    all: async (sql: string) => {
      if (sql.includes("FROM usage_events")) {
        return [
          {
            source: "chat",
            model_id: "gpt-5.4",
            provider_id: "openai",
            input_tokens: "1500",
            output_tokens: "500",
            estimated_cost_usd: "0.75",
            conversation_id: "conv-pg",
            conversation_title: "PG Thread",
            created_at: createdAt,
          },
        ];
      }
      return [];
    },
    get: async (sql: string) => {
      if (sql.includes("FROM user_spend_budgets")) {
        return {
          user_id: "u-pg",
          monthly_budget_usd: "40.5",
          alert_threshold_pct: "75",
          hard_cap_enabled: "1",
          auto_downgrade_enabled: "0",
          fallback_model_id: null,
          updated_at: createdAt,
        };
      }
      if (sql.includes("SUM(estimated_cost_usd)")) {
        return { total: "12.25" };
      }
      return undefined;
    },
    run: async () => ({ changes: 1 }),
    transaction: (op: unknown) => Object.assign(async () => op, { immediate: async () => op }),
  } as unknown as import("../../../platform/database/databaseClient.js").DatabaseClient;

  const repo = new UsageBudgetRepository(client);
  const summary = await repo.getUsageSummary("u-pg", {
    days: 30,
    now: Date.UTC(2026, 5, 10, 12, 0, 0),
  });
  assert.equal(summary.budget.monthlyBudgetUsd, 40.5);
  assert.equal(summary.budget.hardCapEnabled, true);
  assert.equal(summary.budget.autoDowngradeEnabled, false);
  assert.equal(summary.totalInputTokens, 1500);
  assert.equal(summary.totalOutputTokens, 500);
  assert.equal(summary.totalCostUsd, 0.75);
  assert.equal(summary.alert.monthlySpendUsd, 12.25);
});
