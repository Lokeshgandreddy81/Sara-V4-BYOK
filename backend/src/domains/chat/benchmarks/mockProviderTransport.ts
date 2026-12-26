import type { FakeBenchmarkClock } from "./fakeClock.js";
import type { BenchmarkLatencyProfile } from "./workloadFixtures.js";
import { responsesJsonFromChatJson } from "../providers/openAiResponsesMock.js";

/**
 * Public IP literal mock endpoints (bypassing DNS in fetchProviderAttempt while
 * preserving full HTTPS + non-private-IP validation with zero network traffic).
 */
export const BENCHMARK_OPENAI_BASE_URL = "https://93.184.216.34/v1";
export const BENCHMARK_ANTHROPIC_BASE_URL = "https://93.184.216.35";

export type MockProviderStage = "preflight" | "ttfb" | "chunk";

export interface MockProviderCallRecord {
  index: number;
  url: string;
  provider: "anthropic" | "openai";
  startedAtMs: number;
  firstByteAtMs: number | null;
  finishedAtMs: number;
  inputTokens: number;
  outputTokens: number;
  aborted: boolean;
  abortedAtMs: number | null;
  abortedAtStage: MockProviderStage | null;
}

export interface MockProviderToolCall {
  id: string;
  name: string;
  input: Record<string, unknown>;
}

export interface MockProviderReply {
  text: string;
  inputTokens: number;
  outputTokens: number;
  latencyProfile: BenchmarkLatencyProfile;
  /** Optional tool calls returned instead of a final text completion. */
  toolCalls?: MockProviderToolCall[];
  /** Number of generation chunks used to model streaming progress (default: 4). */
  generationChunks?: number;
  /** Base simulated cancellation settlement delay (ms on fake clock) when AbortSignal fires. */
  cancelSettlementDelayMs?: number;
  /** Maximum deterministic seeded jitter added to cancel settlement delay (ms). */
  cancelSettlementJitterMs?: number;
}

export interface MockProviderStageEvent {
  callIndex: number;
  provider: "anthropic" | "openai";
  stage: MockProviderStage;
  chunkIndex: number;
  chunkCount: number;
  elapsedMs: number;
  clockMs: number;
}

export type MockProviderResponder = (context: {
  url: string;
  provider: "anthropic" | "openai";
  body: Record<string, unknown>;
  callIndex: number;
}) => MockProviderReply;

export interface OfflineTransportHandle {
  calls: MockProviderCallRecord[];
  restore: () => void;
}

function detectMockProvider(url: string): "anthropic" | "openai" | null {
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (host === "api.anthropic.com" || host === "93.184.216.35") return "anthropic";
    if (host === "api.openai.com" || host === "93.184.216.34") return "openai";
    return null;
  } catch {
    return null;
  }
}

function buildAnthropicJsonResponse(reply: MockProviderReply, model: string): Response {
  const hasTools = Boolean(reply.toolCalls && reply.toolCalls.length > 0);
  const content: Array<Record<string, unknown>> = [];
  if (reply.text) {
    content.push({ type: "text", text: reply.text });
  }
  if (reply.toolCalls) {
    for (const tc of reply.toolCalls) {
      content.push({
        type: "tool_use",
        id: tc.id,
        name: tc.name,
        input: tc.input,
      });
    }
  }
  return new Response(
    JSON.stringify({
      id: "msg_bench_offline",
      type: "message",
      role: "assistant",
      model,
      content,
      stop_reason: hasTools ? "tool_use" : "end_turn",
      usage: {
        input_tokens: reply.inputTokens,
        output_tokens: reply.outputTokens,
      },
    }),
    {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }
  );
}

function buildAnthropicSseResponse(reply: MockProviderReply, model: string): Response {
  const events: string[] = [
    `event: message_start\ndata: ${JSON.stringify({
      type: "message_start",
      message: {
        id: "msg_bench_offline",
        type: "message",
        role: "assistant",
        model,
        usage: {
          input_tokens: reply.inputTokens,
          output_tokens: 0,
        },
      },
    })}\n\n`,
  ];
  if (reply.text) {
    events.push(
      `event: content_block_delta\ndata: ${JSON.stringify({
        type: "content_block_delta",
        index: 0,
        delta: { type: "text_delta", text: reply.text },
      })}\n\n`
    );
  }
  events.push(
    `event: message_delta\ndata: ${JSON.stringify({
      type: "message_delta",
      delta: { stop_reason: "end_turn" },
      usage: { output_tokens: reply.outputTokens },
    })}\n\n`,
    `event: message_stop\ndata: ${JSON.stringify({ type: "message_stop" })}\n\n`
  );
  return new Response(events.join(""), {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });
}

