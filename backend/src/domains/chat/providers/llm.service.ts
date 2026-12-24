import { lookup } from "node:dns/promises";
import { isIP, type LookupFunction } from "node:net";
import { BedrockEventStream } from "./bedrockEventStream.js";
import { Agent } from "undici";
import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import {
  CURATED_MODEL_IDS,
  PROVIDER_CATALOG,
  MODEL_REGISTRY,
  isProviderRetired,
  getModelMeta,
  resolveLiveModelId,
  type ProviderId,
  type ChatMessage,
} from "@charan-interiors/contracts";
import { isValidApiKey, normalizeBaseUrl } from "../../../platform/config/index.js";
import { AppError } from "../../../platform/errors/errors.js";
import { logEvent, redactSecretsString } from "../../../platform/observability/logger.js";
import { startGenAiSpan } from "../../../platform/observability/genAiTracer.js";
import {
  activeProviderPiiVault,
  restoreProviderJsonResponse,
  tokenizeProviderRequest,
  unredactedImagesAllowed,
} from "../../../platform/privacy/providerPiiBoundary.js";
import { planAnthropicCacheBreakpoints } from "./promptCachePlanner.js";

export interface LlmGenerateParams {
  modelId: string;
  customModel?: string | undefined;
  messages: ChatMessage[];
  imagePages?: Array<{ pageNumber: number; mimeType: string; base64Data: string }> | undefined;
  images?: Array<{ name?: string | undefined; mimeType: string; base64Data: string }> | undefined;
  systemInstruction: string;
  effort?: string | undefined;
  injectedApiKey?: string | undefined;
  injectedBaseUrl?: string | undefined;
  customProvider?: ProviderId | undefined;
  responseFormat?: "json" | undefined;
  maxOutputTokens?: number | undefined;
  /** Test-only opt-in for a loopback fake Google HTTP server. */
  allowLocalHttpForTests?: boolean | undefined;
  signal?: AbortSignal | undefined;
}

export interface LlmGenerateResult {
  text: string;
  modelUsed: string;
  providerUsed: ProviderId;
  usage?:
    | {
        inputTokens?: number;
        outputTokens?: number;
        totalTokens?: number;
        cachedTokens?: number;
      }
    | undefined;
  finishReason?: string | undefined;
}

export type LlmStreamEvent =
  { type: "token"; delta: string } | { type: "done"; result: LlmGenerateResult };

function getSseProviderError(
  data: unknown,
  eventType: string
): { message: string; status?: number } | null {
  if (!data || typeof data !== "object") return null;
  const payload = data as Record<string, unknown>;
  const error = payload.error;
  if (!error && eventType !== "error" && payload.type !== "error") return null;

  const errorPayload =
    error && typeof error === "object" ? (error as Record<string, unknown>) : payload;
  const message =
    typeof error === "string"
      ? error
      : typeof errorPayload.message === "string"
        ? errorPayload.message
        : JSON.stringify(errorPayload);
  const code = errorPayload.code ?? errorPayload.status ?? payload.code ?? payload.status;
  const status = typeof code === "number" && code >= 400 && code <= 599 ? code : undefined;
  const type = typeof errorPayload.type === "string" ? errorPayload.type : undefined;
  const fullMessage = type && !message.includes(type) ? `${type}: ${message}` : message;

  return { message: redactSecretsString(fullMessage), ...(status ? { status } : {}) };
}

const DEFAULT_SSE_INITIAL_CHUNK_TIMEOUT_MS = 90_000;
const DEFAULT_SSE_CHUNK_TIMEOUT_MS = 25_000;
const DEFAULT_SSE_INITIAL_EVENT_TIMEOUT_MS = 120_000;
const DEFAULT_SSE_EVENT_TIMEOUT_MS = 30_000;
const PROVIDER_CONNECT_TIMEOUT_MS = 15_000;
const PROVIDER_HEADERS_TIMEOUT_MS = 90_000;
/** Longest silence allowed between response body chunks before the socket is dropped. */
const PROVIDER_BODY_IDLE_TIMEOUT_MS = 300_000;

function cancelStreamReaderBounded(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<void> {
  return Promise.race([
    reader.cancel().catch(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, 300)),
  ]);
}

function readStreamChunkWithTimeout(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  signal?: AbortSignal,
  chunkTimeoutMs = DEFAULT_SSE_CHUNK_TIMEOUT_MS
): Promise<ReadableStreamReadResult<Uint8Array>> {
  if (signal?.aborted) {
    return Promise.reject(
      signal.reason instanceof Error
        ? signal.reason
        : new DOMException("The provider request was aborted.", "AbortError")
    );
  }
  return new Promise<ReadableStreamReadResult<Uint8Array>>((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      if (timer) clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(
        signal?.reason instanceof Error
          ? signal.reason
          : new DOMException("The provider request was aborted.", "AbortError")
      );
    };
    const timer =
      chunkTimeoutMs > 0
        ? setTimeout(() => {
            if (settled) return;
            settled = true;
            cleanup();
            const err = new Error("Provider stream stalled (no data received).") as Error & {
              code?: string;
            };
            err.code = "ETIMEDOUT";
            reject(err);
          }, chunkTimeoutMs)
        : undefined;
    signal?.addEventListener("abort", onAbort, { once: true });
    reader.read().then(
      (chunk) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(chunk);
      },
      (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      }
    );
  });
}

export async function consumeSseResponse(
  response: Response,
  extract: (data: unknown) => string | null,
  onDelta: (delta: string) => void,
  onEvent?: (data: unknown, eventType: string) => void,
  options?: {
    signal?: AbortSignal | undefined;
    chunkTimeoutMs?: number | undefined;
    eventTimeoutMs?: number | undefined;
  }
): Promise<string> {
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    const safeBody = redactSecretsString(body.slice(0, 1000) || response.statusText);
    throw new Error(`Provider API error (${response.status}): ${safeBody}`);
  }
  if (!response.body) throw new Error("Provider returned no streaming body.");
  if (options?.signal?.aborted) {
    await response.body.cancel().catch(() => undefined);
    throw options.signal.reason instanceof Error
      ? options.signal.reason
      : new DOMException("The provider request was aborted.", "AbortError");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let currentEvent = "";
  let dataLines: string[] = [];
  let full = "";
  let reachedEnd = false;
  // The short steady-state timeouts start at the first text, not the first byte: providers often
  // send a content-less opening frame (role, message_start) and then reason in silence, and that
  // wait is still part of time-to-first-token.
  let receivedAnyText = false;
  let lastFrameAt = Date.now();

  const dispatchFrame = () => {
    if (dataLines.length === 0) {
      currentEvent = "";
      return;
    }
    const data = dataLines.join("\n");
    const eventType = currentEvent;
    currentEvent = "";
    dataLines = [];
    if (!data) return;
    lastFrameAt = Date.now();
    if (data === "[DONE]") return;

    let parsed: unknown;
    try {
      parsed = JSON.parse(data);
    } catch {
      throw new Error("Provider returned malformed streaming data.");
    }

    const providerError = getSseProviderError(parsed, eventType);
    if (providerError) {
      const prefix = providerError.status ? ` (${providerError.status})` : "";
      throw new Error(
        `Provider API error${prefix}: ${providerError.message || response.statusText}`
      );
    }

    onEvent?.(parsed, eventType);
    const delta = extract(parsed);
    if (delta) {
      receivedAnyText = true;
      full += delta;
      onDelta(delta);
    }
  };

  const processLine = (line: string) => {
    if (line === "") {
      dispatchFrame();
      return;
    }
    if (line.startsWith(":")) return;
    const colonIndex = line.indexOf(":");
    const field = colonIndex === -1 ? line : line.slice(0, colonIndex);
    const rawValue = colonIndex === -1 ? "" : line.slice(colonIndex + 1);
    const value = rawValue.startsWith(" ") ? rawValue.slice(1) : rawValue;
    if (field === "event") {
      currentEvent = value.trim().toLowerCase();
    } else if (field === "data") {
      dataLines.push(value);
    }
  };

  const drainLines = (flushRemainder: boolean) => {
    let cursor = 0;
    while (cursor < pending.length) {
      const lfIndex = pending.indexOf("\n", cursor);
      const crIndex = pending.indexOf("\r", cursor);
      if (lfIndex === -1 && crIndex === -1) break;
      const nextBreak =
        lfIndex === -1 ? crIndex : crIndex === -1 ? lfIndex : Math.min(lfIndex, crIndex);
      if (pending[nextBreak] === "\r" && nextBreak === pending.length - 1 && !flushRemainder) {
        break;
      }
      processLine(pending.slice(cursor, nextBreak));
      cursor =
        pending[nextBreak] === "\r" && pending[nextBreak + 1] === "\n"
          ? nextBreak + 2
          : nextBreak + 1;
    }
    pending = pending.slice(cursor);
    if (flushRemainder) {
      if (pending.length > 0) {
        processLine(pending);
        pending = "";
      }
      dispatchFrame();
    }
  };

  try {
    while (true) {
      const effectiveChunkTimeoutMs =
        options?.chunkTimeoutMs ??
        (receivedAnyText ? DEFAULT_SSE_CHUNK_TIMEOUT_MS : DEFAULT_SSE_INITIAL_CHUNK_TIMEOUT_MS);
      const effectiveEventBudgetMs =
        options?.eventTimeoutMs ??
        (receivedAnyText ? DEFAULT_SSE_EVENT_TIMEOUT_MS : DEFAULT_SSE_INITIAL_EVENT_TIMEOUT_MS);
      const remainingEventMs =
        effectiveEventBudgetMs > 0
          ? Math.max(0, effectiveEventBudgetMs - (Date.now() - lastFrameAt))
          : effectiveChunkTimeoutMs;
      if (effectiveEventBudgetMs > 0 && remainingEventMs === 0) {
        const err = new Error(
          "Provider stream stalled (no streaming events received)."
        ) as Error & { code?: string };
        err.code = "ETIMEDOUT";
        throw err;
      }
      const effectiveTimeoutMs =
        effectiveEventBudgetMs > 0 && effectiveChunkTimeoutMs > 0
          ? Math.min(effectiveChunkTimeoutMs, remainingEventMs)
          : effectiveEventBudgetMs > 0
            ? remainingEventMs
            : effectiveChunkTimeoutMs;
      const { value, done } = await readStreamChunkWithTimeout(
        reader,
        options?.signal,
        effectiveTimeoutMs
      );
      pending += decoder.decode(value, { stream: !done });
      drainLines(done);
      if (done) {
        reachedEnd = true;
        break;
      }
    }
  } finally {
    if (!reachedEnd) {
      await cancelStreamReaderBounded(reader);
    }
    try {
      reader.releaseLock();
    } catch {
      // Ignore already released lock.
    }
  }
  return full;
}

