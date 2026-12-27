import type { ProviderId } from "@charan-interiors/contracts";
import {
  UsageBudgetRepository,
  type UsageEventInput,
} from "../repositories/usageBudgetRepository.js";
import type { CallCostAccounting } from "./swarmModelTier.js";

/** What was used of one model. */
export interface ModelUsage {
  modelId: string;
  providerId: ProviderId;
  inputTokens: number;
  outputTokens: number;
  /** Left out when the price of the model is not known. */
  estimatedCostUsd?: number;
}

/** Adds up model calls, each model by itself. */
export function createUsageTally() {
  const byModel = new Map<string, ModelUsage>();
  return {
    add(providerId: ProviderId, call: CallCostAccounting): void {
      const key = `${providerId}/${call.modelId}`;
      const used = byModel.get(key);
      const costUsd = call.billedCostUsd ?? call.estimatedCostUsd;
      byModel.set(key, {
        modelId: call.modelId,
        providerId,
        inputTokens: (used?.inputTokens ?? 0) + call.usage.inputTokens,
        outputTokens: (used?.outputTokens ?? 0) + call.usage.outputTokens,
        ...(costUsd === undefined
          ? {}
          : { estimatedCostUsd: (used?.estimatedCostUsd ?? 0) + costUsd }),
      });
    },
    list: (): ModelUsage[] => [...byModel.values()],
  };
}

/** Counts model calls toward the user's spending, which the monthly limit is checked against. */
export async function recordModelUsage(
  userId: string,
  usage: readonly ModelUsage[],
  event: Pick<UsageEventInput, "source" | "conversationId">
): Promise<void> {
  const repository = new UsageBudgetRepository();
  for (const model of usage) {
    // The work is done whether or not it can be counted.
    await repository.recordUsageEvent(userId, { ...model, ...event }).catch(() => undefined);
  }
}
