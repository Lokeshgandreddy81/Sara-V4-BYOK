import {
  ChapterDocumentIndexStatusSchema,
  type ChapterDocumentIndexStatus,
  type IndexChapterDocumentChapter,
  type IndexChapterDocumentPage,
  type IndexChapterDocumentRequest,
} from "@charan-interiors/contracts";
import { authenticatedChatFetch } from "../../../app/api/chatApi";

const SAFE_DOCUMENT_ID = /^[a-zA-Z0-9._:-]{1,200}$/;
const MAX_INDEX_PAGES = 1_000;
const MAX_PAGE_CHARS = 25_000;
const EXTRACTED_PAGE_HEADER_RE = /^---\s*Page\s+(\d+)\s*---\s*$/gm;

export function normalizeChapterDocumentId(rawId: string | undefined): string | null {
  if (!rawId) return null;
  const cleaned = rawId
    .trim()
    .replace(/[^a-zA-Z0-9._:-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 200);
  if (!cleaned || !SAFE_DOCUMENT_ID.test(cleaned)) return null;
  return cleaned;
}

/**
 * Parses `--- Page N ---` blocks produced by Main Chat PDF extraction into
 * bounded, deduplicated, page-numbered records suitable for `index-chapters`.
 */
export function parseExtractedPdfPages(content: string | undefined): IndexChapterDocumentPage[] {
  if (!content || !content.trim()) return [];
  EXTRACTED_PAGE_HEADER_RE.lastIndex = 0;
  const matches = [...content.matchAll(EXTRACTED_PAGE_HEADER_RE)];
  if (matches.length === 0) return [];

  const byPage = new Map<number, string>();
  for (let i = 0; i < matches.length; i += 1) {
    const match = matches[i];
    if (!match || match.index === undefined) continue;
    const pageNumber = Number.parseInt(match[1] ?? "", 10);
    if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > MAX_INDEX_PAGES) continue;
    const bodyStart = match.index + match[0].length;
    const bodyEnd = matches[i + 1]?.index ?? content.length;
    const text = content.slice(bodyStart, bodyEnd).trim().slice(0, MAX_PAGE_CHARS);
    if (!text) continue;
    const existing = byPage.get(pageNumber);
    byPage.set(pageNumber, existing ? `${existing}\n\n${text}`.slice(0, MAX_PAGE_CHARS) : text);
  }

  return [...byPage.entries()]
    .sort(([a], [b]) => a - b)
    .slice(0, MAX_INDEX_PAGES)
    .map(([pageNumber, text]) => ({ pageNumber, text }));
}

async function postChapterDocumentIndex(
  safeId: string,
  payload: IndexChapterDocumentRequest,
  userId: string,
  signal?: AbortSignal
): Promise<ChapterDocumentIndexStatus | null> {
  try {
    const response = await authenticatedChatFetch(
      `/api/documents/${encodeURIComponent(safeId)}/index-chapters`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal,
      },
      userId
    );
    if (!response.ok) return null;
    const parsed = ChapterDocumentIndexStatusSchema.safeParse(await response.json());
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function fetchChapterDocumentIndexStatus(
  documentId: string,
  userId: string,
  signal?: AbortSignal
): Promise<ChapterDocumentIndexStatus | null> {
  const safeId = normalizeChapterDocumentId(documentId);
  if (!safeId || !userId) return null;
  try {
    const response = await authenticatedChatFetch(
      `/api/documents/${encodeURIComponent(safeId)}/index-status`,
      { method: "GET", signal },
      userId
    );
    if (!response.ok) return null;
    const parsed = ChapterDocumentIndexStatusSchema.safeParse(await response.json());
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function indexChapterDocumentFromExtractedText(params: {
  documentId: string;
  documentTitle: string;
  content: string;
  userId: string;
  signal?: AbortSignal;
}): Promise<ChapterDocumentIndexStatus | null> {
  const safeId = normalizeChapterDocumentId(params.documentId);
  if (!safeId || !params.userId || !params.content) return null;
  const pages = parseExtractedPdfPages(params.content);
  if (pages.length === 0 || params.signal?.aborted) return null;

  return postChapterDocumentIndex(
    safeId,
    {
      documentTitle: (params.documentTitle || "Document").trim().slice(0, 300),
      pages,
    },
    params.userId,
    params.signal
  );
}

export async function indexChapterDocumentFromPdf(params: {
  pdfUrl: string;
  documentId: string;
  documentTitle: string;
  totalPages?: number;
  chapters?: readonly IndexChapterDocumentChapter[];
  userId: string;
  forceReindex?: boolean;
  signal?: AbortSignal;
}): Promise<ChapterDocumentIndexStatus | null> {
  const safeId = normalizeChapterDocumentId(params.documentId);
  if (!safeId || !params.userId || !params.pdfUrl) return null;

  if (!params.forceReindex) {
    const existing = await fetchChapterDocumentIndexStatus(safeId, params.userId, params.signal);
    if (existing?.indexed) return existing;
  }
  if (params.signal?.aborted) return null;

  let resolvedTotalPages = params.totalPages ?? 0;
  if (!Number.isFinite(resolvedTotalPages) || resolvedTotalPages < 1) {
    try {
      const { loadPdfDocument } = await import("../../../app/files/pdfDocumentCache");
      const pdfDoc = await loadPdfDocument(params.pdfUrl);
      resolvedTotalPages = pdfDoc.numPages;
    } catch {
      return null;
    }
  }
  if (params.signal?.aborted) return null;

  const endPage = Math.max(1, Math.min(MAX_INDEX_PAGES, Math.floor(resolvedTotalPages)));
  const { extractChapterSource } = await import("./chapterSource");
  const extracted = await extractChapterSource({
    url: params.pdfUrl,
    title: params.documentTitle || "Document",
    startPage: 1,
    endPage,
    documentId: safeId,
    chapterId: "full-document-index",
    signal: params.signal,
  });
  if (params.signal?.aborted) return null;

  const pages = extracted.pages
    .map((page) => ({
      pageNumber: page.pageNumber,
      text: page.text.trim().slice(0, MAX_PAGE_CHARS),
    }))
    .filter((page) => page.text.length > 0);
  if (pages.length === 0) return null;

  const payload: IndexChapterDocumentRequest = {
    documentTitle: (params.documentTitle || "Document").trim().slice(0, 300),
    pages,
    ...(params.chapters && params.chapters.length > 0
      ? {
          chapters: params.chapters
            .filter((ch) => ch.startPage >= 1 && ch.endPage >= ch.startPage)
            .slice(0, 200)
            .map((ch) => ({
              title: ch.title.trim().slice(0, 300) || "Chapter",
              startPage: ch.startPage,
              endPage: ch.endPage,
            })),
        }
      : {}),
  };

  return postChapterDocumentIndex(safeId, payload, params.userId, params.signal);
}
