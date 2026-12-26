import {
  MODEL_REGISTRY,
  type ChatAgentArchetype,
  type ChatSubagentAccounting,
  type ModelMetadata,
  type ProviderId,
} from "@charan-interiors/contracts";

export const CATALOG_PRICING_VERSION = "2026-12-13";

export type SwarmModelTierPhase =
  "lead" | "synthesis" | "subagent" | "planning" | "supervision" | "verification";
export type SwarmAgentArchetype = ChatAgentArchetype;

export interface SwarmModelTierResolution {
  modelId: string;
  tier: "selected" | "fast";
  fallbackReason?: "disabled" | "not_fast_phase" | "missing_fast_model" | "invalid_fast_model";
}

const FAST_MODEL_ENV: Partial<Record<ProviderId, string>> = {
  anthropic: "SWARM_FAST_MODEL_ANTHROPIC",
  google: "SWARM_FAST_MODEL_GEMINI",
  openai: "SWARM_FAST_MODEL_OPENAI",
  custom: "SWARM_FAST_MODEL_OPENAI",
  deepseek: "SWARM_FAST_MODEL_OPENAI",
  kimi: "SWARM_FAST_MODEL_OPENAI",
  qwen: "SWARM_FAST_MODEL_OPENAI",
  xai: "SWARM_FAST_MODEL_OPENAI",
};

export function resolveSwarmModelTier(params: {
  phase: SwarmModelTierPhase;
  archetype?: SwarmAgentArchetype;
  selectedProvider: ProviderId;
  selectedModel: string;
  env: Record<string, string | undefined>;
}): SwarmModelTierResolution {
  const isFastPhase =
    params.archetype === "explorer" ||
    params.phase === "planning" ||
    params.phase === "supervision" ||
    params.phase === "verification";
  if (params.env["SWARM_MODEL_TIERING_ENABLED"]?.trim().toLowerCase() !== "true") {
    return { modelId: params.selectedModel, tier: "selected", fallbackReason: "disabled" };
  }
  if (!isFastPhase) {
    return { modelId: params.selectedModel, tier: "selected", fallbackReason: "not_fast_phase" };
  }

  const envKey = FAST_MODEL_ENV[params.selectedProvider];
  const configuredModelId = envKey ? params.env[envKey]?.trim() : undefined;
  if (!configuredModelId) {
    return {
      modelId: params.selectedModel,
      tier: "selected",
      fallbackReason: "missing_fast_model",
    };
  }

  const model = MODEL_REGISTRY[configuredModelId];
  if (
    params.selectedModel === "custom-model" ||
    !model ||
    model.provider !== params.selectedProvider ||
    model.isChatModel !== true ||
    model.catalogStatus !== "verified"
  ) {
    return {
      modelId: params.selectedModel,
      tier: "selected",
      fallbackReason: "invalid_fast_model",
    };
  }
  return { modelId: configuredModelId, tier: "fast" };
}

export function isUnsupportedSwarmTierModelError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /UNKNOWN_MODEL:|MODEL_NOT_FOUND|PROVIDER_UNSUPPORTED|(?:model|provider).{0,100}(?:not found|unsupported|not supported|does not support|does not exist)|(?:not found|unsupported|not supported|does not support|does not exist).{0,100}(?:model|provider)/i.test(
    message
  );
}

/**
 * Resolves a verified, tool-capable sibling model on the same BYOK provider for automatic
 * failover when the primary model hits persistent rate limits (429) or outages (5xx).
 */
export function resolveSameProviderFallbackModel(params: {
  currentModelId: string;
  provider: ProviderId;
}): string | null {
  if (!params.currentModelId || params.currentModelId === "custom-model") {
    return null;
  }
  const currentEntry =
    MODEL_REGISTRY[params.currentModelId] ??
    Object.values(MODEL_REGISTRY).find((m) => m.upstreamModelId === params.currentModelId);
  const currentUpstream = currentEntry?.upstreamModelId ?? params.currentModelId;

  const candidates = Object.values(MODEL_REGISTRY)
    .filter(
      (model) =>
        model.provider === params.provider &&
        model.isChatModel === true &&
        model.catalogStatus === "verified" &&
        model.supportsTools !== false &&
        model.id !== params.currentModelId &&
        model.upstreamModelId !== currentUpstream
    )
    .sort(
      (a, b) => (a.pricing?.inputUsdPerMillion ?? 999) - (b.pricing?.inputUsdPerMillion ?? 999)
    );

  if (candidates.length === 0) return null;
  const preferred =
    candidates.find((m) => /flash|haiku|mini|fast/i.test(m.id) || m.tag === "Fast") ??
    candidates[0]!;
  // Return the catalog id: callers re-resolve credentials via MODEL_REGISTRY, which rejects
  // upstream ids as UNKNOWN_MODEL.
  return preferred.id;
}

export interface ModelPricingRates {
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
}