export function normalizeMimeType(mime: string): string {
  const lower = (mime || "").toLowerCase().trim();
  const base = lower.split(";")[0]?.trim() || "";
  if (
    base === "image/jpg" ||
    base === "image/pjpeg" ||
    base === "image/jfif" ||
    base === "jpg" ||
    base === "jpeg"
  ) {
    return "image/jpeg";
  }
  if (base === "png" || base === "image/png") return "image/png";
  if (base === "webp" || base === "image/webp") return "image/webp";
  if (base === "gif" || base === "image/gif") return "image/gif";
  return base || "image/jpeg";
}

export function normalizeAnthropicMediaType(
  mime: string
): "image/jpeg" | "image/png" | "image/gif" | "image/webp" {
  const normalized = normalizeMimeType(mime);
  if (
    normalized === "image/jpeg" ||
    normalized === "image/png" ||
    normalized === "image/gif" ||
    normalized === "image/webp"
  ) {
    return normalized;
  }
  return "image/jpeg";
}

export interface PreparedImage {
  mimeType: string;
  base64Data: string;
}

export function cleanBase64Data(raw: string): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  const stripped = trimmed.replace(/^data:[^;]{1,128};base64,/i, "");
  return stripped.trim().replace(/\s+/g, "");
}

export function resolveAllImages(params: {
  images?: Array<{ name?: string | undefined; mimeType: string; base64Data: string }> | undefined;
  imagePages?: Array<{ pageNumber: number; mimeType: string; base64Data: string }> | undefined;
}): PreparedImage[] {
  return [
    ...(params.images || []).map((img) => ({
      mimeType: normalizeMimeType(img.mimeType),
      base64Data: cleanBase64Data(img.base64Data),
    })),
    ...(params.imagePages || []).map((image) => ({
      mimeType: normalizeMimeType(image.mimeType),
      base64Data: cleanBase64Data(image.base64Data),
    })),
  ];
}

export function normalizeMessages(messages: ChatMessage[], hasImages: boolean): ChatMessage[] {
  const list = messages?.length ? [...messages] : [];
  if (list.length === 0) {
    return [
      {
        role: "user",
        content: hasImages ? "Please analyze the attached image(s)." : "Hello",
      },
    ];
  }
  const hasUser = list.some((m) => m.role === "user");
  if (!hasUser) {
    list.push({
      role: "user",
      content: hasImages ? "Please analyze the attached image(s)." : "Hello",
    });
  }

  // Ensure first message has role "user" (required by Anthropic and Gemini)
  const normalized: ChatMessage[] = [];
  if (list[0]!.role === "assistant") {
    normalized.push({
      role: "user",
      content: "Hello",
    });
  }

  // Merge consecutive turns of the same role so providers with strict alternating turn requirements never reject the request
  for (const m of list) {
    const prev = normalized[normalized.length - 1];
    if (prev && prev.role === m.role) {
      const prevContent = prev.content?.trim() || "";
      const currentContent = m.content?.trim() || "";
      prev.content =
        prevContent && currentContent
          ? `${prevContent}\n\n${currentContent}`
          : prevContent || currentContent;
    } else {
      normalized.push({ role: m.role, content: m.content });
    }
  }

  return normalized;
}

export function buildGeminiContents(
  rawMessages: ChatMessage[],
  allImages: PreparedImage[]
): Array<{
  role: "user" | "model";
  parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }>;
}> {
  const messages = normalizeMessages(rawMessages, allImages.length > 0);
  const lastUserIndex = messages.map((m) => m.role).lastIndexOf("user");

  return messages.map((m, index) => {
    const isTargetUser = index === lastUserIndex;
    const textContent = isTargetUser
      ? m.content?.trim() || (allImages.length ? "Please analyze the attached image(s)." : " ")
      : m.content?.trim() || " ";

    return {
      role: m.role === "assistant" ? ("model" as const) : ("user" as const),
      parts: [
        { text: textContent },
        ...(isTargetUser
          ? allImages.map((image) => ({
              inlineData: { mimeType: normalizeMimeType(image.mimeType), data: image.base64Data },
            }))
          : []),
      ],
    };
  });
}

export function buildAnthropicMessages(
  rawMessages: ChatMessage[],
  allImages: PreparedImage[]
): Array<{
  role: "user" | "assistant";
  content:
    | string
    | Array<
        | { type: "text"; text: string }
        | {
            type: "image";
            source: {
              type: "base64";
              media_type: "image/jpeg" | "image/png" | "image/gif" | "image/webp";
              data: string;
            };
          }
      >;
}> {
  const messages = normalizeMessages(rawMessages, allImages.length > 0);
  const lastUserIndex = messages.map((m) => m.role).lastIndexOf("user");

  return messages.map((m, index) => {
    const isTargetUser = index === lastUserIndex;
    if (isTargetUser && allImages.length) {
      return {
        role: m.role,
        content: [
          {
            type: "text" as const,
            text: m.content?.trim() || "Please analyze the attached image(s).",
          },
          ...allImages.map((image) => ({
            type: "image" as const,
            source: {
              type: "base64" as const,
              media_type: normalizeAnthropicMediaType(image.mimeType),
              data: image.base64Data,
            },
          })),
        ],
      };
    }
    return {
      role: m.role,
      content: m.content?.trim() || (m.role === "user" ? "Continue." : "..."),
    };
  });
}

export function buildOpenAiMessages(
  rawMessages: ChatMessage[],
  allImages: PreparedImage[],
  provider: ProviderId,
  systemInstruction?: string
): Array<{
  role: "system" | "user" | "assistant";
  content:
    | string
    | Array<
        | { type: "text"; text: string }
        | {
            type: "image_url";
            image_url: {
              url: string;
              detail?: "high";
            };
          }
      >;
}> {
  const messages = normalizeMessages(rawMessages, allImages.length > 0);
  const lastUserIndex = messages.map((m) => m.role).lastIndexOf("user");

  const formattedMessages = messages.map((m, index) => {
    const isTargetUser = index === lastUserIndex;
    if (isTargetUser && allImages.length) {
      return {
        role: m.role,
        content: [
          {
            type: "text" as const,
            text: m.content?.trim() || "Please analyze the attached image(s).",
          },
          ...allImages.map((image) => ({
            type: "image_url" as const,
            image_url: {
              url: `data:${normalizeMimeType(image.mimeType)};base64,${image.base64Data}`,
              ...(provider === "openai" || provider === "xai" ? { detail: "high" as const } : {}),
            },
          })),
        ],
      };
    }
    return {
      role: m.role,
      content: m.content?.trim() || (m.role === "user" ? "Continue." : "..."),
    };
  });

  return [
    ...(systemInstruction?.trim()
      ? [{ role: "system" as const, content: systemInstruction.trim() }]
      : []),
    ...formattedMessages,
  ];
}

export function resolveGeminiThinkingLevel(
  effort: "low" | "medium" | "high" | "xhigh" | "max"
): ThinkingLevel {
  return effort === "low"
    ? ThinkingLevel.LOW
    : effort === "medium"
      ? ThinkingLevel.MEDIUM
      : ThinkingLevel.HIGH;
}

/**
 * Streams a chat completion. Under a provider PII vault, placeholders the model writes are restored
 * before `onDelta` sees them, even when one is split across deltas.
 */
export async function generateMultiProviderChatStream(
  params: LlmGenerateParams,
  onDelta: (delta: string) => void
): Promise<LlmGenerateResult> {
  const vault = activeProviderPiiVault();
  if (!vault) return streamMultiProviderChat(params, onDelta);
  const detokenizer = vault.createStreamingDetokenizer();
  const result = await streamMultiProviderChat(params, (delta) => {
    const restored = detokenizer.push(delta);
    if (restored) onDelta(restored);
  });
  const tail = detokenizer.flush();
  if (tail) onDelta(tail);
  return { ...result, text: vault.detokenizeComplete(result.text) };
}

