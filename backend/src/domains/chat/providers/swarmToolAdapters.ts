import { getModelMeta, resolveLiveModelId, type ProviderId } from "@charan-interiors/contracts";
import type { LlmGenerateParams } from "./llm.service.js";
import type {
  SwarmToolCall,
  SwarmToolStreamEvent,
  SwarmToolTurnAdapter,
  SwarmToolTurnParams,
  SwarmToolTurnResult,
} from "../application/swarmToolTurnAdapter.js";
import {
  activeProviderPiiVault,
  type ProviderPiiVault,
} from "../../../platform/privacy/providerPiiBoundary.js";
import {
  createLeakedMarkupFilter,
  parseWrittenToolCalls,
  takeOutLeakedMarkup,
} from "../application/leakedMarkup.js";
import { createAnthropicSwarmToolTurnAdapter } from "./anthropicSwarmToolAdapter.js";
import { createGeminiSwarmToolTurnAdapter } from "./geminiSwarmToolAdapter.js";
import {
  createOpenAiCompatibleSwarmToolTurnAdapter,
  isOpenAiCompatibleSwarmProvider,
} from "./openAiCompatibleSwarmToolAdapter.js";
import { createOpenAiResponsesSwarmToolTurnAdapter } from "./openAiResponsesSwarmToolAdapter.js";

type AdapterParams = Pick<
  LlmGenerateParams,
  | "modelId"
  | "customModel"
  | "customProvider"
  | "injectedApiKey"
  | "injectedBaseUrl"
  | "allowLocalHttpForTests"
  | "effort"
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
    createOpenAiResponsesSwarmToolTurnAdapter(params) ??
    createOpenAiCompatibleSwarmToolTurnAdapter(params);
  if (!adapter) return null;
  const { contextWindowTokens, inputModalities } = getModelMeta(resolveLiveModelId(params.modelId));
  return {
    ...withProviderPiiRestore(withoutLeakedMarkup(adapter)),
    contextWindowTokens,
    seesImages: Boolean(inputModalities?.includes("image")),
  };
}

/**
 * Keeps markup some models write into their answer, for thoughts and tool calls, away from the
 * reader and out of the history. A tool call written that way still runs, if the turn made no
 * proper one; otherwise the model would wait for a result that never comes.
 */
export function withoutLeakedMarkup(adapter: SwarmToolTurnAdapter): SwarmToolTurnAdapter {
  const clean = (result: SwarmToolTurnResult, turnParams: SwarmToolTurnParams) => {
    const { text, toolMarkup } = takeOutLeakedMarkup(result.text);
    if (text === result.text) return result;
    const offered = new Set(turnParams.tools.map((tool) => tool.name));
    const written =
      result.toolCalls.length === 0 && result.stopReason === "end_turn"
        ? toolMarkup.flatMap((markup) => parseWrittenToolCalls(markup, offered))
        : [];
    return {
      ...result,
      text: text.trim() ? text : "",
      ...(written.length > 0
        ? {
            stopReason: "tool_use" as const,
            toolCalls: written.map((call, index) => ({
              ...call,
              id: `written_${turnParams.messages.length}_${index}`,
            })),
          }
        : {}),
    };
  };
  const stream = adapter.streamToolTurn?.bind(adapter);
  return {
    providerId: adapter.providerId,
    modelUsed: adapter.modelUsed,
    runToolTurn: async (turnParams) => clean(await adapter.runToolTurn(turnParams), turnParams),
    ...(stream
      ? {
          async streamToolTurn(
            turnParams: SwarmToolTurnParams,
            onEvent: (event: SwarmToolStreamEvent) => void
          ) {
            const filter = createLeakedMarkupFilter({
              onText: (delta) => onEvent({ type: "text_delta", delta }),
              onThinking: (delta) => onEvent({ type: "reasoning_delta", delta }),
            });
            const result = await stream(turnParams, (event) => {
              if (event.type === "text_delta") {
                filter.push(event.delta);
                return;
              }
              if (event.type === "finish") {
                filter.finish();
                onEvent({ ...event, result: clean(event.result, turnParams) });
                return;
              }
              onEvent(event);
            });
            filter.finish();
            return clean(result, turnParams);
          },
        }
      : {}),
  };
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
