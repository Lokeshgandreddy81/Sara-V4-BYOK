/** A page of a document. Text without pages is page 1. */
export interface DocumentPage {
  pageNumber: number;
  text: string;
}

const PAGE_MARKER_RE = /^--- Page (\d+) ---$/gm;

/** The same text always looks the same, whether it was just sent or comes from the store. */
function tidy(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * The pages that have text. PDF text arrives from the browser with a `--- Page N ---` line before
 * each page.
 */
export function splitDocumentPages(content: string): DocumentPage[] {
  const markers = [...content.matchAll(PAGE_MARKER_RE)];
  const pages = markers.length
    ? markers.map((marker, index) => ({
        pageNumber: Number(marker[1]),
        text: tidy(content.slice(marker.index + marker[0].length, markers[index + 1]?.index)),
      }))
    : [{ pageNumber: 1, text: tidy(content) }];
  return pages.filter(({ text }) => text);
}

/** The opposite of `splitDocumentPages`. */
export function joinDocumentPages(pages: readonly DocumentPage[]): string {
  if (pages.length === 1 && pages[0]!.pageNumber === 1) return pages[0]!.text;
  return pages.map(({ pageNumber, text }) => `--- Page ${pageNumber} ---\n${text}`).join("\n\n");
}

const CHUNK_CHARS = 1_600;
const CHUNK_OVERLAP_CHARS = 240;

/** Splits a page into pieces that overlap, so that no sentence is lost between two of them. */
export function chunkPageText(text: string): string[] {
  const normalized = tidy(text);
  if (!normalized) return [];

  const chunks: string[] = [];
  let cursor = 0;
  while (cursor < normalized.length) {
    let end = Math.min(normalized.length, cursor + CHUNK_CHARS);
    if (end < normalized.length) {
      const earliest = cursor + CHUNK_CHARS * 0.5;
      const paragraphBreak = normalized.lastIndexOf("\n\n", end);
      const sentenceBreak = normalized.lastIndexOf(". ", end);
      const spaceBreak = normalized.lastIndexOf(" ", end);
      if (paragraphBreak > earliest) end = paragraphBreak;
      else if (sentenceBreak > earliest) end = sentenceBreak + 1;
      else if (spaceBreak > earliest) end = spaceBreak;
    }
    const slice = normalized.slice(cursor, end).trim();
    if (slice) chunks.push(slice);
    if (end >= normalized.length) break;
    cursor = Math.max(end - CHUNK_OVERLAP_CHARS, cursor + 1);
  }
  return chunks;
}

/** A stored piece without the line that names its document and page for the search. */
export function withoutContextLine(chunk: string): string {
  return chunk.startsWith("[Context: ") ? chunk.slice(chunk.indexOf("\n") + 1) : chunk;
}

/** Shorter matches between two pieces are chance, not overlap. */
const MIN_OVERLAP_CHARS = 20;

/** Puts the pieces of one page together again. */
export function joinChunks(chunks: readonly string[]): string {
  return chunks.map(withoutContextLine).reduce((text, piece) => {
    let shared = Math.min(CHUNK_OVERLAP_CHARS, text.length, piece.length);
    while (shared >= MIN_OVERLAP_CHARS && !text.endsWith(piece.slice(0, shared))) shared -= 1;
    return shared >= MIN_OVERLAP_CHARS ? text + piece.slice(shared) : `${text}\n${piece}`;
  });
}
