import type {
  ParsedPdfResult,
  PdfChapter,
  ReceiptRow,
  SaveChapterCorrectionRequest,
  SaveChapterCorrectionResponse,
  SegmentCorrectionMetadata,
  SegmentType,
  UncertainBoundary,
  UploadedPhoto,
} from "@charan-interiors/contracts";
import {
  GetChapterCorrectionResponseSchema,
  normalizeChapterNumber,
  sortChapterItems,
} from "@charan-interiors/contracts";
import { getSupabaseAccessToken } from "../../../app/integrations/supabaseAuth";

export interface DocumentChapterTarget {
  photoId?: string;
  docIndex?: number;
  photoIndex?: number;
}

const VALID_SEGMENT_TYPES = new Set<SegmentType>([
  "front_matter",
  "part",
  "chapter",
  "back_matter",
  "other",
]);

function toSegmentType(rawType?: string | null): SegmentType {
  return rawType && VALID_SEGMENT_TYPES.has(rawType as SegmentType)
    ? (rawType as SegmentType)
    : "chapter";
}

function toSectionType(segType: SegmentType): PdfChapter["section_type"] {
  if (segType === "front_matter") return "front_matter";
  if (segType === "back_matter") return "back_matter";
  return "chapter";
}

export interface RemainingPhotoDescriptor {
  id: string;
  globalIndex: number;
  docIndex: number;
  previousGlobalIndex?: number;
  previousDocIndex?: number;
}

/**
 * Removes rows belonging to a removed file and reindexes remaining rows/photo references cleanly.
 */
export function removeDocumentRows(
  rows: ReceiptRow[],
  removed: DocumentChapterTarget,
  remainingPhotos: RemainingPhotoDescriptor[]
): ReceiptRow[] {
  if (remainingPhotos.length === 0) return [];

  const surviving = rows.filter((r) => !rowMatchesDocument(r, removed));
  const byPhotoId = new Map<string, RemainingPhotoDescriptor>();
  const byPrevDocIndex = new Map<number, RemainingPhotoDescriptor>();
  const byPrevGlobalIndex = new Map<number, RemainingPhotoDescriptor>();

  for (const photo of remainingPhotos) {
    byPhotoId.set(photo.id, photo);
    if (photo.previousDocIndex !== undefined) {
      byPrevDocIndex.set(photo.previousDocIndex, photo);
    }
    if (photo.previousGlobalIndex !== undefined) {
      byPrevGlobalIndex.set(photo.previousGlobalIndex, photo);
    }
  }

  const oldRowToNewRow = new Map<number, number>();
  const reindexed = surviving.map((r, idx) => {
    const newRowNum = idx + 1;
    oldRowToNewRow.set(r.row, newRowNum);
    const matchedPhoto =
      (r.source_photo_id ? byPhotoId.get(r.source_photo_id) : undefined) ??
      (r.doc_index !== undefined ? byPrevDocIndex.get(r.doc_index) : undefined) ??
      byPrevGlobalIndex.get(r.photo_index);

    return {
      ...r,
      row: newRowNum,
      ...(matchedPhoto
        ? {
            photo_index: matchedPhoto.globalIndex,
            doc_index: matchedPhoto.docIndex,
          }
        : {}),
    };
  });

  return reindexed.map((r) => ({
    ...r,
    duplicate_of:
      r.duplicate_of != null ? (oldRowToNewRow.get(r.duplicate_of) ?? null) : r.duplicate_of,
  }));
}

/**
 * Matches a row against a specific uploaded document without leaking across multi-PDF sessions.
 */
export function rowMatchesDocument(
  row: Pick<ReceiptRow, "source_photo_id" | "doc_index" | "photo_index">,
  target: DocumentChapterTarget
): boolean {
  if (target.photoId && row.source_photo_id) {
    return row.source_photo_id === target.photoId;
  }
  if (target.docIndex !== undefined && row.doc_index !== undefined) {
    return row.doc_index === target.docIndex;
  }
  if (target.photoIndex !== undefined) {
    return row.photo_index === target.photoIndex;
  }
  return false;
}

/**
 * Converts a single document's chapter rows into SegmentCorrectionMetadata,
 * preserving existing segment IDs and structural segment types.
 */
