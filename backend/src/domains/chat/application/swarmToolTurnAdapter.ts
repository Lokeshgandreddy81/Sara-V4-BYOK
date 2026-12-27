import type { ProviderId } from "@charan-interiors/contracts";
import { logEvent } from "../../../platform/observability/logger.js";
import type { ToolImage } from "../../../platform/sandbox/toolImage.js";
import { classifyProviderFailure, ProviderStalledError } from "../providers/providerErrors.js";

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
  /** `interrupted`: the stream broke off after some of the answer had already arrived. */
  stopReason: "end_turn" | "tool_use" | "max_tokens" | "aborted" | "interrupted";
  usage: SwarmToolTurnUsage | null;
  /** Why the provider gave no answer at all, such as `FINISH_REASON:CONTENT_FILTER`. */
  emptyReason?: string;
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
  /** `none`: answer in text. The tools are still sent, so the provider's cached prompt is reused. */
  toolChoice?: "none" | undefined;
  signal: AbortSignal;
  maxOutputTokens?: number;
}

export interface SwarmToolTurnAdapter {
  readonly providerId: ProviderId;
  readonly modelUsed: string;
  /** Unknown for a model the user typed in. */
  readonly contextWindowTokens?: number | undefined;
  /** Whether the model can see pictures. Not known for a model the user typed in. */
  readonly seesImages?: boolean | undefined;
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

/** An image that the user attached or a tool showed, as base64. */
export type ToolLoopImage = ToolImage;

/** What a tool returns to the loop that called it. */
export interface ToolLoopResult {
  content: string;
  isError?: boolean;
  terminatesTurn?: boolean;
  images?: readonly ToolLoopImage[] | undefined;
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

/** Whether a message answers tool calls. The pictures in it are what those tools showed. */
export const holdsToolResults = ({ content }: { content: unknown }): boolean =>
  Array.isArray(content) &&
  content.some((block) => isPlainRecord(block) && block["type"] === "tool_result");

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
    const from = holdsToolResults(message)
      ? "A picture that a tool showed"
      : "An image the user attached";
    const content = (message.content as unknown[]).map((block) => {
      if (isPlainRecord(block) && readImageBlock(block)) {
        changed = true;
        return { type: "text", text: `[${from}; ask the lead to describe it.]` };
      }
      return block;
    });
    return changed ? { ...message, content } : message;
  });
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
    parsedResult.stopReason !== "end_turn" ||
    // The provider refused to answer; the same request would be refused again.
    parsedResult.emptyReason !== undefined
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

/**
 * What a frame told its reader about the turn:
 * - `output`: the model is producing something (text, reasoning, a tool call)
 * - `finish`: the turn is over, though a late frame such as token usage may still follow
 * - `end`: the provider will send nothing more
 */
export type SseFrameSignal = "output" | "finish" | "end";
type SsePhase = "waiting" | "output" | "finished" | "ended";

/** Longest silence allowed between frames, by phase. Keepalive comments do not count as frames. */
export interface SseSilenceLimits {
  /** Before any output: queueing, prompt processing and unstreamed reasoning all happen here. */
  firstOutputMs: number;
  /** Once output has started. */
  betweenFramesMs: number;
  /** After `finish`. Running out here is not a failure; the answer is already complete. */
  afterFinishMs: number;
}

/** How long a model may think before its first output. Also the wait for response headers. */
export const PROVIDER_FIRST_OUTPUT_TIMEOUT_MS = 180_000;

/** The same wait at the two deepest effort levels, which can think for several minutes. */
const DEEP_REASONING_FIRST_OUTPUT_TIMEOUT_MS = 420_000;

/** Not every provider streams its reasoning, so deeper effort has to be allowed a longer silence. */
export function silenceLimitsForEffort(effort: string | undefined): Partial<SseSilenceLimits> {
  return effort === "xhigh" || effort === "max"
    ? { firstOutputMs: DEEP_REASONING_FIRST_OUTPUT_TIMEOUT_MS }
    : {};
}

const DEFAULT_SSE_SILENCE_LIMITS: SseSilenceLimits = {
  firstOutputMs: PROVIDER_FIRST_OUTPUT_TIMEOUT_MS,
  betweenFramesMs: 60_000,
  afterFinishMs: 5_000,
};

/**
 * Reads an SSE response frame by frame until the provider finishes, closes the stream, goes
 * silent for too long, or `signal` aborts. `completed` is false when the stream closed without
 * the provider ever saying the turn was over, so the answer may be cut short.
 */
