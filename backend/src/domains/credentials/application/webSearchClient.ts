import type { WebSearchServiceId } from "@charan-interiors/contracts";

export interface WebSearchResult {
  title: string;
  url: string;
  snippet: string;
}

export interface UserWebSearchOptions {
  domain?: string | undefined;
}

export type UserWebSearchFn = (
  query: string,
  maxResults: number,
  signal: AbortSignal,
  options?: UserWebSearchOptions
) => Promise<WebSearchResult[]>;

const SEARCH_TIMEOUT_MS = 10_000;
const MAX_ERROR_DETAIL_CHARS = 160;
const MAX_RATE_LIMIT_RETRIES = 2;
const DEFAULT_RATE_LIMIT_RETRY_MS = 750;
const MIN_RATE_LIMIT_RETRY_MS = 200;
const MAX_RATE_LIMIT_RETRY_MS = 2_000;
const MAX_PACED_WAIT_MS = 4_000;
const RATE_LIMIT_STAGGER_MS = 350;
const RATE_LIMIT_JITTER_MS = 150;
const SITE_OPERATOR_RE = /(?:^|\s)site:(\S+)/gi;
const HOSTNAME_RE = /^[a-z0-9.-]+\.[a-z]{2,}$/i;

/** Raised when the search service rejects the user's key, so callers can say so plainly. */
export class WebSearchKeyRejectedError extends Error {
  constructor(service: WebSearchServiceId, status: number) {
    super(`The ${service} search key was rejected (HTTP ${status}).`);
    this.name = "WebSearchKeyRejectedError";
  }
}

function cleanHostname(raw: string): string | undefined {
  const withoutScheme = raw
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/[),.;:]+$/, "");
  const slashIndex = withoutScheme.indexOf("/");
  const host = (slashIndex >= 0 ? withoutScheme.slice(0, slashIndex) : withoutScheme)
    .replace(/^www\./i, "")
    .trim()
    .toLowerCase();
  return host && HOSTNAME_RE.test(host) ? host : undefined;
}

function applySiteDomain(rawQuery: string, explicitDomain?: string): string {
  const domain = explicitDomain ? cleanHostname(explicitDomain) : undefined;
  if (!domain) return rawQuery;
  const trimmed = rawQuery.trim();
  const hasSameDomain = [...trimmed.matchAll(SITE_OPERATOR_RE)].some((match) => {
    const target = match[1];
    return target ? cleanHostname(target) === domain : false;
  });
  if (hasSameDomain) return trimmed;
  return `${trimmed} site:${domain}`.trim();
}

/**
 * Normalizes `site:` operators and optional explicit domains for Tavily, which expects bare
 * hostnames in `include_domains` and rejects empty queries like `site:github.com/org/repo/releases`.
 */
