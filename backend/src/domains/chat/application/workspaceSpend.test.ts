import test from "node:test";
import assert from "node:assert/strict";
import { buildWorkspaceSpendDashboard, readConfiguredSpendBounds } from "./workspaceSpend.js";
import type { WorkspaceSubagentRunEntry } from "../repositories/subagentRunRepository.js";

function makeEntry(
  overrides: Partial<WorkspaceSubagentRunEntry["run"]> & {
    conversationTitle?: string;
    projectId?: string | null;
  }
): WorkspaceSubagentRunEntry {
  const { conversationTitle = "Audit chat", projectId = "proj-1", ...runOverrides } = overrides;
  return {
    conversationTitle,
    projectId,
    run: {
      id: "sub-1",
      userId: "user-1",
      conversationId: "conv-1",
      parentRunId: "run-1",
      parentAgentId: null,
      role: "Implementer",
      typeName: "implementer",
      objective: "Update parser",
      status: "completed",
      cancelRequested: false,
      toolEvents: [],
      messages: [],
      metadata: {},
      summary: null,
      error: null,
      startedAt: 1_000,
      updatedAt: 2_000,
      finishedAt: 2_000,
      ...runOverrides,
    },
  };
}

const DEFAULT_TOKEN_BOUNDS = {
  maxRunTokens: 3_000_000,
  tokensSource: "default",
  maxUnpricedRunTokens: 250_000,
} as const;

test("readConfiguredSpendBounds returns effective defaults when unset and configured values when set", () => {
  assert.deepEqual(readConfiguredSpendBounds({}), {
    hardDollarMode: false,
    maxRunCostUsd: 2.0,
    costSource: "default",
    ...DEFAULT_TOKEN_BOUNDS,
  });
  assert.deepEqual(
    readConfiguredSpendBounds({
      SWARM_HARD_DOLLAR_MODE: "false",
      SWARM_MAX_RUN_COST_USD: "0",
      SWARM_MAX_RUN_TOKENS: "-10",
    }),
    {
      hardDollarMode: false,
      maxRunCostUsd: 2.0,
      costSource: "default",
      ...DEFAULT_TOKEN_BOUNDS,
    }
  );
  assert.deepEqual(
    readConfiguredSpendBounds({
      SWARM_HARD_DOLLAR_MODE: "true",
      SWARM_MAX_RUN_COST_USD: "3.5",
      SWARM_MAX_RUN_TOKENS: "120000",
    }),
    {
      hardDollarMode: true,
      maxRunCostUsd: 3.5,
      costSource: "configured",
      maxRunTokens: 120000,
      tokensSource: "configured",
    }
  );
  assert.deepEqual(
    readConfiguredSpendBounds({
      SWARM_MAX_RUN_COST_USD: "5",
    }),
    {
      hardDollarMode: false,
      maxRunCostUsd: 5,
      costSource: "configured",
      ...DEFAULT_TOKEN_BOUNDS,
    }
  );
});

test("buildWorkspaceSpendDashboard aggregates recorded usage, estimated, billed, and unpriced tokens", () => {
  const dashboard = buildWorkspaceSpendDashboard(
    [
      makeEntry({
        id: "sub-1",
        updatedAt: 3_000,
        status: "running",
        metadata: {
          providerId: "openai",
          modelId: "gpt-5",
          usage: { inputTokens: 1_000, outputTokens: 500, totalTokens: 1_500 },
          pricingStatus: "estimated",
          estimatedCostUsd: 0.015,
          billedCostUsd: 0.012,
        },
      }),
      makeEntry({
        id: "sub-2",
        updatedAt: 2_000,
        status: "completed",
        metadata: {
          providerId: "anthropic",
          modelId: "claude-sonnet-5.5",
          usage: { inputTokens: 400, outputTokens: 200, totalTokens: 600 },
          pricingStatus: "unpriced",
        },
      }),
      makeEntry({
        id: "followup-1",
        updatedAt: 4_000,
        metadata: {
          usage: { inputTokens: 999, outputTokens: 999, totalTokens: 1_998 },
          estimatedCostUsd: 9.99,
        },
      }),
    ],
    { ownerId: "user-1", env: {}, limit: 1 }
  );

  assert.deepEqual(dashboard.bounds, {
    hardDollarMode: false,
    maxRunCostUsd: 2.0,
    costSource: "default",
    ...DEFAULT_TOKEN_BOUNDS,
  });
  assert.deepEqual(dashboard.totals, {
    inputTokens: 1_400,
    outputTokens: 700,
    totalTokens: 2_100,
    unpricedTokens: 600,
    estimatedCostUsd: 0.015,
    billedCostUsd: 0.012,
    runsCount: 2,
    measuredRunsCount: 2,
    unpricedRunsCount: 1,
    activeRunsCount: 1,
  });
  assert.equal(dashboard.entries.length, 1);
  assert.equal(dashboard.entries[0]?.id, "sub-1");
  assert.equal(dashboard.entries[0]?.deepLink, "/chat?conversation=conv-1&run=run-1&child=sub-1");
});

test("what an agent answers the user afterwards is part of its cost", () => {
  const cost = {
    usage: { inputTokens: 1_000, outputTokens: 500, totalTokens: 1_500 },
    pricingStatus: "estimated" as const,
    estimatedCostUsd: 0.01,
  };
  const { totals, entries } = buildWorkspaceSpendDashboard(
    [
      makeEntry({ metadata: { ...cost, providerId: "openai", modelId: "gpt-5" } }),
      makeEntry({
        id: "followup-1",
        parentAgentId: "sub-1",
        metadata: { ...cost, providerId: "anthropic", modelId: "claude-sonnet-5.5" },
      }),
    ],
    { ownerId: "user-1", env: {} }
  );
  assert.equal(totals.runsCount, 1);
  assert.equal(totals.totalTokens, 3_000);
  assert.equal(totals.estimatedCostUsd, 0.02);
  assert.deepEqual(
    entries.map(({ id, modelId, estimatedCostUsd }) => [id, modelId, estimatedCostUsd]),
    [["sub-1", "gpt-5", 0.02]]
  );
});

test("buildWorkspaceSpendDashboard omits estimatedCostUsd and billedCostUsd when none are recorded", () => {
  const dashboard = buildWorkspaceSpendDashboard(
    [
      makeEntry({
        id: "sub-unpriced",
        metadata: {
          usage: { inputTokens: 100, outputTokens: 50, totalTokens: 150 },
          pricingStatus: "unpriced",
        },
      }),
    ],
    { ownerId: "user-1", env: { SWARM_MAX_RUN_COST_USD: "2.0" } }
  );

  assert.equal("estimatedCostUsd" in dashboard.totals, false);
  assert.equal("billedCostUsd" in dashboard.totals, false);
  assert.equal(dashboard.totals.unpricedTokens, 150);
  assert.equal(dashboard.totals.unpricedRunsCount, 1);
  assert.deepEqual(dashboard.bounds, {
    hardDollarMode: false,
    maxRunCostUsd: 2,
    costSource: "configured",
    ...DEFAULT_TOKEN_BOUNDS,
  });
});
