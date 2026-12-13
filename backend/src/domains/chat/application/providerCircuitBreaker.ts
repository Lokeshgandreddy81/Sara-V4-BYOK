import { MODEL_REGISTRY, PROVIDER_CATALOG, type ProviderId } from "@charan-interiors/contracts";
import type { ProviderFailureCategory } from "../providers/providerErrors.js";

export interface CrossProviderFallbackCandidate {
  provider: ProviderId;
  apiKey: string;
  baseUrl?: string | undefined;
  modelId?: string | undefined;
}

export interface ResolvedCrossProviderTarget {
  provider: ProviderId;
  modelId: string;
  apiKey: string;
  baseUrl: string;
}

export interface ProviderCircuitBreakerState {
  open: boolean;
  failureCount: number;
  openUntilMs?: number;
}

interface InternalBreakerEntry {
  failureTimestamps: number[];
  openUntilMs: number;
}

const DEFAULT_FAILURE_THRESHOLD = 2;
const DEFAULT_WINDOW_MS = 60_000;
const DEFAULT_COOLDOWN_MS = 45_000;

export interface ProviderCircuitBreakerScope {
  /** Owner of the credential; failures are isolated per `(userId, providerId)`. */
  userId?: string | null | undefined;
  now?: number | undefined;
}

/**
 * Short-lived circuit breaker that opens after sustained 429/5xx failures so a swarm can
 * immediately route around an unhealthy provider instead of stalling. State is keyed per
 * `(userId, providerId)` so one tenant's failing BYOK key never reroutes another tenant.
 */
export class ProviderCircuitBreaker {
  private readonly failureThreshold: number;
  private readonly windowMs: number;
  private readonly cooldownMs: number;
  private readonly entries = new Map<string, InternalBreakerEntry>();

  constructor(options?: {
    failureThreshold?: number | undefined;
    windowMs?: number | undefined;
    cooldownMs?: number | undefined;
  }) {
    this.failureThreshold =
      typeof options?.failureThreshold === "number" && options.failureThreshold >= 1
        ? Math.floor(options.failureThreshold)
        : DEFAULT_FAILURE_THRESHOLD;
    this.windowMs =
      typeof options?.windowMs === "number" && options.windowMs > 0
        ? Math.floor(options.windowMs)
        : DEFAULT_WINDOW_MS;
    this.cooldownMs =
      typeof options?.cooldownMs === "number" && options.cooldownMs > 0
        ? Math.floor(options.cooldownMs)
        : DEFAULT_COOLDOWN_MS;
  }

  /**
   * Authentication failures (401/403) describe a single credential, not provider health,
   * so they are never counted toward opening the breaker.
   */
  recordFailure(
    provider: ProviderId,
    scope: ProviderCircuitBreakerScope & { category?: ProviderFailureCategory | undefined } = {}
  ): { opened: boolean; failureCount: number; openUntilMs?: number } {
    const now = scope.now ?? Date.now();
    if (scope.category === "authentication") {
      const state = this.getState(provider, { userId: scope.userId, now });
      return {
        opened: false,
        failureCount: state.failureCount,
        ...(state.openUntilMs ? { openUntilMs: state.openUntilMs } : {}),
      };
    }
    const key = breakerKey(provider, scope.userId);
    const entry = this.entries.get(key) ?? { failureTimestamps: [], openUntilMs: 0 };
    const cutoff = now - this.windowMs;
    entry.failureTimestamps = entry.failureTimestamps.filter((ts) => ts >= cutoff);
    entry.failureTimestamps.push(now);

    let opened = false;
    if (entry.failureTimestamps.length >= this.failureThreshold) {
      entry.openUntilMs = Math.max(entry.openUntilMs, now + this.cooldownMs);
      opened = true;
    }
    this.entries.set(key, entry);
    return {
      opened,
      failureCount: entry.failureTimestamps.length,
      ...(entry.openUntilMs > now ? { openUntilMs: entry.openUntilMs } : {}),
    };
  }

  recordSuccess(provider: ProviderId, scope: ProviderCircuitBreakerScope = {}): void {
    this.entries.delete(breakerKey(provider, scope.userId));
  }

