import {
  classifyProviderFailure,
  MAX_RETRY_AFTER_MS,
  ProviderHttpError,
  type ProviderFailureCategory,
} from "../providers/providerErrors.js";
import { redactSecretsString } from "../../../platform/observability/logger.js";
import {
  readImageBlock,
  type SwarmToolTurnDefinition,
  type SwarmToolTurnMessage,
  type SwarmToolTurnUsage,
} from "./swarmToolTurnAdapter.js";
import {
  limitToolImages,
  pruneStaleToolResults,
  type PruneStaleToolResultsOptions,
} from "./toolOutputSpill.js";

const DEFAULT_MAX_TRANSIENT_RETRIES = 2;
const DEFAULT_BASE_DELAY_MS = 400;
const DEFAULT_MAX_DELAY_MS = 8_000;

const TRANSIENT_PROVIDER_CATEGORIES = new Set<ProviderFailureCategory>([
  "rate_limit",
  "provider_unavailable",
  "network",
  "malformed_stream",
]);

const CONTEXT_OVERFLOW_PATTERNS: readonly RegExp[] = [
  /context_length_exceeded/,
  /maximum context(?:\s+length|\s+window)?/,
  /context\s+(?:length|window|limit)\b/,
  /prompt\s+is\s+too\s+long/,
  /input.{0,40}(?:too\s+long|exceeds?\s+the\s+maximum)/,
  /input\s+(?:length|token\s+count).{0,30}exceed(?:s|ed)?/,
  /exceed(?:s|ed)?\s+(?:the\s+)?(?:model(?:'s)?\s+)?(?:maximum\s+)?(?:number\s+of\s+)?(?:context|input\s+token|token)\s*(?:length|window|limit|count|maximum|allowed)?\b(?!\s+per\s+(?:min|minute|sec|second|hour|day))/,
  /too\s+many\s+(?:input\s+)?tokens\b(?!\s+per\s+(?:min|minute|sec|second|hour|day))/,
  /reduce\s+(?:the\s+)?length\s+of\s+the\s+messages/,
];

const RATE_LIMIT_TEXT_RE =
  /\brate[\s_-]*limit\b|tokens?\s+per\s+(?:min|minute|sec|second|hour|day)|\btpm\b|\brpm\b|too\s+many\s+requests/;

export interface RunTurnWithResilienceParams<T> {
  invoke: () => Promise<T>;
  signal?: AbortSignal | undefined;
  maxTransientRetries?: number | undefined;
  hasEmittedOutput?: (() => boolean) | undefined;
  onContextOverflow?: (() => Promise<boolean> | boolean) | undefined;
  sleep?: ((ms: number, signal?: AbortSignal) => Promise<void>) | undefined;
  baseDelayMs?: number | undefined;
  maxDelayMs?: number | undefined;
}

/** Converts an aborted `AbortSignal` into a standard `Error` while preserving custom `Error` reasons. */
export function toAbortError(
  signal?: AbortSignal,
  fallbackMessage = "The operation was aborted."
): Error {
  if (signal?.reason instanceof Error) {
    return signal.reason;
  }
  const message =
    typeof signal?.reason === "string" && signal.reason.trim().length > 0
      ? signal.reason
      : fallbackMessage;
  return new DOMException(message, "AbortError");
}

/** Sleeps for `ms` milliseconds, rejecting immediately if `signal` aborts. */
export function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(toAbortError(signal));
  }
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve, reject) => {
    const finish = () => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    };
    const onAbort = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      reject(toAbortError(signal));
    };
    const timer = setTimeout(finish, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
    if (signal?.aborted) {
      onAbort();
    }
  });
}

function collectErrorTextAndStatus(error: unknown): { text: string; status: number | undefined } {
  if (error == null) return { text: "", status: undefined };
  if (typeof error === "string") return { text: error, status: undefined };
  if (typeof error !== "object") return { text: String(error), status: undefined };

  const obj = error as Record<string, unknown>;
  const parts: string[] = [];
  if (error instanceof Error && error.message) parts.push(error.message);
  for (const key of ["message", "code", "type"] as const) {
    const val = obj[key];
    if (typeof val === "string" && val.length > 0) parts.push(val);
  }
  const nested = obj["error"];
  if (nested && typeof nested === "object") {
    const nestedObj = nested as Record<string, unknown>;
    for (const key of ["message", "code", "type"] as const) {
      const val = nestedObj[key];
      if (typeof val === "string" && val.length > 0) parts.push(val);
    }
  }
  const rawStatus = obj["status"] ?? obj["statusCode"];
  const status = typeof rawStatus === "number" ? rawStatus : undefined;
  return { text: parts.join(" "), status };
}