export async function consumeSseFrames(
  response: Response,
  signal: AbortSignal,
  onFrame: (frame: SseFrame) => SseFrameSignal | void,
  limits: Partial<SseSilenceLimits> = {}
): Promise<{ aborted: boolean; completed: boolean }> {
  if (signal.aborted) {
    await response.body?.cancel().catch(() => undefined);
    return { aborted: true, completed: false };
  }
  if (!response.body) {
    throw new Error("Provider returned no streaming body.");
  }

  const silence = { ...DEFAULT_SSE_SILENCE_LIMITS, ...limits };
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let currentEvent = "";
  let dataLines: string[] = [];
  let phase = "waiting" as SsePhase;
  let reachedEnd = false;
  let lastFrameAt = Date.now();

  const stopped = () => signal.aborted || phase === "ended";

  const dispatchFrame = () => {
    const frame: SseFrame = { event: currentEvent, data: dataLines.join("\n") };
    const hasData = dataLines.length > 0;
    currentEvent = "";
    dataLines = [];
    if (!hasData) return;
    lastFrameAt = Date.now();
    const signalled = onFrame(frame);
    if (signalled === "end") phase = "ended";
    else if (signalled === "finish") phase = "finished";
    else if (signalled === "output" && phase === "waiting") phase = "output";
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
      if (stopped()) {
        pending = "";
        return;
      }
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
      if (!stopped()) dispatchFrame();
    }
  };

  let onAbort: (() => void) | undefined;
  const abortPromise = new Promise<"aborted">((resolve) => {
    onAbort = () => {
      void reader.cancel().catch(() => undefined);
      resolve("aborted");
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });

  /** The next chunk, or why there is none. */
  const readChunk = async (): Promise<
    ReadableStreamReadResult<Uint8Array> | "aborted" | "silent"
  > => {
    const limitMs =
      phase === "finished"
        ? silence.afterFinishMs
        : phase === "output"
          ? silence.betweenFramesMs
          : silence.firstOutputMs;
    const remainingMs = limitMs - (Date.now() - lastFrameAt);
    if (remainingMs <= 0) return "silent";
    let timer: ReturnType<typeof setTimeout> | undefined;
    const silent = new Promise<"silent">((resolve) => {
      timer = setTimeout(() => resolve("silent"), remainingMs);
    });
    try {
      return await Promise.race([reader.read(), abortPromise, silent]);
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    while (true) {
      if (signal.aborted) return { aborted: true, completed: false };
      const chunk = await readChunk();
      if (chunk === "aborted" || signal.aborted) return { aborted: true, completed: false };
      if (chunk === "silent") {
        if (phase === "finished") return { aborted: false, completed: true };
        throw new ProviderStalledError(
          phase === "output"
            ? "Provider stream stalled part-way through the answer."
            : "Provider stream stalled before the first output."
        );
      }
      pending += decoder.decode(chunk.value, { stream: !chunk.done });
      drainLines(chunk.done);
      if (signal.aborted) return { aborted: true, completed: false };
      if (chunk.done) reachedEnd = true;
      if (chunk.done || phase === "ended") {
        return { aborted: false, completed: phase === "finished" || phase === "ended" };
      }
    }
  } catch (error) {
    if (signal.aborted) return { aborted: true, completed: false };
    // The provider had already finished; losing the connection now costs nothing.
    if (phase === "finished") return { aborted: false, completed: true };
    throw error;
  } finally {
    if (onAbort) signal.removeEventListener("abort", onAbort);
    if (!reachedEnd) {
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

/**
 * Reads one tool turn's stream. If it breaks off once there is something worth keeping, the turn
 * comes back `interrupted` instead of throwing away an answer the user has already read.
 */
export async function consumeSseTurn(options: {
  response: Response;
  signal: AbortSignal;
  onFrame: (frame: SseFrame) => SseFrameSignal | void;
  /** True once the turn holds visible text or a complete tool call. */
  hasPartialResult: () => boolean;
  limits?: Partial<SseSilenceLimits>;
}): Promise<{ aborted: boolean; interrupted: boolean }> {
  try {
    const { aborted, completed } = await consumeSseFrames(
      options.response,
      options.signal,
      options.onFrame,
      options.limits
    );
    return { aborted, interrupted: !aborted && !completed };
  } catch (error) {
    if (!options.hasPartialResult()) throw error;
    logEvent("Provider stream interrupted", {
      failureCategory: classifyProviderFailure(error),
    });
    return { aborted: false, interrupted: true };
  }
}

/** The turn's outcome once its stream is over, from what arrived and how the provider ended it. */
export function resolveSseTurnOutcome(turn: {
  text: string;
  toolCalls: readonly SwarmToolCall[];
  interrupted: boolean;
  reachedOutputLimit: boolean;
}): Pick<SwarmToolTurnResult, "text" | "toolCalls" | "stopReason"> {
  // A call cut off by the output limit or a dropped stream has broken arguments. Reporting that
  // back as the model's mistake would only make it write the same oversized call again.
  const toolCalls =
    turn.interrupted || turn.reachedOutputLimit
      ? turn.toolCalls.filter((call) => call.inputError === undefined)
      : [...turn.toolCalls];
  const stopReason =
    toolCalls.length > 0
      ? "tool_use"
      : turn.reachedOutputLimit
        ? "max_tokens"
        : // With nothing to show, `end_turn` lets the empty-turn recovery ask once more.
          turn.interrupted && turn.text.trim().length > 0
          ? "interrupted"
          : "end_turn";
  return { text: turn.text, toolCalls, stopReason };
}
