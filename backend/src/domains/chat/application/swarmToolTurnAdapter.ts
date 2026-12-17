import type { ProviderId } from "@charan-interiors/contracts";

export interface SwarmToolTurnDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface SwarmToolTurnMessage {
  role: "user" | "assistant";
  content: string | Array<Record<string, unknown>>;
}

export interface SwarmToolCall {
  id: string;
  name: string;
  input: Record<string, unknown>;
  inputError?: "invalid_arguments";
  thoughtSignature?: string;
  reasoningContent?: string;
  reasoningDetails?: unknown[];
}

export interface SwarmToolTurnUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  cachedTokens?: number;
}

export interface SwarmToolTurnResult {
  text: string;
  toolCalls: SwarmToolCall[];
  stopReason: "end_turn" | "tool_use" | "max_tokens" | "aborted";
  usage: SwarmToolTurnUsage | null;
}

export type SwarmToolStreamEvent =
  | { type: "text_delta"; delta: string }
  | { type: "reasoning_delta"; delta: string }
  | { type: "tool_call_start"; id: string; name: string }
  | { type: "tool_call_ready"; toolCall: SwarmToolCall }
  | { type: "usage"; usage: NonNullable<SwarmToolTurnResult["usage"]> }
  | { type: "finish"; result: SwarmToolTurnResult };

export interface SwarmToolTurnParams {
  messages: SwarmToolTurnMessage[];
  systemPrompt: string;
  tools: SwarmToolTurnDefinition[];
  signal: AbortSignal;
  maxOutputTokens?: number;
}

export interface SwarmToolTurnAdapter {
  readonly providerId: ProviderId;
  readonly modelUsed: string;
  runToolTurn(params: SwarmToolTurnParams): Promise<SwarmToolTurnResult>;
  streamToolTurn?(
    params: SwarmToolTurnParams,
    onEvent: (event: SwarmToolStreamEvent) => void
  ): Promise<SwarmToolTurnResult>;
}

export interface SseFrame {
  event: string;
  data: string;
}

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** An image the user attached to the turn, as base64. */
export interface ToolLoopImage {
  mimeType: string;
  base64Data: string;
}

/**
 * Images ride in the tool loop as Anthropic-shaped `image` blocks; each adapter converts them to
 * its provider's format. Returns the image, or null for any other block.
 */
export function readImageBlock(
  block: Record<string, unknown>
): { mimeType: string; data: string } | null {
  if (block["type"] !== "image" || !isPlainRecord(block["source"])) return null;
  const source = block["source"];
  if (source["type"] !== "base64") return null;
  const mimeType = source["media_type"];
  const data = source["data"];
  if (typeof mimeType !== "string" || typeof data !== "string" || !data) return null;
  return { mimeType, data };
}

/** Puts the turn's images on the latest user message, after its text. */
export function attachImagesToLastUserMessage<T extends { role: string; content: unknown }>(
  messages: readonly T[],
  images: readonly ToolLoopImage[]
): Array<T | { role: T["role"]; content: Array<Record<string, unknown>> }> {
  if (images.length === 0) return [...messages];
  const lastUser = messages.map((message) => message.role).lastIndexOf("user");
  if (lastUser < 0) return [...messages];
  return messages.map((message, index) => {
    if (index !== lastUser) return message;
    const text =
      typeof message.content === "string" && message.content.trim()
        ? message.content
        : "Please look at the attached image(s).";
    return {
      role: message.role,
      content: [
        { type: "text", text },
        ...images.map((image) => ({
          type: "image",
          source: { type: "base64", media_type: image.mimeType, data: image.base64Data },
        })),
      ],
    };
  });
}

/**
 * The same messages with image data replaced by a note. Sub-agents get history this way: they
 * may run on models without vision, and the base64 would crowd their context.
 */
export function withoutImageData<T extends { role: string; content: unknown }>(
  messages: readonly T[]
): T[] {
  return messages.map((message) => {
    if (!Array.isArray(message.content)) return message;
    let changed = false;
    const content = (message.content as unknown[]).map((block) => {
      if (isPlainRecord(block) && readImageBlock(block)) {
        changed = true;
        return { type: "text", text: "[An image the user attached; ask the lead to describe it.]" };
      }
      return block;
    });
    return changed ? { ...message, content } : message;
  });
}