export function segmentsFromChapterRows(rows: readonly ReceiptRow[]): SegmentCorrectionMetadata[] {
  return rows.map((r, idx) => ({
    id: r.segment_id?.trim() || `seg_${idx + 1}`,
    title: r.chapter_title || r.merchant || `Section ${idx + 1}`,
    segment_type: toSegmentType(r.segment_type ?? r.section_type),
    start_page: r.start_page ?? 1,
    end_page: r.end_page ?? r.start_page ?? 1,
    display_number:
      r.chapter_number !== undefined && r.chapter_number !== null ? String(r.chapter_number) : null,
  }));
}

/**
 * Extracts the immutable machine baseline segments from a ParsedPdfResult.
 */
export function segmentsFromParsedPdf(
  parsedPdf?: ParsedPdfResult | null
): SegmentCorrectionMetadata[] {
  if (!parsedPdf) return [];
  const extractedById = new Map(
    (parsedPdf.extraction_result?.segments ?? []).map((seg) => [seg.id, seg])
  );
  if (parsedPdf.chapters?.length) {
    return parsedPdf.chapters.map((ch, idx) => {
      const id = ch.id?.trim() || `seg_${idx + 1}`;
      const matched = extractedById.get(id);
      return {
        id,
        title: ch.chapter_title || ch.title || `Section ${idx + 1}`,
        segment_type: toSegmentType(ch.segment_type ?? ch.section_type ?? matched?.segment_type),
        start_page: ch.start_page ?? 1,
        end_page: ch.end_page ?? ch.start_page ?? 1,
        display_number:
          matched?.display_number ??
          (ch.chapter_number !== undefined && ch.chapter_number !== null
            ? String(ch.chapter_number)
            : null),
        ...(matched?.start_boundary ? { start_boundary: matched.start_boundary } : {}),
        ...(matched?.end_boundary ? { end_boundary: matched.end_boundary } : {}),
      };
    });
  }
  return (parsedPdf.extraction_result?.segments ?? []).map((seg) => ({
    id: seg.id,
    title: seg.title,
    segment_type: seg.segment_type,
    start_page: seg.start_page,
    end_page: seg.end_page,
    display_number: seg.display_number ?? null,
    start_boundary: seg.start_boundary,
    end_boundary: seg.end_boundary,
  }));
}

/**
 * Applies edited/merged/split/saved segments back to the target document's rows
 * inside AppContext without disturbing any other uploaded documents.
 */
