import type {
  WorkspaceSpendBounds,
  WorkspaceSpendDashboard,
  WorkspaceSpendEntry,
} from "@charan-interiors/contracts";

export const EMPTY_WORKSPACE_SPEND_DASHBOARD: WorkspaceSpendDashboard = {
  ownerId: "",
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

export function formatSpendUsd(amount: number | undefined): string {
  if (typeof amount !== "number" || !Number.isFinite(amount)) return "Unpriced";
  if (amount > 0 && amount < 0.0001) return `$${amount.toFixed(6)}`;
  return `$${amount.toFixed(4)}`;
}

export function formatSpendTokens(tokens: number): string {
  return `${tokens.toLocaleString()} tok`;
}

export function formatSpendBounds(bounds: WorkspaceSpendBounds | undefined): string | null {
  if (!bounds) return null;
  const parts: string[] = [];
  if (bounds.hardDollarMode) parts.push("Hard-dollar mode");
  const costLabel = bounds.costSource === "configured" ? "Configured limit" : "Default limit";
  parts.push(`$${bounds.maxRunCostUsd.toFixed(2)}/run (${costLabel})`);
  const tokensLabel = bounds.tokensSource === "configured" ? "Configured limit" : "Default limit";
  parts.push(`${bounds.maxRunTokens.toLocaleString()} tok/run (${tokensLabel})`);
  if (bounds.maxUnpricedRunTokens) {
    parts.push(`${bounds.maxUnpricedRunTokens.toLocaleString()} tok/run if the price is unknown`);
  }
  return parts.join(" · ");
}

export function formatSpendDestination(
  entry: Pick<WorkspaceSpendEntry, "providerId" | "modelId">
): string {
  if (entry.providerId && entry.modelId) return `${entry.providerId} · ${entry.modelId}`;
  if (entry.providerId) return entry.providerId;
  if (entry.modelId) return entry.modelId;
  return "Unknown provider";
}

export function formatSpendEntryAmount(entry: WorkspaceSpendEntry): string {
  const tokens =
    entry.usage?.totalTokens !== undefined ? formatSpendTokens(entry.usage.totalTokens) : null;
  if (typeof entry.billedCostUsd === "number") {
    const cost = `${formatSpendUsd(entry.billedCostUsd)} billed`;
    return tokens ? `${cost} · ${tokens}` : cost;
  }
  if (typeof entry.estimatedCostUsd === "number") {
    const cost = `~${formatSpendUsd(entry.estimatedCostUsd)}`;
    return tokens ? `${cost} · ${tokens}` : cost;
  }
  if (tokens) return `${tokens} · Unpriced`;
  return "Unpriced";
}
