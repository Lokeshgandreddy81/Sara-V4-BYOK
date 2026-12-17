import type { WebSearchServiceId } from "@charan-interiors/contracts";

export interface WebSearchResult {
  title: string;
  url: string;
  snippet: string;
}

export type UserWebSearchFn = (
  query: string,
  maxResults: number,
  signal: AbortSignal
) => Promise<WebSearchResult[]>;

const SEARCH_TIMEOUT_MS = 10_000;

/** Raised when the search service rejects the user's key, so callers can say so plainly. */
export class WebSearchKeyRejectedError extends Error {
  constructor(service: WebSearchServiceId, status: number) {
    super(`The ${service} search key was rejected (HTTP ${status}).`);
    this.name = "WebSearchKeyRejectedError";
  }
}

function toResult(title: unknown, url: unknown, snippet: unknown): WebSearchResult {
  return {
    title: String(title ?? "").slice(0, 200),
    url: String(url ?? ""),
    snippet: String(snippet ?? "").slice(0, 500),
  };
}

async function failOnError(service: WebSearchServiceId, res: Response): Promise<void> {
  if (res.ok) return;
  if (res.status === 401 || res.status === 403)
    throw new WebSearchKeyRejectedError(service, res.status);
  throw new Error(`${service} search failed (HTTP ${res.status}).`);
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
  return async (query, maxResults, signal) => {
    const count = Math.max(1, Math.min(10, Math.floor(maxResults)));
    const combined = AbortSignal.any([signal, AbortSignal.timeout(SEARCH_TIMEOUT_MS)]);

    if (service === "tavily") {
      const res = await fetchImpl("https://api.tavily.com/search", {
        method: "POST",
        signal: combined,
        redirect: "error",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ query, max_results: count, include_answer: false }),
      });
      await failOnError(service, res);
      const data = (await res.json()) as {
        results?: Array<{ title?: unknown; url?: unknown; content?: unknown }>;
      };
      return (data.results ?? []).slice(0, count).map((r) => toResult(r.title, r.url, r.content));
    }

    if (service === "brave") {
      const url = new URL("https://api.search.brave.com/res/v1/web/search");
      url.searchParams.set("q", query);
      url.searchParams.set("count", String(count));
      const res = await fetchImpl(url, {
        method: "GET",
        signal: combined,
        redirect: "error",
        headers: { Accept: "application/json", "X-Subscription-Token": apiKey },
      });
      await failOnError(service, res);
      const data = (await res.json()) as {
        web?: { results?: Array<{ title?: unknown; url?: unknown; description?: unknown }> };
      };
      return (data.web?.results ?? [])
        .slice(0, count)
        .map((r) => toResult(r.title, r.url, r.description));
    }

    const res = await fetchImpl("https://google.serper.dev/search", {
      method: "POST",
      signal: combined,
      redirect: "error",
      headers: { "Content-Type": "application/json", "X-API-KEY": apiKey },
      body: JSON.stringify({ q: query, num: count }),
    });
    await failOnError(service, res);
    const data = (await res.json()) as {
      organic?: Array<{ title?: unknown; link?: unknown; snippet?: unknown }>;
    };
    return (data.organic ?? []).slice(0, count).map((r) => toResult(r.title, r.link, r.snippet));
  };
}
