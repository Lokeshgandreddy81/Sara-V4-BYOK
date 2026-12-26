import { toPortableToolSchema } from "./toolSchema.js";
import {
  getModelMeta,
  PROVIDER_CATALOG,
  PROVIDER_IDS,
  resolveLiveModelId,
  type ProviderId,
} from "@charan-interiors/contracts";
import { isValidApiKey } from "../../../platform/config/index.js";
import { redactSecretsString } from "../../../platform/observability/logger.js";
import {
  fetchProvider,
  resolveProviderCredentials,
  resolveToolTurnEffort,
  type LlmGenerateParams,
} from "./llm.service.js";
import { ProviderHttpError } from "./providerErrors.js";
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

/**
 * Providers this adapter serves: catalog opt-in (`supportsSwarmTools`) on a provider whose chat
 * API is plain OpenAI Chat Completions with Bearer auth. Anthropic and Gemini-family providers
 * have their own adapters; Azure (api-key auth, deployment URLs) and Bedrock are excluded.
 */
const NON_OPENAI_TOOL_APIS = new Set<ProviderId>([
  "anthropic",
  "google",
  "google-vertex",
  "azure",
  "amazon-bedrock",
]);
const OPENAI_COMPATIBLE_PROVIDERS = new Set<ProviderId>(
  PROVIDER_IDS.filter(
    (provider) =>
      PROVIDER_CATALOG[provider].supportsSwarmTools === true && !NON_OPENAI_TOOL_APIS.has(provider)
  )
);

type OpenAiJsonResponse = {
  choices?: Array<{
    message?: {
      content?: unknown;
      reasoning_content?: unknown;
      reasoning?: unknown;
      reasoning_details?: unknown;
      tool_calls?: Array<{
        id?: unknown;
        function?: { name?: unknown; arguments?: unknown };
      }>;
    };
    finish_reason?: unknown;
  }>;
  usage?: {
    prompt_tokens?: unknown;
    completion_tokens?: unknown;
    total_tokens?: unknown;
    cached_tokens?: unknown;
    prompt_tokens_details?: { cached_tokens?: unknown };
  };
};

interface TrackedOpenAiToolCall {
  /** The provider's own index, if it sends one. */
  index: number | undefined;
  /** Order of arrival in the turn; names calls the provider gave no id. */
  position: number;
  id?: string;
  name?: string;
  arguments: string;
  started: boolean;
  finalized: boolean;
}

function extractOpenAiUsage(rawUsage: unknown): SwarmToolTurnUsage | null {
  if (!isPlainRecord(rawUsage)) return null;
  const details = isPlainRecord(rawUsage["prompt_tokens_details"])
    ? rawUsage["prompt_tokens_details"]
    : undefined;
  return normalizeSwarmUsage(
    rawUsage["prompt_tokens"],
    rawUsage["completion_tokens"],
    rawUsage["total_tokens"],
    details?.["cached_tokens"] ?? rawUsage["cached_tokens"]
  );
}

function extractReasoningFromRecord(record: Record<string, unknown> | undefined): {
  reasoningContent?: string;
  reasoningDetails?: unknown[];
} {
  if (!record) return {};
  const rawContent =
    typeof record["reasoning_content"] === "string" && record["reasoning_content"].length > 0
      ? record["reasoning_content"]
      : typeof record["reasoning"] === "string" && record["reasoning"].length > 0
        ? record["reasoning"]
        : undefined;
  const rawDetails = Array.isArray(record["reasoning_details"])
    ? record["reasoning_details"]
    : undefined;
  return {
    ...(rawContent ? { reasoningContent: rawContent } : {}),
    ...(rawDetails && rawDetails.length > 0 ? { reasoningDetails: rawDetails } : {}),
  };
}

/** The provider ended the turn on policy grounds, so asking again gets the same nothing. */
function openAiEmptyReason(finishReason: unknown): string | undefined {
  return finishReason === "content_filter" || finishReason === "refusal"
    ? `FINISH_REASON:${finishReason.toUpperCase()}`
    : undefined;
}