async function streamMultiProviderChat(
  params: LlmGenerateParams,
  onDelta: (delta: string) => void
): Promise<LlmGenerateResult> {
  const { provider, upstreamModelId, apiKey, baseUrl } = resolveProviderCredentials(
    params.modelId,
    params.injectedApiKey,
    params.injectedBaseUrl,
    params.customModel,
    params.customProvider,
    params.allowLocalHttpForTests
  );
  const effort = resolveEffort(params.effort);
  const effortModelId = resolveEffortModelId(params.modelId, provider, upstreamModelId);
  const supportsNativeEffort = supportsNativeReasoningEffort(
    effortModelId,
    provider,
    upstreamModelId
  );
  const effectiveEffort = supportsNativeEffort ? effort : "medium";
  const modelMeta = getModelMeta(resolveLiveModelId(params.modelId));
  const maxTokens = Math.min(
    modelMeta.maxOutputTokens ?? (supportsNativeEffort ? 8192 : 4096),
    params.maxOutputTokens ?? Number.POSITIVE_INFINITY
  );
  let text = "";
  let googleFinishReason: string | undefined;
  let googleBlockReason: string | undefined;
  let providerFinishReason: string | undefined;
  let usage: LlmGenerateResult["usage"] | undefined;
  let anthropicInputTokens: number | undefined;
  let anthropicOutputTokens: number | undefined;
  let anthropicCachedTokens: number | undefined;
  let modelUsed = upstreamModelId;
  const allImages = resolveAllImages(params);
  assertTextRequestFitsContextWindow(params, maxTokens, allImages.length > 0);

  const cleanApiKey = apiKey.replace(/[^\x21-\x7E]/g, "");
  const emitDelta = (delta: string) => {
    text += delta;
    onDelta(delta);
  };
  const recoverInterruptedStream = (error: unknown) => {
    if (!text.trim() || params.signal?.aborted || !isTransientProviderNetworkError(error)) {
      throw error;
    }
    providerFinishReason ??= "STREAM_INTERRUPTED";
  };

  const genAiSpan = startGenAiSpan({
    operationName: "chat_stream",
    providerName: provider,
    requestModel: upstreamModelId,
  });

  try {
    if (usesGeminiApi(provider)) {
      const contents = buildGeminiContents(params.messages, allImages);
      const ai = new GoogleGenAI({
        apiKey: cleanApiKey,
        httpOptions: {
          baseUrl,
          apiVersion: "",
          fetch: geminiApiFetch(provider, cleanApiKey, params.allowLocalHttpForTests),
        },
      });
      for (let geminiAttempt = 0; geminiAttempt < 2; geminiAttempt += 1) {
        const stream = await ai.models.generateContentStream({
          model: upstreamModelId,
          contents,
          config: {
            ...(params.signal ? { abortSignal: params.signal } : {}),
            maxOutputTokens: maxTokens,
            systemInstruction: params.systemInstruction,
            ...(supportsNativeEffort
              ? { thinkingConfig: { thinkingLevel: resolveGeminiThinkingLevel(effectiveEffort) } }
              : {}),
          },
        });
        try {
          const iterator = stream[Symbol.asyncIterator]();
          let receivedAnyChunk = false;
          while (true) {
            const nextPromise = iterator.next();
            const step = await new Promise<Awaited<typeof nextPromise>>((resolve, reject) => {
              if (params.signal?.aborted) {
                reject(
                  params.signal.reason instanceof Error
                    ? params.signal.reason
                    : new DOMException("The provider request was aborted.", "AbortError")
                );
                return;
              }
              let settled = false;
              const cleanup = () => {
                clearTimeout(timer);
                params.signal?.removeEventListener("abort", onAbort);
              };
              const onAbort = () => {
                if (settled) return;
                settled = true;
                cleanup();
                void iterator.return?.(undefined).catch(() => undefined);
                reject(
                  params.signal?.reason instanceof Error
                    ? params.signal.reason
                    : new DOMException("The provider request was aborted.", "AbortError")
                );
              };
              const timer = setTimeout(
                () => {
                  if (settled) return;
                  settled = true;
                  cleanup();
                  void iterator.return?.(undefined).catch(() => undefined);
                  const err = new Error("Provider stream stalled (no data received).") as Error & {
                    code?: string;
                  };
                  err.code = "ETIMEDOUT";
                  reject(err);
                },
                receivedAnyChunk
                  ? DEFAULT_SSE_CHUNK_TIMEOUT_MS
                  : DEFAULT_SSE_INITIAL_CHUNK_TIMEOUT_MS
              );
              params.signal?.addEventListener("abort", onAbort, { once: true });
              nextPromise.then(
                (result) => {
                  if (settled) return;
                  settled = true;
                  cleanup();
                  resolve(result);
                },
                (err) => {
                  if (settled) return;
                  settled = true;
                  cleanup();
                  reject(err);
                }
              );
            });
            if (step.done) break;
            receivedAnyChunk = true;
            const chunk = step.value;
            const candidates = (chunk as { candidates?: Array<{ finishReason?: unknown }> })
              .candidates;
            const nextFinishReason = safeProviderReason(candidates?.[0]?.finishReason);
            if (nextFinishReason) googleFinishReason = nextFinishReason;
            const promptFeedback = (chunk as { promptFeedback?: { blockReason?: unknown } })
              .promptFeedback;
            googleBlockReason ??= safeProviderReason(promptFeedback?.blockReason);
            const usageMetadata = (
              chunk as {
                usageMetadata?: {
                  promptTokenCount?: unknown;
                  candidatesTokenCount?: unknown;
                  totalTokenCount?: unknown;
                  cachedContentTokenCount?: unknown;
                };
              }
            ).usageMetadata;
            const parsedUsage = normalizeUsage(
              usageMetadata?.promptTokenCount,
              usageMetadata?.candidatesTokenCount,
              usageMetadata?.totalTokenCount,
              usageMetadata?.cachedContentTokenCount
            );
            if (parsedUsage) usage = parsedUsage;
            const delta = chunk.text || "";
            if (delta) {
              emitDelta(delta);
            }
          }
          break;
        } catch (error) {
          if (
            geminiAttempt === 0 &&
            !text.trim() &&
            !params.signal?.aborted &&
            isTransientProviderNetworkError(error)
          ) {
            await waitForProviderRetry(params.signal);
            continue;
          }
          recoverInterruptedStream(error);
          break;
        }
      }
      modelUsed = upstreamModelId;
    } else if (provider === "amazon-bedrock") {
      const response = await fetchBedrockConverse(
        {
          apiKey,
          baseUrl,
          model: upstreamModelId,
          messages: params.messages,
          systemInstruction: params.systemInstruction,
          maxTokens,
          images: allImages,
          signal: params.signal,
        },
        "converse-stream"
      );
      if (!response.body) throw new Error("Provider returned no streaming body.");
      const reader = response.body.getReader();
      const events = new BedrockEventStream();
      let reachedEnd = false;
      let receivedAnyChunk = false;
      try {
        while (true) {
          const { value, done } = await readStreamChunkWithTimeout(
            reader,
            params.signal,
            receivedAnyChunk ? DEFAULT_SSE_CHUNK_TIMEOUT_MS : DEFAULT_SSE_INITIAL_CHUNK_TIMEOUT_MS
          );
          receivedAnyChunk = true;
          if (done) {
            reachedEnd = true;
            events.finish();
            break;
          }
          for (const { type, payload } of events.push(value)) {
            if (type === "contentBlockDelta" && typeof payload.delta?.text === "string") {
              emitDelta(payload.delta.text);
            } else if (type === "messageStop") {
              providerFinishReason = safeProviderReason(payload.stopReason);
            } else if (type === "metadata" && payload.usage) {
              const counts = payload.usage;
              usage = normalizeUsage(
                counts.inputTokens,
                counts.outputTokens,
                counts.totalTokens,
                counts.cacheReadInputTokens
              );
            }
          }
        }
      } catch (error) {
        recoverInterruptedStream(error);
      } finally {
        if (!reachedEnd) await cancelStreamReaderBounded(reader);
        reader.releaseLock();
      }
    } else if (provider === "anthropic") {
      const plannedAnthropic = planAnthropicCacheBreakpoints({
        system: params.systemInstruction,
        messages: buildAnthropicMessages(params.messages, allImages),
      });
      const response = await fetchProvider(`${baseUrl.replace(/\/+$/, "")}/messages`, {
        method: "POST",
        ...(params.signal ? { signal: params.signal } : {}),
        headers: {
          "Content-Type": "application/json",
          "x-api-key": cleanApiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: upstreamModelId,
          max_tokens: maxTokens,
          ...(supportsNativeEffort ? { output_config: { effort: effectiveEffort } } : {}),
          stream: true,
          system: plannedAnthropic.system,
          messages: plannedAnthropic.messages,
        }),
      });
      try {
        text = await consumeSseResponse(
          response,
          (data) => {
            const item = data as { type?: string; delta?: { type?: string; text?: string } };
            return item.type === "content_block_delta" && item.delta?.type === "text_delta"
              ? item.delta.text || null
              : null;
          },
          emitDelta,
          (data) => {
            const item = data as {
              type?: string;
              message?: {
                usage?: {
                  input_tokens?: unknown;
                  output_tokens?: unknown;
                  cache_read_input_tokens?: unknown;
                };
              };
              delta?: { stop_reason?: unknown };
              usage?: {
                input_tokens?: unknown;
                output_tokens?: unknown;
                cache_read_input_tokens?: unknown;
              };
            };
            if (item.type !== "message_start" && item.type !== "message_delta") return;
            if (item.type === "message_delta") {
              providerFinishReason ??= safeProviderReason(item.delta?.stop_reason);
            }
            const sourceUsage = item.type === "message_start" ? item.message?.usage : item.usage;
            if (typeof sourceUsage?.input_tokens === "number") {
              anthropicInputTokens = sourceUsage.input_tokens;
            }
            if (typeof sourceUsage?.output_tokens === "number") {
              anthropicOutputTokens = sourceUsage.output_tokens;
            }
            if (typeof sourceUsage?.cache_read_input_tokens === "number") {
              anthropicCachedTokens = sourceUsage.cache_read_input_tokens;
            }
            usage =
              normalizeUsage(
                anthropicInputTokens,
                anthropicOutputTokens,
                undefined,
                anthropicCachedTokens
              ) ?? usage;
          },
          { signal: params.signal }
        );
      } catch (error) {
        recoverInterruptedStream(error);
      }
    } else {
      const chatRequest = openAiCompatibleChatRequest(
        provider,
        baseUrl,
        upstreamModelId,
        cleanApiKey
      );
      const response = await fetchProvider(chatRequest.url, {
        method: "POST",
        ...(params.signal ? { signal: params.signal } : {}),
        headers: { "Content-Type": "application/json", ...chatRequest.headers },
        body: JSON.stringify({
          model: upstreamModelId,
          stream: true,
          ...(provider === "openai" ? { stream_options: { include_usage: true } } : {}),
          ...openAiCompatibleEffortPayload(
            provider,
            effortModelId,
            effectiveEffort,
            maxTokens,
            supportsNativeEffort
          ),
          messages: buildOpenAiMessages(
            params.messages,
            allImages,
            provider,
            params.systemInstruction
          ),
        }),
      });
      try {
        text = await consumeSseResponse(
          response,
          (data) => {
            const item = data as {
              choices?: Array<{
                delta?: { content?: string | Array<{ text?: string }> };
                finish_reason?: unknown;
              }>;
            };
            const content = item.choices?.[0]?.delta?.content;
            return typeof content === "string"
              ? content
              : Array.isArray(content)
                ? content.map((part) => part.text || "").join("")
                : null;
          },
          emitDelta,
          (data) => {
            const item = data as {
              choices?: Array<{ finish_reason?: unknown }>;
              usage?: {
                prompt_tokens?: unknown;
                completion_tokens?: unknown;
                total_tokens?: unknown;
                cached_tokens?: unknown;
                prompt_tokens_details?: { cached_tokens?: unknown };
              };
            };
            providerFinishReason ??= safeProviderReason(item.choices?.[0]?.finish_reason);
            const parsedUsage = normalizeUsage(
              item.usage?.prompt_tokens,
              item.usage?.completion_tokens,
              item.usage?.total_tokens,
              item.usage?.prompt_tokens_details?.cached_tokens ?? item.usage?.cached_tokens
            );
            if (parsedUsage) usage = parsedUsage;
          },
          { signal: params.signal }
        );
      } catch (error) {
        recoverInterruptedStream(error);
      }
    }
    // If streaming finished without emitting any visible text, fall back once to non-streaming
    // with a boosted token budget before failing the turn. This recovers from streaming chunk drops,
    // reasoning models exhausting small streaming buffers, or empty SSE streams.
    if (!text.trim() && !params.signal?.aborted) {
      // Boost the budget for the retry, but never past the model's documented output limit.
      const recoveryTokens = Math.max(
        maxTokens,
        Math.min(16384, modelMeta.maxOutputTokens ?? 16384)
      );
      try {
        if (usesGeminiApi(provider)) {
          if (!googleBlockReason && !googleFinishReason) {
            const fallback = await callGoogleGemini({
              provider,
              apiKey,
              baseUrl,
              model: upstreamModelId,
              messages: params.messages,
              systemInstruction: params.systemInstruction,
              effort: effectiveEffort,
              supportsNativeEffort,
              maxTokens: recoveryTokens,
              images: allImages,
              signal: params.signal,
            });
            if (fallback.text?.trim()) {
              text = fallback.text;
              googleFinishReason ??= fallback.finishReason;
              usage ??= fallback.usage;
              onDelta(text);
            }
          }
        } else if (provider === "amazon-bedrock") {
          const fallback = await callBedrockConverse({
            apiKey,
            baseUrl,
            model: upstreamModelId,
            messages: params.messages,
            systemInstruction: params.systemInstruction,
            maxTokens: recoveryTokens,
            images: allImages,
            signal: params.signal,
          });
          if (fallback.text?.trim()) {
            text = fallback.text;
            providerFinishReason ??= fallback.finishReason;
            usage ??= fallback.usage;
            onDelta(text);
          }
        } else if (provider === "anthropic") {
          const fallback = await callAnthropic({
            apiKey,
            baseUrl,
            model: upstreamModelId,
            messages: params.messages,
            systemInstruction: params.systemInstruction,
            effort: effectiveEffort,
            supportsNativeEffort,
            maxTokens: recoveryTokens,
            images: allImages,
            signal: params.signal,
          });
          if (fallback.text?.trim()) {
            text = fallback.text;
            providerFinishReason ??= fallback.finishReason;
            usage ??= fallback.usage;
            onDelta(text);
          }
        } else {
          const fallback = await callOpenAICompatible({
            apiKey,
            baseUrl,
            model: upstreamModelId,
            messages: params.messages,
            systemInstruction: params.systemInstruction,
            effort: effectiveEffort,
            supportsNativeEffort,
            maxTokens: recoveryTokens,
            provider,
            modelId: effortModelId,
            images: allImages,
            signal: params.signal,
          });
          if (fallback.text?.trim()) {
            text = fallback.text;
            providerFinishReason ??= fallback.finishReason;
            usage ??= fallback.usage;
            onDelta(text);
          }
        }
      } catch (fallbackError) {
        if (!text.trim() && !googleBlockReason && !googleFinishReason && !providerFinishReason) {
          throw fallbackError;
        }
      }
    }
    if (!text.trim()) {
      if (usesGeminiApi(provider) && googleBlockReason) {
        throw new Error(`EMPTY_PROVIDER_RESPONSE:google:PROMPT_BLOCKED:${googleBlockReason}`);
      }
      if (usesGeminiApi(provider) && googleFinishReason) {
        throw new Error(`EMPTY_PROVIDER_RESPONSE:google:FINISH_REASON:${googleFinishReason}`);
      }
      if (providerFinishReason) {
        throw new Error(
          `EMPTY_PROVIDER_RESPONSE:${provider}:FINISH_REASON:${providerFinishReason}`
        );
      }
      throw new Error(
        `EMPTY_PROVIDER_RESPONSE:${provider}:The selected provider returned no text.`
      );
    }
    const finishReason = providerFinishReason ?? googleFinishReason;
    genAiSpan.end({
      responseModel: modelUsed,
      ...(usage?.inputTokens !== undefined ? { inputTokens: usage.inputTokens } : {}),
      ...(usage?.outputTokens !== undefined ? { outputTokens: usage.outputTokens } : {}),
      ...(usage?.cachedTokens !== undefined ? { cachedTokens: usage.cachedTokens } : {}),
      ...(finishReason ? { finishReason } : {}),
    });
    return {
      text,
      modelUsed,
      providerUsed: provider,
      ...(usage ? { usage } : {}),
      ...(finishReason ? { finishReason } : {}),
    };
  } catch (error) {
    genAiSpan.end({ error });
    throw error;
  }
}