/** Parse tool call JSON arguments safely, flagging malformed JSON or non-object values. */
export function parseSwarmToolArguments(rawArguments: string): {
  input: Record<string, unknown>;
  inputError?: "invalid_arguments";
} {
  const trimmed = rawArguments.trim();
  if (!trimmed) {
    return { input: {} };
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (isPlainRecord(parsed)) {
      return { input: parsed };
    }
    return { input: {}, inputError: "invalid_arguments" };
  } catch {
    return { input: {}, inputError: "invalid_arguments" };
  }
}

export function normalizeSwarmUsage(
  input: unknown,
  output: unknown,
  total?: unknown,
  cached?: unknown
): SwarmToolTurnUsage | null {
  if (
    typeof input !== "number" ||
    !Number.isFinite(input) ||
    input < 0 ||
    typeof output !== "number" ||
    !Number.isFinite(output) ||
    output < 0
  ) {
    return null;
  }
  const totalTokens =
    typeof total === "number" && Number.isFinite(total) && total >= 0 ? total : input + output;
  const cachedTokens =
    typeof cached === "number" && Number.isFinite(cached) && cached >= 0 ? cached : undefined;
  return {
    inputTokens: input,
    outputTokens: output,
    totalTokens,
    ...(cachedTokens !== undefined ? { cachedTokens } : {}),
  };
}

export function abortedToolTurnResult(
  text = "",
  toolCalls: SwarmToolCall[] = [],
  usage: SwarmToolTurnUsage | null = null
): SwarmToolTurnResult {
  return {
    text,
    toolCalls,
    stopReason: "aborted",
    usage,
  };
}

/** Emit synthetic stream events when a provider returns a non-streaming JSON response. */
export function emitSyntheticStreamEvents(
  result: SwarmToolTurnResult,
  onEvent: (event: SwarmToolStreamEvent) => void
): SwarmToolTurnResult {
  if (result.text.length > 0) {
    onEvent({ type: "text_delta", delta: result.text });
  }
  for (const toolCall of result.toolCalls) {
    onEvent({ type: "tool_call_start", id: toolCall.id, name: toolCall.name });
    onEvent({ type: "tool_call_ready", toolCall });
  }
  if (result.usage !== null) {
    onEvent({ type: "usage", usage: result.usage });
  }
  onEvent({ type: "finish", result });
  return result;
}

/**
 * Completes an SSE tool turn or falls back once to a non-streaming request when the
 * stream finishes cleanly (`end_turn`) with neither visible text nor tool calls.
 */
export async function finalizeOrRecoverEmptySseTurn(options: {
  parsedResult: SwarmToolTurnResult;
  modelMaxOutputTokens: number | null | undefined;
  params: SwarmToolTurnParams;
  onEvent: (event: SwarmToolStreamEvent) => void;
  runNonStreamingFallback: (fallbackParams: SwarmToolTurnParams) => Promise<SwarmToolTurnResult>;
}): Promise<SwarmToolTurnResult> {
  const { parsedResult, modelMaxOutputTokens, params, onEvent, runNonStreamingFallback } = options;
  if (
    parsedResult.text.trim().length > 0 ||
    parsedResult.toolCalls.length > 0 ||
    parsedResult.stopReason === "max_tokens" ||
    parsedResult.stopReason === "aborted"
  ) {
    onEvent({ type: "finish", result: parsedResult });
    return parsedResult;
  }

  try {
    const recovered = await runNonStreamingFallback({
      ...params,
      maxOutputTokens: Math.min(
        modelMaxOutputTokens ?? 16_384,
        Math.max(params.maxOutputTokens ?? 4_096, 16_384)
      ),
    });
    if (recovered.text.trim().length > 0 || recovered.toolCalls.length > 0) {
      const merged: SwarmToolTurnResult = {
        ...recovered,
        usage: recovered.usage ?? parsedResult.usage,
      };
      return emitSyntheticStreamEvents(merged, onEvent);
    }
  } catch {
    // Fall through to the parsed SSE result so outer loop recovery can decide next steps.
  }

  onEvent({ type: "finish", result: parsedResult });
  return parsedResult;
}

export function swarmUsageEquals(a: SwarmToolTurnUsage | null, b: SwarmToolTurnUsage): boolean {
  return (
    a !== null &&
    a.inputTokens === b.inputTokens &&
    a.outputTokens === b.outputTokens &&
    a.totalTokens === b.totalTokens &&
    a.cachedTokens === b.cachedTokens
  );
}

