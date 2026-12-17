import { getModelMeta, resolveLiveModelId, type ProviderId } from "@charan-interiors/contracts";
import type { LlmGenerateParams } from "./llm.service.js";
import type { SwarmToolTurnAdapter } from "../application/swarmToolTurnAdapter.js";
import { createAnthropicSwarmToolTurnAdapter } from "./anthropicSwarmToolAdapter.js";
import { createGeminiSwarmToolTurnAdapter } from "./geminiSwarmToolAdapter.js";
import {
  createOpenAiCompatibleSwarmToolTurnAdapter,
  isOpenAiCompatibleSwarmProvider,
} from "./openAiCompatibleSwarmToolAdapter.js";

type AdapterParams = Pick<
  LlmGenerateParams,
  | "modelId"
  | "customModel"
  | "customProvider"
  | "injectedApiKey"
  | "injectedBaseUrl"
  | "allowLocalHttpForTests"
>;

export function supportsSwarmTools(provider: ProviderId): boolean {
  return (
    provider === "anthropic" || provider === "google" || isOpenAiCompatibleSwarmProvider(provider)
  );
}

/**
 * Whether this exact model can run Sara's primary tool loop. Anthropic models use the native
 * Anthropic loop; every other provider needs a tool adapter, which also requires a catalog model
 * to support tool calls. A model without one must never fall through to the Anthropic loop,
 * which would send that provider's key to Anthropic's API.
 */
export function supportsSwarmToolsForModel(modelId: string, customProvider?: ProviderId): boolean {
  const meta = getModelMeta(resolveLiveModelId(modelId));
  const provider = modelId === "custom-model" ? (customProvider ?? "custom") : meta.provider;
  if (provider === "anthropic") return true;
  if (!supportsSwarmTools(provider)) return false;
  return modelId === "custom-model" || meta.supportsTools === true;
}

export function createSwarmToolTurnAdapter(params: AdapterParams): SwarmToolTurnAdapter | null {
  return (
    createAnthropicSwarmToolTurnAdapter(params) ??
    createGeminiSwarmToolTurnAdapter(params) ??
    createOpenAiCompatibleSwarmToolTurnAdapter(params)
  );
}
