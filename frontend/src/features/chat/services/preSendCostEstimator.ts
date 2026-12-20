import { getModelMeta, resolveLiveModelId } from "@charan-interiors/contracts";

/**
 * Default USD -> INR reference conversion rate for user-facing pre-send cost estimates.
 * Displayed as an approximate estimate (`~₹...`), never billed by Sara.
 */
export const DEFAULT_USD_TO_INR_RATE = 85;

/** Anthropic Haiku 100K input-token pricing cliff warning threshold. */
export const HAIKU_CLIFF_WARNING_TOKENS = 90_000;

export interface PreSendCostEstimate {
  modelId: string;
  modelName: string;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  isFree: boolean;
  hasPricing: boolean;
  estimatedUsd: number | null;
  estimatedInr: number | null;
  formattedLabel: string;
  warning?: string;
}

/** Rough fast client-side token estimate (~4 chars per token). */
export function estimateTokensFromText(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return Math.max(1, Math.ceil(trimmed.length / 4));
}

export function formatUsdMicro(usd: number): string {
  if (usd <= 0) return "$0.00";
  if (usd < 0.001) return "<$0.001";
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(3)}`;
}

export function formatInrApprox(inr: number): string {
  if (inr <= 0) return "₹0";
  if (inr < 0.1) return "<₹0.10";
  if (inr < 1) return `~₹${inr.toFixed(2)}`;
  return `~₹${inr.toFixed(1)}`;
}

/**
 * Estimates the next-turn BYOK cost in USD and INR before sending.
 */
export function estimatePreSendCost(params: {
  modelId: string;
  draftText: string;
  historyChars?: number;
  attachmentChars?: number;
  expectedOutputTokens?: number;
  usdToInrRate?: number;
}): PreSendCostEstimate {
  const resolvedId = resolveLiveModelId(params.modelId);
  const meta = getModelMeta(resolvedId);
  const totalInputChars =
    params.draftText.trim().length +
    Math.max(0, params.historyChars ?? 0) +
    Math.max(0, params.attachmentChars ?? 0);
  const estimatedInputTokens = totalInputChars > 0 ? Math.max(1, Math.ceil(totalInputChars / 4)) : 0;
  const estimatedOutputTokens = Math.max(0, Math.floor(params.expectedOutputTokens ?? 600));
  const fxRate =
    params.usdToInrRate && Number.isFinite(params.usdToInrRate) && params.usdToInrRate > 0
      ? params.usdToInrRate
      : DEFAULT_USD_TO_INR_RATE;

  if (meta.isFree || (meta.pricing?.inputUsdPerMillion === 0 && meta.pricing?.outputUsdPerMillion === 0)) {
    return {
      modelId: resolvedId,
      modelName: meta.name,
      estimatedInputTokens,
      estimatedOutputTokens,
      isFree: true,
      hasPricing: true,
      estimatedUsd: 0,
      estimatedInr: 0,
      formattedLabel: `Free · ~${estimatedInputTokens.toLocaleString()} tok`,
    };
  }

  if (!meta.pricing) {
    return {
      modelId: resolvedId,
      modelName: meta.name,
      estimatedInputTokens,
      estimatedOutputTokens,
      isFree: false,
      hasPricing: false,
      estimatedUsd: null,
      estimatedInr: null,
      formattedLabel: `~${estimatedInputTokens.toLocaleString()} tok`,
    };
  }

  const inputUsd = (estimatedInputTokens / 1_000_000) * meta.pricing.inputUsdPerMillion;
  const outputUsd = (estimatedOutputTokens / 1_000_000) * meta.pricing.outputUsdPerMillion;
  const estimatedUsd = inputUsd + outputUsd;
  const estimatedInr = estimatedUsd * fxRate;

  const isHaikuCliff =
    /haiku/i.test(resolvedId) && estimatedInputTokens >= HAIKU_CLIFF_WARNING_TOKENS;

  return {
    modelId: resolvedId,
    modelName: meta.name,
    estimatedInputTokens,
    estimatedOutputTokens,
    isFree: false,
    hasPricing: true,
    estimatedUsd,
    estimatedInr,
    formattedLabel: `${formatUsdMicro(estimatedUsd)} (${formatInrApprox(estimatedInr)}) · ~${estimatedInputTokens.toLocaleString()} tok`,
    ...(isHaikuCliff
      ? {
          warning:
            "Approaching Haiku 100K input-token pricing cliff; consider /compact to avoid a 5x rate jump.",
        }
      : {}),
  };
}