export function applySegmentsToDocumentRows(
  allRows: readonly ReceiptRow[],
  target: DocumentChapterTarget,
  segments: readonly SegmentCorrectionMetadata[],
  fallbackPhoto?: Pick<
    UploadedPhoto,
    | "id"
    | "globalIndex"
    | "docIndex"
    | "name"
    | "displayName"
    | "sourceMeta"
    | "documentHash"
    | "pipelineVersion"
    | "extractionStatus"
    | "extractionConfidence"
    | "uncertainBoundaries"
  >
): ReceiptRow[] {
  if (segments.length === 0) return [...allRows];

  const docRows: ReceiptRow[] = [];
  const otherRows: ReceiptRow[] = [];
  for (const row of allRows) {
    if (rowMatchesDocument(row, target)) {
      docRows.push(row);
    } else {
      otherRows.push(row);
    }
  }

  const template = docRows[0];
  const photoId = template?.source_photo_id ?? target.photoId ?? fallbackPhoto?.id;
  const photoIndex = template?.photo_index ?? target.photoIndex ?? fallbackPhoto?.globalIndex ?? 1;
  const docIndex = template?.doc_index ?? target.docIndex ?? fallbackPhoto?.docIndex ?? photoIndex;
  const docName = template?.doc_name ?? fallbackPhoto?.displayName ?? fallbackPhoto?.name;
  const docTotalPages =
    template?.doc_total_pages ?? segments.reduce((max, seg) => Math.max(max, seg.end_page), 1);

  const rebuiltDocRows: ReceiptRow[] = segments.map((seg, idx) => {
    const exactMatch = docRows.find((r) => r.segment_id === seg.id);
    const overlappingRows = docRows.filter((r) => {
      if (typeof r.start_page !== "number") return false;
      const rEnd = r.end_page ?? r.start_page;
      return rEnd >= seg.start_page && r.start_page <= seg.end_page;
    });
    const sourceRows =
      overlappingRows.length > 0
        ? overlappingRows
        : exactMatch
          ? [exactMatch]
          : docRows[idx]
            ? [docRows[idx]!]
            : template
              ? [template]
              : [];
    const primarySource = exactMatch ?? sourceRows[0] ?? template;

    const mergedTextParts = Array.from(
      new Set(sourceRows.map((r) => (r.extracted_text || r.content || "").trim()).filter(Boolean))
    );
    const mergedContent =
      sourceRows.length > 1 && mergedTextParts.length > 0
        ? mergedTextParts.join("\n\n")
        : (primarySource?.content ?? primarySource?.extracted_text ?? "");
    const mergedExtractedText =
      sourceRows.length > 1 && mergedTextParts.length > 0
        ? mergedTextParts.join("\n\n")
        : (primarySource?.extracted_text ?? primarySource?.content ?? "");

    const mergedSummaryParts = Array.from(
      new Set(sourceRows.map((r) => (r.summary || "").trim()).filter(Boolean))
    );
    const mergedSummary =
      sourceRows.length > 1 && mergedSummaryParts.length > 0
        ? mergedSummaryParts.join(" ")
        : primarySource?.summary;

    const mergedTopics = Array.from(
      new Set(sourceRows.flatMap((r) => r.key_topics ?? []).filter(Boolean))
    );
    const mergedWordCount =
      sourceRows.length > 1
        ? sourceRows.reduce((sum, r) => sum + (r.word_count ?? 0), 0)
        : primarySource?.word_count;

    const chapterNum =
      normalizeChapterNumber(seg.display_number) ??
      normalizeChapterNumber(seg.title) ??
      (seg.segment_type === "front_matter" ? 0 : idx + 1);

    const isScanned = sourceRows.some((r) => Boolean(r.is_scanned));

    return {
      id: `chapter-${photoId || docIndex}-${seg.id}`,
      row: idx + 1,
      photo_index: photoIndex,
      box_2d: primarySource?.box_2d ?? [100, 100, 900, 900],
      merchant: seg.title,
      date: primarySource?.date ?? null,
      time: primarySource?.time ?? null,
      item_count: mergedWordCount ?? primarySource?.item_count ?? null,
      printed_total: primarySource?.printed_total ?? null,
      handwritten_tip: primarySource?.handwritten_tip ?? null,
      final_total: primarySource?.final_total ?? null,
      currency: primarySource?.currency ?? "USD",
      tax: primarySource?.tax ?? null,
      tax_label: primarySource?.tax_label ?? null,
      tax_id_or_vat: primarySource?.tax_id_or_vat ?? null,
      is_tax_invoice: primarySource?.is_tax_invoice ?? null,
      category: primarySource?.category ?? "Other",
      card_last4: primarySource?.card_last4 ?? null,
      confidence: primarySource?.confidence ?? {
        merchant: 0.98,
        date: 1.0,
        printed_total: 1.0,
        handwritten_tip: 1.0,
        currency: 1.0,
        tax: 1.0,
      },
      flags: isScanned
        ? [
            {
              type: "unreadable_field" as const,
              note: "Scanned image-only PDF: plain text unavailable; OCR recommended",
              source: "model" as const,
            },
          ]
        : [],
      duplicate_of: null,
      duplicate_reason: null,
      excluded: false,
      checked: primarySource?.checked ?? false,
      source_meta: primarySource?.source_meta ?? fallbackPhoto?.sourceMeta,
      cost_center:
        primarySource?.cost_center ?? fallbackPhoto?.sourceMeta?.costCenter ?? "Unassigned",
      source_photo_id: photoId,
      receipt_index_in_photo: idx,
      doc_index: docIndex,
      doc_name: docName,
      segment_id: seg.id,
      segment_type: seg.segment_type,
      section_type: toSectionType(seg.segment_type),
      chapter_number: chapterNum,
      chapter_title: seg.title,
      start_page: seg.start_page,
      end_page: seg.end_page,
      doc_total_pages: docTotalPages,
      content: mergedContent,
      extracted_text: mergedExtractedText,
      summary: mergedSummary,
      key_topics: mergedTopics.length > 0 ? mergedTopics : [seg.title],
      word_count: mergedWordCount,
      is_explicit_chapter: seg.segment_type === "chapter" || seg.segment_type === "part",
      is_scanned: isScanned,
      extraction_status: primarySource?.extraction_status ?? fallbackPhoto?.extractionStatus,
      uncertain_boundaries:
        primarySource?.uncertain_boundaries ?? fallbackPhoto?.uncertainBoundaries,
      pipeline_version: primarySource?.pipeline_version ?? fallbackPhoto?.pipelineVersion,
      document_hash: primarySource?.document_hash ?? fallbackPhoto?.documentHash,
      extraction_confidence:
        primarySource?.extraction_confidence ?? fallbackPhoto?.extractionConfidence,
    };
  });

  const combined = [...otherRows, ...rebuiltDocRows];
  return sortChapterItems(combined).map((r, i) => ({ ...r, row: i + 1 }));
}