function parseIpv4(ip: string): [number, number, number, number] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const n = Number(p);
    if (n < 0 || n > 255) return null;
    nums.push(n);
  }
  return [nums[0]!, nums[1]!, nums[2]!, nums[3]!];
}

function isPrivateIpv4(a: number, b: number, c: number, _d: number): boolean {
  return (
    a === 0 || // 0.0.0.0/8
    a === 10 || // 10.0.0.0/8
    a === 127 || // 127.0.0.0/8
    (a === 100 && b >= 64 && b <= 127) || // 100.64.0.0/10
    (a === 169 && b === 254) || // 169.254.0.0/16
    (a === 172 && b >= 16 && b <= 31) || // 172.16.0.0/12
    (a === 192 && b === 0 && c === 0) || // 192.0.0.0/24
    (a === 192 && b === 0 && c === 2) || // 192.0.2.0/24
    (a === 192 && b === 88 && c === 99) || // 192.88.99.0/24
    (a === 192 && b === 168) || // 192.168.0.0/16
    (a === 198 && (b === 18 || b === 19)) || // 198.18.0.0/15
    (a === 198 && b === 51 && c === 100) || // 198.51.100.0/24
    (a === 203 && b === 0 && c === 113) || // 203.0.113.0/24
    a >= 224 // 224.0.0.0/4 (Multicast, Reserved, Broadcast)
  );
}

function parseIpv6(ip: string): number[] | null {
  const cleanIp = (ip.split("%")[0] ?? ip).toLowerCase();
  let normalized = cleanIp;

  // Handle embedded IPv4 dotted quad at the end if present (e.g., ::ffff:192.168.1.1 or ::192.168.1.1)
  const lastColon = cleanIp.lastIndexOf(":");
  if (lastColon !== -1) {
    const afterColon = cleanIp.slice(lastColon + 1);
    if (afterColon.includes(".")) {
      const v4 = parseIpv4(afterColon);
      if (!v4) return null;
      const hex1 = (((v4[0] << 8) | v4[1]) >>> 0).toString(16);
      const hex2 = (((v4[2] << 8) | v4[3]) >>> 0).toString(16);
      normalized = cleanIp.slice(0, lastColon) + ":" + hex1 + ":" + hex2;
    }
  }

  const halves = normalized.split("::");
  if (halves.length > 2) return null;

  let words: string[];
  if (halves.length === 2) {
    const left = halves[0] ? halves[0].split(":") : [];
    const right = halves[1] ? halves[1].split(":") : [];
    const fill = 8 - (left.length + right.length);
    if (fill < 0) return null;
    words = [...left, ...Array(fill).fill("0"), ...right];
  } else {
    words = normalized.split(":");
    if (words.length !== 8) return null;
  }

  if (words.length !== 8) return null;
  const parsed: number[] = [];
  for (const w of words) {
    if (!/^[0-9a-f]{1,4}$/.test(w)) return null;
    parsed.push(parseInt(w, 16));
  }
  return parsed;
}

