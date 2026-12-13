/**
 * Read-only access to the documents attached to a chat turn, page by page, so a
 * document analyst can cite `name#page=N` and have each citation checked.
 *
 * PDF text arrives from the browser with `--- Page N ---` markers; any other
 * attached text is treated as a single page 1.
 */

export interface ChatDocument {
  name: string;
  content: string;
}

export interface DocumentPage {
  pageNumber: number;
  text: string;
}

export interface DocumentCitation {
  citation: string;
  document: string;
  startPage: number;
  endPage: number;
  verified: boolean;
}

export const DOCUMENT_TOOL_NAMES = ["list_documents", "read_document_pages"] as const;

const PAGE_MARKER_RE = /^--- Page (\d+) ---$/gm;
const MAX_PAGES_PER_READ = 10;
const MAX_READ_CHARS = 24_000;

export function splitDocumentPages(content: string): DocumentPage[] {
  const markers = [...content.matchAll(PAGE_MARKER_RE)];
  if (markers.length === 0) {
    return content.trim() ? [{ pageNumber: 1, text: content.trim() }] : [];
  }
  return markers.map((marker, index) => {
    const start = marker.index! + marker[0].length;
    const end = index + 1 < markers.length ? markers[index + 1]!.index! : content.length;
    return { pageNumber: Number(marker[1]), text: content.slice(start, end).trim() };
  });
}

export function usableDocuments(documents: readonly ChatDocument[] = []): ChatDocument[] {
  return documents.filter((document) => document.name.trim() && document.content.trim());
}

export function createDocumentTools(documents: readonly ChatDocument[]) {
  const byName = new Map(
    usableDocuments(documents).map((document) => [
      document.name,
      splitDocumentPages(document.content),
    ])
  );
  const definitions = [
    {
      name: "list_documents",
      description:
        "List the documents attached to this conversation turn with their page counts. Read-only.",
      input_schema: { type: "object", properties: {} },
    },
    {
      name: "read_document_pages",
      description:
        "Read pages of an attached document. Returns each page's text under its page number; cite " +
        "findings as `<document name>#page=N` (or `#page=N-M`). Read-only; at most 10 pages per call.",
      input_schema: {
        type: "object",
        properties: {
          document: { type: "string", description: "Exact document name from list_documents." },
          startPage: { type: "integer", minimum: 1 },
          endPage: { type: "integer", minimum: 1 },
        },
        required: ["document"],
      },
    },
  ];

  const execute = (
    toolName: string,
    input: Record<string, unknown>
  ): { content: string; isError?: boolean } | null => {
    if (toolName === "list_documents") {
      return {
        content: JSON.stringify({
          documents: [...byName].map(([name, pages]) => ({
            name,
            pages: pages.length,
            firstPage: pages[0]?.pageNumber ?? null,
            lastPage: pages.at(-1)?.pageNumber ?? null,
          })),
        }),
      };
    }
    if (toolName !== "read_document_pages") return null;
    const name = typeof input["document"] === "string" ? input["document"] : "";
    const pages = byName.get(name);
    if (!pages) {
      return {
        content: `Error: No attached document named '${name.slice(0, 200)}'. Call list_documents.`,
        isError: true,
      };
    }
    const first = Math.max(1, Math.floor(Number(input["startPage"]) || 1));
    const last = Math.min(
      first + MAX_PAGES_PER_READ - 1,
      Math.max(first, Math.floor(Number(input["endPage"]) || first))
    );
    let budget = MAX_READ_CHARS;
    const selected = pages
      .filter((page) => page.pageNumber >= first && page.pageNumber <= last)
      .map((page) => {
        const text = page.text.slice(0, Math.max(0, budget));
        budget -= text.length;
        return { pageNumber: page.pageNumber, text, truncated: text.length < page.text.length };
      });
    if (selected.length === 0) {
      return {
        content: `Error: '${name}' has no pages ${first}-${last}.`,
        isError: true,
      };
    }
    return { content: JSON.stringify({ document: name, pages: selected }) };
  };

  return { definitions, execute };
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
    const pages = new Set(splitDocumentPages(document.content).map((page) => page.pageNumber));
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