/** Returns true when `error` indicates the request exceeded the provider's context/token window. */
export function isContextOverflowError(error: unknown): boolean {
  const { text, status } = collectErrorTextAndStatus(error);
  if (status === 401 || status === 403 || status === 429) {
    return false;
  }
  const normalized = redactSecretsString(text).toLowerCase();
  if (!normalized) return false;
  if (
    RATE_LIMIT_TEXT_RE.test(normalized) &&
    !/context_length_exceeded|maximum context/.test(normalized)
  ) {
    return false;
  }
  return CONTEXT_OVERFLOW_PATTERNS.some((pattern) => pattern.test(normalized));
}

/**
 * Returns true when `error` is a retryable transient provider failure
 * (`rate_limit`, `provider_unavailable`, `network`, or `malformed_stream`).
 */
export function isTransientProviderError(error: unknown): boolean {
  if (isContextOverflowError(error)) {
    return false;
  }
  return TRANSIENT_PROVIDER_CATEGORIES.has(classifyProviderFailure(error));
}

/** Computes exponential backoff with equal jitter bounded by `maxDelayMs`. */
export function computeRetryBackoffMs(
  retryIndex: number,
  baseDelayMs = DEFAULT_BASE_DELAY_MS,
  maxDelayMs = DEFAULT_MAX_DELAY_MS,
  random: () => number = Math.random
): number {
  const safeBase = Math.max(1, baseDelayMs);
  const safeMax = Math.max(safeBase, maxDelayMs);
  const exponential = Math.min(safeMax, safeBase * 2 ** Math.max(0, retryIndex));
  const jitter = 0.5 + Math.max(0, Math.min(1, random())) * 0.5;
  return Math.max(1, Math.round(exponential * jitter));
}

/**
 * Executes a single model turn with transient-error backoff retries (only before output has
 * streamed) and one-shot reactive context-overflow recovery.
 */
export async function runTurnWithResilience<T>(params: RunTurnWithResilienceParams<T>): Promise<T> {
  const maxTransientRetries = Math.max(
    0,
    Math.floor(params.maxTransientRetries ?? DEFAULT_MAX_TRANSIENT_RETRIES)
  );
  const baseDelayMs = params.baseDelayMs ?? DEFAULT_BASE_DELAY_MS;
  const maxDelayMs = params.maxDelayMs ?? DEFAULT_MAX_DELAY_MS;
  const sleepFn = params.sleep ?? abortableSleep;

  let transientRetries = 0;
  let handledContextOverflow = false;

  while (true) {
    if (params.signal?.aborted) {
      throw toAbortError(params.signal);
    }

    try {
      return await params.invoke();
    } catch (error) {
      if (params.signal?.aborted) {
        throw toAbortError(params.signal);
      }

      if (!handledContextOverflow && params.onContextOverflow && isContextOverflowError(error)) {
        handledContextOverflow = true;
        const recovered = await params.onContextOverflow();
        if (params.signal?.aborted) {
          throw toAbortError(params.signal);
        }
        if (recovered) {
          continue;
        }
      }

      if (
        transientRetries < maxTransientRetries &&
        !(params.hasEmittedOutput?.() ?? false) &&
        isTransientProviderError(error)
      ) {
        const retryAfterMs = error instanceof ProviderHttpError ? (error.retryAfterMs ?? 0) : 0;
        // The provider will not be ready while the user watches; tell them now.
        if (retryAfterMs > MAX_RETRY_AFTER_MS) throw error;
        const delayMs = Math.max(
          retryAfterMs,
          computeRetryBackoffMs(transientRetries, baseDelayMs, maxDelayMs)
        );
        transientRetries += 1;
        await sleepFn(delayMs, params.signal);
        continue;
      }

      throw error;
    }
  }
}

