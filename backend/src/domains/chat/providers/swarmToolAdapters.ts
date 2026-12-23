import { getModelMeta, resolveLiveModelId, type ProviderId } from "@charan-interiors/contracts";
import type { LlmGenerateParams } from "./llm.service.js";
import type {
  SwarmToolCall,
  SwarmToolStreamEvent,
  SwarmToolTurnAdapter,
  SwarmToolTurnResult,
} from "../application/swarmToolTurnAdapter.js";
import {
  activeProviderPiiVault,
  type ProviderPiiVault,
} from "../../../platform/privacy/providerPiiBoundary.js";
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
  if (!supportsSwarmTools(provider)) return false;
  return modelId === "custom-model" || meta.supportsTools === true;
}

export function createSwarmToolTurnAdapter(params: AdapterParams): SwarmToolTurnAdapter | null {
  const adapter =
    createAnthropicSwarmToolTurnAdapter(params) ??
    createGeminiSwarmToolTurnAdapter(params) ??
    createOpenAiCompatibleSwarmToolTurnAdapter(params);
  return adapter ? withProviderPiiRestore(adapter) : null;
}

/** Signatures and provider reasoning stay as the model sent them; only inputs carry user values. */
function restoreToolCall(call: SwarmToolCall, vault: ProviderPiiVault): SwarmToolCall {
  return { ...call, input: vault.detokenizeDeep(call.input) };
}

function restoreTurnResult(result: SwarmToolTurnResult, vault: ProviderPiiVault) {
  return {
    ...result,
    text: vault.detokenizeComplete(result.text),
    toolCalls: result.toolCalls.map((call) => restoreToolCall(call, vault)),
  };
}

/**
 * Restores provider PII placeholders in everything a tool turn returns, so tools, history and
 * stored records see real values. Request bodies are tokenized again by `fetchProvider`.
 */
export function withProviderPiiRestore(adapter: SwarmToolTurnAdapter): SwarmToolTurnAdapter {
  const stream = adapter.streamToolTurn?.bind(adapter);
  return {
    providerId: adapter.providerId,
    modelUsed: adapter.modelUsed,
    async runToolTurn(turnParams) {
      const result = await adapter.runToolTurn(turnParams);
      const vault = activeProviderPiiVault();
      return vault ? restoreTurnResult(result, vault) : result;
    },
    ...(stream
      ? {
          async streamToolTurn(
            turnParams: Parameters<NonNullable<SwarmToolTurnAdapter["streamToolTurn"]>>[0],
            onEvent: (event: SwarmToolStreamEvent) => void
          ) {
            const vault = activeProviderPiiVault();
            if (!vault) return stream(turnParams, onEvent);
            const text = vault.createStreamingDetokenizer();
            const reasoning = vault.createStreamingDetokenizer();
            const flush = () => {
              const reasoningTail = reasoning.flush();
              if (reasoningTail) onEvent({ type: "reasoning_delta", delta: reasoningTail });
              const textTail = text.flush();
              if (textTail) onEvent({ type: "text_delta", delta: textTail });
            };
            const result = await stream(turnParams, (event) => {
              if (event.type === "text_delta" || event.type === "reasoning_delta") {
                const delta = (event.type === "text_delta" ? text : reasoning).push(event.delta);
                if (delta) onEvent({ ...event, delta });
              } else if (event.type === "tool_call_ready") {
                onEvent({ ...event, toolCall: restoreToolCall(event.toolCall, vault) });
              } else if (event.type === "finish") {
                flush();
                onEvent({ ...event, result: restoreTurnResult(event.result, vault) });
              } else {
                onEvent(event);
              }
            });
            flush();
            return restoreTurnResult(result, vault);
          },
        }
      : {}),
  };
}
