/**
 * Read-only access to the documents of a conversation, page by page, so that what is said about
 * them can cite `name#page=N` and have each citation checked.
 */

import {
  chunkPageText,
  splitDocumentPages,
  type DocumentPage,
} from "../../../platform/rag/documentText.js";
import { rankByWords, wordsOf } from "../../../platform/rag/wordSearch.js";
import type { ToolTraceSpec } from "./toolTrace.js";

/** A document that can be read page by page, wherever its text is kept. */
export interface ReadableText {
  /** The pages that have text. */
  pages: readonly number[];
  readAll(): Promise<DocumentPage[]>;
  readBeginning(maxChars: number): Promise<DocumentPage[]>;
  readPages(first: number, last: number): Promise<DocumentPage[]>;
  /** The passages that match best, each with its page. */
  search(query: string, limit: number): Promise<DocumentPage[]>;
}

export interface ChatDocument {
  name: string;
  content: string | ReadableText;
}

/** One page as read, cut where the read reached its limit. */
export interface DocumentPageRead extends DocumentPage {
  truncated: boolean;
  /** Where to read on in a page that was cut. */
  nextOffset?: number;
}

export type DocumentRead =
  { document: string; pages: DocumentPageRead[]; error?: never } | { error: string };

export interface DocumentPassage extends DocumentPage {
  document: string;
}

export interface DocumentCitation {
  citation: string;
  document: string;
  startPage: number;
  endPage: number;
  verified: boolean;
}

const MAX_PAGES_PER_READ = 10;
const PASSAGES_PER_SEARCH = 6;
/** How much text one read returns, over all of its pages. */
export const MAX_DOCUMENT_READ_CHARS = 24_000;

/** The first pages, the last of them cut where the text gets too long. */
export function firstChars(pages: readonly DocumentPage[], maxChars: number): DocumentPage[] {
  let room = maxChars;
  return pages.flatMap(({ pageNumber, text }) => {
    if (room <= 0) return [];
    const start = text.slice(0, room);
    room -= start.length;
    return [{ pageNumber, text: start }];
  });
}

function searchPages(pages: readonly DocumentPage[], query: string, limit: number): DocumentPage[] {
  const passages = pages.flatMap(({ pageNumber, text }) =>
    chunkPageText(text).map((passage) => ({ pageNumber, text: passage }))
  );
  return rankByWords(
    query,
    passages.map((item) => ({ item, tokens: wordsOf(item.text), recency: 0 })),
    limit
  ).map(({ item }) => item);
}

export function openDocument({ content }: ChatDocument): ReadableText {
  if (typeof content !== "string") return content;
  const pages = splitDocumentPages(content);
  return {
    pages: pages.map((page) => page.pageNumber),
    readAll: async () => pages,
    readBeginning: async (maxChars) => firstChars(pages, maxChars),
    readPages: async (first, last) =>
      pages.filter(({ pageNumber }) => pageNumber >= first && pageNumber <= last),
    search: async (query, limit) => searchPages(pages, query, limit),
  };
}

/** The best passages of several documents: the best of each one first, then the second best. */
export async function searchDocuments(
  documents: ReadonlyArray<readonly [name: string, text: ReadableText]>,
  query: string,
  limit: number
): Promise<DocumentPassage[]> {
  const perDocument = await Promise.all(
    documents.map(async ([document, text]) =>
      (await text.search(query, limit)).map((passage) => ({ document, ...passage }))
    )
  );
  return Array.from({ length: limit }, (_, rank) =>
    perDocument.flatMap((found) => found[rank] ?? [])
  )
    .flat()
    .slice(0, limit);
}

/** Numbers the documents that share a name, so that each can be asked for. */
export function withUniqueNames<T extends { name: string }>(documents: readonly T[]): T[] {
  const seen = new Map<string, number>();
  return documents.map((document) => {
    const count = (seen.get(document.name) ?? 0) + 1;
    seen.set(document.name, count);
    return count > 1 ? { ...document, name: `${document.name} (${count})` } : document;
  });
}

export function usableDocuments(documents: readonly ChatDocument[] = []): ChatDocument[] {
  return documents.filter(
    ({ name, content }) =>
      name.trim() && (typeof content === "string" ? content.trim() : content.pages.length > 0)
  );
}

export const DOCUMENT_TOOL_TRACE_SPECS: ReadonlyArray<readonly [string, ToolTraceSpec]> = [
  ["list_documents", { domain: "Files", action: "Listing", targetKeys: [], trusted: true }],
  [
    "search_documents",
    { domain: "Files", action: "Searching", targetKeys: ["query"], trusted: true },
  ],
  [
    "read_document_pages",
    { domain: "Files", action: "Reading", targetKeys: ["document"], trusted: true },
  ],
];

const DOCUMENT_PARAMETER = {
  type: "string",
  description: "Exact document name from list_documents.",
};