/**
 * Resolves which row should stay active in ProofPanel after segments are merged/split/reordered.
 */
export function resolveActiveRowAfterSegmentUpdate(
  updatedRows: readonly ReceiptRow[],
  target: DocumentChapterTarget,
  previous?: { segmentId?: string; startPage?: number; row?: number | null } | null
): number | null {
  const docRows = updatedRows.filter((r) => rowMatchesDocument(r, target));
  const pool = docRows.length > 0 ? docRows : updatedRows;
  if (pool.length === 0) return null;

  if (previous?.segmentId) {
    const byId = pool.find((r) => r.segment_id === previous.segmentId);
    if (byId) return byId.row;
  }
  if (typeof previous?.startPage === "number") {
    const byPage = pool.find(
      (r) =>
        typeof r.start_page === "number" &&
        r.start_page <= previous.startPage! &&
        (r.end_page ?? r.start_page) >= previous.startPage!
    );
    if (byPage) return byPage.row;
  }
  if (typeof previous?.row === "number") {
    const exactRow = pool.find((r) => r.row === previous.row);
    if (exactRow) return exactRow.row;
  }
  return pool[0]?.row ?? null;
}

/**
 * Pure predicate: Review chapters state must only be shown for needs_review documents.
 * Documents with auto_accepted (or undefined) must use the existing viewer unchanged.
 */
export function shouldShowChapterReview(status?: string | null): boolean {
  return status === "needs_review";
}

/**
 * Sets the starting page and optional line ID for a segment.
 */
export function setStartPageOrLine(
  segments: SegmentCorrectionMetadata[],
  segmentId: string,
  startPage: number,
  startLineId?: string
): SegmentCorrectionMetadata[] {
  return segments.map((seg) => {
    if (seg.id !== segmentId) return seg;
    const clampedPage = Math.max(1, Math.floor(startPage));
    const clampedEnd = Math.max(clampedPage, seg.end_page);
    return {
      ...seg,
      start_page: clampedPage,
      end_page: clampedEnd,
      start_line_id: startLineId || seg.start_line_id,
      start_boundary: {
        page_index: clampedPage - 1,
        y: seg.start_boundary?.y ?? 0.0,
        line_id: startLineId || seg.start_boundary?.line_id,
      },
    };
  });
}

/**
 * Updates a segment's inclusive page range and keeps its spatial boundaries aligned.
 */
export function setSegmentPageRange(
  segments: SegmentCorrectionMetadata[],
  segmentId: string,
  startPage: number,
  endPage: number,
  totalPages?: number
): SegmentCorrectionMetadata[] {
  if (!Number.isFinite(startPage) || !Number.isFinite(endPage)) return segments;
  const maximum =
    totalPages !== undefined && Number.isFinite(totalPages)
      ? Math.max(1, Math.floor(totalPages))
      : Number.MAX_SAFE_INTEGER;

  return segments.map((seg) => {
    if (seg.id !== segmentId) return seg;
    const nextStart = Math.min(maximum, Math.max(1, Math.floor(startPage)));
    const nextEnd = Math.min(maximum, Math.max(nextStart, Math.floor(endPage)));
    const movedStart = nextStart !== seg.start_page;
    const movedEnd = nextEnd !== seg.end_page;

    return {
      ...seg,
      start_page: nextStart,
      end_page: nextEnd,
      start_line_id: movedStart ? undefined : seg.start_line_id,
      end_line_id: movedEnd ? undefined : seg.end_line_id,
      start_boundary: {
        page_index: nextStart - 1,
        y: movedStart ? 0.0 : (seg.start_boundary?.y ?? 0.0),
        line_id: movedStart ? undefined : (seg.start_boundary?.line_id ?? seg.start_line_id),
      },
      end_boundary: {
        page_index: nextEnd - 1,
        y: movedEnd ? 1.0 : (seg.end_boundary?.y ?? 1.0),
        line_id: movedEnd ? undefined : (seg.end_boundary?.line_id ?? seg.end_line_id),
      },
    };
  });
}

