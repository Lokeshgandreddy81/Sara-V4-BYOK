import { getModelMeta, resolveLiveModelId } from "@charan-interiors/contracts";
import { isValidApiKey } from "../../../platform/config/index.js";
import { redactSecretsString } from "../../../platform/observability/logger.js";
import {
  fetchProvider,
  resolveProviderCredentials,
  resolveToolTurnEffort,
  type LlmGenerateParams,
} from "./llm.service.js";
import { ProviderHttpError } from "./providerErrors.js";
import { fetchWithVisibleThinking } from "./visibleThinking.js";
import { toPortableToolSchema } from "./toolSchema.js";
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
  silenceLimitsForEffort,
  PROVIDER_FIRST_OUTPUT_TIMEOUT_MS,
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

type JsonRecord = Record<string, unknown>;

/** OpenAI's own hosts, including its regional ones such as `eu.api.openai.com`. */
function isOpenAiHost(baseUrl: string): boolean {
  try {
    const { hostname } = new URL(baseUrl);
    return hostname === "api.openai.com" || hostname.endsWith(".api.openai.com");
  } catch {
    return false;
  }
}

/** Models that reject tools on Chat Completions while they reason, whichever host serves them. */
function needsResponsesApiForTools(upstreamModelId: string): boolean {
  return /(?:^|\/)gpt-(?:5\.[3-9]|[6-9])(?:[.-]|$)/i.test(upstreamModelId);
}

/** Items the model produced that can be sent back as they came. */
const REPLAYABLE_ITEM_TYPES = new Set(["reasoning", "message", "function_call"]);

function replayableItems(value: unknown): JsonRecord[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is JsonRecord =>
      isPlainRecord(item) &&
      typeof item["type"] === "string" &&
      REPLAYABLE_ITEM_TYPES.has(item["type"])
  );
}

function functionCallIds(items: readonly JsonRecord[]): unknown[] {
  return items.filter((item) => item["type"] === "function_call").map((item) => item["call_id"]);
}

/**
 * An assistant turn that called tools. The model's own items go back unchanged when Sara still
 * has them, because its reasoning is only usable in its original place among them.
 */
function assistantToolTurnItems(blocks: readonly JsonRecord[]): JsonRecord[] {
  const calls = blocks.filter(
    (block) =>
      block["type"] === "tool_use" &&
      typeof block["id"] === "string" &&
      typeof block["name"] === "string"
  );
  const original = calls.flatMap((call) => replayableItems(call["reasoningDetails"]));
  const originalCallIds = functionCallIds(original);
  if (
    calls.length > 0 &&
    originalCallIds.length === calls.length &&
    calls.every((call) => originalCallIds.includes(call["id"]))
  ) {
    return original;
  }
  const text = blocks
    .flatMap((block) =>
      block["type"] === "text" && typeof block["text"] === "string" ? [block["text"]] : []
    )
    .join("\n");
  return [
    ...(text ? [{ role: "assistant", content: text }] : []),
    ...calls.map((call) => ({
      type: "function_call",
      call_id: call["id"],
      name: call["name"],
      arguments: JSON.stringify(call["input"] ?? {}),
    })),
  ];
}

function toResponsesInput(messages: readonly SwarmToolTurnMessage[]): JsonRecord[] {
  const input: JsonRecord[] = [];
  for (const message of messages) {
    if (typeof message.content === "string") {
      if (message.content) input.push({ role: message.role, content: message.content });
      continue;
    }
    if (message.role === "assistant") {
      input.push(...assistantToolTurnItems(message.content));
      continue;
    }
    // Text and images the user sent together stay in one message.
    let parts: JsonRecord[] = [];
    const flush = () => {
      if (parts.length > 0) input.push({ role: "user", content: parts });
      parts = [];
    };
    for (const block of message.content) {
      const image = readImageBlock(block);
      if (block["type"] === "tool_result" && typeof block["tool_use_id"] === "string") {
        flush();
        input.push({
          type: "function_call_output",
          call_id: block["tool_use_id"],
          output:
            typeof block["content"] === "string"
              ? block["content"]
              : JSON.stringify(block["content"] ?? ""),
        });
      } else if (block["type"] === "text" && typeof block["text"] === "string") {
        parts.push({ type: "input_text", text: block["text"] });
      } else if (image) {
        parts.push({
          type: "input_image",
          image_url: `data:${image.mimeType};base64,${image.data}`,
        });
      }
    }
    flush();
  }
  return input;
}