/** The tracked call a streamed fragment belongs to, or undefined when it opens a new one. */
function findTrackedToolCall(
  calls: readonly TrackedOpenAiToolCall[],
  fragment: { index: number | undefined; id: string | undefined; opensCall: boolean }
): TrackedOpenAiToolCall | undefined {
  const { index, id, opensCall } = fragment;
  const current = (index === undefined ? calls : calls.filter((call) => call.index === index)).at(
    -1
  );
  // Some gateways give every parallel call the same index, or none; there a new id with a name
  // is what marks the next call.
  if (current && opensCall && id && current.id && current.id !== id) {
    return calls.find((call) => call.id === id);
  }
  return current;
}

function parseOpenAiJsonResponse(
  data: OpenAiJsonResponse,
  messageCount: number
): SwarmToolTurnResult {
  const choice = data.choices?.[0];
  const message = choice?.message;
  const { reasoningContent, reasoningDetails } = extractReasoningFromRecord(
    isPlainRecord(message) ? message : undefined
  );
  const toolCalls: SwarmToolCall[] = (message?.tool_calls ?? []).flatMap((call, index) => {
    if (typeof call.function?.name !== "string") return [];
    const id =
      typeof call.id === "string" && call.id.length > 0
        ? call.id
        : `openai_call_${messageCount}_${index}`;
    const rawArguments = typeof call.function.arguments === "string" ? call.function.arguments : "";
    const parsedArgs = parseSwarmToolArguments(rawArguments);
    return [
      {
        id,
        name: call.function.name,
        input: parsedArgs.input,
        ...(parsedArgs.inputError ? { inputError: parsedArgs.inputError } : {}),
        ...(index === 0 && reasoningContent ? { reasoningContent } : {}),
        ...(index === 0 && reasoningDetails ? { reasoningDetails } : {}),
      },
    ];
  });
  const usage = extractOpenAiUsage(data.usage);
  const finish = choice?.finish_reason;
  const emptyReason = openAiEmptyReason(finish);
  return {
    ...resolveSseTurnOutcome({
      text: typeof message?.content === "string" ? message.content : "",
      toolCalls,
      interrupted: false,
      reachedOutputLimit: finish === "length",
    }),
    usage,
    ...(emptyReason ? { emptyReason } : {}),
  };
}

function extractOpenAiDeltaText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (isPlainRecord(part) && typeof part["text"] === "string" ? part["text"] : ""))
      .join("");
  }
  return "";
}