/**
 * Changes the structural classification of a segment.
 */
export function changeSegmentType(
  segments: SegmentCorrectionMetadata[],
  segmentId: string,
  newType: SegmentCorrectionMetadata["segment_type"]
): SegmentCorrectionMetadata[] {
  return segments.map((seg) => (seg.id === segmentId ? { ...seg, segment_type: newType } : seg));
}

/**
 * Renames a segment.
 */
export function renameSegment(
  segments: SegmentCorrectionMetadata[],
  segmentId: string,
  newTitle: string
): SegmentCorrectionMetadata[] {
  return segments.map((seg) => (seg.id === segmentId ? { ...seg, title: newTitle } : seg));
}

/**
 * Merges a segment with its immediate successor.
 */
export function mergeAdjacentSegments(
  segments: SegmentCorrectionMetadata[],
  firstSegmentId: string
): SegmentCorrectionMetadata[] {
  const index = segments.findIndex((s) => s.id === firstSegmentId);
  if (index === -1 || index >= segments.length - 1) {
    return segments;
  }

  const first = segments[index]!;
  const second = segments[index + 1]!;

  const merged: SegmentCorrectionMetadata = {
    id: first.id,
    title: `${first.title} & ${second.title}`,
    segment_type: first.segment_type,
    start_page: Math.min(first.start_page, second.start_page),
    end_page: Math.max(first.end_page, second.end_page),
    display_number: first.display_number,
    start_line_id: first.start_line_id,
    end_line_id: second.end_line_id,
    start_boundary: first.start_boundary,
    end_boundary: second.end_boundary,
  };

  return [...segments.slice(0, index), merged, ...segments.slice(index + 2)];
}

/**
 * Splits a segment into two at a specified page boundary.
 */
export function splitSegment(
  segments: SegmentCorrectionMetadata[],
  segmentId: string,
  splitPage: number,
  splitTitle?: string
): SegmentCorrectionMetadata[] {
  const index = segments.findIndex((s) => s.id === segmentId);
  if (index === -1) return segments;

  const target = segments[index]!;
  if (splitPage <= target.start_page || splitPage > target.end_page) {
    return segments;
  }

  const part1: SegmentCorrectionMetadata = {
    ...target,
    end_page: splitPage - 1,
    end_boundary: {
      page_index: splitPage - 2,
      y: 1.0,
    },
  };

  const title2 = splitTitle?.trim() || `${target.title} (Part 2)`;
  const splitIdBase = `${target.id}_split_${splitPage}`;
  const existingIds = new Set(segments.map((segment) => segment.id));
  let splitId = splitIdBase;
  let suffix = 2;
  while (existingIds.has(splitId)) {
    splitId = `${splitIdBase}_${suffix}`;
    suffix += 1;
  }
  const part2: SegmentCorrectionMetadata = {
    id: splitId,
    title: title2,
    segment_type: target.segment_type,
    start_page: splitPage,
    end_page: target.end_page,
    display_number: null,
    start_boundary: {
      page_index: splitPage - 1,
      y: 0.0,
    },
    end_boundary: target.end_boundary,
  };

  return [...segments.slice(0, index), part1, part2, ...segments.slice(index + 1)];
}

/**
 * Adds a new segment immediately after `afterSegmentId` (or at the end).
 */
