import type {
  SubagentRunMetadata,
  WorkspaceSpendBounds,
  WorkspaceSpendDashboard,
  WorkspaceSpendEntry,
} from "@charan-interiors/contracts";
import type { WorkspaceSubagentRunEntry } from "../repositories/subagentRunRepository.js";
import {
  DEFAULT_MAX_RUN_COST_USD,
  DEFAULT_MAX_RUN_TOKENS,
  DEFAULT_MAX_UNPRICED_RUN_TOKENS,
} from "./specialistBudget.js";
import { accumulateSubagentAccounting } from "./swarmModelTier.js";
import { buildWorkspaceDeepLink, isFollowUpRun } from "./workspaceSessions.js";

const ACTIVE_STATUSES = new Set(["queued", "running", "idle"]);

/**
 * Returns the workspace-wide run bounds currently in effect: operator-configured
 * environment overrides when set, otherwise the shared executor/orchestrator
 * defaults. Individual runs may still override these limits.
 */
export function readConfiguredSpendBounds(
  env: Record<string, string | undefined> = process.env
): WorkspaceSpendBounds {
  const hardDollarMode = env["SWARM_HARD_DOLLAR_MODE"]?.trim().toLowerCase() === "true";

  const rawMaxCost = env["SWARM_MAX_RUN_COST_USD"]?.trim();
  const parsedMaxCost = rawMaxCost ? Number(rawMaxCost) : NaN;
  const hasConfiguredCost = Number.isFinite(parsedMaxCost) && parsedMaxCost > 0;
  const maxRunCostUsd = hasConfiguredCost ? parsedMaxCost : DEFAULT_MAX_RUN_COST_USD;
  const costSource = hasConfiguredCost ? ("configured" as const) : ("default" as const);

  const rawMaxTokens = env["SWARM_MAX_RUN_TOKENS"]?.trim();
  const parsedMaxTokens = rawMaxTokens ? Number(rawMaxTokens) : NaN;
  const hasConfiguredTokens = Number.isInteger(parsedMaxTokens) && parsedMaxTokens > 0;
  const maxRunTokens = hasConfiguredTokens ? parsedMaxTokens : DEFAULT_MAX_RUN_TOKENS;
  const tokensSource = hasConfiguredTokens ? ("configured" as const) : ("default" as const);

  return {
    hardDollarMode,
    maxRunCostUsd,
    costSource,
    maxRunTokens,
    tokensSource,
    ...(hasConfiguredTokens ? {} : { maxUnpricedRunTokens: DEFAULT_MAX_UNPRICED_RUN_TOKENS }),
  };
}

