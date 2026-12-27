import type { ChatRequest, ProviderId } from "@charan-interiors/contracts";
import {
  findCatalogModel,
  resolveCatalogModelPricing,
  type ModelPricingRates,
} from "./swarmModelTier.js";

/** What one run may use when no limits are configured. Usually the cost decides. */
export const DEFAULT_MAX_RUN_COST_USD = 2.0;
export const DEFAULT_MAX_RUN_TOKENS = 3_000_000;
/** The cost limit can't count tokens of unknown price, so a run gets fewer of those. */
export const DEFAULT_MAX_UNPRICED_RUN_TOKENS = 250_000;

/** Specialists write their reports once this share of the run's budget is used. */
export const LOW_BUDGET_SHARE = 0.85;

/** How deeply a model thinks, as the user chose it. */
export type Effort = NonNullable<ChatRequest["effort"]>;
export const EFFORT_LEVELS: readonly Effort[] = ["Low", "Medium", "High", "Extra", "Max"];

/**
 * Room for a model to think before it writes. Providers count thinking as output, so a limit that
 * only fits the text can end a turn before its first word.
 */
export function thinkingRoomTokens(effort?: Effort, provider?: ProviderId): number {
  // OpenRouter refuses a request whose whole budget the account's credit could not cover.
  if (provider === "openrouter" || provider === "custom") return 12_288;
  if (effort === "Extra" || effort === "Max") return 61_440;
  return effort === "High" ? 28_672 : 12_288;
}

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
      /** When it is not the effort of the run. */
      effort?: Effort | undefined;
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
  /** How many calls may run at the same time, and so have to share what is left. */
  concurrentCalls?: number | undefined;
  effort?: Effort | undefined;
}

export interface RemainingBudget {
  tokens: number;
  usd: number;
  /** For a model of unknown price. The same as `tokens` when left out. */
  unpricedTokens?: number | undefined;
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

/** The output limit for a turn whose text should fit into `textTokens`. */
export function withThinkingRoom(
  target: SpecialistBudgetTarget,
  textTokens: number,
  effort?: Effort
): number {
  const normalized = normalizeTarget(target);
  const { model } = findCatalogModel(normalized);
  if (!model?.supportsReasoning) return textTokens;
  const room = thinkingRoomTokens(effort, normalized.providerId ?? model.provider);
  return Math.max(textTokens, Math.min(textTokens + room, model.maxOutputTokens ?? Infinity));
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
  remaining: () => RemainingBudget,
  options?: SpecialistBudgetOptions
) {
  const concurrentCalls = Math.max(1, options?.concurrentCalls ?? 1);
  let reservedTokens = 0;
  let reservedUsd = 0;
  /** `requested` is the room for the text. A model that thinks gets more on top. */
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
    const effort = (typeof target === "string" ? undefined : target.effort) ?? options?.effort;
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
    const affordable = (tokens: number, usd: number) =>
      Math.min(tokens, rate > 0 ? usd / rate : Infinity);
    const reserve: ReserveModelCall = (limit) => {
      const available = remaining();
      const tokensLeft = pricing
        ? available.tokens
        : Math.min(available.tokens, available.unpricedTokens ?? Infinity);
      const usd = available.usd - reservedUsd;
      // Thinking may use an equal share of what is left, so that it never costs others their turn.
      const share = affordable(tokensLeft, available.usd) / concurrentCalls;
      const wanted = Math.max(
        limit,
        Math.min(withThinkingRoom(normalizedTarget, limit, effort), share)
      );
      const tokens = Math.floor(Math.min(wanted, affordable(tokensLeft - reservedTokens, usd)));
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