export interface CatalogModelPricingResolution {
  providerId?: ProviderId;
  catalogModelId?: string;
  upstreamModelId: string;
  pricing?: ModelPricingRates;
  pricingStatus: "estimated" | "unpriced";
  pricingVersion?: string;
  ambiguous?: boolean;
}

export interface CallCostAccounting {
  modelId: string;
  providerId?: ProviderId;
  catalogModelId?: string;
  usage: { inputTokens: number; outputTokens: number; totalTokens: number };
  pricingStatus: "estimated" | "unpriced";
  pricingVersion?: string;
  estimatedCostUsd?: number;
  unpricedTokens: number;
  billedCostUsd?: number;
}

function isValidPricingRates(pricing: unknown): pricing is ModelPricingRates {
  if (!pricing || typeof pricing !== "object") return false;
  const candidate = pricing as Record<string, unknown>;
  return (
    typeof candidate["inputUsdPerMillion"] === "number" &&
    Number.isFinite(candidate["inputUsdPerMillion"]) &&
    candidate["inputUsdPerMillion"] >= 0 &&
    typeof candidate["outputUsdPerMillion"] === "number" &&
    Number.isFinite(candidate["outputUsdPerMillion"]) &&
    candidate["outputUsdPerMillion"] >= 0
  );
}

interface CatalogModelQuery {
  modelId: string;
  catalogModelId?: string | undefined;
  providerId?: ProviderId | undefined;
}

/** Finds a model in Sara's catalog, never one that another provider offers under the same name. */
export function findCatalogModel(params: CatalogModelQuery): {
  model?: ModelMetadata;
  /** Several providers offer this name, and nothing says which one is meant. */
  ambiguous: boolean;
} {
  const modelId = params.modelId.trim();
  const catalogModelId = params.catalogModelId?.trim();
  let entry = catalogModelId ? MODEL_REGISTRY[catalogModelId] : undefined;
  if (entry && params.providerId && entry.provider !== params.providerId) {
    entry = undefined;
  }
  if (!entry) {
    const direct = MODEL_REGISTRY[modelId];
    if (direct && (!params.providerId || direct.provider === params.providerId)) {
      entry = direct;
    }
  }
  let ambiguous = false;
  if (!entry && params.providerId) {
    const providerMatches = Object.values(MODEL_REGISTRY).filter(
      (model) => model.provider === params.providerId && model.upstreamModelId === modelId
    );
    entry =
      providerMatches.find((model) => model.isChatModel && isValidPricingRates(model.pricing)) ??
      providerMatches.find((model) => model.isChatModel) ??
      providerMatches[0];
  } else if (!entry) {
    const upstreamMatches = Object.values(MODEL_REGISTRY).filter(
      (model) => model.upstreamModelId === modelId
    );
    const providers = new Set(upstreamMatches.map((model) => model.provider));
    if (providers.size === 1) {
      entry =
        upstreamMatches.find((model) => model.isChatModel && isValidPricingRates(model.pricing)) ??
        upstreamMatches.find((model) => model.isChatModel) ??
        upstreamMatches[0];
    } else if (providers.size > 1) {
      ambiguous = true;
    }
  }
  return { ...(entry ? { model: entry } : {}), ambiguous };
}

export function resolveCatalogModelPricing(
  params: CatalogModelQuery
): CatalogModelPricingResolution {
  const modelId = params.modelId.trim();
  const catalogModelId = params.catalogModelId?.trim();
  const { model: entry, ambiguous } = findCatalogModel(params);
  if (entry) {
    const priced = isValidPricingRates(entry.pricing);
    return {
      providerId: entry.provider,
      catalogModelId: entry.id,
      upstreamModelId: entry.upstreamModelId,
      ...(priced ? { pricing: { ...entry.pricing! } } : {}),
      pricingStatus: priced ? "estimated" : "unpriced",
      pricingVersion: entry.reviewedAt ?? CATALOG_PRICING_VERSION,
    };
  }

  return {
    ...(params.providerId ? { providerId: params.providerId } : {}),
    ...(catalogModelId ? { catalogModelId } : {}),
    upstreamModelId: modelId,
    pricingStatus: "unpriced",
    ...(ambiguous ? { ambiguous: true } : {}),
  };
}