function roundUsd(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

/** What an agent cost, together with a reply that it gave the user afterwards. */
function withReply(agent: SubagentRunMetadata, reply: SubagentRunMetadata): SubagentRunMetadata {
  const { usage, pricingStatus, estimatedCostUsd, unpricedTokens = 0 } = reply;
  if (!usage || (pricingStatus !== "estimated" && pricingStatus !== "unpriced")) return agent;
  const call = {
    modelId: agent.modelId ?? "",
    usage,
    pricingStatus,
    unpricedTokens,
    ...(estimatedCostUsd !== undefined ? { estimatedCostUsd } : {}),
  };
  return { ...agent, ...accumulateSubagentAccounting(agent, call) };
}

export function buildWorkspaceSpendDashboard(
  rawEntries: readonly WorkspaceSubagentRunEntry[],
  options: {
    ownerId: string;
    env?: Record<string, string | undefined>;
    limit?: number;
  }
): WorkspaceSpendDashboard {
  const rootEntries = rawEntries
    .filter((entry) => !isFollowUpRun(entry.run))
    .sort((a, b) => b.run.updatedAt - a.run.updatedAt);
  const replies = rawEntries.filter(({ run }) => isFollowUpRun(run)).map(({ run }) => run);

  let inputTokens = 0;
  let outputTokens = 0;
  let totalTokens = 0;
  let unpricedTokens = 0;
  let estimatedCostSum = 0;
  let hasEstimatedCost = false;
  let billedCostSum = 0;
  let hasBilledCost = false;
  let measuredRunsCount = 0;
  let unpricedRunsCount = 0;
  let activeRunsCount = 0;

  const entries: WorkspaceSpendEntry[] = [];

  for (const entry of rootEntries) {
    const { run } = entry;
    const meta = replies
      .filter((reply) => reply.parentAgentId === run.id)
      .reduce((sum, reply) => withReply(sum, reply.metadata), run.metadata);

    if (ACTIVE_STATUSES.has(run.status)) {
      activeRunsCount += 1;
    }

    if (meta.usage) {
      inputTokens += meta.usage.inputTokens;
      outputTokens += meta.usage.outputTokens;
      totalTokens += meta.usage.totalTokens;
    }

    const entryUnpricedTokens =
      meta.unpricedTokens !== undefined
        ? meta.unpricedTokens
        : meta.pricingStatus === "unpriced" && meta.usage
          ? meta.usage.totalTokens
          : 0;
    unpricedTokens += entryUnpricedTokens;

    if (meta.estimatedCostUsd !== undefined && Number.isFinite(meta.estimatedCostUsd)) {
      estimatedCostSum += meta.estimatedCostUsd;
      hasEstimatedCost = true;
    }

    if (meta.billedCostUsd !== undefined && Number.isFinite(meta.billedCostUsd)) {
      billedCostSum += meta.billedCostUsd;
      hasBilledCost = true;
    }

    const hasMeasurement =
      meta.usage !== undefined ||
      meta.estimatedCostUsd !== undefined ||
      meta.billedCostUsd !== undefined;
    if (hasMeasurement) {
      measuredRunsCount += 1;
    }

    const isUnpricedRun =
      meta.pricingStatus === "unpriced" ||
      (meta.usage !== undefined &&
        meta.estimatedCostUsd === undefined &&
        meta.billedCostUsd === undefined);
    if (isUnpricedRun) {
      unpricedRunsCount += 1;
    }

    entries.push({
      id: run.id,
      conversationId: run.conversationId,
      conversationTitle: entry.conversationTitle,
      projectId: entry.projectId,
      role: run.role,
      status: run.status,
      ...(meta.providerId ? { providerId: meta.providerId } : {}),
      ...(meta.modelId ? { modelId: meta.modelId } : {}),
      ...(meta.catalogModelId ? { catalogModelId: meta.catalogModelId } : {}),
      ...(meta.usage ? { usage: meta.usage } : {}),
      ...(meta.pricingStatus ? { pricingStatus: meta.pricingStatus } : {}),
      ...(meta.pricingVersion ? { pricingVersion: meta.pricingVersion } : {}),
      ...(meta.estimatedCostUsd !== undefined ? { estimatedCostUsd: meta.estimatedCostUsd } : {}),
      ...(meta.unpricedTokens !== undefined ? { unpricedTokens: meta.unpricedTokens } : {}),
      ...(meta.billedCostUsd !== undefined ? { billedCostUsd: meta.billedCostUsd } : {}),
      updatedAt: run.updatedAt,
      deepLink: buildWorkspaceDeepLink({
        conversationId: run.conversationId,
        parentRunId: run.parentRunId,
        childId: run.id,
      }),
    });
  }

  const bounds = readConfiguredSpendBounds(options.env);
  const cappedEntries =
    options.limit !== undefined && options.limit >= 0 ? entries.slice(0, options.limit) : entries;

  return {
    ownerId: options.ownerId,
    totals: {
      inputTokens,
      outputTokens,
      totalTokens,
      unpricedTokens,
      ...(hasEstimatedCost ? { estimatedCostUsd: roundUsd(estimatedCostSum) } : {}),
      ...(hasBilledCost ? { billedCostUsd: roundUsd(billedCostSum) } : {}),
      runsCount: rootEntries.length,
      measuredRunsCount,
      unpricedRunsCount,
      activeRunsCount,
    },
    ...(bounds ? { bounds } : {}),
    entries: cappedEntries,
  };
}
