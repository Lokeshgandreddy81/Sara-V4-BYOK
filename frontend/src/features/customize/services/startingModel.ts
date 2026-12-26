import { getModelMeta } from "@charan-interiors/contracts";
import { useChatAuth } from "../../../app/auth/useChatAuth";
import { hasKeyForModel, useProviderKeys } from "./keyStore";

/** Costs nothing, and connecting OpenRouter takes no more than signing in. */
export const FREE_MODEL = "openrouter-nemotron-3.5-lightning-free";

/** For someone with a key for just one provider: a good answer at a moderate price. */
export const BALANCED_MODELS = [
  "claude-sonnet-5.5",
  "gpt-6.2-sol",
  "gemini-3.8-flash",
  "deepseek-v4.1-flash",
  "kimi-k3.1-pro",
  "qwen3.8-max",
  "grok-4.7",
  "groq/openai/gpt-oss-120b",
  "mistral/mistral-large-latest",
  "together/deepseek-ai/DeepSeek-V4.1-Flash",
  "fireworks/accounts/fireworks/models/deepseek-v4p1-flash",
  "cohere/command-a-plus-05-2026",
  "nebius/deepseek-ai/DeepSeek-V4.1-Flash-1017",
  "novita/deepseek/deepseek-v4.1-flash",
  "nvidia/z-ai/glm-5.3-flash",
  "cloudflare/@cf/deepseek-ai/deepseek-v4.1-flash-1017",
  "ollama/deepseek-v4.1-flash",
  "google-vertex/gemini-3.8-flash",
] as const;

const storageKey = (userId: string | null) => `sara_chosen_model_v1:${userId ?? "guest"}`;

function chosenModel(userId: string | null): string | null {
  try {
    return localStorage.getItem(storageKey(userId));
  } catch {
    return null;
  }
}

/** New chats start with the model that was picked last. */
export function rememberChosenModel(modelId: string, userId: string | null): void {
  try {
    localStorage.setItem(storageKey(userId), modelId);
  } catch {
    // Without storage, the next visit starts with a model that the user has a key for.
  }
}

/** The last choice if it can be used, then a free model, then what the user has a key for. */
export function pickStartingModel(
  chosen: string | null,
  canUse: (modelId: string) => boolean
): string {
  const candidates = [chosen, FREE_MODEL, ...BALANCED_MODELS];
  return candidates.find((id) => id !== null && canUse(id)) ?? chosen ?? FREE_MODEL;
}

export const canUseModel = (modelId: string, userId: string | null): boolean =>
  Boolean(getModelMeta(modelId).isChatModel) && hasKeyForModel(modelId, userId);

/** The model for a chat that has none yet. Follows the user's keys as they arrive or change. */
export function useStartingModel(): string {
  useProviderKeys();
  const userId = useChatAuth().user?.uid ?? null;
  return pickStartingModel(chosenModel(userId), (id) => canUseModel(id, userId));
}
