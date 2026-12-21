import {
  ChapterDocumentIndexStatusSchema,
  type ChapterDocumentIndexStatus,
  type IndexChapterDocumentChapter,
  type IndexChapterDocumentRequest,
} from "@charan-interiors/contracts";
import { authenticatedChatFetch } from "../../../app/api/chatApi";

const SAFE_DOCUMENT_ID = /^[a-zA-Z0-9._:-]{1,200}$/;
const MAX_INDEX_PAGES = 1_000;
const MAX_PAGE_CHARS = 25_000;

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

export async function indexChapterDocumentFromPdf(params: {
  pdfUrl: string;
  documentId: string;
  documentTitle: string;
  totalPages: number;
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

  const endPage = Math.max(1, Math.min(MAX_INDEX_PAGES, Math.floor(params.totalPages || 1)));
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

  try {
    const response = await authenticatedChatFetch(
      `/api/documents/${encodeURIComponent(safeId)}/index-chapters`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: params.signal,
      },
      params.userId
    );
    if (!response.ok) return null;
    const parsed = ChapterDocumentIndexStatusSchema.safeParse(await response.json());
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
