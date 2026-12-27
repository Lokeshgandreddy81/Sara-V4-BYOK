import type { ToolTraceSpec } from "./toolTrace.js";
import { parsePageUrl, readWebPage, WebPageError, type WebPage } from "./webPageReader.js";

export interface WebSearchOptions {
  /** Optional bare hostname (e.g. `github.com`) to restrict results to. */
  domain?: string | undefined;
}

/** One search on the service the user connected, billed to their own key. */
export type WebSearchFn = (
  query: string,
  maxResults: number,
  signal: AbortSignal,
  options?: WebSearchOptions
) => Promise<Array<{ title: string; url: string; snippet: string }>>;

export type WebSearchResults = Awaited<ReturnType<WebSearchFn>>;

/** Opens one public web page, or throws a `WebPageError` that says why it could not. */
export type WebFetchFn = (url: string, signal: AbortSignal) => Promise<WebPage>;

export const WEB_SEARCH_TOOL_NAME = "web_search";
export const WEB_FETCH_TOOL_NAME = "web_fetch";

const MAX_QUERY_CHARS = 400;
const DEFAULT_RESULTS = 5;
const MAX_RESULTS = 10;

/** The one search tool: the lead, specialists, workflows and Teamwork all offer this definition. */
export const WEB_SEARCH_TOOL_DEFINITION = {
  name: WEB_SEARCH_TOOL_NAME,
  description:
    "Search the web with the user's own search key. Returns titles, URLs and snippets; cite the URLs you rely on.",
  input_schema: {
    type: "object",
    properties: {
      query: { type: "string", description: "What to search for." },
      domain: {
        type: "string",
        description:
          "Optional bare hostname to restrict results to (e.g. 'github.com'). Prefer this over inline site: operators.",
      },
      maxResults: {
        type: "integer",
        minimum: 1,
        maximum: MAX_RESULTS,
        description: `How many results to return (default ${DEFAULT_RESULTS}).`,
      },
    },
    required: ["query"],
  },
} as const;

/** Reads a page with Sara's own server, so it needs no key and works without a search service. */
export const WEB_FETCH_TOOL_DEFINITION = {
  name: WEB_FETCH_TOOL_NAME,
  description:
    "Open a public web page or PDF and read its text. Works for links from the user, from search results and from pages you have read. Pages behind a sign-in cannot be opened.",
  input_schema: {
    type: "object",
    properties: {
      url: { type: "string", description: "The address of the page, exactly as it was given." },
    },
    required: ["url"],
  },
} as const;

export const WEB_TOOL_TRACE_SPECS: ReadonlyArray<readonly [string, ToolTraceSpec]> = [
  [
    WEB_SEARCH_TOOL_NAME,
    { domain: "Web", action: "Searching", targetKeys: ["query"], trusted: true },
  ],
  [WEB_FETCH_TOOL_NAME, { domain: "Web", action: "Opening", targetKeys: ["url"], trusted: true }],
];

export interface RunWebTools {
  webSearchFn?: WebSearchFn | undefined;
  webFetchFn: WebFetchFn;
  /** Whether the user, a search or a page of this run gave exactly this address. */
  isKnownLink: (url: string) => boolean;
  /** Makes the links in something the user wrote known. */
  rememberLinks: (userText: string) => void;
}

const MAX_LINK_CHARS = 2_048;

/**
 * The web tools of one run. They remember every address the run comes across. Such a page can be
 * opened without asking, but an address the model makes up can carry what it knows to a stranger's
 * site, so the user decides about it.
 */
export function createRunWebTools(params: {
  webSearchFn?: WebSearchFn | undefined;
  webFetchFn?: WebFetchFn | undefined;
}): RunWebTools {
  const known = new Set<string>();
  const remember = (links: readonly string[]) => {
    for (const link of links) {
      const address = pageAddress(link);
      if (address) known.add(address);
    }
  };
  const { webSearchFn, webFetchFn = readWebPage } = params;
  return {
    ...(webSearchFn
      ? {
          webSearchFn: async (query, maxResults, signal, options) => {
            const results = await webSearchFn(query, maxResults, signal, options);
            remember(results.map((result) => result.url));
            return results;
          },
        }
      : {}),
    webFetchFn: async (url, signal) => {
      const page = await webFetchFn(url, signal);
      remember([page.url, ...page.links]);
      return page;
    },
    isKnownLink: (url) => known.has(pageAddress(url) ?? ""),
    rememberLinks: (userText) => remember(linksIn(userText)),
  };
}

