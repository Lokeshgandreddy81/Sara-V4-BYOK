/**
 * Durable Swarm Step Runner & W3C OTel `traceparent` Propagation (SEP-414)
 *
 * Provides idempotent step memoization (`step.run`), per-step exponential backoff
 * retries, and W3C `traceparent` propagation across async Swarm DAG nodes and
 * QStash / Vercel Cron / Inngest dispatches without double-billing BYOK calls.
 */

import crypto from "node:crypto";

export interface ParsedTraceparent {
  version: string;
  traceId: string;
  spanId: string;
  traceFlags: string;
  sampled: boolean;
}

const TRACEPARENT_REGEX = /^([0-9a-f]{2})-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;
const ZERO_TRACE_ID = "0".repeat(32);
const ZERO_SPAN_ID = "0".repeat(16);

export function parseTraceparent(header: string | undefined | null): ParsedTraceparent | null {
  if (!header) return null;
  const trimmed = header.trim().toLowerCase();
  const match = TRACEPARENT_REGEX.exec(trimmed);
  if (!match) return null;
  const [, version, traceId, spanId, traceFlags] = match;
  if (!version || !traceId || !spanId || !traceFlags) return null;
  if (version === "ff" || traceId === ZERO_TRACE_ID || spanId === ZERO_SPAN_ID) {
    return null;
  }
  const flagsNum = Number.parseInt(traceFlags, 16);
  return {
    version,
    traceId,
    spanId,
    traceFlags,
    sampled: (flagsNum & 1) === 1,
  };
}

export function createTraceparent(sampled = true): string {
  const traceId = crypto.randomBytes(16).toString("hex");
  const spanId = crypto.randomBytes(8).toString("hex");
  return `00-${traceId}-${spanId}-${sampled ? "01" : "00"}`;
}

/**
 * Derives a child span `traceparent` sharing the parent's `traceId` and sampling flag.
 * Falls back to creating a fresh root `traceparent` when the parent is invalid or absent.
 */
export function deriveChildTraceparent(parentHeader?: string | null): string {
  const parsed = parseTraceparent(parentHeader);
  if (!parsed) return createTraceparent(true);
  const childSpanId = crypto.randomBytes(8).toString("hex");
  return `00-${parsed.traceId}-${childSpanId}-${parsed.traceFlags}`;
}

/**
 * Builds SEP-414 / W3C trace propagation headers for outgoing durable workflow calls.
 */
export function buildTracePropagationHeaders(params: {
  parentTraceparent?: string | null;
  runId: string;
  stepId: string;
  tracestate?: string;
}): Record<string, string> {
  const childTraceparent = deriveChildTraceparent(params.parentTraceparent);
  return {
    traceparent: childTraceparent,
    ...(params.tracestate?.trim() ? { tracestate: params.tracestate.trim() } : {}),
    "X-Sara-Run-Id": params.runId,
    "X-Sara-Step-Id": params.stepId,
  };
}

export interface DurableStepExecutionContext {
  runId: string;
  stepId: string;
  attempt: number;
  traceparent: string;
  signal: AbortSignal;
}

export interface DurableStepOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  stepTimeoutMs?: number;
  retryIf?: (error: unknown, attempt: number) => boolean;
}

export interface DurableStepTelemetry {
  runId: string;
  stepId: string;
  status: "succeeded" | "failed";
  attempts: number;
  cached: boolean;
  durationMs: number;
  traceparent: string;
  errorMessage?: string;
}

export interface DurableStepCheckpointStore {
  get<T>(key: string): Promise<{ found: true; value: T } | { found: false }>;
  set<T>(key: string, value: T): Promise<void>;
}

export class InMemoryCheckpointStore implements DurableStepCheckpointStore {
  private readonly store = new Map<string, unknown>();

  async get<T>(key: string): Promise<{ found: true; value: T } | { found: false }> {
    if (!this.store.has(key)) return { found: false };
    return { found: true, value: this.store.get(key) as T };
  }

  async set<T>(key: string, value: T): Promise<void> {
    this.store.set(key, value);
  }
}

export class DurableStepRunner {
  private readonly runId: string;
  private readonly rootTraceparent: string;
  private readonly checkpoints: DurableStepCheckpointStore;
  private readonly sleepImpl: (ms: number) => Promise<void>;
  private readonly telemetry: DurableStepTelemetry[] = [];