/** Shared HTTP + abort + JSON-fallback wrapper for streaming swarm tool turn adapters. */
export async function executeStreamingToolRequest<TJson>(options: {
  signal: AbortSignal;
  onEvent: (event: SwarmToolStreamEvent) => void;
  fetchResponse: () => Promise<Response>;
  assertOk: (response: Response) => Promise<void>;
  parseJsonFallback: (data: TJson) => SwarmToolTurnResult;
  consumeSse: (response: Response) => Promise<SwarmToolTurnResult>;
}): Promise<SwarmToolTurnResult> {
  const finishAborted = (): SwarmToolTurnResult => {
    const aborted = abortedToolTurnResult();
    options.onEvent({ type: "finish", result: aborted });
    return aborted;
  };

  if (options.signal.aborted) {
    return finishAborted();
  }

  let response: Response;
  try {
    response = await options.fetchResponse();
  } catch (error) {
    if (options.signal.aborted) {
      return finishAborted();
    }
    throw error;
  }

  if (!response.ok) {
    if (options.signal.aborted) {
      await response.body?.cancel().catch(() => undefined);
      return finishAborted();
    }
    await options.assertOk(response);
  }

  const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
  if (contentType.includes("application/json")) {
    const data = (await response.json()) as TJson;
    if (options.signal.aborted) {
      return finishAborted();
    }
    return emitSyntheticStreamEvents(options.parseJsonFallback(data), options.onEvent);
  }

  return options.consumeSse(response);
}

/** Parse one SSE data string as JSON and surface provider error payloads consistently. */
export function parseSseJsonPayload(
  data: string,
  eventType: string
): { payload: unknown; error?: { message: string; status?: number } } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch {
    throw new Error("Provider returned malformed streaming data.");
  }
  if (!isPlainRecord(parsed)) {
    return { payload: parsed };
  }
  const error = parsed["error"];
  if (!error && eventType !== "error" && parsed["type"] !== "error") {
    return { payload: parsed };
  }
  const errorPayload = isPlainRecord(error) ? error : parsed;
  const message =
    typeof error === "string"
      ? error
      : typeof errorPayload["message"] === "string"
        ? errorPayload["message"]
        : JSON.stringify(errorPayload);
  const code = errorPayload["code"] ?? errorPayload["status"] ?? parsed["code"] ?? parsed["status"];
  const status = typeof code === "number" && code >= 400 && code <= 599 ? code : undefined;
  const type = typeof errorPayload["type"] === "string" ? errorPayload["type"] : undefined;
  const fullMessage = type && !message.includes(type) ? `${type}: ${message}` : message;
  return {
    payload: parsed,
    error: {
      message: fullMessage,
      ...(status !== undefined ? { status } : {}),
    },
  };
}

/** Stream-decode an SSE HTTP response into framed `{ event, data }` events with abort support. */
const DEFAULT_INITIAL_SSE_CHUNK_TIMEOUT_MS = 90_000;
const DEFAULT_MID_STREAM_SSE_CHUNK_TIMEOUT_MS = 45_000;
const DEFAULT_INITIAL_SSE_EVENT_TIMEOUT_MS = 120_000;
const DEFAULT_MID_STREAM_SSE_EVENT_TIMEOUT_MS = 60_000;

