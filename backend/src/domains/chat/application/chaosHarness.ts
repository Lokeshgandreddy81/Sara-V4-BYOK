import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import type { ProviderId } from "@charan-interiors/contracts";

/**
 * Public IP literal mock base URLs that satisfy strict HTTPS + non-private-address SSRF checks
 * without triggering DNS resolution.
 */
export const PUBLIC_MOCK_PROVIDER_URLS = {
  openai: "https://93.184.216.34/v1",
  anthropic: "https://93.184.216.35",
  google: "https://93.184.216.36/v1beta",
  openrouter: "https://93.184.216.37/v1",
} as const satisfies Partial<Record<ProviderId, string>>;

export interface FakeClock {
  now(): number;
  advance(ms: number): number;
  set(ms: number): number;
  installOnDate(t: TestContext): void;
  /**
   * Replaces `globalThis.setTimeout` for bounded retry backoffs (<= maxFastForwardMs) so
   * provider retry timers advance the fake clock deterministically without real sleeping.
   */
  installFastBackoffTimers(t: TestContext, maxFastForwardMs?: number): void;
}

export function createFakeClock(initialMs = 1_760_000_000_000): FakeClock {
  let current = initialMs;
  const clock: FakeClock = {
    now: () => current,
    advance(ms: number): number {
      if (!Number.isFinite(ms) || ms < 0) {
        throw new Error(`FakeClock.advance requires a non-negative finite ms, got ${ms}`);
      }
      current += ms;
      return current;
    },
    set(ms: number): number {
      if (!Number.isFinite(ms)) {
        throw new Error(`FakeClock.set requires a finite timestamp, got ${ms}`);
      }
      current = ms;
      return current;
    },
    installOnDate(t: TestContext): void {
      t.mock.method(Date, "now", () => current);
    },
    installFastBackoffTimers(t: TestContext, maxFastForwardMs = 5_000): void {
      const realSetTimeout = globalThis.setTimeout;
      const realClearTimeout = globalThis.clearTimeout;
      const cancelled = new Set<object>();
      t.mock.method(globalThis, "clearTimeout", ((handle: unknown) => {
        if (handle && typeof handle === "object") {
          cancelled.add(handle);
        }
        return realClearTimeout(handle as ReturnType<typeof setTimeout>);
      }) as typeof globalThis.clearTimeout);
      t.mock.method(globalThis, "setTimeout", ((
        callback: (...args: unknown[]) => void,
        ms?: number,
        ...args: unknown[]
      ) => {
        const delay = typeof ms === "number" && Number.isFinite(ms) ? Math.max(0, ms) : 0;
        if (delay <= maxFastForwardMs) {
          const token = { unref: () => token, ref: () => token };
          queueMicrotask(() => {
            if (cancelled.has(token)) return;
            current += delay;
            callback(...args);
          });
          return token as unknown as ReturnType<typeof setTimeout>;
        }
        return realSetTimeout(callback, ms, ...args);
      }) as typeof globalThis.setTimeout);
    },
  };
  return clock;
}

/** Deterministic Mulberry32 PRNG for reproducible fault ordering (no Math.random). */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export type ChaosFaultStep =
  | {
      kind: "http_error";
      status: 401 | 403 | 429 | 500 | 502 | 503 | 504 | 529;
      body?: string | Record<string, unknown> | undefined;
      retryAfterSeconds?: number | undefined;
    }
  | {
      kind: "timeout";
      message?: string | undefined;
    }
  | {
      kind: "network_error";
      code: "ECONNRESET" | "ETIMEDOUT" | "ECONNREFUSED";
      message?: string | undefined;
    }
  | {
      kind: "malformed_sse";
      chunks?: string[] | undefined;
    }
  | {
      kind: "mid_stream_disconnect";
      partialDelta?: string | undefined;
      provider?: "openai" | "anthropic" | undefined;
    }
  | {
      kind: "openai_json_ok";
      content: string;
      model?: string | undefined;
      promptTokens?: number | undefined;
      completionTokens?: number | undefined;
    }
  | {
      kind: "openai_sse_ok";
      deltas: string[];
      model?: string | undefined;
      promptTokens?: number | undefined;
      completionTokens?: number | undefined;
    }
  | {
      kind: "anthropic_json_ok";
      content: string;
      model?: string | undefined;
      inputTokens?: number | undefined;
      outputTokens?: number | undefined;
    }
  | {
      kind: "anthropic_sse_ok";
      deltas: string[];
      model?: string | undefined;
      inputTokens?: number | undefined;
      outputTokens?: number | undefined;
    };

export interface RecordedProviderCall {
  index: number;
  url: string;
  origin: string;
  host: string;
  method: string;
  model: string | null;
  timestamp: number;
}

export interface ChaosFetchHarness {
  readonly calls: RecordedProviderCall[];
  fetchImpl: typeof globalThis.fetch;
  install(t: TestContext): void;
  assertOnlyAllowedOrigins(allowedBaseUrls: readonly string[]): void;
  assertOnlyAllowedModels(allowedModels: readonly string[]): void;
}