function isPrivateIpv6(words: number[]): boolean {
  // 1. :: (Unspecified)
  if (words.every((w) => w === 0)) return true;

  // 2. ::1 (Loopback)
  if (words.slice(0, 7).every((w) => w === 0) && words[7] === 1) return true;

  // 3. IPv4-mapped IPv6 (::ffff:0:0/96, e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1)
  if (words.slice(0, 5).every((w) => w === 0) && words[5] === 0xffff) {
    const a = (words[6]! >> 8) & 0xff;
    const b = words[6]! & 0xff;
    const c = (words[7]! >> 8) & 0xff;
    const d = words[7]! & 0xff;
    return isPrivateIpv4(a, b, c, d);
  }

  // 4. IPv4-translated (::ffff:0:0:0/96)
  if (words.slice(0, 4).every((w) => w === 0) && words[4] === 0xffff && words[5] === 0) {
    const a = (words[6]! >> 8) & 0xff;
    const b = words[6]! & 0xff;
    const c = (words[7]! >> 8) & 0xff;
    const d = words[7]! & 0xff;
    return isPrivateIpv4(a, b, c, d);
  }

  // 5. IPv4-compatible (::/96 deprecated RFC 4291)
  if (words.slice(0, 6).every((w) => w === 0)) {
    const a = (words[6]! >> 8) & 0xff;
    const b = words[6]! & 0xff;
    const c = (words[7]! >> 8) & 0xff;
    const d = words[7]! & 0xff;
    if (a !== 0 || b !== 0 || c !== 0 || d !== 1) {
      return isPrivateIpv4(a, b, c, d);
    }
  }

  // 6. NAT64 Well-Known Prefix (64:ff9b::/96)
  if (words[0] === 0x0064 && words[1] === 0xff9b && words.slice(2, 6).every((w) => w === 0)) {
    const a = (words[6]! >> 8) & 0xff;
    const b = words[6]! & 0xff;
    const c = (words[7]! >> 8) & 0xff;
    const d = words[7]! & 0xff;
    return isPrivateIpv4(a, b, c, d);
  }

  // 7. 6to4 (2002::/16) - embeds IPv4 in words[1] and words[2]
  if (words[0] === 0x2002) {
    const a = (words[1]! >> 8) & 0xff;
    const b = words[1]! & 0xff;
    const c = (words[2]! >> 8) & 0xff;
    const d = words[2]! & 0xff;
    return isPrivateIpv4(a, b, c, d);
  }

  // 8. Unique Local Address ULA (fc00::/7 -> fc00..fdff)
  if ((words[0]! & 0xfe00) === 0xfc00) return true;

  // 9. Link-Local Unicast (fe80::/10 -> fe80..febf)
  if ((words[0]! & 0xffc0) === 0xfe80) return true;

  // 10. Site-Local Unicast (fec0::/10 deprecated)
  if ((words[0]! & 0xffc0) === 0xfec0) return true;

  // 11. Multicast (ff00::/8)
  if ((words[0]! & 0xff00) === 0xff00) return true;

  // 12. Discard prefix (100::/64)
  if (words[0] === 0x0100 && words[1] === 0 && words[2] === 0 && words[3] === 0) return true;

  // 13. Documentation prefix (2001:db8::/32)
  if (words[0] === 0x2001 && words[1] === 0x0db8) return true;

  // 14. Benchmarking (2001:2::/48)
  if (words[0] === 0x2001 && words[1] === 0x0002 && words[2] === 0) return true;

  // 15. ORCHID / ORCHIDv2 (2001:10::/28 and 2001:20::/28)
  if (words[0] === 0x2001 && ((words[1]! & 0xfff0) === 0x0010 || (words[1]! & 0xfff0) === 0x0020)) {
    return true;
  }

  // 16. TEREDO (2001:0000::/32) - client IPv4 in words[6] and words[7] XOR 0xffff
  if (words[0] === 0x2001 && words[1] === 0x0000) {
    const w6 = words[6]! ^ 0xffff;
    const w7 = words[7]! ^ 0xffff;
    const a = (w6 >> 8) & 0xff;
    const b = w6 & 0xff;
    const c = (w7 >> 8) & 0xff;
    const d = w7 & 0xff;
    return isPrivateIpv4(a, b, c, d);
  }

  return false;
}

export function isPrivateAddress(address: string): boolean {
  const clean = (address.split("%")[0] ?? address).trim().toLowerCase();
  const v4 = parseIpv4(clean);
  if (v4) return isPrivateIpv4(v4[0], v4[1], v4[2], v4[3]);
  const v6 = parseIpv6(clean);
  if (v6) return isPrivateIpv6(v6);
  // Default deny: treat malformed or unparseable IPs as private/unsafe
  return true;
}

function localHttpTestOptInEnabled(requested: boolean): boolean {
  return requested && process.env["NODE_ENV"] !== "production";
}

/**
 * The one way Sara calls a model provider. With a provider PII vault in scope, the request body is
 * tokenized here and a JSON response restored, so no caller can send real values by accident.
 */
export async function fetchProvider(
  url: string,
  init: RequestInit,
  allowLocalHttpForTests = false
): Promise<Response> {
  const vault = activeProviderPiiVault();
  if (!vault) return fetchProviderWithRetry(url, init, allowLocalHttpForTests);
  const response = await fetchProviderWithRetry(
    url,
    await tokenizeProviderRequest(init, vault, {
      allowUnredactedImages: unredactedImagesAllowed(),
    }),
    allowLocalHttpForTests
  );
  return restoreProviderJsonResponse(response, vault);
}

async function fetchProviderWithRetry(
  url: string,
  init: RequestInit,
  allowLocalHttpForTests: boolean
): Promise<Response> {
  const canReplayBody = init.body == null || typeof init.body === "string";
  let response: Response;
  try {
    response = await fetchProviderAttempt(url, init, allowLocalHttpForTests);
  } catch (error) {
    if (!canReplayBody || init.signal?.aborted || !isTransientProviderNetworkError(error)) {
      throw error;
    }
    await waitForProviderRetry(init.signal);
    return fetchProviderAttempt(url, init, allowLocalHttpForTests);
  }

  if (
    ![500, 502, 503, 504, 529].includes(response.status) ||
    !canReplayBody ||
    init.signal?.aborted
  ) {
    return response;
  }

  // A transient upstream 5xx outage should not immediately fail an otherwise valid chat turn.
  await response.body?.cancel().catch(() => undefined);
  await waitForProviderRetry(init.signal);
  return fetchProviderAttempt(url, init, allowLocalHttpForTests);
}

function safeProviderReason(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().toUpperCase();
  return /^[A-Z][A-Z0-9_]{0,39}$/.test(normalized) ? normalized : undefined;
}

function waitForProviderRetry(signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("The provider request was cancelled.", "AbortError"));
      return;
    }

    const finish = () => {
      signal?.removeEventListener("abort", cancel);
      resolve();
    };
    const cancel = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      reject(new DOMException("The provider request was cancelled.", "AbortError"));
    };
    const timer = setTimeout(finish, 350);
    signal?.addEventListener("abort", cancel, { once: true });
    if (signal?.aborted) cancel();
  });
}

function isTransientProviderNetworkError(error: unknown): boolean {
  const connectionFailureCodes = new Set([
    "ECONNREFUSED",
    "ECONNRESET",
    "EAI_AGAIN",
    "ENETUNREACH",
    "EHOSTUNREACH",
    "ENOTFOUND",
    "ETIMEDOUT",
    "EPIPE",
    "UND_ERR_CONNECT_TIMEOUT",
    "UND_ERR_SOCKET",
    "UND_ERR_HEADERS_TIMEOUT",
    "UND_ERR_BODY_TIMEOUT",
  ]);
  let cause: unknown = error;
  for (let depth = 0; depth < 4 && cause instanceof Error; depth += 1) {
    if (cause.name === "AbortError") return false;
    const code = (cause as Error & { code?: unknown }).code;
    if (typeof code === "string" && connectionFailureCodes.has(code)) return true;
    if (
      /econnreset|socket hang up|connection reset|econnrefused|enetunreach|ehostunreach|fetch failed|incomplete json segment|unexpected end of json|premature close/i.test(
        cause.message
      )
    ) {
      return true;
    }
    cause = cause.cause;
  }
  return false;
}

/**
 * One SSRF-guarded HTTPS request (public address only, DNS pinned, no redirects) with no retry,
 * for calls that must not be replayed, such as an MCP tools/call on a user's connector.
 */
export function fetchPublicHttpsOnce(url: string, init: RequestInit): Promise<Response> {
  return fetchProviderAttempt(url, init);
}

async function fetchProviderAttempt(
  url: string,
  init: RequestInit,
  allowLocalHttpForTests = false
): Promise<Response> {
  const parsed = new URL(url);
  const hostAddress = parsed.hostname.replace(/^\[|\]$/g, "");
  const allowLoopbackHttp = localHttpTestOptInEnabled(allowLocalHttpForTests);
  const isLoopback =
    parsed.hostname === "localhost" || hostAddress === "127.0.0.1" || hostAddress === "::1";
  if (
    parsed.protocol !== "https:" &&
    !(allowLoopbackHttp && parsed.protocol === "http:" && isLoopback)
  ) {
    throw new Error("Provider URL must use HTTPS.");
  }
  if (parsed.username || parsed.password)
    throw new Error("Provider URL must not contain credentials.");
  if (!parsed.hostname || parsed.hostname.trim() === "")
    throw new Error("Provider URL must specify a valid hostname.");
  const addresses =
    allowLoopbackHttp && isLoopback
      ? [{ address: hostAddress === "localhost" ? "127.0.0.1" : hostAddress, family: 4 }]
      : isIP(hostAddress)
        ? [{ address: hostAddress, family: isIP(hostAddress) }]
        : await lookup(parsed.hostname, { all: true, verbatim: true });
  if (
    !addresses.length ||
    addresses.some(({ address }) =>
      allowLoopbackHttp && isLoopback
        ? address !== "127.0.0.1" && address !== "::1"
        : isPrivateAddress(address)
    )
  ) {
    throw new Error("Provider URL cannot resolve to a private or local network address.");
  }
  const preferredAddress = addresses.find((a) => a.family === 4) ?? addresses[0]!;
  const pinnedLookup = ((
    _hostname: string,
    optionsOrCallback: number | { all?: boolean } | ((...args: unknown[]) => void) | undefined,
    maybeCallback?: (...args: unknown[]) => void
  ) => {
    const callback = typeof optionsOrCallback === "function" ? optionsOrCallback : maybeCallback;
    const options = typeof optionsOrCallback === "object" ? optionsOrCallback : undefined;
    if (!callback) return;
    if (options?.all) callback(null, addresses);
    else callback(null, preferredAddress.address, preferredAddress.family);
  }) as LookupFunction;
  const dispatcher = new Agent({
    connectTimeout: PROVIDER_CONNECT_TIMEOUT_MS,
    headersTimeout: PROVIDER_HEADERS_TIMEOUT_MS,
    bodyTimeout: PROVIDER_BODY_IDLE_TIMEOUT_MS,
    connect: { lookup: pinnedLookup },
  });
  let response: Response;
  try {
    response = await fetch(url, { ...init, redirect: "error", dispatcher } as RequestInit);
  } catch (error) {
    await dispatcher.close();
    throw error;
  }
  if (!response.body) {
    await dispatcher.close();
    return response;
  }
  const reader = response.body.getReader();
  const signal = init.signal;
  let closed = false;
  const closeDispatcher = async () => {
    if (closed) return;
    closed = true;
    await dispatcher.close().catch(() => undefined);
  };
  const onAbort = () => {
    void cancelStreamReaderBounded(reader).finally(() => {
      void closeDispatcher();
    });
  };
  signal?.addEventListener("abort", onAbort, { once: true });
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const chunk = await reader.read();
        if (chunk.done) {
          signal?.removeEventListener("abort", onAbort);
          controller.close();
          await closeDispatcher();
        } else controller.enqueue(chunk.value);
      } catch (error) {
        signal?.removeEventListener("abort", onAbort);
        controller.error(error);
        await closeDispatcher();
      }
    },
    async cancel(reason) {
      signal?.removeEventListener("abort", onAbort);
      try {
        await reader.cancel(reason);
      } finally {
        await closeDispatcher();
      }
    },
  });
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