export async function consumeSseFrames(
  response: Response,
  signal: AbortSignal,
  onFrame: (frame: SseFrame) => void,
  chunkTimeoutMs?: number,
  eventTimeoutMs?: number
): Promise<{ aborted: boolean }> {
  if (signal.aborted) {
    await response.body?.cancel().catch(() => undefined);
    return { aborted: true };
  }
  if (!response.body) {
    throw new Error("Provider returned no streaming body.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let currentEvent = "";
  let dataLines: string[] = [];
  let finishedNormally = false;
  let receivedAnyFrame = false;
  let lastFrameAt = Date.now();

  const dispatchFrame = () => {
    if (dataLines.length === 0) {
      currentEvent = "";
      return;
    }
    const frame: SseFrame = { event: currentEvent, data: dataLines.join("\n") };
    currentEvent = "";
    dataLines = [];
    receivedAnyFrame = true;
    lastFrameAt = Date.now();
    onFrame(frame);
  };

  const processLine = (line: string) => {
    if (line === "") {
      dispatchFrame();
      return;
    }
    if (line.startsWith(":")) {
      return;
    }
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
        // Hold trailing CR until the next chunk arrives so CRLF is not split into two breaks.
        break;
      }
      processLine(pending.slice(cursor, nextBreak));
      if (signal.aborted) {
        pending = "";
        return;
      }
      if (pending[nextBreak] === "\r" && pending[nextBreak + 1] === "\n") {
        cursor = nextBreak + 2;
      } else {
        cursor = nextBreak + 1;
      }
    }
    pending = pending.slice(cursor);
    if (flushRemainder && !signal.aborted) {
      if (pending.length > 0) {
        processLine(pending);
        pending = "";
      }
      if (!signal.aborted) {
        dispatchFrame();
      }
    }
  };

  let onAbortCleanup: (() => void) | undefined;
  const abortPromise = new Promise<{ done: true; value?: undefined; abortedBySignal: true }>(
    (resolve) => {
      const onAbort = () => {
        void reader.cancel().catch(() => undefined);
        resolve({ done: true, abortedBySignal: true });
      };
      signal.addEventListener("abort", onAbort, { once: true });
      onAbortCleanup = () => signal.removeEventListener("abort", onAbort);
    }
  );

  let receivedAnyChunk = false;
  try {
    while (true) {
      if (signal.aborted) return { aborted: true };
      const effectiveChunkTimeoutMs =
        chunkTimeoutMs !== undefined
          ? chunkTimeoutMs
          : receivedAnyChunk
            ? DEFAULT_MID_STREAM_SSE_CHUNK_TIMEOUT_MS
            : DEFAULT_INITIAL_SSE_CHUNK_TIMEOUT_MS;
      const effectiveEventBudgetMs =
        eventTimeoutMs !== undefined
          ? eventTimeoutMs
          : receivedAnyFrame
            ? DEFAULT_MID_STREAM_SSE_EVENT_TIMEOUT_MS
            : DEFAULT_INITIAL_SSE_EVENT_TIMEOUT_MS;
      const remainingEventMs =
        effectiveEventBudgetMs > 0
          ? Math.max(0, effectiveEventBudgetMs - (Date.now() - lastFrameAt))
          : 0;
      if (effectiveEventBudgetMs > 0 && remainingEventMs === 0) {
        const err = new Error(
          "Provider stream stalled (no SSE events received; keepalives only)."
        ) as Error & { code?: string };
        err.code = "ETIMEDOUT";
        throw err;
      }
      const effectiveTimeoutMs =
        effectiveChunkTimeoutMs > 0 && effectiveEventBudgetMs > 0
          ? Math.min(effectiveChunkTimeoutMs, remainingEventMs)
          : effectiveChunkTimeoutMs > 0
            ? effectiveChunkTimeoutMs
            : remainingEventMs;
      let chunkTimer: ReturnType<typeof setTimeout> | undefined;
      const readPromise = reader.read().then(
        (chunk) => ({ ...chunk, abortedBySignal: false as const }),
        (error: unknown) => {
          if (signal.aborted) {
            return { value: undefined, done: true as const, abortedBySignal: true as const };
          }
          throw error;
        }
      );
      const timeoutPromise =
        effectiveTimeoutMs > 0
          ? new Promise<never>((_resolve, reject) => {
              chunkTimer = setTimeout(() => {
                const err = new Error("Provider stream stalled (no data received).") as Error & {
                  code?: string;
                };
                err.code = "ETIMEDOUT";
                reject(err);
              }, effectiveTimeoutMs);
            })
          : null;
      const readOutcome = await Promise.race(
        timeoutPromise ? [readPromise, abortPromise, timeoutPromise] : [readPromise, abortPromise]
      ).finally(() => {
        if (chunkTimer) clearTimeout(chunkTimer);
      });
      if (readOutcome.abortedBySignal || signal.aborted) {
        return { aborted: true };
      }
      receivedAnyChunk = true;
      const { value, done } = readOutcome;
      pending += decoder.decode(value, { stream: !done });
      drainLines(done);
      if (signal.aborted) return { aborted: true };
      if (done) {
        finishedNormally = true;
        return { aborted: false };
      }
    }
  } catch (error) {
    if (signal.aborted) {
      return { aborted: true };
    }
    throw error;
  } finally {
    onAbortCleanup?.();
    if (!finishedNormally) {
      await Promise.race([
        reader.cancel().catch(() => undefined),
        new Promise<void>((resolve) => setTimeout(resolve, 300)),
      ]);
    }
    try {
      reader.releaseLock();
    } catch {
      // Ignore already released lock.
    }
  }
}