export function addSegmentAfter(
  segments: SegmentCorrectionMetadata[],
  afterSegmentId?: string,
  totalPages?: number | null
): SegmentCorrectionMetadata[] {
  const index = afterSegmentId ? segments.findIndex((s) => s.id === afterSegmentId) : -1;
  const insertAt = index === -1 ? segments.length : index + 1;
  const anchor = insertAt > 0 ? segments[insertAt - 1] : undefined;
  const nextSeg = segments[insertAt];

  let startPage = anchor ? anchor.end_page + 1 : 1;
  if (totalPages && startPage > totalPages) {
    startPage = Math.max(1, totalPages);
  }
  if (nextSeg && startPage > nextSeg.start_page) {
    startPage = anchor ? anchor.end_page : 1;
  }

  let endPage = startPage;
  if (nextSeg && nextSeg.start_page > startPage) {
    endPage = nextSeg.start_page - 1;
  } else if (!nextSeg && totalPages && totalPages >= startPage) {
    endPage = startPage;
  }

  const existingIds = new Set(segments.map((segment) => segment.id));
  let candidateId = `seg_custom_${segments.length + 1}`;
  let suffix = segments.length + 2;
  while (existingIds.has(candidateId)) {
    candidateId = `seg_custom_${suffix}`;
    suffix += 1;
  }

  const created: SegmentCorrectionMetadata = {
    id: candidateId,
    title: `Chapter ${segments.length + 1}`,
    segment_type: anchor?.segment_type || "chapter",
    start_page: startPage,
    end_page: Math.max(startPage, endPage),
    display_number: null,
  };

  return [...segments.slice(0, insertAt), created, ...segments.slice(insertAt)];
}

/**
 * Removes a segment when more than one segment exists.
 */
export function deleteSegment(
  segments: SegmentCorrectionMetadata[],
  segmentId: string
): SegmentCorrectionMetadata[] {
  if (segments.length <= 1) return segments;
  return segments.filter((segment) => segment.id !== segmentId);
}

/**
 * Validates segment titles, page bounds, and ascending non-overlapping ranges.
 */
export function validateSegmentsForReview(
  segments: SegmentCorrectionMetadata[],
  totalPages?: number | null
): string | null {
  if (segments.length === 0) {
    return "At least one chapter segment is required.";
  }

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]!;
    if (!seg.title.trim()) {
      return `Chapter ${i + 1} cannot have an empty title.`;
    }
    if (!Number.isInteger(seg.start_page) || seg.start_page < 1) {
      return `"${seg.title.trim()}" must start on page 1 or higher.`;
    }
    if (!Number.isInteger(seg.end_page) || seg.end_page < seg.start_page) {
      return `"${seg.title.trim()}" has an invalid page range (${seg.start_page}–${seg.end_page}).`;
    }
    if (totalPages && totalPages > 0 && seg.end_page > totalPages) {
      return `"${seg.title.trim()}" ends on page ${seg.end_page}, which exceeds the document length (${totalPages} pages).`;
    }
    if (i > 0) {
      const prev = segments[i - 1]!;
      if (seg.start_page < prev.start_page) {
        return `"${seg.title.trim()}" starts on page ${seg.start_page}, before "${prev.title.trim()}" (page ${prev.start_page}).`;
      }
      if (seg.start_page < prev.end_page) {
        return `"${prev.title.trim()}" (pages ${prev.start_page}–${prev.end_page}) overlaps "${seg.title.trim()}" (starts page ${seg.start_page}).`;
      }
    }
  }

  return null;
}

/**
 * Computes a deterministic idempotency key so retries/double-clicks reuse the same key.
 */
