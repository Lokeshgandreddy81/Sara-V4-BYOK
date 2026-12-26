import { toPortableToolSchema } from "./toolSchema.js";
import { planAnthropicCacheBreakpoints } from "./promptCachePlanner.js";
import { getModelMeta, PROVIDER_CATALOG, resolveLiveModelId } from "@charan-interiors/contracts";
import { isValidApiKey } from "../../../platform/config/index.js";
import { redactSecretsString } from "../../../platform/observability/logger.js";
import {
  fetchProvider,
  normalizeAnthropicMediaType,
  resolveProviderCredentials,
  resolveToolTurnEffort,
  type LlmGenerateParams,
} from "./llm.service.js";
import { ProviderHttpError } from "./providerErrors.js";
import { claudeThinksByDefault, fetchWithVisibleThinking } from "./visibleThinking.js";
import {
  abortedToolTurnResult,
  consumeSseTurn,
  executeStreamingToolRequest,
  finalizeOrRecoverEmptySseTurn,
  isPlainRecord,
  normalizeSwarmUsage,
  parseSseJsonPayload,
  readImageBlock,
  resolveSseTurnOutcome,
  swarmUsageEquals,
  type SseFrame,
  type SseFrameSignal,
  type SwarmToolCall,
  type SwarmToolTurnAdapter,
  type SwarmToolTurnMessage,
  type SwarmToolTurnParams,
  type SwarmToolTurnResult,
  type SwarmToolTurnUsage,
} from "../application/swarmToolTurnAdapter.js";
import { parseSwarmToolArguments } from "../application/toolCallRepair.js";

type AnthropicJsonResponse = {
  content?: Array<{
    type?: string;
    id?: string;
    name?: string;
    text?: string;
    input?: unknown;
  }>;
  stop_reason?: unknown;
  usage?: {
    input_tokens?: unknown;
    output_tokens?: unknown;
    cache_read_input_tokens?: unknown;
  };
};

function toAnthropicMessages(messages: SwarmToolTurnMessage[]) {
  return messages.map((message) => {
    if (typeof message.content === "string") {
      return {
        role: message.role,
        content: message.content || " ",
      };
    }
    const sanitizedBlocks: Array<Record<string, unknown>> = [];
    for (const block of message.content) {
      const image = readImageBlock(block);
      if (block.type === "text" && typeof block.text === "string" && block.text.length > 0) {
        sanitizedBlocks.push({ type: "text", text: block.text });
      } else if (image) {
        sanitizedBlocks.push({
          type: "image",
          source: {
            type: "base64",
            media_type: normalizeAnthropicMediaType(image.mimeType),
            data: image.data,
          },
        });
      } else if (
        block.type === "tool_use" &&
        typeof block.id === "string" &&
        typeof block.name === "string"
      ) {
        sanitizedBlocks.push({
          type: "tool_use",
          id: block.id,
          name: block.name,
          input: isPlainRecord(block.input) ? block.input : {},
        });
      } else if (block.type === "tool_result" && typeof block.tool_use_id === "string") {
        sanitizedBlocks.push({
          type: "tool_result",
          tool_use_id: block.tool_use_id,
          content:
            typeof block.content === "string" ? block.content : JSON.stringify(block.content ?? ""),
          ...(block.is_error === true ? { is_error: true } : {}),
        });
      }
    }
    return {
      role: message.role,
      content: sanitizedBlocks.length > 0 ? sanitizedBlocks : [{ type: "text", text: " " }],
    };
  });
}

type ActiveAnthropicBlock =
  | { type: "text" }
  | { type: "thinking" }
  | {
      type: "tool_use";
      id: string;
      name: string;
      initialInput: unknown;
      partialJson: string;
      readyEmitted: boolean;
    };

