import { toGeminiToolParameters } from "./toolSchema.js";
import { getModelMeta, resolveLiveModelId, type ProviderId } from "@charan-interiors/contracts";
import { isValidApiKey } from "../../../platform/config/index.js";
import { redactSecretsString } from "../../../platform/observability/logger.js";
import {
  fetchProvider,
  resolveProviderCredentials,
  resolveToolTurnEffort,
  type LlmGenerateParams,
} from "./llm.service.js";
import { ProviderHttpError } from "./providerErrors.js";
import { fetchWithVisibleThinking, geminiShowsThoughts } from "./visibleThinking.js";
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

type GeminiJsonResponse = {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: unknown;
        thought?: unknown;
        thoughtSignature?: unknown;
        functionCall?: { name?: unknown; args?: unknown; id?: unknown };
      }>;
    };
    finishReason?: unknown;
  }>;
  promptFeedback?: { blockReason?: unknown };
  usageMetadata?: {
    promptTokenCount?: unknown;
    candidatesTokenCount?: unknown;
    totalTokenCount?: unknown;
    cachedContentTokenCount?: unknown;
  };
};

/**
 * Gemini sends a tool call's arguments as one block, not piece by piece, so a long call looks
 * like silence after the text before it. It also closes the stream itself when done.
 */
const GEMINI_SILENCE_LIMITS = { betweenFramesMs: 120_000, afterFinishMs: 15_000 };

const GEMINI_BLOCKED_FINISH_REASONS = new Set([
  "SAFETY",
  "RECITATION",
  "BLOCKLIST",
  "PROHIBITED_CONTENT",
  "SPII",
]);

/** Google refused the prompt or the answer, so asking again gets the same nothing. */
function geminiEmptyReason(finishReason: unknown, promptFeedback: unknown): string | undefined {
  const blockReason = isPlainRecord(promptFeedback) ? promptFeedback["blockReason"] : undefined;
  if (typeof blockReason === "string" && /^[A-Z][A-Z0-9_]{0,39}$/.test(blockReason)) {
    return `PROMPT_BLOCKED:${blockReason}`;
  }
  return typeof finishReason === "string" && GEMINI_BLOCKED_FINISH_REASONS.has(finishReason)
    ? `FINISH_REASON:${finishReason}`
    : undefined;
}

function parseGeminiArgs(args: unknown): {
  input: Record<string, unknown>;
  inputError?: "invalid_arguments";
} {
  if (args === undefined) {
    return { input: {} };
  }
  if (typeof args === "string") {
    return parseSwarmToolArguments(args);
  }
  if (isPlainRecord(args)) {
    return { input: args };
  }
  return { input: {}, inputError: "invalid_arguments" };
}

function parseGeminiJsonResponse(
  data: GeminiJsonResponse,
  messageCount: number
): SwarmToolTurnResult {
  const parts = data.candidates?.[0]?.content?.parts ?? [];
  const toolCalls: SwarmToolCall[] = parts.flatMap((part, index) => {
    const call = part.functionCall;
    if (!call || typeof call.name !== "string") return [];
    const id =
      typeof call.id === "string" && call.id.length > 0
        ? call.id
        : `gemini_synth_${messageCount}_${index}`;
    const thoughtSignature =
      typeof part.thoughtSignature === "string" && part.thoughtSignature.length > 0
        ? part.thoughtSignature
        : undefined;
    const parsedArgs = parseGeminiArgs(call.args);
    return [
      {
        id,
        name: call.name,
        input: parsedArgs.input,
        ...(parsedArgs.inputError ? { inputError: parsedArgs.inputError } : {}),
        ...(thoughtSignature ? { thoughtSignature } : {}),
      },
    ];
  });
  const usage = normalizeSwarmUsage(
    data.usageMetadata?.promptTokenCount,
    data.usageMetadata?.candidatesTokenCount,
    data.usageMetadata?.totalTokenCount,
    data.usageMetadata?.cachedContentTokenCount
  );
  const finish = data.candidates?.[0]?.finishReason;
  const emptyReason = geminiEmptyReason(finish, data.promptFeedback);
  return {
    ...resolveSseTurnOutcome({
      text: parts
        .flatMap((part) =>
          typeof part.text === "string" && part.thought !== true ? [part.text] : []
        )
        .join("\n"),
      toolCalls,
      interrupted: false,
      reachedOutputLimit: finish === "MAX_TOKENS",
    }),
    usage,
    ...(emptyReason ? { emptyReason } : {}),
  };
}

