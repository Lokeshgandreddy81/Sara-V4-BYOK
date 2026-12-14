import type { ProviderId } from "@charan-interiors/contracts";
import { resolveCatalogModelPricing, type ModelPricingRates } from "./swarmModelTier.js";

export const DEFAULT_MAX_RUN_TOKENS = 250_000;
export const DEFAULT_MAX_RUN_COST_USD = 2.0;

export interface SpecialistUsage {
  inputTokens?: number | undefined;
  outputTokens?: number | undefined;
  totalTokens?: number | undefined;
  billedCostUsd?: number | undefined;
}

export type SpecialistBudgetTarget =
  | string
  | {
      modelId: string;
      catalogModelId?: string | undefined;
      providerId?: ProviderId | undefined;
    };

export interface SpecialistBudgetOptions {
  hardDollarMode?: boolean | undefined;
  requestUnknownRateBound?:
    | ((target: {
        modelId: string;
        catalogModelId?: string;
        providerId?: ProviderId;
      }) => Promise<ModelPricingRates | null> | ModelPricingRates | null)
    | undefined;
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
  const billedCostUsd =
    typeof usage.billedCostUsd === "number" &&
    Number.isFinite(usage.billedCostUsd) &&
    usage.billedCostUsd >= 0
      ? usage.billedCostUsd
      : undefined;
  return totalTokens > 0
    ? {
        inputTokens,
        outputTokens,
        totalTokens,
        ...(billedCostUsd !== undefined ? { billedCostUsd } : {}),
      }
    : null;
}

function normalizeTarget(target: SpecialistBudgetTarget): {
  modelId: string;
  catalogModelId?: string;
  providerId?: ProviderId;
} {
  if (typeof target === "string") return { modelId: target };
  return {
    modelId: target.modelId,
    ...(target.catalogModelId ? { catalogModelId: target.catalogModelId } : {}),
    ...(target.providerId ? { providerId: target.providerId } : {}),
  };
}

function isValidBound(bound: unknown): bound is ModelPricingRates {
  if (!bound || typeof bound !== "object") return false;
  const candidate = bound as Record<string, unknown>;
  return (
    typeof candidate["inputUsdPerMillion"] === "number" &&
    Number.isFinite(candidate["inputUsdPerMillion"]) &&
    candidate["inputUsdPerMillion"] >= 0 &&
    typeof candidate["outputUsdPerMillion"] === "number" &&
    Number.isFinite(candidate["outputUsdPerMillion"]) &&
    candidate["outputUsdPerMillion"] >= 0
  );
}

// Output allocations are shared by all in-flight children. Input and reasoning tokens
// are known only on receipt, so admission cannot guarantee an exact provider invoice.
export function createSpecialistBudget(
  remaining: () => { tokens: number; usd: number },
  options?: SpecialistBudgetOptions
) {
  let reservedTokens = 0;
  let reservedUsd = 0;
  return async function run<T extends { usage?: SpecialistUsage | null | undefined }>(
    target: SpecialistBudgetTarget,
    requested: number,
    record: (usage: SpecialistUsage, resolvedBound?: ModelPricingRates) => void,
    invoke: (
      maxOutputTokens: number,
      reserveModelCall: ReserveModelCall,
      resolvedBound?: ModelPricingRates
    ) => Promise<T>
  ): Promise<T> {
    const normalizedTarget = normalizeTarget(target);
    const resolution = resolveCatalogModelPricing(normalizedTarget);
    let pricing = resolution.pricing;
    let resolvedBound: ModelPricingRates | undefined;
    if (!pricing && options?.hardDollarMode) {
      const bound = options.requestUnknownRateBound
        ? await options.requestUnknownRateBound({
            modelId: normalizedTarget.modelId,
            ...((resolution.catalogModelId ?? normalizedTarget.catalogModelId)
              ? { catalogModelId: resolution.catalogModelId ?? normalizedTarget.catalogModelId }
              : {}),
            ...((resolution.providerId ?? normalizedTarget.providerId)
              ? { providerId: resolution.providerId ?? normalizedTarget.providerId }
              : {}),
          })
        : null;
      if (!isValidBound(bound)) {
        const label = normalizedTarget.providerId
          ? `${normalizedTarget.providerId}/${normalizedTarget.modelId}`
          : normalizedTarget.modelId;
        throw new Error(
          `Hard-dollar budget mode stopped: rate for unpriced model '${label}' is unknown and no bound was provided.`
        );
      }
      pricing = bound;
      resolvedBound = bound;
    }

    const rate = pricing ? pricing.outputUsdPerMillion / 1_000_000 : 0;
    const reserve: ReserveModelCall = (limit) => {
      const available = remaining();
      const usd = available.usd - reservedUsd;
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
          if (usage) record(usage, resolvedBound);
        },
      };
    };

    // Single-call integrations return aggregate usage. Tool loops transfer their
    // initial allocation to per-attempt reservations and report usage exactly once.
    const initial = reserve(requested);
    let result: T | undefined;
    try {
      result = await invoke(
        initial.maxOutputTokens,
        (limit) => {
          initial.finish();
          return reserve(Math.min(requested, limit));
        },
        resolvedBound
      );
      return result;
    } finally {
      initial.finish(result?.usage);
    }
  };
}