export function createDocumentTools(documents: readonly ChatDocument[]) {
  const byName = new Map(
    usableDocuments(documents).map((document) => [document.name, openDocument(document)])
  );
  const definitions = [
    {
      name: "list_documents",
      description:
        "List the documents attached to this conversation with their page counts. Read-only.",
      input_schema: { type: "object", properties: {} },
    },
    {
      name: "search_documents",
      description:
        "Find passages in the attached documents by the words they use. Returns the best matches " +
        "with their pages. Try other words, or read the pages around a match, when that isn't " +
        "enough. Read-only.",
      input_schema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Words that the passage is likely to contain." },
          document: { ...DOCUMENT_PARAMETER, description: "Search only this document." },
        },
        required: ["query"],
      },
    },
    {
      name: "read_document_pages",
      description:
        "Read pages of an attached document. Returns each page's text under its page number; cite " +
        "findings as `<document name>#page=N` (or `#page=N-M`). Read-only; at most 10 pages per call.",
      input_schema: {
        type: "object",
        properties: {
          document: DOCUMENT_PARAMETER,
          startPage: { type: "integer", minimum: 1 },
          endPage: { type: "integer", minimum: 1 },
          offset: {
            type: "integer",
            minimum: 0,
            description: "Reads on in startPage: the nextOffset of a page that was cut.",
          },
        },
        required: ["document"],
      },
    },
  ];

  const unknownDocument = (name: string) => ({
    error: `Error: No attached document named '${name.slice(0, 200)}'. Call list_documents.`,
  });

  const readPages = async (input: Record<string, unknown>): Promise<DocumentRead> => {
    const name = typeof input["document"] === "string" ? input["document"] : "";
    const document = byName.get(name);
    if (!document) return unknownDocument(name);
    const first = Math.max(1, Math.floor(Number(input["startPage"]) || 1));
    const last = Math.min(
      first + MAX_PAGES_PER_READ - 1,
      Math.max(first, Math.floor(Number(input["endPage"]) || first))
    );
    const offset = Math.max(0, Math.floor(Number(input["offset"]) || 0));
    let budget = MAX_DOCUMENT_READ_CHARS;
    const selected = (await document.readPages(first, last)).map((page) => {
      const start = page.pageNumber === first ? offset : 0;
      const text = page.text.slice(start, start + budget);
      const end = start + text.length;
      budget -= text.length;
      return end < page.text.length
        ? { pageNumber: page.pageNumber, text, truncated: true, nextOffset: end }
        : { pageNumber: page.pageNumber, text, truncated: false };
    });
    if (selected.length === 0) {
      return { error: `Error: '${name}' has no text on pages ${first}-${last}.` };
    }
    return { document: name, pages: selected };
  };

  const search = async (
    input: Record<string, unknown>
  ): Promise<{ passages: DocumentPassage[]; error?: never } | { error: string }> => {
    const query = typeof input["query"] === "string" ? input["query"].trim() : "";
    if (!query) return { error: "Error: search_documents needs a query." };
    const name = typeof input["document"] === "string" ? input["document"] : "";
    const document = byName.get(name);
    if (name && !document) return unknownDocument(name);
    const searched = document ? [[name, document] as const] : [...byName];
    return { passages: await searchDocuments(searched, query, PASSAGES_PER_SEARCH) };
  };

  const execute = async (
    toolName: string,
    input: Record<string, unknown>
  ): Promise<{ content: string; isError?: boolean } | null> => {
    if (toolName === "list_documents") {
      return {
        content: JSON.stringify({
          documents: [...byName].map(([name, { pages }]) => ({
            name,
            pages: pages.length,
            firstPage: pages[0],
            lastPage: pages.at(-1),
          })),
        }),
      };
    }
    if (toolName !== "read_document_pages" && toolName !== "search_documents") return null;
    const result = await (toolName === "search_documents" ? search(input) : readPages(input));
    return result.error === undefined
      ? { content: JSON.stringify(result) }
      : { content: result.error, isError: true };
  };

  return { definitions, readPages, search, execute };
}

const UNKNOWN_DOCUMENT_CITATION_RE = /([^\s#()[\]`"'<>]+)#page=(\d+)(?:-(\d+))?/g;
const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Checks `name#page=N` citations: the document is attached and every cited
 * page exists. Attached names may contain spaces, so they are matched first.
 */
export function verifyDocumentCitations(
  documents: readonly ChatDocument[],
  text: string
): DocumentCitation[] {
  const attached = usableDocuments(documents).sort((a, b) => b.name.length - a.name.length);
  const seen = new Set<string>();
  const citations: DocumentCitation[] = [];
  const record = (
    citation: string,
    document: string,
    start: string,
    end?: string,
    pages?: Set<number>
  ) => {
    if (seen.has(citation)) return;
    seen.add(citation);
    const startPage = Number(start);
    const endPage = end ? Number(end) : startPage;
    let verified = Boolean(pages) && startPage >= 1 && endPage >= startPage;
    for (let page = startPage; verified && page <= endPage; page += 1) {
      verified = pages!.has(page);
    }
    citations.push({ citation, document, startPage, endPage, verified });
  };
  let remaining = text;
  for (const document of attached) {
    const pages = new Set(openDocument(document).pages);
    const pattern = new RegExp(`${escapeRegExp(document.name)}#page=(\\d+)(?:-(\\d+))?`, "g");
    for (const match of remaining.matchAll(pattern)) {
      record(match[0], document.name, match[1]!, match[2], pages);
    }
    remaining = remaining.replace(pattern, " ");
  }
  for (const match of remaining.matchAll(UNKNOWN_DOCUMENT_CITATION_RE)) {
    record(match[0], match[1]!, match[2]!, match[3]);
  }
  return citations.slice(0, 50);
}

export function describeDocumentCitationCheck(citations: readonly DocumentCitation[]): string {
  if (citations.length === 0) {
    return "[Citation check: no document#page=N citations found; treat these findings as unverified.]";
  }
  const verified = citations.filter((citation) => citation.verified).length;
  const missing = citations
    .filter((citation) => !citation.verified)
    .slice(0, 8)
    .map((citation) => citation.citation);
  return `[Citation check: ${verified}/${citations.length} page citations verified${
    missing.length ? `; not found in the attached documents: ${missing.join(", ")}` : ""
  }.]`;
}