/** Sums token usage across turns, omitting `cachedTokens` unless at least one turn reported it. */
export function accumulateToolTurnUsage(
  usages: ReadonlyArray<SwarmToolTurnUsage | null | undefined>
): SwarmToolTurnUsage | undefined;
export function accumulateToolTurnUsage(
  ...usages: ReadonlyArray<SwarmToolTurnUsage | null | undefined>
): SwarmToolTurnUsage | undefined;
export function accumulateToolTurnUsage(
  first?: ReadonlyArray<SwarmToolTurnUsage | null | undefined> | SwarmToolTurnUsage | null,
  ...rest: ReadonlyArray<SwarmToolTurnUsage | null | undefined>
): SwarmToolTurnUsage | undefined {
  const list: ReadonlyArray<SwarmToolTurnUsage | null | undefined> = Array.isArray(first)
    ? first
    : [first, ...rest];

  let hasUsage = false;
  let inputTokens = 0;
  let outputTokens = 0;
  let totalTokens = 0;
  let hasCachedTokens = false;
  let cachedTokens = 0;

  for (const usage of list) {
    if (!usage) continue;
    hasUsage = true;
    inputTokens += usage.inputTokens;
    outputTokens += usage.outputTokens;
    totalTokens += usage.totalTokens ?? usage.inputTokens + usage.outputTokens;
    if (typeof usage.cachedTokens === "number" && Number.isFinite(usage.cachedTokens)) {
      hasCachedTokens = true;
      cachedTokens += usage.cachedTokens;
    }
  }

  if (!hasUsage) return undefined;
  return {
    inputTokens,
    outputTokens,
    totalTokens,
    ...(hasCachedTokens ? { cachedTokens } : {}),
  };
}

/** Applies stale `tool_result` pruning and returns normalized `SwarmToolTurnMessage` history. */
function applyHistoryToolPruning(
  history: SwarmToolTurnMessage[],
  options?: PruneStaleToolResultsOptions
): { history: SwarmToolTurnMessage[]; changed: boolean } {
  const pruned = pruneStaleToolResults(history, options);
  if (pruned.prunedCount === 0) {
    return { history, changed: false };
  }
  return {
    history: pruned.messages.map((msg) => ({
      role: msg.role,
      content: msg.content as SwarmToolTurnMessage["content"],
    })),
    changed: true,
  };
}

/** Bytes, not characters, so scripts that take more tokens per character count for more. */
const BYTES_PER_TOKEN = 4;
const TOKENS_PER_IMAGE = 1_600;
const CONTEXT_WINDOW_SHARE = 0.6;
/** Google charges more per token for requests over 200,000 tokens, and OpenAI over 272,000. */
const MAX_CONTEXT_BUDGET_TOKENS = 180_000;
const UNKNOWN_WINDOW_BUDGET_TOKENS = 100_000;
const CLEAR_DOWN_TO_SHARE = 0.5;
const TURNS_NEVER_CLEARED = 3;

/** A specialist's run is short and shares one token cap with its team, so it holds less. */
export const SPECIALIST_CONTEXT_BUDGET_TOKENS = 40_000;

/** How many tokens a run may send before its oldest tool results are cleared. */
export function contextBudgetForWindow(contextWindowTokens: number | undefined): number {
  if (!contextWindowTokens) return UNKNOWN_WINDOW_BUDGET_TOKENS;
  return Math.min(
    MAX_CONTEXT_BUDGET_TOKENS,
    Math.floor(contextWindowTokens * CONTEXT_WINDOW_SHARE)
  );
}

function estimateTokens(value: unknown): number {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return Math.ceil(Buffer.byteLength(text, "utf8") / BYTES_PER_TOKEN);
}

/** A rough size of the next request. It only decides when to clear, so it need not be exact. */
export function estimateRequestTokens(request: {
  history: readonly SwarmToolTurnMessage[];
  systemPrompt: string;
  tools: readonly SwarmToolTurnDefinition[];
}): number {
  let tokens = estimateTokens(request.systemPrompt) + estimateTokens(request.tools);
  for (const { content } of request.history) {
    if (typeof content === "string") {
      tokens += estimateTokens(content);
      continue;
    }
    for (const block of content) {
      tokens += readImageBlock(block) ? TOKENS_PER_IMAGE : estimateTokens(block);
    }
  }
  return tokens;
}