function buildOpenAiSseResponse(reply: MockProviderReply, model: string): Response {
  const events: string[] = [
    `data: ${JSON.stringify({
      id: "chatcmpl_bench_offline",
      object: "chat.completion.chunk",
      model,
      choices: [
        {
          index: 0,
          delta: { role: "assistant", content: reply.text },
          finish_reason: null,
        },
      ],
    })}\n\n`,
    `data: ${JSON.stringify({
      id: "chatcmpl_bench_offline",
      object: "chat.completion.chunk",
      model,
      choices: [
        {
          index: 0,
          delta: {},
          finish_reason: "stop",
        },
      ],
      usage: {
        prompt_tokens: reply.inputTokens,
        completion_tokens: reply.outputTokens,
        total_tokens: reply.inputTokens + reply.outputTokens,
      },
    })}\n\n`,
    "data: [DONE]\n\n",
  ];
  return new Response(events.join(""), {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });
}

function buildOpenAiJsonResponse(reply: MockProviderReply, model: string): Response {
  const hasTools = Boolean(reply.toolCalls && reply.toolCalls.length > 0);
  const message: Record<string, unknown> = {
    role: "assistant",
    content: reply.text || (hasTools ? null : ""),
  };
  if (hasTools && reply.toolCalls) {
    message.tool_calls = reply.toolCalls.map((tc) => ({
      id: tc.id,
      type: "function",
      function: {
        name: tc.name,
        arguments: JSON.stringify(tc.input),
      },
    }));
  }
  return new Response(
    JSON.stringify({
      id: "chatcmpl_bench_offline",
      object: "chat.completion",
      model,
      choices: [
        {
          index: 0,
          message,
          finish_reason: hasTools ? "tool_calls" : "stop",
        },
      ],
      usage: {
        prompt_tokens: reply.inputTokens,
        completion_tokens: reply.outputTokens,
        total_tokens: reply.inputTokens + reply.outputTokens,
      },
    }),
    {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }
  );
}

/**
 * Installs an offline deterministic `globalThis.fetch` interceptor so all `fetchProvider`
 * calls run with zero network access and deterministic staged `FakeBenchmarkClock` advancement.
 *
 * Each call advances through explicit async stages (`preflight` -> `ttfb` -> generation `chunk`s),
 * yielding a microtask and checking `AbortSignal` between stages so mid-call cancellations
 * genuinely interrupt generation and measure `cancelLatencyMs = finishedAtMs - abortedAtMs`
 * strictly on `FakeBenchmarkClock`.
 */