function parseAnthropicJsonResponse(data: AnthropicJsonResponse): SwarmToolTurnResult {
  const blocks = Array.isArray(data.content) ? data.content : [];
  const toolCalls: SwarmToolCall[] = blocks.flatMap((block) => {
    if (
      block.type !== "tool_use" ||
      typeof block.id !== "string" ||
      typeof block.name !== "string"
    ) {
      return [];
    }
    const parsedArgs =
      block.input === undefined
        ? { input: {} }
        : isPlainRecord(block.input)
          ? { input: block.input }
          : { input: {}, inputError: "invalid_arguments" as const };
    return [
      {
        id: block.id,
        name: block.name,
        input: parsedArgs.input,
        ...(parsedArgs.inputError ? { inputError: parsedArgs.inputError } : {}),
      },
    ];
  });
  const usage = normalizeSwarmUsage(
    data.usage?.input_tokens,
    data.usage?.output_tokens,
    undefined,
    data.usage?.cache_read_input_tokens
  );
  return {
    ...resolveSseTurnOutcome({
      text: blocks
        .filter((block) => block.type === "text" && typeof block.text === "string")
        .map((block) => block.text!)
        .join("\n"),
      toolCalls,
      interrupted: false,
      reachedOutputLimit: data.stop_reason === "max_tokens",
    }),
    usage,
    ...(data.stop_reason === "refusal" ? { emptyReason: "FINISH_REASON:REFUSAL" } : {}),
  };
}