/** One spelling for every way to write the same address, or null if it is not one to open. */
function pageAddress(link: string): string | null {
  if (link.length > MAX_LINK_CHARS) return null;
  try {
    return parsePageUrl(link).href;
  } catch {
    return null;
  }
}

/** The addresses in a text, with and without the punctuation that may only follow them. */
function linksIn(text: string): string[] {
  return text
    .split(/[\s<>"'`|]+|(?=https?:\/\/)/i)
    .filter((word) => word.length <= MAX_LINK_CHARS)
    .map((word) => word.replace(/^[([{*_]+/, ""))
    .filter((word) => /^(?:https?:\/\/|(?:[\w-]+\.)+[a-z]{2,}(?![\w-]))/i.test(word))
    .flatMap((word) => [
      word,
      word.replace(/[.,;:!?\]}*_]+$/, ""),
      word.replace(/[.,;:!?\]}*_)]+$/, ""),
    ]);
}

export function normalizeSearchDomain(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const cleaned = raw
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/[),.;:]+$/, "");
  const slashIndex = cleaned.indexOf("/");
  const host = (slashIndex >= 0 ? cleaned.slice(0, slashIndex) : cleaned)
    .trim()
    .replace(/^www\./i, "")
    .toLowerCase();
  if (!host || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host)) return undefined;
  return host;
}

export function readWebSearchInput(input: Record<string, unknown>): {
  query: string;
  maxResults: number;
  domain?: string;
} {
  const query = typeof input["query"] === "string" ? input["query"].trim() : "";
  const requested = Number(input["maxResults"]);
  const domain = normalizeSearchDomain(input["domain"]);
  return {
    query: query.slice(0, MAX_QUERY_CHARS),
    maxResults:
      Number.isFinite(requested) && requested >= 1
        ? Math.min(MAX_RESULTS, Math.floor(requested))
        : DEFAULT_RESULTS,
    ...(domain ? { domain } : {}),
  };
}

/** `1. Title\nURL\nsnippet` blocks: what the model reads and what the chat lists for the user. */
export function formatWebSearchResults(results: WebSearchResults): string {
  const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
  return results
    .map(
      (result, index) =>
        `${index + 1}. ${oneLine(result.title) || result.url}\n${result.url}\n${oneLine(result.snippet)}`
    )
    .join("\n\n");
}

export async function executeWebSearch(
  input: Record<string, unknown>,
  webSearchFn: WebSearchFn | undefined,
  signal: AbortSignal
): Promise<{ content: string; isError?: boolean }> {
  const { query, maxResults, domain } = readWebSearchInput(input);
  if (!query) return { content: "Error: The search needs a query.", isError: true };
  if (!webSearchFn) {
    return { content: "Error: Web search is not connected.", isError: true };
  }
  const results = domain
    ? await webSearchFn(query, maxResults, signal, { domain })
    : await webSearchFn(query, maxResults, signal);
  return {
    content: results.length ? formatWebSearchResults(results) : `No results for "${query}".`,
  };
}

export function readWebFetchUrl(input: Record<string, unknown>): string {
  return typeof input["url"] === "string" ? input["url"].trim() : "";
}

/** The title and address on lines of their own, then the text: `openedPage` reads it back. */
export function formatWebPage(page: WebPage): string {
  const title = page.title.replace(/\s+/g, " ").trim() || page.url;
  const end = page.isCut ? "\n\n[The page goes on. Only this part of it was read.]" : "";
  return `${title}\n${page.url}\n\n${page.text || "[This page has no text.]"}${end}`;
}

export async function executeWebFetch(
  input: Record<string, unknown>,
  webFetchFn: WebFetchFn,
  signal: AbortSignal
): Promise<{ content: string; isError?: boolean }> {
  const url = readWebFetchUrl(input);
  if (!url) return { content: "Error: The address of the page is missing.", isError: true };
  try {
    return { content: formatWebPage(await webFetchFn(url, signal)) };
  } catch (error) {
    if (!(error instanceof WebPageError)) throw error;
    return { content: `Error: ${error.message}`, isError: true };
  }
}