export function installOfflineBenchmarkTransport(params: {
  clock: FakeBenchmarkClock;
  responder: MockProviderResponder;
  onStage?: (event: MockProviderStageEvent) => void;
}): OfflineTransportHandle {
  const prevFetch = globalThis.fetch;
  const calls: MockProviderCallRecord[] = [];

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const provider = detectMockProvider(url);
    if (!provider) {
      throw new Error(`Offline benchmark transport blocked non-provider network URL: ${url}`);
    }

    const bodyText = typeof init?.body === "string" ? init.body : "{}";
    let parsedBody: Record<string, unknown> = {};
    try {
      parsedBody = JSON.parse(bodyText) as Record<string, unknown>;
    } catch {
      parsedBody = {};
    }

    const callIndex = calls.length;
    const startedAtMs = params.clock.now();
    const reply = params.responder({ url, provider, body: parsedBody, callIndex });
    const signal = init?.signal ?? undefined;

    let observedAbortAtMs: number | null = signal?.aborted ? params.clock.now() : null;
    const onAbort = () => {
      if (observedAbortAtMs === null) {
        observedAbortAtMs = params.clock.now();
      }
    };
    signal?.addEventListener("abort", onAbort, { once: true });

    const abortCall = (stage: MockProviderStage, firstByteAtMs: number | null): never => {
      signal?.removeEventListener("abort", onAbort);
      const abortedAtMs = observedAbortAtMs ?? params.clock.now();
      const settleBase = reply.cancelSettlementDelayMs ?? 15;
      const settleJitter = reply.cancelSettlementJitterMs ?? 10;
      params.clock.advanceWithJitter(settleBase, settleJitter);
      const finishedAtMs = params.clock.now();
      calls.push({
        index: callIndex,
        url,
        provider,
        startedAtMs,
        firstByteAtMs,
        finishedAtMs,
        inputTokens: 0,
        outputTokens: 0,
        aborted: true,
        abortedAtMs,
        abortedAtStage: stage,
      });
      throw new DOMException("The benchmark provider request was cancelled.", "AbortError");
    };

    try {
      // Stage 0: preflight check
      params.onStage?.({
        callIndex,
        provider,
        stage: "preflight",
        chunkIndex: 0,
        chunkCount: 0,
        elapsedMs: params.clock.elapsedSince(startedAtMs),
        clockMs: params.clock.now(),
      });
      await Promise.resolve();
      if (signal?.aborted) {
        abortCall("preflight", null);
      }

      // Stage 1: TTFB
      params.clock.advanceWithJitter(reply.latencyProfile.ttfbMs, reply.latencyProfile.jitterMs);
      const firstByteAtMs = params.clock.now();
      params.onStage?.({
        callIndex,
        provider,
        stage: "ttfb",
        chunkIndex: 0,
        chunkCount: Math.max(1, reply.generationChunks ?? 4),
        elapsedMs: params.clock.elapsedSince(startedAtMs),
        clockMs: firstByteAtMs,
      });
      await Promise.resolve();
      if (signal?.aborted) {
        abortCall("ttfb", firstByteAtMs);
      }

      // Stage 2: generation chunks (allows mid-call AbortSignal interruption)
      const totalGenMs = Math.max(
        0,
        Math.round(reply.outputTokens * reply.latencyProfile.msPerOutputToken)
      );
      const chunkCount = Math.max(1, reply.generationChunks ?? 4);
      const baseChunkMs = Math.floor(totalGenMs / chunkCount);
      const remainderMs = totalGenMs - baseChunkMs * chunkCount;

      for (let i = 0; i < chunkCount; i++) {
        const stepMs = baseChunkMs + (i < remainderMs ? 1 : 0);
        if (stepMs > 0) {
          params.clock.advance(stepMs);
        }
        params.onStage?.({
          callIndex,
          provider,
          stage: "chunk",
          chunkIndex: i + 1,
          chunkCount,
          elapsedMs: params.clock.elapsedSince(startedAtMs),
          clockMs: params.clock.now(),
        });
        await Promise.resolve();
        if (signal?.aborted) {
          abortCall("chunk", firstByteAtMs);
        }
      }

      signal?.removeEventListener("abort", onAbort);
      const finishedAtMs = params.clock.now();
      calls.push({
        index: callIndex,
        url,
        provider,
        startedAtMs,
        firstByteAtMs,
        finishedAtMs,
        inputTokens: reply.inputTokens,
        outputTokens: reply.outputTokens,
        aborted: false,
        abortedAtMs: null,
        abortedAtStage: null,
      });

      const model = typeof parsedBody.model === "string" ? parsedBody.model : "bench-model";
      if (url.endsWith("/responses")) {
        const chat = (await buildOpenAiJsonResponse(reply, model).json()) as Record<
          string,
          unknown
        >;
        return Response.json(responsesJsonFromChatJson(chat));
      }
      const wantsStream =
        parsedBody.stream === true && !(reply.toolCalls && reply.toolCalls.length > 0);
      if (wantsStream) {
        return provider === "anthropic"
          ? buildAnthropicSseResponse(reply, model)
          : buildOpenAiSseResponse(reply, model);
      }
      return provider === "anthropic"
        ? buildAnthropicJsonResponse(reply, model)
        : buildOpenAiJsonResponse(reply, model);
    } finally {
      signal?.removeEventListener("abort", onAbort);
    }
  }) as typeof fetch;

  return {
    calls,
    restore: () => {
      globalThis.fetch = prevFetch;
    },
  };
}