export function createGeminiSwarmToolTurnAdapter(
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
  const provider: ProviderId =
    llmParams.modelId === "custom-model" ? (llmParams.customProvider ?? "custom") : model.provider;
  if (
    provider !== "google" ||
    (llmParams.modelId !== "custom-model" && model.supportsTools !== true) ||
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
  if (credentials.provider !== "google") return null;
  const thinkingLevel = resolveToolTurnEffort(llmParams, "google", credentials.upstreamModelId);

  const buildRequest = (params: SwarmToolTurnParams, stream: boolean, showThinking = false) => {
    const thinkingConfig = {
      ...(thinkingLevel ? { thinkingLevel } : {}),
      ...(showThinking ? { includeThoughts: true } : {}),
    };
    const body: Record<string, unknown> = {
      systemInstruction: { parts: [{ text: params.systemPrompt }] },
      contents: toGeminiContents(params.messages),
      generationConfig: {
        maxOutputTokens: Math.min(model.maxOutputTokens ?? 8192, params.maxOutputTokens ?? 8192),
        ...(Object.keys(thinkingConfig).length > 0 ? { thinkingConfig } : {}),
      },
      ...(params.tools.length
        ? {
            tools: [
              {
                functionDeclarations: params.tools.map((tool) => {
                  const parameters = toGeminiToolParameters(tool.inputSchema);
                  return {
                    name: tool.name,
                    description: tool.description,
                    ...(parameters ? { parameters } : {}),
                  };
                }),
              },
            ],
            toolConfig: {
              functionCallingConfig: { mode: params.toolChoice === "none" ? "NONE" : "AUTO" },
            },
          }
        : {}),
    };
    const base = `${credentials.baseUrl.replace(/\/+$/, "")}/models/${encodeURIComponent(credentials.upstreamModelId)}`;
    return {
      url: stream ? `${base}:streamGenerateContent?alt=sse` : `${base}:generateContent`,
      init: {
        method: "POST",
        signal: params.signal,
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": credentials.apiKey.replace(/[^\x21-\x7E]/g, ""),
        },
        body: JSON.stringify(body),
      } satisfies RequestInit,
    };
  };

  const assertOkResponse = async (response: Response) => {
    if (!response.ok) {
      throw new ProviderHttpError("Provider", response, await response.text().catch(() => ""));
    }
  };

  const adapter: SwarmToolTurnAdapter = {
    providerId: "google",
    modelUsed: credentials.upstreamModelId,
    async runToolTurn(params): Promise<SwarmToolTurnResult> {
      if (params.signal.aborted) {
        return abortedToolTurnResult();
      }
      const { url, init } = buildRequest(params, false);
      const response = await fetchProvider(url, init, llmParams.allowLocalHttpForTests === true);
      await assertOkResponse(response);
      const data = (await response.json()) as GeminiJsonResponse;
      return parseGeminiJsonResponse(data, params.messages.length);
    },

    async streamToolTurn(params, onEvent): Promise<SwarmToolTurnResult> {
      return executeStreamingToolRequest<GeminiJsonResponse>({
        signal: params.signal,
        onEvent,
        fetchResponse: () =>
          fetchWithVisibleThinking({
            apiKey: credentials.apiKey,
            modelId: credentials.upstreamModelId,
            available: geminiShowsThoughts(credentials.upstreamModelId),
            send: (showThinking) => {
              const { url, init } = buildRequest(params, true, showThinking);
              return fetchProvider(url, init, llmParams.allowLocalHttpForTests === true);
            },
          }),
        assertOk: assertOkResponse,
        parseJsonFallback: (data) => parseGeminiJsonResponse(data, params.messages.length),
        consumeSse: async (response) => {
          let text = "";
          const toolCalls: SwarmToolCall[] = [];
          let partCounter = 0;
          let finishReason: unknown;
          let promptFeedback: unknown;
          let inputTokens: number | undefined;
          let outputTokens: number | undefined;
          let totalTokens: number | undefined;
          let cachedTokens: number | undefined;
          let lastUsage: SwarmToolTurnUsage | null = null;

          const onFrame = (frame: SseFrame): SseFrameSignal | void => {
            if (!frame.data) return;
            if (frame.data === "[DONE]") return "end";
            const { payload, error } = parseSseJsonPayload(frame.data, frame.event);
            if (error) {
              const prefix = error.status !== undefined ? ` (${error.status})` : "";
              throw new Error(
                `Provider API error${prefix}: ${redactSecretsString(error.message || response.statusText)}`
              );
            }
            if (!isPlainRecord(payload)) return;

            let signalled: SseFrameSignal | undefined;
            promptFeedback ??= payload["promptFeedback"];
            const candidates = Array.isArray(payload["candidates"])
              ? payload["candidates"]
              : undefined;
            const candidate =
              candidates && isPlainRecord(candidates[0]) ? candidates[0] : undefined;
            if (candidate) {
              const content = isPlainRecord(candidate["content"])
                ? candidate["content"]
                : undefined;
              const parts = content && Array.isArray(content["parts"]) ? content["parts"] : [];
              for (const part of parts) {
                const currentPartIndex = partCounter;
                partCounter += 1;
                if (!isPlainRecord(part)) continue;
                signalled = "output";
                if (typeof part["text"] === "string" && part["text"].length > 0) {
                  if (part["thought"] === true) {
                    onEvent({ type: "reasoning_delta", delta: part["text"] });
                  } else {
                    text += part["text"];
                    onEvent({ type: "text_delta", delta: part["text"] });
                  }
                }
                const call = isPlainRecord(part["functionCall"]) ? part["functionCall"] : undefined;
                if (call && typeof call["name"] === "string") {
                  const id =
                    typeof call["id"] === "string" && call["id"].length > 0
                      ? call["id"]
                      : `gemini_synth_${params.messages.length}_${currentPartIndex}`;
                  const thoughtSignature =
                    typeof part["thoughtSignature"] === "string" &&
                    part["thoughtSignature"].length > 0
                      ? part["thoughtSignature"]
                      : undefined;
                  const parsedArgs = parseGeminiArgs(call["args"]);
                  const toolCall: SwarmToolCall = {
                    id,
                    name: call["name"],
                    input: parsedArgs.input,
                    ...(parsedArgs.inputError ? { inputError: parsedArgs.inputError } : {}),
                    ...(thoughtSignature ? { thoughtSignature } : {}),
                  };
                  onEvent({ type: "tool_call_start", id: toolCall.id, name: toolCall.name });
                  toolCalls.push(toolCall);
                  onEvent({ type: "tool_call_ready", toolCall });
                }
              }
              if (candidate["finishReason"]) {
                finishReason = candidate["finishReason"];
                signalled = "finish";
              }
            }

            const usageMeta = isPlainRecord(payload["usageMetadata"])
              ? payload["usageMetadata"]
              : undefined;
            if (usageMeta) {
              const inTok = usageMeta["promptTokenCount"];
              const outTok = usageMeta["candidatesTokenCount"];
              const totTok = usageMeta["totalTokenCount"];
              const cacheTok = usageMeta["cachedContentTokenCount"];
              if (typeof inTok === "number" && Number.isFinite(inTok) && inTok >= 0) {
                inputTokens = inTok;
              }
              if (typeof outTok === "number" && Number.isFinite(outTok) && outTok >= 0) {
                outputTokens = outTok;
              }
              if (typeof totTok === "number" && Number.isFinite(totTok) && totTok >= 0) {
                totalTokens = totTok;
              }
              if (typeof cacheTok === "number" && Number.isFinite(cacheTok) && cacheTok >= 0) {
                cachedTokens = cacheTok;
              }
              const nextUsage = normalizeSwarmUsage(
                inputTokens,
                outputTokens,
                totalTokens,
                cachedTokens
              );
              if (nextUsage && !swarmUsageEquals(lastUsage, nextUsage)) {
                lastUsage = nextUsage;
                onEvent({ type: "usage", usage: nextUsage });
              }
            }
            return signalled;
          };

          const { aborted, interrupted } = await consumeSseTurn({
            response,
            signal: params.signal,
            onFrame,
            hasPartialResult: () => text.trim().length > 0 || toolCalls.length > 0,
            limits: GEMINI_SILENCE_LIMITS,
          });

          if (aborted || params.signal.aborted) {
            const abortedResult = abortedToolTurnResult(text, toolCalls, lastUsage);
            onEvent({ type: "finish", result: abortedResult });
            return abortedResult;
          }

          const emptyReason = geminiEmptyReason(finishReason, promptFeedback);
          const result: SwarmToolTurnResult = {
            ...resolveSseTurnOutcome({
              text,
              toolCalls,
              interrupted,
              reachedOutputLimit: finishReason === "MAX_TOKENS",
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

function toGeminiContents(messages: SwarmToolTurnMessage[]) {
  const callsById = new Map<string, { name: string; providerCallId?: string }>();
  return messages.map((message) => {
    if (typeof message.content === "string") {
      return {
        role: message.role === "assistant" ? "model" : "user",
        parts: [{ text: message.content }],
      };
    }
    const parts: Array<Record<string, unknown>> = [];
    for (const block of message.content) {
      const image = readImageBlock(block);
      if (block.type === "text" && typeof block.text === "string" && block.text.length > 0) {
        parts.push({ text: block.text });
      } else if (image) {
        parts.push({ inlineData: { mimeType: image.mimeType, data: image.data } });
      } else if (
        block.type === "tool_use" &&
        typeof block.id === "string" &&
        typeof block.name === "string"
      ) {
        const providerCallId = !block.id.startsWith("gemini_synth_") ? block.id : undefined;
        const thoughtSignature =
          typeof block.thoughtSignature === "string" && block.thoughtSignature.length > 0
            ? block.thoughtSignature
            : undefined;
        callsById.set(block.id, {
          name: block.name,
          ...(providerCallId ? { providerCallId } : {}),
        });
        parts.push({
          functionCall: {
            name: block.name,
            ...(providerCallId ? { id: providerCallId } : {}),
            args: block.input ?? {},
          },
          ...(thoughtSignature ? { thoughtSignature } : {}),
        });
      } else if (block.type === "tool_result" && typeof block.tool_use_id === "string") {
        const call = callsById.get(block.tool_use_id);
        if (call) {
          parts.push({
            functionResponse: {
              name: call.name,
              ...(call.providerCallId ? { id: call.providerCallId } : {}),
              response: toGeminiToolResult(block),
            },
          });
        } else {
          // Preserve orphaned tool results (e.g., after history compaction/truncation)
          // as text context instead of silently dropping them.
          const rawContent =
            typeof block.content === "string" ? block.content : JSON.stringify(block.content ?? "");
          parts.push({
            text: `[Tool result ${block.tool_use_id}]: ${rawContent}`,
          });
        }
      }
    }
    return {
      role: message.role === "assistant" ? "model" : "user",
      parts: parts.length > 0 ? parts : [{ text: " " }],
    };
  });
}

function toGeminiToolResult(block: Record<string, unknown>): Record<string, unknown> {
  const rawContent =
    typeof block.content === "string" ? block.content : JSON.stringify(block.content ?? "");
  let payload: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = JSON.parse(rawContent);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      payload = parsed as Record<string, unknown>;
    }
  } catch {
    payload = null;
  }
  const status = payload?.status;
  const normalizedStatus: "ok" | "empty" | "failed" | "aborted" =
    status === "ok" || status === "empty" || status === "failed" || status === "aborted"
      ? status
      : block.is_error === true
        ? "failed"
        : "ok";
  const resultText =
    typeof payload?.excerpt === "string"
      ? payload.excerpt
      : typeof payload?.result === "string"
        ? payload.result
        : rawContent;
  const evidenceId = typeof payload?.evidenceId === "string" ? payload.evidenceId : "";

  if (!payload) {
    return { result: resultText, status: normalizedStatus, evidenceId };
  }

  // Keep evidence-shaped payloads concise while preserving arbitrary structured JSON keys
  // from non-evidence tools so Gemini does not lose structured tool output fields.
  const isEvidencePayload =
    "evidenceId" in payload || "excerpt" in payload || "sourceLabel" in payload;
  if (isEvidencePayload) {
    return { result: resultText, status: normalizedStatus, evidenceId };
  }
  return {
    ...payload,
    result: resultText,
    status: normalizedStatus,
    evidenceId,
  };
}