  isOpen(provider: ProviderId, scope: ProviderCircuitBreakerScope = {}): boolean {
    const now = scope.now ?? Date.now();
    const entry = this.entries.get(breakerKey(provider, scope.userId));
    if (!entry) return false;
    if (entry.openUntilMs > now) return true;
    if (entry.openUntilMs > 0 && entry.openUntilMs <= now) {
      // Cooldown expired: allow a half-open probe and clear stale timestamps.
      entry.openUntilMs = 0;
      entry.failureTimestamps = [];
    }
    return false;
  }

  getState(
    provider: ProviderId,
    scope: ProviderCircuitBreakerScope = {}
  ): ProviderCircuitBreakerState {
    const now = scope.now ?? Date.now();
    const entry = this.entries.get(breakerKey(provider, scope.userId));
    if (!entry) return { open: false, failureCount: 0 };
    const open = this.isOpen(provider, { userId: scope.userId, now });
    const cutoff = now - this.windowMs;
    const recentFailures = entry.failureTimestamps.filter((ts) => ts >= cutoff).length;
    return {
      open,
      failureCount: recentFailures,
      ...(open && entry.openUntilMs > now ? { openUntilMs: entry.openUntilMs } : {}),
    };
  }

  reset(): void {
    this.entries.clear();
  }
}

function breakerKey(provider: ProviderId, userId: string | null | undefined): string {
  return `${userId || "anon"}:${provider}`;
}

export const defaultProviderCircuitBreaker = new ProviderCircuitBreaker();

function selectDefaultModelForProvider(
  provider: ProviderId,
  requestedModelId?: string
): string | null {
  if (requestedModelId?.trim()) {
    const direct = MODEL_REGISTRY[requestedModelId.trim()];
    if (direct && direct.provider === provider && direct.supportsTools !== false) {
      return direct.upstreamModelId;
    }
    const byUpstream = Object.values(MODEL_REGISTRY).find(
      (m) =>
        m.provider === provider &&
        m.upstreamModelId === requestedModelId.trim() &&
        m.supportsTools !== false
    );
    if (byUpstream) return byUpstream.upstreamModelId;
    return requestedModelId.trim();
  }

  const candidates = Object.values(MODEL_REGISTRY)
    .filter(
      (m) =>
        m.provider === provider &&
        m.isChatModel === true &&
        m.catalogStatus === "verified" &&
        m.supportsTools !== false
    )
    .sort(
      (a, b) => (a.pricing?.inputUsdPerMillion ?? 999) - (b.pricing?.inputUsdPerMillion ?? 999)
    );

  if (candidates.length === 0) return null;
  const preferred =
    candidates.find((m) => /sonnet|flash|gpt-4o|mini|pro/i.test(m.id)) ?? candidates[0]!;
  return preferred.upstreamModelId;
}

/**
 * Resolves a healthy secondary BYOK provider target when the primary provider hits
 * sustained 429/5xx errors or has an open circuit breaker.
 */
export function resolveCrossProviderFallbackTarget(params: {
  primaryProvider: ProviderId;
  candidates: readonly CrossProviderFallbackCandidate[];
  circuitBreaker?: ProviderCircuitBreaker | undefined;
  userId?: string | null | undefined;
  now?: number | undefined;
}): ResolvedCrossProviderTarget | null {
  const breaker = params.circuitBreaker ?? defaultProviderCircuitBreaker;
  const now = params.now ?? Date.now();

  for (const candidate of params.candidates) {
    if (!candidate.apiKey?.trim()) continue;
    if (candidate.provider === params.primaryProvider) continue;
    if (breaker.isOpen(candidate.provider, { userId: params.userId, now })) continue;
    const modelId = selectDefaultModelForProvider(candidate.provider, candidate.modelId);
    if (!modelId) continue;
    const defaultBaseUrl =
      PROVIDER_CATALOG[candidate.provider]?.defaultBaseUrl ??
      PROVIDER_CATALOG.anthropic.defaultBaseUrl;
    return {
      provider: candidate.provider,
      modelId,
      apiKey: candidate.apiKey.trim(),
      baseUrl: candidate.baseUrl?.trim() || defaultBaseUrl,
    };
  }

  return null;
}