function extractUsage(raw: unknown): SwarmToolTurnUsage | null {
  if (!isPlainRecord(raw)) return null;
  const details = raw["input_tokens_details"];
  return normalizeSwarmUsage(
    raw["input_tokens"],
    raw["output_tokens"],
    raw["total_tokens"],
    isPlainRecord(details) ? details["cached_tokens"] : undefined
  );
}

/** OpenAI names a failure that arrives after the 200, so it needs the status it stands for. */
function responsesFailure(error: unknown): Error {
  const record = isPlainRecord(error) ? error : {};
  const code = typeof record["code"] === "string" ? record["code"] : "";
  const message = typeof record["message"] === "string" ? record["message"] : "Response failed.";
  const status = /rate_limit|quota/.test(code)
    ? " (429)"
    : /server_error|overloaded|unavailable/.test(code)
      ? " (500)"
      : "";
  return new Error(
    `Provider API error${status}: ${redactSecretsString([code, message].filter(Boolean).join(": "))}`
  );
}

function readFunctionCall(item: JsonRecord): SwarmToolCall | null {
  // `incomplete` means the output limit or a cancel cut its arguments short.
  if (item["type"] !== "function_call" || item["status"] === "incomplete") return null;
  const { call_id: id, name } = item;
  if (typeof id !== "string" || !id || typeof name !== "string" || !name) return null;
  const parsed = parseSwarmToolArguments(
    typeof item["arguments"] === "string" ? item["arguments"] : ""
  );
  return {
    id,
    name,
    input: parsed.input,
    ...(parsed.inputError ? { inputError: parsed.inputError } : {}),
  };
}

function readMessageText(item: JsonRecord): string {
  if (item["type"] !== "message" || !Array.isArray(item["content"])) return "";
  return item["content"]
    .map((part) => {
      if (!isPlainRecord(part)) return "";
      const text = part["type"] === "refusal" ? part["refusal"] : part["text"];
      return typeof text === "string" ? text : "";
    })
    .join("");
}

/** The turn's items travel on its first tool call, which is where the loop keeps reasoning. */
function withOriginalItems(
  toolCalls: readonly SwarmToolCall[],
  items: readonly JsonRecord[]
): SwarmToolCall[] {
  return toolCalls.map((call, index) =>
    index === 0 && items.length > 0 ? { ...call, reasoningDetails: [...items] } : call
  );
}

/** How a finished response ended, from its `incomplete_details`. */
function readEnding(response: JsonRecord | undefined): {
  reachedOutputLimit: boolean;
  emptyReason?: string;
} {
  const details = response?.["incomplete_details"];
  const reason = isPlainRecord(details) ? details["reason"] : undefined;
  return {
    reachedOutputLimit: reason === "max_output_tokens",
    // Asking again after a policy stop gets the same nothing.
    ...(reason === "content_filter" ? { emptyReason: "FINISH_REASON:CONTENT_FILTER" } : {}),
  };
}

function parseResponseJson(response: JsonRecord): SwarmToolTurnResult {
  if (response["status"] === "failed") throw responsesFailure(response["error"]);
  const items = replayableItems(response["output"]);
  const { reachedOutputLimit, emptyReason } = readEnding(response);
  return {
    ...resolveSseTurnOutcome({
      text: items.map(readMessageText).filter(Boolean).join("\n\n"),
      toolCalls: withOriginalItems(
        items.flatMap((item) => readFunctionCall(item) ?? []),
        items
      ),
      interrupted: false,
      reachedOutputLimit,
    }),
    usage: extractUsage(response["usage"]),
    ...(emptyReason ? { emptyReason } : {}),
  };
}