/**
 * Keeps every tool result until the request outgrows `budgetTokens`, then clears the oldest in
 * one batch. Clearing changes text the provider has cached, and each change makes it read the
 * rest of the request again at full price, so it is done rarely and frees plenty of room.
 */
export function clearOldToolResults(params: {
  history: SwarmToolTurnMessage[];
  systemPrompt: string;
  tools: readonly SwarmToolTurnDefinition[];
  budgetTokens: number;
}): { history: SwarmToolTurnMessage[]; changed: boolean } {
  const history = limitToolImages(params.history) as SwarmToolTurnMessage[];
  const changed = history !== params.history;
  const usedTokens = estimateRequestTokens({ ...params, history });
  if (usedTokens <= params.budgetTokens) return { history, changed };
  const pruned = applyHistoryToolPruning(history, {
    keepRecentTurns: TURNS_NEVER_CLEARED,
    charsToFree: (usedTokens - params.budgetTokens * CLEAR_DOWN_TO_SHARE) * BYTES_PER_TOKEN,
  });
  return { history: pruned.history, changed: changed || pruned.changed };
}

/**
 * Attempts reactive context-overflow recovery by aggressively pruning older tool outputs
 * first, then invoking an optional compaction callback if pruning freed nothing.
 */
export async function compactHistoryOnContextOverflow(params: {
  history: SwarmToolTurnMessage[];
  onCompact?:
    ((history: SwarmToolTurnMessage[]) => Promise<SwarmToolTurnMessage[] | null>) | undefined;
}): Promise<{ history: SwarmToolTurnMessage[]; recovered: boolean }> {
  const aggressive = applyHistoryToolPruning(params.history, {
    keepRecentTurns: 1,
    minPruneChars: 300,
  });
  if (aggressive.changed) {
    return { history: aggressive.history, recovered: true };
  }
  if (params.onCompact) {
    const compacted = await params.onCompact(params.history);
    if (compacted && compacted.length > 0) {
      return { history: compacted, recovered: true };
    }
  }
  return { history: params.history, recovered: false };
}

export const DEFAULT_MAX_CONCURRENT_TOOLS = 6;

export interface ToolConcurrencyQueue {
  readonly limit: number;
  readonly activeCount: () => number;
  readonly isQueued: () => boolean;
  acquire: (signal?: AbortSignal) => Promise<void>;
  release: () => void;
  run: <T>(task: () => Promise<T>, signal?: AbortSignal) => Promise<T>;
}

/**
 * Shared bounded concurrency queue for tool execution across both `providerToolLoop`
 * and `swarmToolSession`, supporting abort-aware slot acquisition.
 */
export function createToolConcurrencyQueue(maxConcurrentTools?: number): ToolConcurrencyQueue {
  const limit =
    typeof maxConcurrentTools === "number" &&
    Number.isFinite(maxConcurrentTools) &&
    maxConcurrentTools >= 1
      ? Math.floor(maxConcurrentTools)
      : DEFAULT_MAX_CONCURRENT_TOOLS;
  let active = 0;
  const waiters: Array<() => void> = [];

  const acquire = async (signal?: AbortSignal): Promise<void> => {
    while (active >= limit) {
      if (signal?.aborted) throw toAbortError(signal);
      await new Promise<void>((resolve, reject) => {
        const onWake = () => {
          signal?.removeEventListener("abort", onAbort);
          resolve();
        };
        const onAbort = () => {
          const idx = waiters.indexOf(onWake);
          if (idx >= 0) waiters.splice(idx, 1);
          reject(toAbortError(signal));
        };
        waiters.push(onWake);
        signal?.addEventListener("abort", onAbort, { once: true });
      });
    }
    active += 1;
  };

  const release = (): void => {
    active = Math.max(0, active - 1);
    const next = waiters.shift();
    if (next) next();
  };

  const run = async <T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> => {
    await acquire(signal);
    try {
      return await task();
    } finally {
      release();
    }
  };

  return {
    limit,
    activeCount: () => active,
    isQueued: () => active >= limit || waiters.length > 0,
    acquire,
    release,
    run,
  };
}
