import { estimateRunCostUsd } from "./swarmModelTier.js";

export interface SpecialistUsage {
  inputTokens?: number | undefined;
  outputTokens?: number | undefined;
  totalTokens?: number | undefined;
}

export type ReserveModelCall = (requested: number) => {
  maxOutputTokens: number;
  finish: (usage?: SpecialistUsage | null) => void;
};

export function normalizeSpecialistUsage(usage?: SpecialistUsage | null) {
  if (!usage) return null;
  const inputTokens = Math.max(0, usage.inputTokens ?? 0);
  const outputTokens = Math.max(0, usage.outputTokens ?? 0);
  const totalTokens = Math.max(inputTokens + outputTokens, usage.totalTokens ?? 0);
  return totalTokens > 0 ? { inputTokens, outputTokens, totalTokens } : null;
}

// Output allocations are shared by all in-flight children. Input and reasoning tokens
// are known only on receipt, so admission cannot guarantee an exact provider invoice.
export function createSpecialistBudget(remaining: () => { tokens: number; usd: number }) {
  let reservedTokens = 0;
  let reservedUsd = 0;
  return async function run<T extends { usage?: SpecialistUsage | null | undefined }>(
    modelId: string,
    requested: number,
    record: (usage: SpecialistUsage) => void,
    invoke: (maxOutputTokens: number, reserveModelCall: ReserveModelCall) => Promise<T>
  ): Promise<T> {
    const reserve: ReserveModelCall = (limit) => {
      const available = remaining();
      const usd = available.usd - reservedUsd;
      const rate =
        estimateRunCostUsd({ modelId, inputTokens: 0, outputTokens: 1_000_000 }) / 1_000_000;
      const tokens = Math.floor(
        Math.min(limit, available.tokens - reservedTokens, rate > 0 ? usd / rate : Infinity)
      );
      if (usd <= 0 || !Number.isFinite(tokens) || tokens < 1)
        throw new Error("Run budget limit reached. No specialist capacity remains.");
      reservedTokens += tokens;
      reservedUsd += tokens * rate;
      let open = true;
      return {
        maxOutputTokens: tokens,
        finish(usage) {
          if (!open) return;
          open = false;
          reservedTokens -= tokens;
          reservedUsd -= tokens * rate;
          if (usage) record(usage);
        },
      };
    };

    // Single-call integrations return aggregate usage. Tool loops transfer their
    // initial allocation to per-attempt reservations and report usage exactly once.
    const initial = reserve(requested);
    let result: T | undefined;
    try {
      result = await invoke(initial.maxOutputTokens, (limit) => {
        initial.finish();
        return reserve(Math.min(requested, limit));
      });
      return result;
    } finally {
      initial.finish(result?.usage);
    }
  };
}
