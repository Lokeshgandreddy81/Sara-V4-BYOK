import { getModelMeta, resolveLiveModelId } from "@charan-interiors/contracts";

/**
 * Default USD -> INR reference conversion rate for user-facing pre-send cost estimates.
 * Displayed as an approximate estimate (`~₹...`), never billed by Sara.
 */
export const DEFAULT_USD_TO_INR_RATE = 85;

/** Anthropic Claude tokenizer averages ~30–35% more tokens than GPT/4-char heuristics. */
export const CLAUDE_TOKENIZER_MULTIPLIER = 1.35;

/** Anthropic Haiku 100K input-token pricing cliff warning threshold. */
export const HAIKU_CLIFF_WARNING_TOKENS = 90_000;

/** OpenAI GPT-6 272K long-context pricing cliff threshold. */
export const GPT6_CLIFF_WARNING_TOKENS = 272_000;

/** Gemini 4 cache-write billing notice threshold (effective Jan 12, 2027). */
export const GEMINI4_CACHE_WRITE_NOTICE_TOKENS = 32_000;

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
  isDeepSeekPeakWindow?: boolean;
  geminiCacheWriteNotice?: boolean;
  warning?: string;
}

/**
 * DeepSeek API charges 2x during IST peak windows:
 * 06:30–09:30 IST and 11:30–15:30 IST (UTC+05:30).
 */
export function isDeepSeekIstPeakWindow(nowMs = Date.now()): boolean {
  const istMs = nowMs + 330 * 60_000;
  const d = new Date(istMs);
  const mins = d.getUTCHours() * 60 + d.getUTCMinutes();
  const inMorningPeak = mins >= 6 * 60 + 30 && mins < 9 * 60 + 30;
  const inMiddayPeak = mins >= 11 * 60 + 30 && mins < 15 * 60 + 30;
  return inMorningPeak || inMiddayPeak;
}

/** Rough fast client-side token estimate (~4 chars per token, 1.35x for Claude). */
export function estimateTokensFromText(text: string, modelId?: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const base = Math.max(1, Math.ceil(trimmed.length / 4));
  if (modelId && /claude/i.test(modelId)) {
    return Math.ceil(base * CLAUDE_TOKENIZER_MULTIPLIER);
  }
  return base;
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
 * Accounts for Claude's 1.35x tokenizer density, DeepSeek IST 2x peak windows,
 * GPT-6 272K context cliff, Haiku 100K cliff, and Gemini 4 cache-write billing.
 */
export function estimatePreSendCost(params: {
  modelId: string;
  draftText: string;
  historyChars?: number;
  attachmentChars?: number;
  expectedOutputTokens?: number;
  usdToInrRate?: number;
  nowMs?: number;
}): PreSendCostEstimate {
  const resolvedId = resolveLiveModelId(params.modelId);
  const meta = getModelMeta(resolvedId);
  const totalInputChars =
    params.draftText.trim().length +
    Math.max(0, params.historyChars ?? 0) +
    Math.max(0, params.attachmentChars ?? 0);

  const isClaude = meta.provider === "anthropic" || /claude/i.test(resolvedId);
  const baseTokens = totalInputChars > 0 ? Math.max(1, Math.ceil(totalInputChars / 4)) : 0;
  const estimatedInputTokens = isClaude
    ? Math.ceil(baseTokens * CLAUDE_TOKENIZER_MULTIPLIER)
    : baseTokens;
  const estimatedOutputTokens = Math.max(0, Math.floor(params.expectedOutputTokens ?? 600));
  const fxRate =
    params.usdToInrRate && Number.isFinite(params.usdToInrRate) && params.usdToInrRate > 0
      ? params.usdToInrRate
      : DEFAULT_USD_TO_INR_RATE;

  if (
    meta.isFree ||
    (meta.pricing?.inputUsdPerMillion === 0 && meta.pricing?.outputUsdPerMillion === 0)
  ) {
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

  const isDeepSeek = meta.provider === "deepseek" || /deepseek/i.test(resolvedId);
  const isDeepSeekPeak = isDeepSeek && isDeepSeekIstPeakWindow(params.nowMs);
  const isGpt6Cliff =
    /gpt-6/i.test(resolvedId) && estimatedInputTokens >= GPT6_CLIFF_WARNING_TOKENS;
  const isHaikuCliff =
    /haiku/i.test(resolvedId) && estimatedInputTokens >= HAIKU_CLIFF_WARNING_TOKENS;
  const geminiCacheWriteNotice =
    /gemini-4/i.test(resolvedId) && estimatedInputTokens >= GEMINI4_CACHE_WRITE_NOTICE_TOKENS;

  let priceMultiplier = 1;
  if (isDeepSeekPeak) priceMultiplier *= 2;
  if (isGpt6Cliff) priceMultiplier *= 2;

  const inputUsd =
    (estimatedInputTokens / 1_000_000) * meta.pricing.inputUsdPerMillion * priceMultiplier;
  const outputUsd =
    (estimatedOutputTokens / 1_000_000) * meta.pricing.outputUsdPerMillion * priceMultiplier;
  const estimatedUsd = inputUsd + outputUsd;
  const estimatedInr = estimatedUsd * fxRate;

  const warnings: string[] = [];
  if (isHaikuCliff) {
    warnings.push(
      "Approaching Haiku 100K input-token pricing cliff; consider /compact to avoid a 5x rate jump."
    );
  }
  if (isGpt6Cliff) {
    warnings.push(
      "Exceeds GPT-6 272K long-context tier (2x rate applied); consider /compact to lower cost."
    );
  }
  if (isDeepSeekPeak) {
    warnings.push("DeepSeek IST peak window (2x rate: 06:30–09:30 & 11:30–15:30 IST).");
  }
  if (geminiCacheWriteNotice) {
    warnings.push("Gemini 4 context cache-write billing applies starting Jan 12, 2027.");
  }

  const peakTag = isDeepSeekPeak ? " · 2x IST Peak" : "";

  return {
    modelId: resolvedId,
    modelName: meta.name,
    estimatedInputTokens,
    estimatedOutputTokens,
    isFree: false,
    hasPricing: true,
    estimatedUsd,
    estimatedInr,
    formattedLabel: `${formatUsdMicro(estimatedUsd)} (${formatInrApprox(estimatedInr)})${peakTag} · ~${estimatedInputTokens.toLocaleString()} tok`,
    ...(isDeepSeekPeak ? { isDeepSeekPeakWindow: true } : {}),
    ...(geminiCacheWriteNotice ? { geminiCacheWriteNotice: true } : {}),
    ...(warnings.length > 0 ? { warning: warnings.join(" ") } : {}),
  };
}