function buildSseStream(chunks: string[], errorAfterChunks?: Error): Response {
  const encoder = new TextEncoder();
  let index = 0;
  return new Response(
    new ReadableStream<Uint8Array>({
      pull(controller) {
        if (index < chunks.length) {
          controller.enqueue(encoder.encode(chunks[index++]!));
          return;
        }
        if (errorAfterChunks) {
          controller.error(errorAfterChunks);
          return;
        }
        controller.close();
      },
    }),
    { status: 200, headers: { "Content-Type": "text/event-stream" } }
  );
}

function extractRequestedModel(url: string, init?: RequestInit): string | null {
  if (typeof init?.body === "string" && init.body.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(init.body) as Record<string, unknown>;
      if (typeof parsed["model"] === "string" && parsed["model"].trim().length > 0) {
        return parsed["model"].trim();
      }
    } catch {
      // Ignore unparseable request bodies.
    }
  }
  const geminiMatch = /\/models\/([^/:?]+)/.exec(url);
  return geminiMatch?.[1] ?? null;
}

function stepToResponse(step: ChaosFaultStep): Response {
  switch (step.kind) {
    case "http_error": {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (typeof step.retryAfterSeconds === "number") {
        headers["Retry-After"] = String(step.retryAfterSeconds);
      }
      const payload =
        step.body === undefined
          ? JSON.stringify({
              error: { message: `Injected HTTP ${step.status}`, code: step.status },
            })
          : typeof step.body === "string"
            ? step.body
            : JSON.stringify(step.body);
      return new Response(payload, { status: step.status, headers });
    }
    case "timeout": {
      const err = new DOMException(
        step.message ?? "Injected deterministic provider timeout.",
        "TimeoutError"
      );
      throw err;
    }
    case "network_error": {
      const cause = Object.assign(new Error(step.message ?? `Injected ${step.code}`), {
        code: step.code,
      });
      throw Object.assign(new TypeError("fetch failed"), { cause });
    }
    case "malformed_sse": {
      const chunks = step.chunks ?? [
        'data: {"choices":[{"delta":{"content":"partial"}\n\n',
        "data: not-json-at-all\n\n",
        'event: broken\ndata: {"unterminated": true',
      ];
      return buildSseStream(chunks);
    }
    case "mid_stream_disconnect": {
      const delta = step.partialDelta ?? "Partial output before drop";
      const chunks =
        step.provider === "anthropic"
          ? [
              `event: content_block_delta\ndata: ${JSON.stringify({
                type: "content_block_delta",
                index: 0,
                delta: { type: "text_delta", text: delta },
              })}\n\n`,
            ]
          : [
              `data: ${JSON.stringify({
                id: "chatcmpl-chaos",
                choices: [{ index: 0, delta: { content: delta }, finish_reason: null }],
              })}\n\n`,
            ];
      const err = Object.assign(new Error("Client/upstream stream disconnected mid-flight"), {
        code: "ECONNRESET",
      });
      return buildSseStream(chunks, err);
    }
    case "openai_json_ok": {
      return new Response(
        JSON.stringify({
          id: "chatcmpl-chaos-ok",
          model: step.model ?? "gpt-6.2-astra",
          choices: [
            {
              index: 0,
              message: { role: "assistant", content: step.content },
              finish_reason: "stop",
            },
          ],
          usage: {
            prompt_tokens: step.promptTokens ?? 120,
            completion_tokens: step.completionTokens ?? 40,
            total_tokens: (step.promptTokens ?? 120) + (step.completionTokens ?? 40),
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    case "openai_sse_ok": {
      const chunks = step.deltas.map(
        (delta) =>
          `data: ${JSON.stringify({
            id: "chatcmpl-chaos-sse",
            model: step.model ?? "gpt-6.2-astra",
            choices: [{ index: 0, delta: { content: delta }, finish_reason: null }],
          })}\n\n`
      );
      chunks.push(
        `data: ${JSON.stringify({
          id: "chatcmpl-chaos-sse",
          model: step.model ?? "gpt-6.2-astra",
          choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
          usage: {
            prompt_tokens: step.promptTokens ?? 100,
            completion_tokens: step.completionTokens ?? 30,
            total_tokens: (step.promptTokens ?? 100) + (step.completionTokens ?? 30),
          },
        })}\n\n`,
        "data: [DONE]\n\n"
      );
      return buildSseStream(chunks);
    }
    case "anthropic_json_ok": {
      return new Response(
        JSON.stringify({
          id: "msg_chaos_ok",
          type: "message",
          role: "assistant",
          model: step.model ?? "claude-sonnet-5-5",
          content: [{ type: "text", text: step.content }],
          stop_reason: "end_turn",
          usage: {
            input_tokens: step.inputTokens ?? 110,
            output_tokens: step.outputTokens ?? 35,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    case "anthropic_sse_ok": {
      const chunks = [
        `event: message_start\ndata: ${JSON.stringify({
          type: "message_start",
          message: {
            id: "msg_chaos_sse",
            model: step.model ?? "claude-sonnet-5-5",
            usage: { input_tokens: step.inputTokens ?? 110, output_tokens: 0 },
          },
        })}\n\n`,
        ...step.deltas.map(
          (delta) =>
            `event: content_block_delta\ndata: ${JSON.stringify({
              type: "content_block_delta",
              index: 0,
              delta: { type: "text_delta", text: delta },
            })}\n\n`
        ),
        `event: message_delta\ndata: ${JSON.stringify({
          type: "message_delta",
          delta: { stop_reason: "end_turn" },
          usage: { output_tokens: step.outputTokens ?? 35 },
        })}\n\n`,
        `event: message_stop\ndata: ${JSON.stringify({ type: "message_stop" })}\n\n`,
      ];
      return buildSseStream(chunks);
    }
  }
}

/**
 * Deterministic fault-injecting fetch harness for `fetchProvider` and provider clients.
 * Records every outbound origin and model (never logging secrets) so tests can prove
 * zero unintended provider transfers.
 */
export function createChaosFetchMock(
  steps: readonly ChaosFaultStep[],
  options?: { clock?: FakeClock | undefined; repeatLast?: boolean | undefined }
): ChaosFetchHarness {
  const calls: RecordedProviderCall[] = [];
  let cursor = 0;

  const fetchImpl = (async (
    input: Parameters<typeof globalThis.fetch>[0],
    init?: RequestInit
  ): Promise<Response> => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const parsed = new URL(url);
    const call: RecordedProviderCall = {
      index: calls.length,
      url,
      origin: parsed.origin,
      host: parsed.host,
      method: (init?.method ?? "GET").toUpperCase(),
      model: extractRequestedModel(url, init),
      timestamp: options?.clock ? options.clock.now() : Date.now(),
    };
    calls.push(call);

    if (steps.length === 0) {
      throw new Error(
        `ChaosFetchHarness received unexpected call #${call.index} to ${call.origin}`
      );
    }
    const step =
      cursor < steps.length
        ? steps[cursor++]!
        : options?.repeatLast
          ? steps[steps.length - 1]!
          : undefined;
    if (!step) {
      throw new Error(
        `ChaosFetchHarness exhausted scripted steps (${steps.length}) on call #${call.index} to ${call.origin}`
      );
    }
    return stepToResponse(step);
  }) as typeof globalThis.fetch;

  return {
    calls,
    fetchImpl,
    install(t: TestContext): void {
      t.mock.method(globalThis, "fetch", fetchImpl);
    },
    assertOnlyAllowedOrigins(allowedBaseUrls: readonly string[]): void {
      const allowedOrigins = new Set(allowedBaseUrls.map((u) => new URL(u).origin));
      for (const call of calls) {
        assert.ok(
          allowedOrigins.has(call.origin),
          `Unintended provider transfer detected: outbound call #${call.index} targeted ${call.origin} (allowed: ${[...allowedOrigins].join(", ")})`
        );
      }
    },
    assertOnlyAllowedModels(allowedModels: readonly string[]): void {
      const allowed = new Set(allowedModels);
      for (const call of calls) {
        if (call.model !== null) {
          assert.ok(
            allowed.has(call.model),
            `Unintended model transfer detected: outbound call #${call.index} requested model "${call.model}" (allowed: ${[...allowed].join(", ")})`
          );
        }
      }
    },
  };
}

export interface IsolatedChaosEnv {
  rootDir: string;
  dbPath: string;
  sandboxBaseDir: string;
  keyStorageDir: string;
  checkpointDir: string;
  restore(): void;
}

/**
 * Isolates CHAT_DB_PATH, SANDBOX_BASE_DIR, and KEY_STORAGE_DIR into a temporary directory
 * so chaos tests never write to ~/.local/share/openedup/.
 */
export function createIsolatedChaosEnv(prefix = "sara-item20-chaos-"): IsolatedChaosEnv {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const dbPath = path.join(rootDir, "chat.sqlite");
  const sandboxBaseDir = path.join(rootDir, "sandboxes");
  const keyStorageDir = path.join(rootDir, "keys");
  const checkpointDir = path.join(rootDir, "checkpoints");
  fs.mkdirSync(sandboxBaseDir, { recursive: true });
  fs.mkdirSync(keyStorageDir, { recursive: true });
  fs.mkdirSync(checkpointDir, { recursive: true });

  const previous = {
    CHAT_DB_PATH: process.env["CHAT_DB_PATH"],
    SANDBOX_BASE_DIR: process.env["SANDBOX_BASE_DIR"],
    KEY_STORAGE_DIR: process.env["KEY_STORAGE_DIR"],
  };
  process.env["CHAT_DB_PATH"] = dbPath;
  process.env["SANDBOX_BASE_DIR"] = sandboxBaseDir;
  process.env["KEY_STORAGE_DIR"] = keyStorageDir;

  return {
    rootDir,
    dbPath,
    sandboxBaseDir,
    keyStorageDir,
    checkpointDir,
    restore(): void {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      fs.rmSync(rootDir, { recursive: true, force: true });
    },
  };
}