export function createOpenAiCompatibleSwarmToolTurnAdapter(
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
  const provider =
    llmParams.modelId === "custom-model" ? (llmParams.customProvider ?? "custom") : model.provider;
  if (!OPENAI_COMPATIBLE_PROVIDERS.has(provider) || !isValidApiKey(llmParams.injectedApiKey))
    return null;
  if (llmParams.modelId !== "custom-model" && model.supportsTools !== true) return null;

  const credentials = resolveProviderCredentials(
    llmParams.modelId,
    llmParams.injectedApiKey,
    llmParams.injectedBaseUrl,
    llmParams.customModel,
    llmParams.customProvider,
    llmParams.allowLocalHttpForTests
  );
  if (credentials.provider !== provider) return null;
  const effort = resolveToolTurnEffort(llmParams, provider, credentials.upstreamModelId);

  const buildRequest = (params: SwarmToolTurnParams, stream: boolean) => ({
    url: `${credentials.baseUrl.replace(/\/+$/, "")}/chat/completions`,
    init: {
      method: "POST",
      signal: params.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${credentials.apiKey.replace(/[^\x21-\x7E]/g, "")}`,
      },
      body: JSON.stringify({
        model: credentials.upstreamModelId,
        [provider === "openai" ? "max_completion_tokens" : "max_tokens"]: Math.min(
          model.maxOutputTokens ?? 8192,
          params.maxOutputTokens ?? 8192
        ),
        messages: toOpenAiMessages(params.messages, params.systemPrompt, {
          // DeepSeek refuses a request with tools if any earlier answer lacks this field.
          alwaysSendReasoning: provider === "deepseek",
        }),
        ...(effort ? { reasoning_effort: effort } : {}),
        ...(params.tools.length
          ? {
              tools: params.tools.map((tool) => ({
                type: "function",
                function: {
                  name: tool.name,
                  description: tool.description,
                  parameters: toPortableToolSchema(tool.inputSchema),
                },
              })),
              tool_choice: params.toolChoice ?? "auto",
            }
          : {}),
        ...(stream
          ? {
              stream: true,
              ...(provider === "openai" ? { stream_options: { include_usage: true } } : {}),
            }
          : {}),
      }),
    } satisfies RequestInit,
  });

  const assertOkResponse = async (response: Response) => {
    if (!response.ok) {
      throw new ProviderHttpError("Provider", response, await response.text().catch(() => ""));
    }
  };

  const adapter: SwarmToolTurnAdapter = {
    providerId: provider,
    modelUsed: credentials.upstreamModelId,
    async runToolTurn(params): Promise<SwarmToolTurnResult> {
      if (params.signal.aborted) {
        return abortedToolTurnResult();
      }
      const { url, init } = buildRequest(params, false);
      const response = await fetchProvider(url, init, llmParams.allowLocalHttpForTests === true);
      await assertOkResponse(response);
      const data = (await response.json()) as OpenAiJsonResponse;
      return parseOpenAiJsonResponse(data, params.messages.length);
    },

    async streamToolTurn(params, onEvent): Promise<SwarmToolTurnResult> {
      const { url, init } = buildRequest(params, true);
      return executeStreamingToolRequest<OpenAiJsonResponse>({
        signal: params.signal,
        onEvent,
        fetchResponse: () => fetchProvider(url, init, llmParams.allowLocalHttpForTests === true),
        assertOk: assertOkResponse,
        parseJsonFallback: (data) => parseOpenAiJsonResponse(data, params.messages.length),
        consumeSse: async (response) => {
          let text = "";
          let reasoningContent = "";
          const reasoningDetails: unknown[] = [];
          const toolCalls: SwarmToolCall[] = [];
          const trackedCalls: TrackedOpenAiToolCall[] = [];
          let finishReason: unknown;
          let lastUsage: SwarmToolTurnUsage | null = null;

          const resolveCallId = (entry: TrackedOpenAiToolCall): string =>
            entry.id && entry.id.length > 0
              ? entry.id
              : `openai_call_${params.messages.length}_${entry.position}`;

          const finalizeEntry = (entry: TrackedOpenAiToolCall) => {
            if (entry.finalized) return;
            entry.finalized = true;
            if (!entry.name) return;
            const id = resolveCallId(entry);
            if (!entry.started) {
              entry.started = true;
              onEvent({ type: "tool_call_start", id, name: entry.name });
            }
            const parsedArgs = parseSwarmToolArguments(entry.arguments);
            const toolCall: SwarmToolCall = {
              id,
              name: entry.name,
              input: parsedArgs.input,
              ...(parsedArgs.inputError ? { inputError: parsedArgs.inputError } : {}),
              ...(toolCalls.length === 0 && reasoningContent.length > 0
                ? { reasoningContent }
                : {}),
              ...(toolCalls.length === 0 && reasoningDetails.length > 0
                ? { reasoningDetails: [...reasoningDetails] }
                : {}),
            };
            toolCalls.push(toolCall);
            onEvent({ type: "tool_call_ready", toolCall });
          };

          const finalizeAllPending = () => {
            for (const entry of trackedCalls) finalizeEntry(entry);
          };

          /** For a turn that was cut off, where only a call with whole arguments can be trusted. */
          const finalizeCompletePending = () => {
            for (const entry of trackedCalls) {
              if (entry.arguments.trim() && !parseSwarmToolArguments(entry.arguments).inputError) {
                finalizeEntry(entry);
              }
            }
          };

          const finalizeFinishedTurn = () => {
            if (finishReason === "length") finalizeCompletePending();
            else finalizeAllPending();
          };

          const onFrame = (frame: SseFrame): SseFrameSignal | void => {
            if (!frame.data) return;
            if (frame.data === "[DONE]") {
              finalizeFinishedTurn();
              return "end";
            }

            const { payload, error } = parseSseJsonPayload(frame.data, frame.event);
            if (error) {
              const prefix = error.status !== undefined ? ` (${error.status})` : "";
              throw new Error(
                `Provider API error${prefix}: ${redactSecretsString(error.message || response.statusText)}`
              );
            }
            if (!isPlainRecord(payload)) return;

            let signalled: SseFrameSignal | undefined;
            const choices = Array.isArray(payload["choices"]) ? payload["choices"] : undefined;
            const choice = choices && isPlainRecord(choices[0]) ? choices[0] : undefined;
            if (choice) {
              const delta = isPlainRecord(choice["delta"]) ? choice["delta"] : undefined;
              if (delta) {
                const reasoningChunk =
                  typeof delta["reasoning_content"] === "string"
                    ? delta["reasoning_content"]
                    : typeof delta["reasoning"] === "string"
                      ? delta["reasoning"]
                      : "";
                if (reasoningChunk.length > 0) {
                  signalled = "output";
                  reasoningContent += reasoningChunk;
                  onEvent({ type: "reasoning_delta", delta: reasoningChunk });
                }
                if (Array.isArray(delta["reasoning_details"])) {
                  reasoningDetails.push(...delta["reasoning_details"]);
                }
                const textDelta = extractOpenAiDeltaText(delta["content"]);
                if (textDelta.length > 0) {
                  signalled = "output";
                  text += textDelta;
                  onEvent({ type: "text_delta", delta: textDelta });
                }

                const deltaToolCalls = Array.isArray(delta["tool_calls"])
                  ? delta["tool_calls"]
                  : undefined;
                if (deltaToolCalls) {
                  for (const rawFragment of deltaToolCalls) {
                    if (!isPlainRecord(rawFragment)) continue;
                    signalled = "output";
                    const index =
                      typeof rawFragment["index"] === "number" ? rawFragment["index"] : undefined;
                    const id =
                      typeof rawFragment["id"] === "string" && rawFragment["id"].length > 0
                        ? rawFragment["id"]
                        : undefined;
                    const fn = isPlainRecord(rawFragment["function"])
                      ? rawFragment["function"]
                      : undefined;
                    const name =
                      typeof fn?.["name"] === "string" && fn["name"].length > 0
                        ? fn["name"]
                        : undefined;

                    let entry = findTrackedToolCall(trackedCalls, {
                      index,
                      id,
                      opensCall: name !== undefined,
                    });
                    if (!entry) {
                      // Calls stream one after another, so a new one means the rest are whole.
                      finalizeAllPending();
                      entry = {
                        index,
                        position: trackedCalls.length,
                        arguments: "",
                        started: false,
                        finalized: false,
                      };
                      trackedCalls.push(entry);
                    }

                    if (id) entry.id = id;
                    if (fn) {
                      // Some providers repeat the whole name on every fragment.
                      if (name && name !== entry.name) {
                        entry.name = `${entry.name ?? ""}${name}`;
                      }
                      if (typeof fn["arguments"] === "string") {
                        entry.arguments += fn["arguments"];
                      }
                    }
                    if (entry.name && !entry.started) {
                      entry.started = true;
                      onEvent({
                        type: "tool_call_start",
                        id: resolveCallId(entry),
                        name: entry.name,
                      });
                    }
                  }
                }
              }

              if (
                typeof choice["finish_reason"] === "string" &&
                choice["finish_reason"].length > 0
              ) {
                finishReason = choice["finish_reason"];
                signalled = "finish";
                finalizeFinishedTurn();
              }
            }

            const nextUsage = extractOpenAiUsage(payload["usage"]);
            if (nextUsage) {
              lastUsage = nextUsage;
              onEvent({ type: "usage", usage: nextUsage });
            }
            return signalled;
          };

          const { aborted, interrupted } = await consumeSseTurn({
            response,
            signal: params.signal,
            onFrame,
            hasPartialResult: () => text.trim().length > 0 || toolCalls.length > 0,
            limits: silenceLimitsForEffort(effort),
          });

          if (aborted || params.signal.aborted) {
            const abortedResult = abortedToolTurnResult(text, toolCalls, lastUsage);
            onEvent({ type: "finish", result: abortedResult });
            return abortedResult;
          }

          if (interrupted) finalizeCompletePending();

          const emptyReason = openAiEmptyReason(finishReason);
          const result: SwarmToolTurnResult = {
            ...resolveSseTurnOutcome({
              text,
              toolCalls,
              interrupted,
              reachedOutputLimit: finishReason === "length",
            }),
            usage: lastUsage,
            ...(emptyReason ? { emptyReason } : {}),
          };
          return finalizeOrRecoverEmptySseTurn({
            parsedResult: result,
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

export function isOpenAiCompatibleSwarmProvider(provider: ProviderId): boolean {
  return OPENAI_COMPATIBLE_PROVIDERS.has(provider);
}

function toOpenAiMessages(
  messages: SwarmToolTurnMessage[],
  systemPrompt: string,
  { alwaysSendReasoning }: { alwaysSendReasoning: boolean }
) {
  const result: Array<Record<string, unknown>> = [{ role: "system", content: systemPrompt }];
  for (const message of messages) {
    if (typeof message.content === "string") {
      result.push({
        role: message.role,
        content: message.content,
        ...(alwaysSendReasoning && message.role === "assistant" ? { reasoning_content: "" } : {}),
      });
      continue;
    }
    const blocks = message.content;
    if (message.role === "assistant") {
      const text = blocks.flatMap((block) =>
        block.type === "text" && typeof block.text === "string" ? [block.text] : []
      );
      const toolCalls = blocks.flatMap((block) =>
        block.type === "tool_use" && typeof block.id === "string" && typeof block.name === "string"
          ? [
              {
                id: block.id,
                type: "function",
                function: { name: block.name, arguments: JSON.stringify(block.input ?? {}) },
              },
            ]
          : []
      );
      const reasoningParts: string[] = [];
      const reasoningDetails: unknown[] = [];
      for (const block of blocks) {
        if (block.type !== "tool_use") continue;
        if (
          typeof block.reasoningContent === "string" &&
          block.reasoningContent.length > 0 &&
          !reasoningParts.includes(block.reasoningContent)
        ) {
          reasoningParts.push(block.reasoningContent);
        }
        if (Array.isArray(block.reasoningDetails) && block.reasoningDetails.length > 0) {
          reasoningDetails.push(...block.reasoningDetails);
        }
      }
      result.push({
        role: "assistant",
        ...(text.length ? { content: text.join("\n") } : { content: null }),
        ...(reasoningParts.length > 0 || alwaysSendReasoning
          ? { reasoning_content: reasoningParts.join("\n") }
          : {}),
        ...(reasoningDetails.length > 0 ? { reasoning_details: reasoningDetails } : {}),
        ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
      });
    } else {
      // Text and images the user sent together stay in one message; tool results each become
      // their own `tool` message.
      let pending: Array<Record<string, unknown>> = [];
      const flush = () => {
        if (pending.some((part) => part["type"] === "image_url")) {
          result.push({ role: "user", content: pending });
        } else {
          for (const part of pending) result.push({ role: "user", content: part["text"] });
        }
        pending = [];
      };
      for (const block of blocks) {
        const image = readImageBlock(block);
        if (block.type === "tool_result" && typeof block.tool_use_id === "string") {
          flush();
          result.push({
            role: "tool",
            tool_call_id: block.tool_use_id,
            content:
              typeof block.content === "string"
                ? block.content
                : JSON.stringify(block.content ?? ""),
          });
        } else if (block.type === "text" && typeof block.text === "string") {
          pending.push({ type: "text", text: block.text });
        } else if (image) {
          pending.push({
            type: "image_url",
            image_url: { url: `data:${image.mimeType};base64,${image.data}` },
          });
        }
      }
      flush();
    }
  }
  return result;
}