/**
 * Tool turns on OpenAI's Responses API. OpenAI's reasoning models accept tools only here: on Chat
 * Completions the same request is refused. Nothing is stored at OpenAI (`store: false`), so each
 * request carries the model's encrypted reasoning back itself.
 *
 * Returns null for other providers, and for an OpenAI-shaped proxy serving an older model, which
 * may offer only Chat Completions.
 */
export function createOpenAiResponsesSwarmToolTurnAdapter(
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
  const model = getModelMeta(resolveLiveModelId(llmParams.modelId));
  const isCustomModel = llmParams.modelId === "custom-model";
  const provider = isCustomModel ? llmParams.customProvider : model.provider;
  if (provider !== "openai" || !isValidApiKey(llmParams.injectedApiKey)) return null;
  if (!isCustomModel && model.supportsTools !== true) return null;

  const credentials = resolveProviderCredentials(
    llmParams.modelId,
    llmParams.injectedApiKey,
    llmParams.injectedBaseUrl,
    llmParams.customModel,
    llmParams.customProvider,
    llmParams.allowLocalHttpForTests
  );
  if (credentials.provider !== "openai") return null;
  if (
    !isOpenAiHost(credentials.baseUrl) &&
    !needsResponsesApiForTools(credentials.upstreamModelId)
  ) {
    return null;
  }
  const effort = resolveToolTurnEffort(llmParams, "openai", credentials.upstreamModelId);

  const send = (params: SwarmToolTurnParams, stream: boolean, showThinking = false) =>
    fetchProvider(
      `${credentials.baseUrl.replace(/\/+$/, "")}/responses`,
      {
        method: "POST",
        signal: params.signal,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${credentials.apiKey.replace(/[^\x21-\x7E]/g, "")}`,
        },
        body: JSON.stringify({
          model: credentials.upstreamModelId,
          instructions: params.systemPrompt,
          input: toResponsesInput(params.messages),
          max_output_tokens: Math.min(
            model.maxOutputTokens ?? 8192,
            params.maxOutputTokens ?? 8192
          ),
          store: false,
          ...(effort
            ? { reasoning: { effort, ...(showThinking ? { summary: "auto" } : {}) } }
            : {}),
          ...(params.tools.length
            ? {
                tools: params.tools.map((tool) => ({
                  type: "function",
                  name: tool.name,
                  description: tool.description,
                  parameters: toPortableToolSchema(tool.inputSchema),
                  // Left out, OpenAI tries strict mode, which makes optional fields required.
                  strict: false,
                })),
                tool_choice: params.toolChoice ?? "auto",
              }
            : {}),
          ...(stream ? { stream: true } : {}),
        }),
      },
      llmParams.allowLocalHttpForTests === true
    );

  const assertOkResponse = async (response: Response) => {
    if (!response.ok) {
      throw new ProviderHttpError("OpenAI", response, await response.text().catch(() => ""));
    }
  };

  const adapter: SwarmToolTurnAdapter = {
    providerId: "openai",
    modelUsed: credentials.upstreamModelId,
    async runToolTurn(params) {
      if (params.signal.aborted) return abortedToolTurnResult();
      const response = await send(params, false);
      await assertOkResponse(response);
      return parseResponseJson((await response.json()) as JsonRecord);
    },

    async streamToolTurn(params, onEvent) {
      return executeStreamingToolRequest<JsonRecord>({
        signal: params.signal,
        onEvent,
        fetchResponse: () =>
          fetchWithVisibleThinking({
            apiKey: credentials.apiKey,
            modelId: credentials.upstreamModelId,
            // Only a reasoning model has an effort to send.
            available: effort !== undefined,
            send: (showThinking) => send(params, true, showThinking),
          }),
        assertOk: assertOkResponse,
        parseJsonFallback: parseResponseJson,
        consumeSse: async (response) => {
          let text = "";
          let textItemId: unknown;
          let summaryPart: string | undefined;
          let usage: SwarmToolTurnUsage | null = null;
          let finished: JsonRecord | undefined;
          const items: JsonRecord[] = [];
          const toolCalls: SwarmToolCall[] = [];

          const appendText = (delta: unknown, itemId: unknown): SseFrameSignal | undefined => {
            if (typeof delta !== "string" || delta.length === 0) return undefined;
            // A turn can hold several messages, such as a remark before the answer itself.
            const separator = text && itemId !== textItemId ? "\n\n" : "";
            textItemId = itemId;
            text += separator + delta;
            onEvent({ type: "text_delta", delta: separator + delta });
            return "output";
          };

          const onFrame = (frame: SseFrame): SseFrameSignal | void => {
            if (!frame.data) return;
            if (frame.data === "[DONE]") return "end";
            const { payload, error } = parseSseJsonPayload(frame.data, frame.event);
            if (!isPlainRecord(payload)) return;
            if (error) throw responsesFailure(payload["error"] ?? payload);

            switch (payload["type"]) {
              case "response.output_text.delta":
              case "response.refusal.delta":
                return appendText(payload["delta"], payload["item_id"]);

              case "response.reasoning_summary_text.delta":
              case "response.reasoning_text.delta": {
                const delta = payload["delta"];
                if (typeof delta !== "string" || delta.length === 0) return;
                // Each part of a summary is a paragraph with its own title.
                const part = `${String(payload["item_id"])}:${String(payload["summary_index"])}`;
                const separator = summaryPart !== undefined && summaryPart !== part ? "\n\n" : "";
                summaryPart = part;
                onEvent({ type: "reasoning_delta", delta: separator + delta });
                return "output";
              }

              case "response.output_item.added": {
                const item = payload["item"];
                if (
                  isPlainRecord(item) &&
                  item["type"] === "function_call" &&
                  typeof item["call_id"] === "string" &&
                  typeof item["name"] === "string"
                ) {
                  onEvent({ type: "tool_call_start", id: item["call_id"], name: item["name"] });
                  return "output";
                }
                return;
              }

              case "response.function_call_arguments.delta":
                return "output";

              case "response.output_item.done": {
                const [item] = replayableItems([payload["item"]]);
                if (!item) return;
                items.push(item);
                const toolCall = readFunctionCall(item);
                if (toolCall) {
                  toolCalls.push(toolCall);
                  onEvent({ type: "tool_call_ready", toolCall });
                }
                return;
              }

              case "response.completed":
              case "response.incomplete":
              case "response.failed": {
                finished = isPlainRecord(payload["response"]) ? payload["response"] : {};
                usage = extractUsage(finished["usage"]);
                if (usage) onEvent({ type: "usage", usage });
                if (payload["type"] === "response.failed") {
                  throw responsesFailure(finished["error"]);
                }
                return "end";
              }
            }
          };

          const { aborted, interrupted } = await consumeSseTurn({
            response,
            signal: params.signal,
            onFrame,
            hasPartialResult: () => text.trim().length > 0 || toolCalls.length > 0,
            limits: {
              ...silenceLimitsForEffort(effort),
              // The model can go back to thinking, unseen, after a remark or a tool call.
              betweenFramesMs: PROVIDER_FIRST_OUTPUT_TIMEOUT_MS,
            },
          });

          if (aborted || params.signal.aborted) {
            const abortedResult = abortedToolTurnResult(text, toolCalls, usage);
            onEvent({ type: "finish", result: abortedResult });
            return abortedResult;
          }

          const { reachedOutputLimit, emptyReason } = readEnding(finished);
          return finalizeOrRecoverEmptySseTurn({
            parsedResult: {
              ...resolveSseTurnOutcome({
                text,
                toolCalls: withOriginalItems(toolCalls, items),
                interrupted,
                reachedOutputLimit,
              }),
              usage,
              ...(emptyReason ? { emptyReason } : {}),
            },
            modelMaxOutputTokens: model.maxOutputTokens,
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