function fetchProviderFromSdk(
  input: RequestInfo | URL,
  init?: RequestInit,
  allowLocalHttpForTests = false
): Promise<Response> {
  const url = input instanceof Request ? input.url : String(input);
  const requestOptions: RequestInit =
    input instanceof Request
      ? {
          method: input.method,
          headers: input.headers,
          signal: input.signal,
          redirect: input.redirect,
          ...(input.body ? { body: input.body, duplex: "half" as const } : {}),
          ...init,
        }
      : (init ?? {});
  return fetchProvider(url, requestOptions, allowLocalHttpForTests);
}

/** Providers whose models speak Gemini `generateContent` at `{baseUrl}/models/{model}`. */
export function usesGeminiApi(provider: ProviderId): boolean {
  return provider === "google" || provider === "google-vertex";
}

/**
 * The Gemini SDK sends keys as `x-goog-api-key`, which Vertex express mode accepts. A Vertex
 * OAuth access token (`ya29.`) must instead travel as a Bearer token.
 */
function geminiApiFetch(
  provider: ProviderId,
  apiKey: string,
  allowLocalHttpForTests?: boolean
): (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> {
  const useBearer = provider === "google-vertex" && apiKey.startsWith("ya29.");
  return (input, init) => {
    if (!useBearer) return fetchProviderFromSdk(input, init, allowLocalHttpForTests);
    const headers = new Headers(input instanceof Request ? input.headers : undefined);
    new Headers(init?.headers).forEach((value, name) => headers.set(name, value));
    headers.delete("x-goog-api-key");
    headers.set("Authorization", `Bearer ${apiKey}`);
    return fetchProviderFromSdk(input, { ...init, headers }, allowLocalHttpForTests);
  };
}

export { normalizeBaseUrl };

/** API version for classic Azure deployment endpoints (`.../openai/deployments/{name}`). */
export const AZURE_OPENAI_API_VERSION = "2024-10-21";

/**
 * Chat Completions URL and auth headers for OpenAI-compatible providers. Azure OpenAI takes an
 * `api-key` header and either its v1 endpoint (`.../openai/v1`, model in the body) or the classic
 * deployment shape (`.../openai/deployments/{deployment}/chat/completions?api-version=`).
 */
export function openAiCompatibleChatRequest(
  provider: ProviderId,
  baseUrl: string,
  model: string,
  apiKey: string
): { url: string; headers: Record<string, string> } {
  const base = baseUrl.replace(/\/+$/, "");
  if (provider !== "azure") {
    return { url: `${base}/chat/completions`, headers: { Authorization: `Bearer ${apiKey}` } };
  }
  const url = /\/openai\/v1$/i.test(base)
    ? `${base}/chat/completions`
    : `${base.replace(/\/deployments(?:\/[^/]*)?$/i, "")}/deployments/${encodeURIComponent(model)}/chat/completions?api-version=${AZURE_OPENAI_API_VERSION}`;
  return { url, headers: { "api-key": apiKey } };
}

/** Chat generation accepts only a key supplied for this user/request. */
export function resolveProviderCredentials(
  modelId: string,
  injectedApiKey?: string,
  injectedBaseUrl?: string,
  customModel?: string,
  customProvider?: ProviderId,
  allowLocalHttpForTests = false
): {
  provider: ProviderId;
  upstreamModelId: string;
  apiKey: string;
  baseUrl: string;
} {
  if (!MODEL_REGISTRY[modelId]) {
    const safeModelId = redactSecretsString(
      String(modelId)
        .replace(/[^\x21-\x7E]/g, "")
        .slice(0, 64)
    );
    throw new Error(
      `UNKNOWN_MODEL:${safeModelId}:The requested model is not in the model catalog.`
    );
  }
  if (modelId === "custom-model" && !customModel?.trim()) {
    throw new Error("MISSING_CUSTOM_MODEL:Enter a model ID for the custom provider.");
  }
  const modelMeta = getModelMeta(resolveLiveModelId(modelId));
  const resolvedProvider =
    modelId === "custom-model" && customProvider && customProvider in PROVIDER_CATALOG
      ? customProvider
      : modelMeta.provider;
  if (isProviderRetired(resolvedProvider)) {
    throw new AppError(
      `${PROVIDER_CATALOG[resolvedProvider].name} has been retired. Choose another provider.`,
      410
    );
  }
  const meta =
    modelId === "custom-model" && customModel
      ? {
          ...modelMeta,
          provider: resolvedProvider,
          upstreamModelId: customModel.trim(),
        }
      : modelMeta;
  const providerMeta = PROVIDER_CATALOG[meta.provider];

  // 1. Check client-supplied BYOK key
  if (isValidApiKey(injectedApiKey)) {
    const rawBase = injectedBaseUrl?.trim();
    // The catalog URL is only a template for account-scoped endpoints; reuse the missing-key
    // path so clients send the user to the provider settings where the endpoint is entered.
    if (!rawBase && providerMeta.requiresBaseUrl) {
      throw new Error(
        `MISSING_API_KEY:${meta.provider}:${providerMeta.name} also needs your account endpoint. Add it with your key in Customize → Providers.`
      );
    }
    const baseUrl = rawBase
      ? normalizeBaseUrl(rawBase, allowLocalHttpForTests && meta.provider === "google")
      : providerMeta.defaultBaseUrl.replace(/\/+$/, "");
    return {
      provider: meta.provider,
      upstreamModelId: meta.upstreamModelId,
      apiKey: injectedApiKey.trim(),
      baseUrl,
    };
  }

  throw new Error(
    `MISSING_API_KEY:${meta.provider}:No API key found for ${providerMeta.name} (${meta.name}). Please connect your ${providerMeta.name} API key in Customize → Providers or via the model selector.`
  );
}

export function resolveEffort(effort?: string): "low" | "medium" | "high" | "xhigh" | "max" {
  switch (effort) {
    case "Low":
      return "low";
    case "Extra":
      return "xhigh";
    case "High":
      return "high";
    case "Max":
      return "max";
    case "Medium":
    default:
      return "medium";
  }
}

export function resolveOpenAiEffort(
  effort: "low" | "medium" | "high" | "xhigh" | "max"
): "low" | "medium" | "high" | "xhigh" | "max" {
  return effort;
}

function resolveProviderReasoningEffort(
  provider: ProviderId,
  modelId: string,
  effort: "low" | "medium" | "high" | "xhigh" | "max"
): string | undefined {
  modelId = resolveLiveModelId(modelId);
  if (provider === "openai" || provider === "anthropic" || provider === "google") return effort;
  if (provider === "openrouter" && getModelMeta(modelId).supportsReasoning === true) {
    return effort === "xhigh" ? "high" : effort;
  }
  if (provider === "xai" && modelId === "grok-4.7") return effort === "max" ? undefined : effort;
  if (provider === "kimi" && modelId === "kimi-k3.1-pro") {
    return effort === "low" || effort === "max" ? effort : "high";
  }
  if (provider === "qwen" && ["qwen3.8-max", "qwen4-max"].includes(modelId)) {
    return effort === "low" || effort === "medium" ? effort : "xhigh";
  }
  if (provider === "deepseek" && ["deepseek-v4.1-flash", "deepseek-v4-pro"].includes(modelId)) {
    return effort === "low" || effort === "max" ? effort : "high";
  }
  if (
    provider === "custom" &&
    ["openrouter-nemotron-3-ultra-free", "openrouter-nemotron-3.5-super-vl-free"].includes(modelId)
  ) {
    return effort === "medium" || effort === "high" ? effort : undefined;
  }
  return undefined;
}

function isOpenAiReasoningModel(modelId: string): boolean {
  return /^(?:o1|o3|o4|gpt-5|gpt-6)(?:[.-]|$)/i.test(modelId);
}

/**
 * A custom model whose upstream id matches a catalog entry on its `customProvider` inherits that
 * entry's reasoning behavior (Anthropic effort, Gemini thinking, OpenAI-compatible effort).
 */
function resolveEffortModelId(
  modelId: string,
  provider: ProviderId,
  upstreamModelId: string
): string {
  if (modelId !== "custom-model") return modelId;
  const catalogMatch = Object.values(MODEL_REGISTRY).find(
    (model) =>
      model.id !== "custom-model" &&
      model.provider === provider &&
      model.upstreamModelId === upstreamModelId
  );
  return catalogMatch?.id ?? modelId;
}

const CURATED_MODELS = new Set(CURATED_MODEL_IDS);
/** Providers that serve OpenAI's own models and so take OpenAI's reasoning parameters. */
const OPENAI_API_FAMILY: ReadonlySet<ProviderId> = new Set<ProviderId>(["openai", "azure"]);

function supportsNativeReasoningEffort(
  effortModelId: string,
  provider: ProviderId,
  upstreamModelId: string
): boolean {
  if (effortModelId !== "custom-model" && CURATED_MODELS.has(resolveLiveModelId(effortModelId))) {
    return supportsProviderReasoningEffort(provider, effortModelId);
  }
  if (provider === "openrouter") {
    return getModelMeta(resolveLiveModelId(effortModelId)).supportsReasoning === true;
  }
  // Custom IDs and models.dev snapshot entries have no reviewed effort parameters, so they use
  // provider defaults unless the reasoning family is recognizable from the upstream id.
  return OPENAI_API_FAMILY.has(provider) && isOpenAiReasoningModel(upstreamModelId);
}

function supportsProviderReasoningEffort(provider: ProviderId, modelId: string): boolean {
  modelId = resolveLiveModelId(modelId);
  if (provider === "google") return getModelMeta(modelId).supportsReasoning === true;
  return (
    resolveProviderReasoningEffort(provider, modelId, "medium") !== undefined ||
    (provider === "xai" && modelId === "grok-4.7") ||
    (provider === "deepseek" && ["deepseek-v4.1-flash", "deepseek-v4-pro"].includes(modelId))
  );
}

function openAiCompatibleEffortPayload(
  provider: ProviderId,
  modelId: string,
  effort: "low" | "medium" | "high" | "xhigh" | "max",
  maxTokens: number,
  supportsNativeEffort: boolean
): Record<string, unknown> {
  const isReasoning =
    supportsNativeEffort || (provider === "openai" && isOpenAiReasoningModel(modelId));
  if (OPENAI_API_FAMILY.has(provider) && isReasoning) {
    return { reasoning_effort: effort, max_completion_tokens: maxTokens };
  }
  if (!supportsNativeEffort) return { temperature: 0.2, max_tokens: maxTokens };
  if (provider === "openai") {
    return { reasoning_effort: effort, max_completion_tokens: maxTokens };
  }

  const reasoningEffort = resolveProviderReasoningEffort(provider, modelId, effort);
  return {
    ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
    ...(provider === "deepseek" ? { thinking: { type: "enabled" } } : {}),
    max_tokens: maxTokens,
  };
}

function normalizeUsage(input: unknown, output: unknown, total: unknown, cached?: unknown) {
  const usage = {
    ...(typeof input === "number" && Number.isSafeInteger(input) && input >= 0
      ? { inputTokens: input }
      : {}),
    ...(typeof output === "number" && Number.isSafeInteger(output) && output >= 0
      ? { outputTokens: output }
      : {}),
    ...(typeof total === "number" && Number.isSafeInteger(total) && total >= 0
      ? { totalTokens: total }
      : {}),
    ...(typeof cached === "number" && Number.isSafeInteger(cached) && cached >= 0
      ? { cachedTokens: cached }
      : {}),
  };
  return Object.keys(usage).length ? usage : undefined;
}

function estimateInputTokens(text: string): number {
  let asciiCharacters = 0;
  let nonAsciiTokens = 0;
  for (const character of text) {
    const codePoint = character.codePointAt(0) ?? 0;
    if (codePoint <= 0x7f) asciiCharacters += 1;
    else nonAsciiTokens += codePoint > 0xffff ? 2 : 1;
  }
  // This is only a preflight estimate; the provider's tokenizer remains authoritative.
  return Math.ceil((asciiCharacters / 4 + nonAsciiTokens) * 1.3);
}

function assertTextRequestFitsContextWindow(
  params: LlmGenerateParams,
  outputTokenBudget: number,
  hasImages: boolean
): void {
  if (hasImages) return;
  const contextWindowTokens = getModelMeta(resolveLiveModelId(params.modelId)).contextWindowTokens;
  if (!contextWindowTokens) return;

  const estimatedInputTokens =
    estimateInputTokens(params.systemInstruction) +
    params.messages.reduce((total, message) => total + estimateInputTokens(message.content), 0);
  const messageOverheadReserve = 512 + params.messages.length * 16;
  const availableInputTokens = Math.max(
    0,
    contextWindowTokens - outputTokenBudget - messageOverheadReserve
  );

  if (estimatedInputTokens > availableInputTokens) {
    throw new Error(
      "Request exceeds the model context window after reserving output tokens and message overhead."
    );
  }
}

/**
 * Calls Anthropic Messages API (https://api.anthropic.com/v1/messages)
 */
async function callAnthropic(params: {
  apiKey: string;
  baseUrl: string;
  model: string;
  messages: ChatMessage[];
  systemInstruction: string;
  effort: "low" | "medium" | "high" | "xhigh" | "max";
  supportsNativeEffort: boolean;
  maxTokens: number;
  images?: PreparedImage[];
  signal?: AbortSignal | undefined;
  responseFormat?: "json" | undefined;
}): Promise<{ text: string; usage?: LlmGenerateResult["usage"]; finishReason?: string }> {
  const images = params.images || [];
  const cleanApiKey = params.apiKey.replace(/[^\x21-\x7E]/g, "");
  const endpoint = `${params.baseUrl.replace(/\/+$/, "")}/messages`;
  const plannedAnthropic = planAnthropicCacheBreakpoints({
    system: params.systemInstruction,
    messages: buildAnthropicMessages(params.messages, images),
  });
  const response = await fetchProvider(endpoint, {
    method: "POST",
    ...(params.signal ? { signal: params.signal } : {}),
    headers: {
      "Content-Type": "application/json",
      "x-api-key": cleanApiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: params.model,
      max_tokens: params.maxTokens,
      ...(params.supportsNativeEffort ? { output_config: { effort: params.effort } } : {}),
      ...(params.responseFormat === "json"
        ? {
            tools: [
              {
                name: "return_json",
                description: "Return the requested structured JSON object.",
                input_schema: { type: "object", additionalProperties: true },
              },
            ],
            tool_choice: { type: "tool", name: "return_json" },
          }
        : {}),
      system: plannedAnthropic.system,
      messages: plannedAnthropic.messages,
    }),
  });

  if (!response.ok) {
    const errBody = await response.text().catch(() => "");
    const safeErr = redactSecretsString(errBody || response.statusText);
    throw new Error(`Anthropic API error (${response.status}): ${safeErr}`);
  }

  const data = (await response.json()) as {
    content?: Array<{ type: string; text?: string; input?: unknown }>;
    stop_reason?: unknown;
    usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number };
  };
  const toolInput = data.content?.find((block) => block.type === "tool_use")?.input;
  const finishReason = safeProviderReason(data.stop_reason);
  if (
    params.responseFormat === "json" &&
    finishReason === "max_tokens" &&
    toolInput !== undefined &&
    typeof toolInput === "object" &&
    toolInput !== null &&
    !Array.isArray(toolInput) &&
    Object.keys(toolInput).length === 0
  ) {
    throw new Error("EMPTY_PROVIDER_RESPONSE:anthropic:FINISH_REASON:max_tokens");
  }
  const text =
    toolInput !== undefined
      ? JSON.stringify(toolInput)
      : data.content
          ?.filter((c) => c.type === "text" && typeof c.text === "string")
          .map((c) => c.text)
          .join("\n");
  const usage = normalizeUsage(
    data.usage?.input_tokens,
    data.usage?.output_tokens,
    undefined,
    data.usage?.cache_read_input_tokens
  );
  return {
    text: requireProviderText(text, "anthropic"),
    ...(usage ? { usage } : {}),
    ...(finishReason ? { finishReason } : {}),
  };
}