  constructor(params: {
    runId: string;
    parentTraceparent?: string | null;
    checkpoints?: DurableStepCheckpointStore;
    sleepImpl?: (ms: number) => Promise<void>;
  }) {
    this.runId = params.runId;
    this.rootTraceparent = parseTraceparent(params.parentTraceparent)
      ? params.parentTraceparent!.trim().toLowerCase()
      : createTraceparent(true);
    this.checkpoints = params.checkpoints ?? new InMemoryCheckpointStore();
    this.sleepImpl =
      params.sleepImpl ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  }

  getTraceparent(): string {
    return this.rootTraceparent;
  }

  getTelemetry(): DurableStepTelemetry[] {
    return this.telemetry.map((entry) => ({ ...entry }));
  }

  /**
   * Executes a durable, memoized step with per-step exponential backoff retries
   * and child W3C `traceparent` propagation.
   */
  async run<T>(
    stepId: string,
    fn: (ctx: DurableStepExecutionContext) => Promise<T>,
    options?: DurableStepOptions
  ): Promise<T> {
    const cleanStepId = stepId.trim();
    if (!cleanStepId) {
      throw new Error("Durable stepId must be a non-empty string.");
    }

    const cacheKey = `${this.runId}::${cleanStepId}`;
    const existing = await this.checkpoints.get<T>(cacheKey);
    const stepTraceparent = deriveChildTraceparent(this.rootTraceparent);

    if (existing.found) {
      this.telemetry.push({
        runId: this.runId,
        stepId: cleanStepId,
        status: "succeeded",
        attempts: 0,
        cached: true,
        durationMs: 0,
        traceparent: stepTraceparent,
      });
      return existing.value;
    }

    const maxAttempts = Math.max(1, Math.min(8, Math.floor(options?.maxAttempts ?? 3)));
    const baseDelayMs = Math.max(1, Math.floor(options?.baseDelayMs ?? 150));
    const maxDelayMs = Math.max(baseDelayMs, Math.floor(options?.maxDelayMs ?? 5_000));
    const stepTimeoutMs = Math.max(50, Math.floor(options?.stepTimeoutMs ?? 30_000));

    const startMs = Date.now();
    let lastError: unknown;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(new Error("STEP_TIMEOUT")), stepTimeoutMs);

      try {
        const value = await fn({
          runId: this.runId,
          stepId: cleanStepId,
          attempt,
          traceparent: stepTraceparent,
          signal: controller.signal,
        });
        clearTimeout(timer);
        await this.checkpoints.set(cacheKey, value);
        this.telemetry.push({
          runId: this.runId,
          stepId: cleanStepId,
          status: "succeeded",
          attempts: attempt,
          cached: false,
          durationMs: Date.now() - startMs,
          traceparent: stepTraceparent,
        });
        return value;
      } catch (err) {
        clearTimeout(timer);
        lastError = err;
        const canRetry =
          attempt < maxAttempts && (options?.retryIf ? options.retryIf(err, attempt) : true);
        if (!canRetry) break;
        const delayMs = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
        await this.sleepImpl(delayMs);
      }
    }

    const errMsg =
      lastError instanceof Error ? lastError.message : String(lastError ?? "Step failed");
    this.telemetry.push({
      runId: this.runId,
      stepId: cleanStepId,
      status: "failed",
      attempts: maxAttempts,
      cached: false,
      durationMs: Date.now() - startMs,
      traceparent: stepTraceparent,
      errorMessage: errMsg,
    });
    throw lastError;
  }
}

/**
 * Verifies a cron dispatch timestamp against replay/jitter drift windows
 * (e.g. QStash / Vercel Cron dispatch envelope check).
 */
export function verifyCronDispatchEnvelope(params: {
  dispatchedAtUnixSec: number;
  nowMs?: number;
  maxSkewSeconds?: number;
}): { valid: boolean; skewSeconds: number; reason?: string } {
  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1_000);
  const maxSkew = Math.max(10, Math.floor(params.maxSkewSeconds ?? 300));
  if (!Number.isFinite(params.dispatchedAtUnixSec) || params.dispatchedAtUnixSec <= 0) {
    return { valid: false, skewSeconds: Number.POSITIVE_INFINITY, reason: "INVALID_TIMESTAMP" };
  }
  const skewSeconds = Math.abs(nowSec - Math.floor(params.dispatchedAtUnixSec));
  if (skewSeconds > maxSkew) {
    return { valid: false, skewSeconds, reason: "TIMESTAMP_SKEW_EXCEEDED" };
  }
  return { valid: true, skewSeconds };
}