export function calculateCallCostAccounting(params: {
  modelId: string;
  catalogModelId?: string | undefined;
  providerId?: ProviderId | undefined;
  inputTokens?: number | undefined;
  outputTokens?: number | undefined;
  totalTokens?: number | undefined;
  billedCostUsd?: number | undefined;
  rateBound?: ModelPricingRates | undefined;
}): CallCostAccounting {
  const inputTokens =
    typeof params.inputTokens === "number" && Number.isFinite(params.inputTokens)
      ? Math.max(0, Math.round(params.inputTokens))
      : 0;
  const outputTokens =
    typeof params.outputTokens === "number" && Number.isFinite(params.outputTokens)
      ? Math.max(0, Math.round(params.outputTokens))
      : 0;
  const rawTotal =
    typeof params.totalTokens === "number" && Number.isFinite(params.totalTokens)
      ? Math.max(0, Math.round(params.totalTokens))
      : 0;
  const totalTokens = Math.max(inputTokens + outputTokens, rawTotal);

  const resolution = resolveCatalogModelPricing({
    modelId: params.modelId,
    catalogModelId: params.catalogModelId,
    providerId: params.providerId,
  });
  const effectivePricing =
    resolution.pricing ?? (isValidPricingRates(params.rateBound) ? params.rateBound : undefined);
  const pricingVersion =
    resolution.pricingVersion ?? (effectivePricing ? "caller-bound" : undefined);
  const estimatedCostUsd = effectivePricing
    ? Number(
        (
          (inputTokens / 1_000_000) * effectivePricing.inputUsdPerMillion +
          (outputTokens / 1_000_000) * effectivePricing.outputUsdPerMillion
        ).toFixed(6)
      )
    : undefined;
  const pricingStatus = estimatedCostUsd !== undefined ? "estimated" : "unpriced";
  const unpricedTokens = pricingStatus === "unpriced" ? totalTokens : 0;
  const billedCostUsd =
    typeof params.billedCostUsd === "number" &&
    Number.isFinite(params.billedCostUsd) &&
    params.billedCostUsd >= 0
      ? Number(params.billedCostUsd.toFixed(6))
      : undefined;

  return {
    modelId: params.modelId,
    ...(resolution.providerId ? { providerId: resolution.providerId } : {}),
    ...(resolution.catalogModelId ? { catalogModelId: resolution.catalogModelId } : {}),
    usage: { inputTokens, outputTokens, totalTokens },
    pricingStatus,
    ...(pricingVersion ? { pricingVersion } : {}),
    ...(estimatedCostUsd !== undefined ? { estimatedCostUsd } : {}),
    unpricedTokens,
    ...(billedCostUsd !== undefined ? { billedCostUsd } : {}),
  };
}

export function accumulateSubagentAccounting(
  prev: ChatSubagentAccounting | undefined,
  call: CallCostAccounting
): ChatSubagentAccounting {
  const inputTokens = (prev?.usage?.inputTokens ?? 0) + call.usage.inputTokens;
  const outputTokens = (prev?.usage?.outputTokens ?? 0) + call.usage.outputTokens;
  const totalTokens = (prev?.usage?.totalTokens ?? 0) + call.usage.totalTokens;
  const unpricedTokens = (prev?.unpricedTokens ?? 0) + call.unpricedTokens;
  const hasEstimated = prev?.estimatedCostUsd !== undefined || call.estimatedCostUsd !== undefined;
  const estimatedCostUsd = hasEstimated
    ? Number(((prev?.estimatedCostUsd ?? 0) + (call.estimatedCostUsd ?? 0)).toFixed(6))
    : undefined;
  const pricingStatus: ChatSubagentAccounting["pricingStatus"] =
    unpricedTokens > 0 && estimatedCostUsd !== undefined
      ? "partial"
      : unpricedTokens > 0
        ? "unpriced"
        : estimatedCostUsd !== undefined
          ? "estimated"
          : (prev?.pricingStatus ?? call.pricingStatus);
  const hadPriorUsage = Boolean(prev?.usage && prev.usage.totalTokens > 0);
  const canAggregateBilled =
    call.billedCostUsd !== undefined && (!hadPriorUsage || prev?.billedCostUsd !== undefined);
  const billedCostUsd = canAggregateBilled
    ? Number(((prev?.billedCostUsd ?? 0) + call.billedCostUsd!).toFixed(6))
    : undefined;
  const providerId = call.providerId ?? prev?.providerId;
  const catalogModelId = call.catalogModelId ?? prev?.catalogModelId;
  const pricingVersion = call.pricingVersion ?? prev?.pricingVersion;

  return {
    modelId: call.modelId || prev?.modelId,
    ...(providerId ? { providerId } : {}),
    ...(catalogModelId ? { catalogModelId } : {}),
    usage: { inputTokens, outputTokens, totalTokens },
    pricingStatus,
    ...(pricingVersion ? { pricingVersion } : {}),
    ...(estimatedCostUsd !== undefined ? { estimatedCostUsd } : {}),
    unpricedTokens,
    ...(billedCostUsd !== undefined ? { billedCostUsd } : {}),
  };
}

/**
 * Estimates cumulative USD cost for a run from token usage and MODEL_REGISTRY pricing.
 */
export function estimateRunCostUsd(params: {
  modelId: string;
  catalogModelId?: string | undefined;
  providerId?: ProviderId | undefined;
  inputTokens: number;
  outputTokens: number;
}): number {
  return calculateCallCostAccounting(params).estimatedCostUsd ?? 0;
}