/**
 * Calls OpenAI-compatible Chat Completions API for the selected provider.
 */
async function callOpenAICompatible(params: {
  apiKey: string;
  baseUrl: string;
  model: string;
  modelId: string;
  messages: ChatMessage[];
  systemInstruction: string;
  effort: "low" | "medium" | "high" | "xhigh" | "max";
  maxTokens: number;
  provider: ProviderId;
  supportsNativeEffort: boolean;
  images?: PreparedImage[];
  signal?: AbortSignal | undefined;
  responseFormat?: "json" | undefined;
}): Promise<{ text: string; usage?: LlmGenerateResult["usage"]; finishReason?: string }> {
  const images = params.images || [];
  const cleanApiKey = params.apiKey.replace(/[^\x21-\x7E]/g, "");
  const chatRequest = openAiCompatibleChatRequest(
    params.provider,
    params.baseUrl,
    params.model,
    cleanApiKey
  );
  const response = await fetchProvider(chatRequest.url, {
    method: "POST",
    ...(params.signal ? { signal: params.signal } : {}),
    headers: { "Content-Type": "application/json", ...chatRequest.headers },
    body: JSON.stringify({
      model: params.model,
      ...(params.responseFormat === "json" &&
      !(params.provider === "openrouter" && params.model.endsWith(":free"))
        ? { response_format: { type: "json_object" } }
        : {}),
      ...openAiCompatibleEffortPayload(
        params.provider,
        params.modelId,
        params.effort,
        params.maxTokens,
        params.supportsNativeEffort
      ),
      messages: buildOpenAiMessages(
        params.messages,
        images,
        params.provider,
        params.systemInstruction
      ),
    }),
  });

  if (!response.ok) {
    const errBody = await response.text().catch(() => "");
    const safeErr = redactSecretsString(errBody || response.statusText);
    throw new Error(`Provider API error (${response.status}): ${safeErr}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{
      message?: { content?: string | Array<{ text?: string }> };
      finish_reason?: unknown;
    }>;
    usage?: {
      prompt_tokens?: number;
      completion_tokens?: number;
      total_tokens?: number;
      cached_tokens?: number;
      prompt_tokens_details?: { cached_tokens?: number };
    };
  };
  const usage = normalizeUsage(
    data.usage?.prompt_tokens,
    data.usage?.completion_tokens,
    data.usage?.total_tokens,
    data.usage?.prompt_tokens_details?.cached_tokens ?? data.usage?.cached_tokens
  );
  const rawContent = data.choices?.[0]?.message?.content;
  const contentText =
    typeof rawContent === "string"
      ? rawContent
      : Array.isArray(rawContent)
        ? rawContent.map((part) => part.text || "").join("")
        : undefined;
  const finishReason = safeProviderReason(data.choices?.[0]?.finish_reason);
  return {
    text: requireProviderText(contentText, params.provider),
    ...(usage ? { usage } : {}),
    ...(finishReason ? { finishReason } : {}),
  };
}

type BedrockContentBlock =
  | { text: string }
  | { image: { format: "jpeg" | "png" | "gif" | "webp"; source: { bytes: string } } };

/** Converse API messages: same turn rules as Anthropic, with Bedrock's content block shape. */
export function buildBedrockMessages(
  rawMessages: ChatMessage[],
  allImages: PreparedImage[]
): Array<{ role: "user" | "assistant"; content: BedrockContentBlock[] }> {
  return buildAnthropicMessages(rawMessages, allImages).map((message) => ({
    role: message.role,
    content:
      typeof message.content === "string"
        ? [{ text: message.content.trim() || "Hello" }]
        : message.content.map((block): BedrockContentBlock =>
            block.type === "text"
              ? { text: block.text }
              : {
                  image: {
                    format: block.source.media_type.slice("image/".length) as
                      "jpeg" | "png" | "gif" | "webp",
                    source: { bytes: block.source.data },
                  },
                }
          ),
  }));
}

/**
 * Calls Amazon Bedrock's Converse API with a Bedrock API key (Bearer). Requests go through
 * `fetchProvider`, so the SSRF and DNS-pinning rules apply as for every other provider.
 */
type BedrockParams = {
  apiKey: string;
  baseUrl: string;
  model: string;
  messages: ChatMessage[];
  systemInstruction: string;
  maxTokens: number;
  images?: PreparedImage[];
  signal?: AbortSignal | undefined;
};

async function fetchBedrockConverse(
  params: BedrockParams,
  operation: "converse" | "converse-stream"
) {
  const cleanApiKey = params.apiKey.replace(/[^\x21-\x7E]/g, "");
  const endpoint = `${params.baseUrl.replace(/\/+$/, "")}/model/${encodeURIComponent(params.model)}/${operation}`;
  const response = await fetchProvider(endpoint, {
    method: "POST",
    ...(params.signal ? { signal: params.signal } : {}),
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${cleanApiKey}` },
    body: JSON.stringify({
      messages: buildBedrockMessages(params.messages, params.images || []),
      ...(params.systemInstruction.trim() ? { system: [{ text: params.systemInstruction }] } : {}),
      inferenceConfig: { maxTokens: params.maxTokens },
    }),
  });
  if (!response.ok) {
    const errBody = await response.text().catch(() => "");
    const safeErr = redactSecretsString(errBody || response.statusText);
    throw new Error(`Provider API error (${response.status}): ${safeErr}`);
  }
  return response;
}

