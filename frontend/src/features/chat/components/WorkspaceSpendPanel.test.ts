import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { WorkspaceSpendDashboard } from "@charan-interiors/contracts";
import { WorkspaceSpendPanel } from "./WorkspaceSpendPanel";
import { formatSpendBounds, formatSpendEntryAmount, formatSpendUsd } from "../state/workspaceSpend";

test("WorkspaceSpendPanel omits itself when there are no runs and never invents bounds", () => {
  const empty: WorkspaceSpendDashboard = {
    ownerId: "owner",
    totals: {
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      unpricedTokens: 0,
      runsCount: 0,
      measuredRunsCount: 0,
      unpricedRunsCount: 0,
      activeRunsCount: 0,
    },
    entries: [],
  };
  assert.equal(
    renderToStaticMarkup(React.createElement(WorkspaceSpendPanel, { spend: empty })),
    ""
  );
  assert.equal(formatSpendBounds(undefined), null);
});

test("WorkspaceSpendPanel renders recorded totals, Unpriced fallback, and default vs configured bounds", () => {
  const unconfigured: WorkspaceSpendDashboard = {
    ownerId: "owner",
    totals: {
      inputTokens: 400,
      outputTokens: 100,
      totalTokens: 500,
      unpricedTokens: 500,
      runsCount: 1,
      measuredRunsCount: 1,
      unpricedRunsCount: 1,
      activeRunsCount: 0,
    },
    bounds: {
      hardDollarMode: false,
      maxRunCostUsd: 2.0,
      costSource: "default",
      maxRunTokens: 250_000,
      tokensSource: "default",
    },
    entries: [
      {
        id: "r1",
        conversationId: "c1",
        conversationTitle: "Local test",
        projectId: null,
        role: "Researcher",
        status: "completed",
        usage: { inputTokens: 400, outputTokens: 100, totalTokens: 500 },
        pricingStatus: "unpriced",
        unpricedTokens: 500,
        updatedAt: 100,
        deepLink: "/chat?conversation=c1&child=r1",
      },
    ],
  };

  const htmlUnconfigured = renderToStaticMarkup(
    React.createElement(WorkspaceSpendPanel, { spend: unconfigured })
  );
  assert.match(htmlUnconfigured, /500 tok/);
  assert.match(htmlUnconfigured, /Unpriced/);
  assert.match(htmlUnconfigured, /workspace-spend-bounds/);
  assert.match(htmlUnconfigured, /\$2\.00\/run \(Default limit\)/);
  assert.match(htmlUnconfigured, /250,000 tok\/run \(Default limit\)/);
  assert.match(htmlUnconfigured, /Workspace defaults; individual runs/);
  assert.doesNotMatch(htmlUnconfigured, /workspace-spend-billed-usd/);

  const configured: WorkspaceSpendDashboard = {
    ownerId: "owner",
    totals: {
      inputTokens: 1000,
      outputTokens: 250,
      totalTokens: 1250,
      unpricedTokens: 0,
      estimatedCostUsd: 0.0042,
      billedCostUsd: 0.005,
      runsCount: 1,
      measuredRunsCount: 1,
      unpricedRunsCount: 0,
      activeRunsCount: 1,
    },
    bounds: {
      hardDollarMode: true,
      maxRunCostUsd: 1.5,
      costSource: "configured",
      maxRunTokens: 120000,
      tokensSource: "configured",
    },
    entries: [
      {
        id: "r2",
        conversationId: "c2",
        conversationTitle: "Build",
        projectId: "p1",
        role: "Implementer",
        status: "running",
        providerId: "anthropic",
        modelId: "claude-sonnet-5.5",
        usage: { inputTokens: 1000, outputTokens: 250, totalTokens: 1250 },
        pricingStatus: "estimated",
        estimatedCostUsd: 0.0042,
        billedCostUsd: 0.005,
        updatedAt: 200,
        deepLink: "/chat?conversation=c2&child=r2",
      },
    ],
  };

  const htmlConfigured = renderToStaticMarkup(
    React.createElement(WorkspaceSpendPanel, { spend: configured })
  );
  assert.match(htmlConfigured, /1,250 tok/);
  assert.match(htmlConfigured, /\$0\.0042/);
  assert.match(htmlConfigured, /\$0\.0050/);
  assert.match(htmlConfigured, /workspace-spend-bounds/);
  assert.match(htmlConfigured, /Hard-dollar mode/);
  assert.match(htmlConfigured, /\$1\.50\/run \(Configured limit\)/);
  assert.match(htmlConfigured, /120,000 tok\/run \(Configured limit\)/);
  assert.equal(formatSpendUsd(undefined), "Unpriced");
  assert.equal(formatSpendEntryAmount(configured.entries[0]!), "$0.0050 billed · 1,250 tok");
});