export function createAnthropicSwarmToolTurnAdapter(
  llmParams: Pick<
    LlmGenerateParams,
    | "modelId"
    | "customModel"
    | "customProvider"
    | "injectedApiKey"
    | "injectedBaseUrl"
    | "allowLocalHttpForTests"
    | "effort"
  >
): SwarmToolTurnAdapter | null {
  const modelMeta = getModelMeta(resolveLiveModelId(llmParams.modelId));
  const provider =
    llmParams.modelId === "custom-model"
      ? (llmParams.customProvider ?? "custom")
      : modelMeta.provider;
  if (
    provider !== "anthropic" ||
    PROVIDER_CATALOG[provider]?.supportsSwarmTools !== true ||
    (llmParams.modelId !== "custom-model" && modelMeta.supportsTools !== true) ||
    !isValidApiKey(llmParams.injectedApiKey)
  )
    return null;

  const credentials = resolveProviderCredentials(
    llmParams.modelId,
    llmParams.injectedApiKey,
    llmParams.injectedBaseUrl,
    llmParams.customModel,
    llmParams.customProvider,
    llmParams.allowLocalHttpForTests
  );
  if (credentials.provider !== "anthropic") return null;
  const effort = resolveToolTurnEffort(llmParams, "anthropic", credentials.upstreamModelId);
  const modelMaxTokens =
    getModelMeta(resolveLiveModelId(llmParams.modelId)).maxOutputTokens ?? 8192;

  const buildRequest = (params: SwarmToolTurnParams, stream: boolean, showThinking = false) => {
    const planned = planAnthropicCacheBreakpoints({
      system: params.systemPrompt,
      messages: toAnthropicMessages(params.messages),
      tools: params.tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        input_schema: toPortableToolSchema(tool.inputSchema),
      })),
    });
    return {
      url: `${credentials.baseUrl.replace(/\/+$/, "")}/messages`,
      init: {
        method: "POST",
        signal: params.signal,
        headers: {
          "Content-Type": "application/json",
          "x-api-key": credentials.apiKey.replace(/[^\x21-\x7E]/g, ""),
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: credentials.upstreamModelId,
          max_tokens: Math.min(modelMaxTokens, params.maxOutputTokens ?? modelMaxTokens),
          system: planned.system,
          messages: planned.messages,
          tools: planned.tools ?? [],
          ...(params.toolChoice && params.tools.length
            ? { tool_choice: { type: params.toolChoice } }
            : {}),
          ...(effort ? { output_config: { effort } } : {}),
          ...(showThinking ? { thinking: { type: "adaptive", display: "summarized" } } : {}),
          ...(stream ? { stream: true } : {}),
        }),
      } satisfies RequestInit,
    };
  };

  const assertOkResponse = async (response: Response) => {
    if (!response.ok) {
      throw new ProviderHttpError("Anthropic", response, await response.text().catch(() => ""));
    }
  };

  const adapter: SwarmToolTurnAdapter = {
    providerId: "anthropic",
    modelUsed: credentials.upstreamModelId,
    async runToolTurn(params) {
      if (params.signal.aborted) {
        return abortedToolTurnResult();
      }
      const { url, init } = buildRequest(params, false);
      const response = await fetchProvider(url, init, llmParams.allowLocalHttpForTests === true);
      await assertOkResponse(response);
      const data = (await response.json()) as AnthropicJsonResponse;
      return parseAnthropicJsonResponse(data);
    },

    async streamToolTurn(params, onEvent) {
      return executeStreamingToolRequest<AnthropicJsonResponse>({
        signal: params.signal,
        onEvent,
        fetchResponse: () =>
          fetchWithVisibleThinking({
            apiKey: credentials.apiKey,
            modelId: credentials.upstreamModelId,
            available: claudeThinksByDefault(credentials.upstreamModelId),
            send: (showThinking) => {
              const { url, init } = buildRequest(params, true, showThinking);
              return fetchProvider(url, init, llmParams.allowLocalHttpForTests === true);
            },
          }),
        assertOk: assertOkResponse,
        parseJsonFallback: parseAnthropicJsonResponse,
        consumeSse: async (response) => {
          let text = "";
          const toolCalls: SwarmToolCall[] = [];
          const activeBlocks = new Map<number, ActiveAnthropicBlock>();
          let rawStopReason: unknown;
          let inputTokens: number | undefined;
          let outputTokens: number | undefined;
          let cachedTokens: number | undefined;
          let lastUsage: SwarmToolTurnUsage | null = null;
          let hasThought = false;
          let breakBeforeText = false;
          let breakBeforeThought = false;

          // Claude can go back to thinking between two passages; each then stands on its own.
          const appendText = (delta: string) => {
            const separator = breakBeforeText ? "\n\n" : "";
            breakBeforeText = false;
            text += separator + delta;
            onEvent({ type: "text_delta", delta: separator + delta });
          };
          const appendThought = (delta: string) => {
            const separator = breakBeforeThought ? "\n\n" : "";
            breakBeforeThought = false;
            hasThought = true;
            onEvent({ type: "reasoning_delta", delta: separator + delta });
          };

          const updateUsage = (sourceUsage: unknown) => {
            if (!isPlainRecord(sourceUsage)) return;
            const inTok = sourceUsage["input_tokens"];
            const outTok = sourceUsage["output_tokens"];
            const cacheTok = sourceUsage["cache_read_input_tokens"];
            if (typeof inTok === "number" && Number.isFinite(inTok) && inTok >= 0) {
              inputTokens = inTok;
            }
            if (typeof outTok === "number" && Number.isFinite(outTok) && outTok >= 0) {
              outputTokens = outTok;
            }
            if (typeof cacheTok === "number" && Number.isFinite(cacheTok) && cacheTok >= 0) {
              cachedTokens = cacheTok;
            }
            const nextUsage = normalizeSwarmUsage(
              inputTokens,
              outputTokens,
              undefined,
              cachedTokens
            );
            if (nextUsage && !swarmUsageEquals(lastUsage, nextUsage)) {
              lastUsage = nextUsage;
              onEvent({ type: "usage", usage: nextUsage });
            }
          };

          const finalizeToolBlock = (block: ActiveAnthropicBlock) => {
            if (block.type !== "tool_use" || block.readyEmitted) return;
            block.readyEmitted = true;
            const parsedArgs =
              block.partialJson.trim().length > 0
                ? parseSwarmToolArguments(block.partialJson)
                : block.initialInput !== undefined
                  ? isPlainRecord(block.initialInput)
                    ? { input: block.initialInput }
                    : { input: {}, inputError: "invalid_arguments" as const }
                  : { input: {} };
            const toolCall: SwarmToolCall = {
              id: block.id,
              name: block.name,
              input: parsedArgs.input,
              ...(parsedArgs.inputError ? { inputError: parsedArgs.inputError } : {}),
            };
            toolCalls.push(toolCall);
            onEvent({ type: "tool_call_ready", toolCall });
          };

          const onFrame = (frame: SseFrame): SseFrameSignal | void => {
            if (!frame.data) return;
            if (frame.data === "[DONE]") return "end";
            const { payload, error } = parseSseJsonPayload(frame.data, frame.event);
            if (error) {
              const prefix = error.status !== undefined ? ` (${error.status})` : "";
              throw new Error(
                `Anthropic API error${prefix}: ${redactSecretsString(error.message || response.statusText)}`
              );
            }
            if (!isPlainRecord(payload)) return;

            const eventType = typeof payload["type"] === "string" ? payload["type"] : frame.event;
            if (eventType === "message_start") {
              const message = isPlainRecord(payload["message"]) ? payload["message"] : undefined;
              if (message) updateUsage(message["usage"]);
              return;
            }

            if (eventType === "content_block_start") {
              const index =
                typeof payload["index"] === "number" ? payload["index"] : activeBlocks.size;
              const block = isPlainRecord(payload["content_block"])
                ? payload["content_block"]
                : undefined;
              if (!block) return;
              if (block["type"] === "text") {
                activeBlocks.set(index, { type: "text" });
                if (typeof block["text"] === "string" && block["text"].length > 0) {
                  appendText(block["text"]);
                }
              } else if (block["type"] === "thinking") {
                activeBlocks.set(index, { type: "thinking" });
                breakBeforeText = text.length > 0;
                breakBeforeThought = hasThought;
                if (typeof block["thinking"] === "string" && block["thinking"].length > 0) {
                  appendThought(block["thinking"]);
                }
              } else if (
                block["type"] === "tool_use" &&
                typeof block["id"] === "string" &&
                typeof block["name"] === "string"
              ) {
                activeBlocks.set(index, {
                  type: "tool_use",
                  id: block["id"],
                  name: block["name"],
                  initialInput: block["input"],
                  partialJson: "",
                  readyEmitted: false,
                });
                onEvent({ type: "tool_call_start", id: block["id"], name: block["name"] });
              }
              return "output";
            }

            if (eventType === "content_block_delta") {
              const index = typeof payload["index"] === "number" ? payload["index"] : 0;
              const delta = isPlainRecord(payload["delta"]) ? payload["delta"] : undefined;
              if (!delta) return;
              if (
                delta["type"] === "text_delta" &&
                typeof delta["text"] === "string" &&
                delta["text"].length > 0
              ) {
                appendText(delta["text"]);
              } else if (
                delta["type"] === "thinking_delta" &&
                typeof delta["thinking"] === "string" &&
                delta["thinking"].length > 0
              ) {
                appendThought(delta["thinking"]);
              } else if (
                delta["type"] === "input_json_delta" &&
                typeof delta["partial_json"] === "string"
              ) {
                const active = activeBlocks.get(index);
                if (active?.type === "tool_use") {
                  active.partialJson += delta["partial_json"];
                }
              }
              return "output";
            }

            if (eventType === "content_block_stop") {
              const index = typeof payload["index"] === "number" ? payload["index"] : 0;
              const active = activeBlocks.get(index);
              if (active) finalizeToolBlock(active);
              return;
            }

            if (eventType === "message_delta") {
              const delta = isPlainRecord(payload["delta"]) ? payload["delta"] : undefined;
              if (delta?.["stop_reason"]) rawStopReason = delta["stop_reason"];
              updateUsage(payload["usage"]);
              return rawStopReason ? "finish" : undefined;
            }

            if (eventType === "message_stop") return "end";
          };

          const { aborted, interrupted } = await consumeSseTurn({
            response,
            signal: params.signal,
            onFrame,
            hasPartialResult: () => text.trim().length > 0 || toolCalls.length > 0,
          });

          if (aborted || params.signal.aborted) {
            const abortedResult = abortedToolTurnResult(text, toolCalls, lastUsage);
            onEvent({ type: "finish", result: abortedResult });
            return abortedResult;
          }

          // A block the stream never closed is only complete if the turn itself finished.
          if (!interrupted) {
            for (const [, block] of [...activeBlocks.entries()].sort((a, b) => a[0] - b[0])) {
              finalizeToolBlock(block);
            }
          }

          const result: SwarmToolTurnResult = {
            ...resolveSseTurnOutcome({
              text,
              toolCalls,
              interrupted,
              reachedOutputLimit: rawStopReason === "max_tokens",
            }),
            usage: lastUsage,
            ...(rawStopReason === "refusal" ? { emptyReason: "FINISH_REASON:REFUSAL" } : {}),
          };
          return finalizeOrRecoverEmptySseTurn({
            parsedResult: result,
            modelMaxOutputTokens: modelMaxTokens,
            params,
            onEvent,
            runNonStreamingFallback: adapter.runToolTurn,
          });
        },
      });
    },
  };
  return adapter;
}
