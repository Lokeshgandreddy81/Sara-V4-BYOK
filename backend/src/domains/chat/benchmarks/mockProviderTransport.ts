import type { FakeBenchmarkClock } from "./fakeClock.js";
import type { BenchmarkLatencyProfile } from "./workloadFixtures.js";

/**
 * Public IP literal mock endpoints (bypassing DNS in fetchProviderAttempt while
 * preserving full HTTPS + non-private-IP validation with zero network traffic).
 */
export const BENCHMARK_OPENAI_BASE_URL = "https://93.184.216.34/v1";
export const BENCHMARK_ANTHROPIC_BASE_URL = "https://93.184.216.35";

export interface MockProviderCallRecord {
  index: number;
  url: string;
  provider: "anthropic" | "openai";
  startedAtMs: number;
  firstByteAtMs: number;
  finishedAtMs: number;
  inputTokens: number;
  outputTokens: number;
  aborted: boolean;
}

export interface MockProviderReply {
  text: string;
  inputTokens: number;
  outputTokens: number;
  latencyProfile: BenchmarkLatencyProfile;
  /** Optional simulated cancellation settlement delay when AbortSignal fires. */
  cancelSettlementDelayMs?: number;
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
  return new Response(
    JSON.stringify({
      id: "msg_bench_offline",
      type: "message",
      role: "assistant",
      model,
      content: [{ type: "text", text: reply.text }],
      stop_reason: "end_turn",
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

function buildOpenAiJsonResponse(reply: MockProviderReply, model: string): Response {
  return new Response(
    JSON.stringify({
      id: "chatcmpl_bench_offline",
      object: "chat.completion",
      model,
      choices: [
        {
          index: 0,
          message: { role: "assistant", content: reply.text },
          finish_reason: "stop",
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
 * calls run with zero network access and deterministic `FakeBenchmarkClock` advancement.
 * Any request to an unrecognized host throws immediately to guarantee strict offline isolation.
 */
export function installOfflineBenchmarkTransport(params: {
  clock: FakeBenchmarkClock;
  responder: MockProviderResponder;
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

    if (init?.signal?.aborted) {
      const settleMs = reply.cancelSettlementDelayMs ?? 15;
      params.clock.advance(settleMs);
      const finishedAtMs = params.clock.now();
      calls.push({
        index: callIndex,
        url,
        provider,
        startedAtMs,
        firstByteAtMs: startedAtMs,
        finishedAtMs,
        inputTokens: 0,
        outputTokens: 0,
        aborted: true,
      });
      throw new DOMException("The benchmark provider request was cancelled.", "AbortError");
    }

    params.clock.advanceWithJitter(reply.latencyProfile.ttfbMs, reply.latencyProfile.jitterMs);
    const firstByteAtMs = params.clock.now();

    const generationMs = Math.round(reply.outputTokens * reply.latencyProfile.msPerOutputToken);
    params.clock.advance(generationMs);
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
    });

    const model = typeof parsedBody.model === "string" ? parsedBody.model : "bench-model";
    return provider === "anthropic"
      ? buildAnthropicJsonResponse(reply, model)
      : buildOpenAiJsonResponse(reply, model);
  }) as typeof fetch;

  return {
    calls,
    restore: () => {
      globalThis.fetch = prevFetch;
    },
  };
}
