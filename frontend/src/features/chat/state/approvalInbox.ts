import type { WorkspaceApprovalItem } from "@charan-interiors/contracts";

/** Formats recorded usage/cost data without inventing unrecorded prices. */
export function formatApprovalSpend(spend: WorkspaceApprovalItem["spend"]): string {
  if (!spend) return "Unpriced";
  const tokens =
    spend.usage?.totalTokens !== undefined
      ? `${spend.usage.totalTokens.toLocaleString()} tok`
      : null;
  if (typeof spend.billedCostUsd === "number") {
    const cost = `$${spend.billedCostUsd.toFixed(4)} billed`;
    return tokens ? `${cost} · ${tokens}` : cost;
  }
  if (typeof spend.estimatedCostUsd === "number") {
    const cost = `~$${spend.estimatedCostUsd.toFixed(4)}`;
    return tokens ? `${cost} · ${tokens}` : cost;
  }
  if (tokens) return `${tokens} · Unpriced`;
  return "Unpriced";
}

/** Formats only the provider and model already recorded on the run or child. */
export function formatApprovalDestination(
  item: Pick<WorkspaceApprovalItem, "providerId" | "modelId">
): string {
  if (item.providerId && item.modelId) return `${item.providerId} · ${item.modelId}`;
  if (item.providerId) return item.providerId;
  if (item.modelId) return item.modelId;
  return "Unknown provider";
}