export function prepareTavilySearchPayload(
  rawQuery: string,
  count: number,
  explicitDomain?: string
): {
  query: string;
  max_results: number;
  include_answer: false;
  include_domains?: string[];
} {
  const domains = new Set<string>();
  const pathTerms: string[] = [];

  const withoutSite = rawQuery
    .replace(SITE_OPERATOR_RE, (_match, rawTarget: string) => {
      const cleaned = rawTarget
        .trim()
        .replace(/^https?:\/\//i, "")
        .replace(/[),.;:]+$/, "");
      const host = cleanHostname(cleaned);
      if (host) {
        domains.add(host);
      }
      const slashIndex = cleaned.indexOf("/");
      if (slashIndex >= 0) {
        const terms = cleaned
          .slice(slashIndex + 1)
          .split(/[/?#&=_]+/)
          .map((part) => part.trim())
          .filter(Boolean);
        pathTerms.push(...terms);
      }
      return " ";
    })
    .replace(/\s+/g, " ")
    .trim();

  const normalizedExplicit = explicitDomain ? cleanHostname(explicitDomain) : undefined;
  if (normalizedExplicit) {
    domains.add(normalizedExplicit);
  }

  const mergedTerms = [withoutSite, ...pathTerms].filter(Boolean).join(" ").trim();
  const query = mergedTerms || rawQuery.trim();
  const includeDomains = [...domains];

  return {
    query,
    max_results: count,
    include_answer: false,
    ...(includeDomains.length > 0 ? { include_domains: includeDomains } : {}),
  };
}

function parseRetryAfterMs(headerValue: string | null, attempt = 0): number {
  const fallback = Math.min(MAX_RATE_LIMIT_RETRY_MS, DEFAULT_RATE_LIMIT_RETRY_MS * 2 ** attempt);
  if (!headerValue || !headerValue.trim()) return fallback;
  const numeric = Number(headerValue.trim());
  if (Number.isFinite(numeric) && numeric >= 0) {
    return Math.min(MAX_RATE_LIMIT_RETRY_MS, Math.max(MIN_RATE_LIMIT_RETRY_MS, numeric * 1_000));
  }
  const timestamp = Date.parse(headerValue);
  if (Number.isFinite(timestamp)) {
    const delta = timestamp - Date.now();
    return Math.min(MAX_RATE_LIMIT_RETRY_MS, Math.max(MIN_RATE_LIMIT_RETRY_MS, delta));
  }
  return fallback;
}

interface RateLimitPacer {
  waitTurn: (signal: AbortSignal) => Promise<void>;
  recordRateLimit: (retryAfterMs: number) => number;
}

/** Spaces concurrent calls on the same search key only after an HTTP 429 is seen. */
function createRateLimitPacer(): RateLimitPacer {
  let nextAllowedAt = 0;
  return {
    async waitTurn(signal) {
      if (signal.aborted) {
        await sleepWithSignal(0, signal);
        return;
      }
      const now = Date.now();
      const waitMs = nextAllowedAt - now;
      if (waitMs > 0) {
        const slot = nextAllowedAt;
        nextAllowedAt = Math.min(now + MAX_PACED_WAIT_MS, slot + RATE_LIMIT_STAGGER_MS);
        await sleepWithSignal(Math.min(MAX_PACED_WAIT_MS, slot - now), signal);
      }
    },
    recordRateLimit(retryAfterMs) {
      const now = Date.now();
      const isContended = nextAllowedAt > now;
      const base = isContended ? nextAllowedAt : now;
      const jitter = Math.floor(Math.random() * RATE_LIMIT_JITTER_MS);
      const step = isContended ? Math.max(RATE_LIMIT_STAGGER_MS, retryAfterMs) : retryAfterMs;
      // Reserve headroom for jitter so heavily contended retries do not collapse onto one timestamp.
      const waitUntil =
        Math.min(now + MAX_PACED_WAIT_MS - RATE_LIMIT_JITTER_MS, base + step) + jitter;
      nextAllowedAt = Math.max(nextAllowedAt, waitUntil);
      return Math.min(MAX_PACED_WAIT_MS, Math.max(MIN_RATE_LIMIT_RETRY_MS, waitUntil - now));
    },
  };
}

function sleepWithSignal(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    return Promise.reject(
      signal.reason instanceof Error ? signal.reason : new DOMException("Aborted", "AbortError")
    );
  }
  return new Promise((resolve, reject) => {
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(
        signal.reason instanceof Error ? signal.reason : new DOMException("Aborted", "AbortError")
      );
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

async function fetchWithRateLimitRetry(
  fetchImpl: typeof fetch,
  input: string | URL,
  init: RequestInit,
  signal: AbortSignal,
  pacer: RateLimitPacer
): Promise<Response> {
  for (let attempt = 0; ; attempt += 1) {
    if (attempt === 0) await pacer.waitTurn(signal);
    const res = await fetchImpl(input, init);
    if (res.status !== 429 || attempt >= MAX_RATE_LIMIT_RETRIES) return res;
    await res.body?.cancel().catch(() => {});
    const delayMs = pacer.recordRateLimit(
      parseRetryAfterMs(res.headers.get("retry-after"), attempt)
    );
    await sleepWithSignal(delayMs, signal);
  }
}

function toResult(title: unknown, url: unknown, snippet: unknown): WebSearchResult {
  return {
    title: String(title ?? "").slice(0, 200),
    url: String(url ?? ""),
    snippet: String(snippet ?? "").slice(0, 500),
  };
}

async function readErrorDetail(res: Response): Promise<string | null> {
  try {
    const raw = await res.text();
    if (!raw.trim()) return null;
    let candidate = raw;
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const detail = parsed["detail"];
      const error = parsed["error"];
      const message = parsed["message"];
      const nested =
        typeof detail === "object" && detail !== null
          ? (detail as Record<string, unknown>)["error"]
          : undefined;
      const found = [
        typeof detail === "string" ? detail : undefined,
        typeof nested === "string" ? nested : undefined,
        typeof error === "string" ? error : undefined,
        typeof message === "string" ? message : undefined,
      ].find(Boolean);
      if (found) candidate = found;
    } catch {
      // Plain-text error body; keep as-is below.
    }
    const clean = candidate.replace(/\s+/g, " ").trim().slice(0, MAX_ERROR_DETAIL_CHARS);
    return clean || null;
  } catch {
    return null;
  }
}

async function failOnError(service: WebSearchServiceId, res: Response): Promise<void> {
  if (res.ok) return;
  if (res.status === 401 || res.status === 403)
    throw new WebSearchKeyRejectedError(service, res.status);
  const detail = await readErrorDetail(res);
  throw new Error(
    detail
      ? `${service} search failed (HTTP ${res.status}): ${detail}`
      : `${service} search failed (HTTP ${res.status}).`
  );
}

/**
 * web_search backed by the user's own search API key. Every request is billed to the user's
 * account with that service; Sara holds no search key of its own.
 */
export function createUserWebSearchFn(
  service: WebSearchServiceId,
  apiKey: string,
  fetchImpl: typeof fetch = fetch
): UserWebSearchFn {
  const pacer = createRateLimitPacer();
  return async (query, maxResults, signal, options) => {
    const count = Math.max(1, Math.min(10, Math.floor(maxResults)));
    const combined = AbortSignal.any([signal, AbortSignal.timeout(SEARCH_TIMEOUT_MS)]);

    if (service === "tavily") {
      const res = await fetchWithRateLimitRetry(
        fetchImpl,
        "https://api.tavily.com/search",
        {
          method: "POST",
          signal: combined,
          redirect: "error",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify(prepareTavilySearchPayload(query, count, options?.domain)),
        },
        combined,
        pacer
      );
      await failOnError(service, res);
      const data = (await res.json()) as {
        results?: Array<{ title?: unknown; url?: unknown; content?: unknown }>;
      };
      return (data.results ?? []).slice(0, count).map((r) => toResult(r.title, r.url, r.content));
    }

    if (service === "brave") {
      const url = new URL("https://api.search.brave.com/res/v1/web/search");
      url.searchParams.set("q", applySiteDomain(query, options?.domain));
      url.searchParams.set("count", String(count));
      const res = await fetchWithRateLimitRetry(
        fetchImpl,
        url,
        {
          method: "GET",
          signal: combined,
          redirect: "error",
          headers: { Accept: "application/json", "X-Subscription-Token": apiKey },
        },
        combined,
        pacer
      );
      await failOnError(service, res);
      const data = (await res.json()) as {
        web?: { results?: Array<{ title?: unknown; url?: unknown; description?: unknown }> };
      };
      return (data.web?.results ?? [])
        .slice(0, count)
        .map((r) => toResult(r.title, r.url, r.description));
    }

    const res = await fetchWithRateLimitRetry(
      fetchImpl,
      "https://google.serper.dev/search",
      {
        method: "POST",
        signal: combined,
        redirect: "error",
        headers: { "Content-Type": "application/json", "X-API-KEY": apiKey },
        body: JSON.stringify({ q: applySiteDomain(query, options?.domain), num: count }),
      },
      combined,
      pacer
    );
    await failOnError(service, res);
    const data = (await res.json()) as {
      organic?: Array<{ title?: unknown; link?: unknown; snippet?: unknown }>;
    };
    return (data.organic ?? []).slice(0, count).map((r) => toResult(r.title, r.link, r.snippet));
  };
}