async function callBedrockConverse(
  params: BedrockParams
): Promise<{ text: string; usage?: LlmGenerateResult["usage"]; finishReason?: string }> {
  const response = await fetchBedrockConverse(params, "converse");
  const data = (await response.json()) as {
    output?: { message?: { content?: Array<{ text?: unknown }> } };
    stopReason?: unknown;
    usage?: { inputTokens?: number; outputTokens?: number; totalTokens?: number };
  };
  const text = (data.output?.message?.content ?? [])
    .map((block) => (typeof block.text === "string" ? block.text : ""))
    .join("");
  const usage = normalizeUsage(
    data.usage?.inputTokens,
    data.usage?.outputTokens,
    data.usage?.totalTokens
  );
  const finishReason = safeProviderReason(data.stopReason);
  return {
    text: requireProviderText(text, "amazon-bedrock"),
    ...(usage ? { usage } : {}),
    ...(finishReason ? { finishReason } : {}),
  };
}

/**
 * Calls the user-selected Google Gemini model with the user's injected key.
 */
async function callGoogleGemini(params: {
  provider: ProviderId;
  apiKey: string;
  baseUrl: string;
  model: string;
  messages: ChatMessage[];
  systemInstruction: string;
  effort: "low" | "medium" | "high" | "xhigh" | "max";
  supportsNativeEffort: boolean;
  maxTokens: number;
  images?: PreparedImage[];
  signal?: AbortSignal | undefined;
  responseFormat?: "json" | undefined;
  allowLocalHttpForTests?: boolean | undefined;
}): Promise<{
  text: string;
  modelUsed: string;
  usage?: LlmGenerateResult["usage"];
  finishReason?: string;
}> {
  const images = params.images || [];
  const contents = buildGeminiContents(params.messages, images);
  const cleanApiKey = params.apiKey.replace(/[^\x21-\x7E]/g, "");

  const ai = new GoogleGenAI({
    apiKey: cleanApiKey,
    httpOptions: {
      baseUrl: params.baseUrl,
      apiVersion: "",
      fetch: geminiApiFetch(params.provider, cleanApiKey, params.allowLocalHttpForTests),
    },
  });
  const response = await ai.models.generateContent({
    model: params.model,
    contents,
    config: {
      ...(params.signal ? { abortSignal: params.signal } : {}),
      systemInstruction: params.systemInstruction,
      maxOutputTokens: params.maxTokens,
      ...(params.responseFormat === "json" ? { responseMimeType: "application/json" } : {}),
      ...(params.supportsNativeEffort
        ? { thinkingConfig: { thinkingLevel: resolveGeminiThinkingLevel(params.effort) } }
        : {}),
    },
  });
  const usage = normalizeUsage(
    response.usageMetadata?.promptTokenCount,
    response.usageMetadata?.candidatesTokenCount,
    response.usageMetadata?.totalTokenCount,
    response.usageMetadata?.cachedContentTokenCount
  );
  const finishReason = safeProviderReason(response.candidates?.[0]?.finishReason);
  if (!response.text?.trim()) {
    const blockReason = safeProviderReason(response.promptFeedback?.blockReason);
    if (blockReason) {
      throw new Error(`EMPTY_PROVIDER_RESPONSE:google:PROMPT_BLOCKED:${blockReason}`);
    }
    if (finishReason) {
      throw new Error(`EMPTY_PROVIDER_RESPONSE:google:FINISH_REASON:${finishReason}`);
    }
  }
  return {
    text: requireProviderText(response.text, "google"),
    modelUsed: params.model,
    ...(usage ? { usage } : {}),
    ...(finishReason ? { finishReason } : {}),
  };
}

function requireProviderText(text: string | undefined, provider: ProviderId): string {
  if (!text?.trim()) {
    throw new Error(`EMPTY_PROVIDER_RESPONSE:${provider}:The selected provider returned no text.`);
  }
  return text;
}

/**
 * Unified Multi-Provider Generation Dispatcher
 */
export async function generateMultiProviderChat(
  params: LlmGenerateParams
): Promise<LlmGenerateResult> {
  const result = await generateMultiProviderChatUnrestored(params);
  const vault = activeProviderPiiVault();
  return vault ? { ...result, text: vault.detokenizeComplete(result.text) } : result;
}

async function generateMultiProviderChatUnrestored(
  params: LlmGenerateParams
): Promise<LlmGenerateResult> {
  const { provider, upstreamModelId, apiKey, baseUrl } = resolveProviderCredentials(
    params.modelId,
    params.injectedApiKey,
    params.injectedBaseUrl,
    params.customModel,
    params.customProvider,
    params.allowLocalHttpForTests
  );

  const effort = resolveEffort(params.effort);
  const effortModelId = resolveEffortModelId(params.modelId, provider, upstreamModelId);
  const supportsNativeEffort = supportsNativeReasoningEffort(
    effortModelId,
    provider,
    upstreamModelId
  );
  const effectiveEffort = supportsNativeEffort ? effort : "medium";
  const modelMeta = getModelMeta(resolveLiveModelId(params.modelId));
  const maxTokens = Math.min(
    modelMeta.maxOutputTokens ?? (supportsNativeEffort ? 8192 : 4096),
    params.maxOutputTokens ?? Number.POSITIVE_INFINITY
  );
  const allImages = resolveAllImages(params);
  assertTextRequestFitsContextWindow(params, maxTokens, allImages.length > 0);

  logEvent(`Dispatching BYOK chat -> provider=${provider} model=${upstreamModelId}`);

  const genAiSpan = startGenAiSpan({
    operationName: "chat",
    providerName: provider,
    requestModel: upstreamModelId,
  });

  const finalizeResult = (result: LlmGenerateResult): LlmGenerateResult => {
    genAiSpan.end({
      responseModel: result.modelUsed,
      ...(result.usage?.inputTokens !== undefined ? { inputTokens: result.usage.inputTokens } : {}),
      ...(result.usage?.outputTokens !== undefined
        ? { outputTokens: result.usage.outputTokens }
        : {}),
      ...(result.usage?.cachedTokens !== undefined
        ? { cachedTokens: result.usage.cachedTokens }
        : {}),
      ...(result.finishReason ? { finishReason: result.finishReason } : {}),
    });
    return result;
  };

  try {
    if (provider === "anthropic") {
      const generated = await callAnthropic({
        apiKey,
        baseUrl,
        model: upstreamModelId,
        messages: params.messages,
        systemInstruction: params.systemInstruction,
        effort: effectiveEffort,
        supportsNativeEffort,
        maxTokens,
        images: allImages,
        signal: params.signal,
        responseFormat: params.responseFormat,
      });
      return finalizeResult({
        ...generated,
        modelUsed: upstreamModelId,
        providerUsed: provider,
      });
    }

    if (provider === "amazon-bedrock") {
      const generated = await callBedrockConverse({
        apiKey,
        baseUrl,
        model: upstreamModelId,
        messages: params.messages,
        systemInstruction: params.systemInstruction,
        maxTokens,
        images: allImages,
        signal: params.signal,
      });
      return finalizeResult({ ...generated, modelUsed: upstreamModelId, providerUsed: provider });
    }

    if (usesGeminiApi(provider)) {
      const generated = await callGoogleGemini({
        provider,
        apiKey,
        baseUrl,
        model: upstreamModelId,
        messages: params.messages,
        systemInstruction: params.systemInstruction,
        effort: effectiveEffort,
        supportsNativeEffort,
        maxTokens,
        images: allImages,
        signal: params.signal,
        responseFormat: params.responseFormat,
        allowLocalHttpForTests: params.allowLocalHttpForTests,
      });
      return finalizeResult({ ...generated, providerUsed: provider });
    }

    // OpenAI-compatible providers, including OpenRouter.
    const generated = await callOpenAICompatible({
      apiKey,
      baseUrl,
      model: upstreamModelId,
      modelId: effortModelId,
      messages: params.messages,
      systemInstruction: params.systemInstruction,
      effort: effectiveEffort,
      maxTokens,
      provider,
      supportsNativeEffort,
      images: allImages,
      signal: params.signal,
      responseFormat: params.responseFormat,
    });

    return finalizeResult({
      ...generated,
      modelUsed: upstreamModelId,
      providerUsed: provider,
    });
  } catch (error) {
    genAiSpan.end({ error });
    throw error;
  }
}