export function computeCorrectionIdempotencyKey(params: {
  documentHash: string;
  pipelineVersion: string;
  version: number;
  userSegments: SegmentCorrectionMetadata[];
  approvedAsIs?: boolean;
}): string {
  const canonical = JSON.stringify({
    d: params.documentHash,
    p: params.pipelineVersion,
    v: params.version,
    a: Boolean(params.approvedAsIs),
    s: params.userSegments.map((s) => [
      s.id,
      s.title.trim(),
      s.segment_type,
      s.start_page,
      s.end_page,
      s.display_number ?? null,
    ]),
  });
  let hash = 2166136261;
  for (let i = 0; i < canonical.length; i++) {
    hash ^= canonical.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const digest = (hash >>> 0).toString(16).padStart(8, "0");
  return `corr_${params.documentHash.slice(0, 16)}_v${params.version}_${digest}`;
}

export interface SubmitChapterCorrectionParams {
  documentHash: string;
  pipelineVersion: string;
  version: number;
  machineSegments: SegmentCorrectionMetadata[];
  userSegments: SegmentCorrectionMetadata[];
  wasAutoAccepted: boolean;
  approvedAsIs?: boolean;
}

export interface SavedChapterCorrection {
  version: number;
  userSegments: SegmentCorrectionMetadata[];
}

export async function getSavedChapterCorrection(
  documentHash: string,
  pipelineVersion: string,
  getAccessToken: typeof getSupabaseAccessToken = getSupabaseAccessToken,
  fetcher: typeof fetch = fetch
): Promise<SavedChapterCorrection | null> {
  const accessToken = await getAccessToken();
  if (!accessToken) return null;

  const query = new URLSearchParams({
    document_hash: documentHash,
    pipeline_version: pipelineVersion,
  });
  const response = await fetcher(`/api/chapter-corrections?${query.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(
      (errorBody as { error?: string })?.error ||
        `Failed to load saved chapter corrections (HTTP ${response.status})`
    );
  }

  const result = GetChapterCorrectionResponseSchema.parse(await response.json());
  return result.correction
    ? { version: result.correction.version, userSegments: result.correction.user_segments }
    : null;
}

/**
 * Submits chapter corrections or one-click approval to the backend API.
 */
export async function submitChapterCorrection(
  params: SubmitChapterCorrectionParams,
  getAccessToken: typeof getSupabaseAccessToken = getSupabaseAccessToken,
  fetcher: typeof fetch = fetch
): Promise<SaveChapterCorrectionResponse> {
  const accessToken = await getAccessToken();
  if (!accessToken) {
    throw new Error("Sign in to save chapter corrections.");
  }

  const idempotencyKey = computeCorrectionIdempotencyKey({
    documentHash: params.documentHash,
    pipelineVersion: params.pipelineVersion,
    version: params.version,
    userSegments: params.userSegments,
    approvedAsIs: params.approvedAsIs,
  });

  const payload: SaveChapterCorrectionRequest = {
    document_hash: params.documentHash,
    pipeline_version: params.pipelineVersion,
    version: params.version,
    idempotency_key: idempotencyKey,
    was_auto_accepted: params.wasAutoAccepted,
    machine_output: { segments: params.machineSegments },
    user_output: { segments: params.userSegments },
    approved_as_is: Boolean(params.approvedAsIs),
  };

  const response = await fetcher("/api/chapter-corrections", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(
      (errorBody as { error?: string })?.error ||
        `Failed to submit chapter correction (HTTP ${response.status})`
    );
  }

  return (await response.json()) as SaveChapterCorrectionResponse;
}

export interface SummarizedReviewNote {
  pageNumber: number;
  label: string;
  rawReasons: string[];
}

function truncateQuoteTitle(raw: string, maxLen = 34): string {
  const cleaned = raw.replace(/\s+/g, " ").trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
}

export function formatReviewNoteReason(reason: string): string {
  const trimmed = reason.trim();
  const tocMatch = trimmed.match(/^TOC entry '([^']+)' could not be matched/i);
  if (tocMatch?.[1]) {
    return `Check heading "${truncateQuoteTitle(tocMatch[1])}"`;
  }
  const noHeadingMatch = trimmed.match(/^Boundary '([^']+)' has no verified heading line/i);
  if (noHeadingMatch?.[1]) {
    return `Heading unverified for "${truncateQuoteTitle(noHeadingMatch[1])}"`;
  }
  if (/^(?:Non-monotonic boundary order|Out-of-order boundary)/i.test(trimmed)) {
    return "Check chapter order";
  }
  const shortMatch = trimmed.match(/^Chapter '([^']+)' spans only (?:0|1) page\(s\)/i);
  if (shortMatch?.[1]) {
    return `Very short section "${truncateQuoteTitle(shortMatch[1])}"`;
  }
  const dupMatch = trimmed.match(/^Duplicate boundary title '([^']+)'/i);
  if (dupMatch?.[1]) {
    return `Duplicate title "${truncateQuoteTitle(dupMatch[1])}"`;
  }
  if (/^First chapter starts at page \d+ before detected TOC/i.test(trimmed)) {
    return "Starts before table of contents";
  }
  return trimmed.replace(/\s+\(p\d+\)/gi, "").replace(/\bpage 0\b/gi, "page 1");
}

export function summarizeReviewNotes(
  uncertainBoundaries: readonly UncertainBoundary[]
): SummarizedReviewNote[] {
  const byPage = new Map<number, { labels: string[]; rawReasons: string[] }>();
  for (const ub of uncertainBoundaries) {
    const pageNumber = Math.max(1, Math.floor(ub.boundary?.page_index ?? 0) + 1);
    const label = formatReviewNoteReason(ub.reason);
    const entry = byPage.get(pageNumber) ?? { labels: [], rawReasons: [] };
    if (!entry.rawReasons.includes(ub.reason)) {
      entry.rawReasons.push(ub.reason);
    }
    if (!entry.labels.includes(label)) {
      entry.labels.push(label);
    }
    byPage.set(pageNumber, entry);
  }

  return Array.from(byPage.entries())
    .sort(([a], [b]) => a - b)
    .map(([pageNumber, entry]) => ({
      pageNumber,
      label: entry.labels[0] ?? `Check page ${pageNumber}`,
      rawReasons: entry.rawReasons,
    }));
}

export interface AutoMergeSubheadingsResult {
  segments: SegmentCorrectionMetadata[];
  mergedCount: number;
}

const EXPLICIT_CHAPTER_OR_PART_RE =
  /^(?:chapter|ch\.?|part|unit|module|section|appendix|prologue|epilogue|preface|foreword|introduction|table of contents|contents|bibliography|references|glossary|index)\b/i;

function isExplicitStructuralBoundary(seg: SegmentCorrectionMetadata): boolean {
  if (seg.segment_type === "part" || seg.segment_type === "back_matter") {
    return true;
  }
  const title = seg.title.trim();
  if (!title) return false;
  return EXPLICIT_CHAPTER_OR_PART_RE.test(title);
}

function isCoverClusterCandidate(seg: SegmentCorrectionMetadata): boolean {
  return (
    seg.start_page === 1 &&
    seg.end_page === 1 &&
    seg.segment_type !== "part" &&
    seg.segment_type !== "back_matter" &&
    !EXPLICIT_CHAPTER_OR_PART_RE.test(seg.title.trim())
  );
}

/**
 * Collapses consecutive page-1 cover lines into a single Front Matter entry and merges
 * same-page or single-page non-chapter micro-entries into their preceding parent chapter.
 * Pure & idempotent: returns the merged list plus the number of collapsed entries.
 */
export function autoMergeSubheadingSegments(
  segments: readonly SegmentCorrectionMetadata[]
): AutoMergeSubheadingsResult {
  if (segments.length <= 1) {
    return { segments: [...segments], mergedCount: 0 };
  }

  const result: SegmentCorrectionMetadata[] = [];
  let mergedCount = 0;

  // Step 1: Collapse leading page-1 cover cluster (2+ page-1 non-chapter lines) into Front Matter.
  let idx = 0;
  let coverEndIdx = 0;
  while (coverEndIdx < segments.length && isCoverClusterCandidate(segments[coverEndIdx]!)) {
    coverEndIdx += 1;
  }
  if (coverEndIdx >= 2) {
    const first = segments[0]!;
    const last = segments[coverEndIdx - 1]!;
    result.push({
      ...first,
      title: "Front Matter",
      segment_type: "front_matter",
      start_page: 1,
      end_page: Math.max(1, last.end_page),
      display_number: null,
      ...(last.end_boundary ? { end_boundary: last.end_boundary } : {}),
    });
    mergedCount += coverEndIdx - 1;
    idx = coverEndIdx;
  }

  // Step 2: Merge same-page or single-page micro-entries into their preceding parent chapter.
  for (; idx < segments.length; idx += 1) {
    const seg = segments[idx]!;
    const prev = result[result.length - 1];
    if (!prev) {
      result.push({ ...seg });
      continue;
    }

    const isSamePage =
      seg.start_page === prev.start_page ||
      (seg.start_page === prev.end_page && seg.end_page === seg.start_page);
    const isSinglePageMicro =
      seg.start_page === seg.end_page &&
      prev.segment_type === "chapter" &&
      seg.segment_type === "chapter" &&
      !isExplicitStructuralBoundary(seg);

    const shouldMergeIntoPrev =
      !isExplicitStructuralBoundary(seg) &&
      seg.segment_type !== "front_matter" &&
      (isSamePage || isSinglePageMicro);

    if (shouldMergeIntoPrev) {
      const nextEndPage = Math.max(prev.end_page, seg.end_page);
      result[result.length - 1] = {
        ...prev,
        end_page: nextEndPage,
        ...(seg.end_boundary ? { end_boundary: seg.end_boundary } : {}),
      };
      mergedCount += 1;
    } else {
      result.push({ ...seg });
    }
  }

  return { segments: result, mergedCount };
}
