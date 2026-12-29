import React, { useEffect, useMemo, useRef, useState } from "react";
import { BookOpenCheck, Minus, PanelLeftOpen, Plus } from "lucide-react";
import { PDFDocument } from "pdf-lib";
import type {
  ComputedRow,
  ReceiptCategory,
  ReceiptRow,
  UploadedPhoto,
  UncertainBoundary,
  SegmentCorrectionMetadata,
} from "@charan-interiors/contracts";
import {
  clearResolvedModelFlags,
  formatCurrencyAmount,
  formatDisplayTitle,
  getCurrencySymbol,
  isChapterItem,
  isCrossDocumentPair,
  normalizeChapterNumber,
  sortChapterItems,
  splitDocumentName,
  stripChapterNumberPrefix,
} from "../services/engine";
import { RollingNumber } from "../../../app/components/MotionPrimitives";
import { usePrefersReducedMotion } from "../../../app/hooks/usePrefersReducedMotion";
import { PdfCanvasPages } from "./PdfCanvasPages";
import { ChapterChatPanel, type ChapterChatMessage } from "./ChapterChatPanel";
import { ChapterReviewPanel } from "./ChapterReviewPanel";
import {
  segmentsFromChapterRows,
  segmentsFromParsedPdf,
  shouldShowChapterReview,
} from "../services/chapterReviewOps";
import { COST_CENTER_OPTIONS } from "../data/costCenters";
import {
  getCachedPdfDocument,
  setCachedPdfDocument,
  getCachedSlicedBlob,
  setCachedSlicedBlob,
} from "../services/documentCache";

interface ProofPanelProps {
  row: ComputedRow;
  allRowsInPhoto: ComputedRow[];
  navigableRows?: ComputedRow[];
  allRows?: ComputedRow[];
  photo: UploadedPhoto | undefined;
  mainCurrency: string;
  phase: "entering" | "active" | "exiting";
  isSidebarOpen?: boolean;
  onOpenSidebar?: () => void;
  onOpenProviders?: () => void;
  onSelectRow: (rowNumber: number) => void;
  onUpdateRow: (rowNumber: number, updater: (prev: ReceiptRow) => ReceiptRow) => void;
  onReplaceDocumentChapters?: (segments: readonly SegmentCorrectionMetadata[]) => void;
  onClose: () => void;
  onAddFiles?: () => void;
  onExportCsv?: () => void;
  exportSweeping?: boolean;
  onNewPile?: () => void;
  extractionStatus?: string | undefined;
  uncertainBoundaries?: UncertainBoundary[] | undefined;
  pipelineVersion?: string | undefined;
  documentHash?: string | undefined;
  confidence?: number | undefined;
  footerToggle?: React.ReactNode;
  preferredModel?: string | undefined;
  initialCitationRequest?: { pageNumber: number; requestId: number } | null;
  onConsumeInitialCitation?: () => void;
  onStudyFlashcards?: ((prompt: string) => void) | undefined;
}

const CATEGORIES: ReceiptCategory[] = ["Meals", "Travel", "Lodging", "Office", "Other"];

async function createDocumentChatStorageId(
  photo: UploadedPhoto | undefined,
  documentHash?: string
): Promise<string> {
  const hash = documentHash || photo?.documentHash;
  if (hash) return hash;
  const file = photo?.file;
  if (!file) return photo?.id ?? "document";
  const sampleSize = 64 * 1024;
  const [head, tail] = await Promise.all([
    file.slice(0, sampleSize).arrayBuffer(),
    file.slice(Math.max(0, file.size - sampleSize)).arrayBuffer(),
  ]);
  const sizeHeader = new TextEncoder().encode(`size:${file.size}\n`);
  const data = new Uint8Array(sizeHeader.length + head.byteLength + tail.byteLength);
  data.set(sizeHeader);
  data.set(new Uint8Array(head), sizeHeader.length);
  data.set(new Uint8Array(tail), sizeHeader.length + head.byteLength);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// Document-level parsed PDFDocument cache to avoid re-parsing multi-MB PDFs on every chapter click

function formatChapterLabel(chapter: ComputedRow, fallbackNumber: number): string {
  const rawTitle =
    chapter.chapter_title ??
    chapter.merchant ??
    `Chapter ${chapter.chapter_number ?? fallbackNumber}`;
  const titleNumber = /^(?:chapter|chap\.?|ch\.?|section|sec\.?)\s/i.test(rawTitle)
    ? normalizeChapterNumber(rawTitle)
    : null;
  const chapterNumber = chapter.chapter_number ?? titleNumber ?? fallbackNumber;
  const stripped = stripChapterNumberPrefix(rawTitle, titleNumber ?? chapterNumber);
  const cleanTitle = formatDisplayTitle(stripped);

  if (!cleanTitle || cleanTitle.toLowerCase() === `chapter ${chapterNumber}`.toLowerCase()) {
    return `Chapter ${chapterNumber}`;
  }
  if (cleanTitle.toLowerCase().startsWith("chapter")) return cleanTitle;
  return `Chapter ${chapterNumber}: ${cleanTitle}`;
}

export const ProofPanel: React.FC<ProofPanelProps> = ({
  row,
  allRowsInPhoto,
  navigableRows = [],
  allRows = [],
  photo,
  mainCurrency,
  phase,
  isSidebarOpen = true,
  onOpenSidebar,
  onOpenProviders,
  onSelectRow,
  onUpdateRow,
  onReplaceDocumentChapters,
  onClose,
  onAddFiles,
  onExportCsv,
  exportSweeping = false,
  onNewPile,
  extractionStatus,
  uncertainBoundaries,
  pipelineVersion,
  documentHash,
  confidence,
  footerToggle,
  preferredModel,
  initialCitationRequest = null,
  onConsumeInitialCitation,
  onStudyFlashcards,
}) => {
  const reducedMotion = usePrefersReducedMotion();
  const reviewDocumentIdentity = `${photo?.id ?? "document"}:${documentHash || ""}`;
  const autoOpenReview = shouldShowChapterReview(extractionStatus);
  const [reviewVisibility, setReviewVisibility] = useState({
    documentIdentity: reviewDocumentIdentity,
    isOpen: autoOpenReview,
  });
  useEffect(() => {
    setReviewVisibility({ documentIdentity: reviewDocumentIdentity, isOpen: autoOpenReview });
  }, [reviewDocumentIdentity, autoOpenReview]);

  const reviewInitialSegments: SegmentCorrectionMetadata[] = useMemo(
    () => segmentsFromChapterRows(allRowsInPhoto),
    [allRowsInPhoto]
  );

  const reviewMachineSegments: SegmentCorrectionMetadata[] = useMemo(() => {
    const parsedSegments = segmentsFromParsedPdf(photo?.extractionResult);
    return parsedSegments.length > 0 ? parsedSegments : reviewInitialSegments;
  }, [photo?.extractionResult, reviewInitialSegments]);

  const isReviewOpen =
    reviewVisibility.documentIdentity !== reviewDocumentIdentity
      ? autoOpenReview
      : reviewVisibility.isOpen;
  const isChapter =
    row.chapter_number !== undefined ||
    row.start_page !== undefined ||
    Boolean(row.content) ||
    Boolean(row.extracted_text) ||
    Boolean(row.chapter_title) ||
    isChapterItem(row);
  const canReviewChapters =
    (isChapter ||
      Boolean(photo?.mimeType === "application/pdf") ||
      Boolean(photo?.name?.toLowerCase().endsWith(".pdf"))) &&
    reviewInitialSegments.length > 0;
  const showReview = canReviewChapters && isReviewOpen;
  const toggleChapterReview = () => {
    setReviewVisibility({ documentIdentity: reviewDocumentIdentity, isOpen: !isReviewOpen });
  };

  const [stage, setStage] = useState<number>(reducedMotion ? 5 : 0);
  const [zoomToBox, setZoomToBox] = useState<boolean>(true);
  const imageContainerRef = useRef<HTMLDivElement | null>(null);
  const [draggingCorner, setDraggingCorner] = useState<"nw" | "ne" | "sw" | "se" | null>(null);
  const frozenCameraRef = useRef<{
    scale: number;
    panX: number;
    panY: number;
  } | null>(null);
  const [chapterPdfUrl, setChapterPdfUrl] = useState<string | null>(null);
  const [chapterAspect, setChapterAspect] = useState<number | null>(null);
  const [chapterZoom, setChapterZoom] = useState(() =>
    typeof window !== "undefined" && window.matchMedia("(max-width: 1023px)").matches ? 1.2 : 1
  );
  const hasManualChapterZoomRef = useRef(false);
  const [sliceFailed, setSliceFailed] = useState<boolean>(false);
  const canvasAreaRef = useRef<HTMLDivElement | null>(null);
  const chapterSplitContainerRef = useRef<HTMLDivElement | null>(null);
  const [isDesktopSplit, setIsDesktopSplit] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(min-width: 768px)").matches : true
  );
  const [chapterChatWidthPct, setChapterChatWidthPct] = useState<number>(() => {
    if (typeof window === "undefined") return 38;
    const raw = window.localStorage.getItem("sara:chapters:chatPanelWidthPct");
    const parsed = raw ? Number(raw) : NaN;
    return Number.isFinite(parsed) && parsed >= 28 && parsed <= 72 ? parsed : 38;
  });
  const [isResizingChapterSplit, setIsResizingChapterSplit] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mql = window.matchMedia("(min-width: 768px)");
    const update = () => setIsDesktopSplit(mql.matches);
    update();
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem("sara:chapters:chatPanelWidthPct", String(chapterChatWidthPct));
    } catch {
      // Ignore storage quota errors.
    }
  }, [chapterChatWidthPct]);

  useEffect(() => {
    if (!isResizingChapterSplit) return;
    const handlePointerMove = (event: PointerEvent) => {
      const container = chapterSplitContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      const rightPct = ((rect.right - event.clientX) / rect.width) * 100;
      const clamped = Math.min(72, Math.max(28, Math.round(rightPct * 10) / 10));
      setChapterChatWidthPct(clamped);
    };
    const stopResizing = () => setIsResizingChapterSplit(false);
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", stopResizing);
    window.addEventListener("pointercancel", stopResizing);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", stopResizing);
      window.removeEventListener("pointercancel", stopResizing);
    };
  }, [isResizingChapterSplit]);
  const [chapterChatHistory, setChapterChatHistory] = useState<
    Record<string, ChapterChatMessage[]>
  >({});
  const [documentChatStorageId, setDocumentChatStorageId] = useState("");
  const [reviewPreviewRange, setReviewPreviewRange] = useState<{
    startPage: number;
    endPage: number;
  } | null>(null);
  const [citationPage, setCitationPage] = useState<number | undefined>();
  const [citationRequestId, setCitationRequestId] = useState(0);
  const pendingCrossChapterCitationRef = useRef<{ row: number; pageNumber: number } | null>(null);
  const handledInitialCitationIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (!initialCitationRequest) return;
    if (handledInitialCitationIdRef.current === initialCitationRequest.requestId) return;
    handledInitialCitationIdRef.current = initialCitationRequest.requestId;
    const { pageNumber } = initialCitationRequest;
    const currentStart = row.start_page ?? 1;
    const currentEnd = row.end_page ?? currentStart;
    if (pageNumber >= currentStart && pageNumber <= currentEnd) {
      setCitationPage(pageNumber);
      setCitationRequestId((current) => current + 1);
      onConsumeInitialCitation?.();
      return;
    }
    const targetRow = allRowsInPhoto.find((candidate) => {
      const start = candidate.start_page ?? 1;
      const end = candidate.end_page ?? start;
      return pageNumber >= start && pageNumber <= end;
    });
    if (targetRow) {
      pendingCrossChapterCitationRef.current = { row: targetRow.row, pageNumber };
      onSelectRow(targetRow.row);
      onConsumeInitialCitation?.();
    } else {
      setCitationPage(pageNumber);
      setCitationRequestId((current) => current + 1);
      onConsumeInitialCitation?.();
    }
  }, [
    allRowsInPhoto,
    initialCitationRequest,
    onConsumeInitialCitation,
    onSelectRow,
    row.end_page,
    row.start_page,
  ]);
  const stableChapterIdentity =
    row.segment_id ||
    (typeof row.receipt_index_in_photo === "number"
      ? `idx-${row.receipt_index_in_photo}`
      : `row-${row.row}`);
  const chapterChatKey = `${photo?.id ?? "document"}:${stableChapterIdentity}`;

  useEffect(() => {
    let cancelled = false;
    setDocumentChatStorageId("");
    void createDocumentChatStorageId(photo, documentHash)
      .then((id) => {
        if (!cancelled) setDocumentChatStorageId(id);
      })
      .catch(() => {
        if (!cancelled) setDocumentChatStorageId(photo?.id ?? "document");
      });
    return () => {
      cancelled = true;
    };
  }, [photo?.id, photo?.file, photo?.documentHash, documentHash]);

  useEffect(() => {
    const compactViewport = window.matchMedia("(max-width: 1023px)");
    const syncDefaultZoom = (event: MediaQueryListEvent | MediaQueryList) => {
      if (!hasManualChapterZoomRef.current) setChapterZoom(event.matches ? 1.2 : 1);
    };
    syncDefaultZoom(compactViewport);
    compactViewport.addEventListener("change", syncDefaultZoom);
    return () => compactViewport.removeEventListener("change", syncDefaultZoom);
  }, []);

  const effectivePdfUrl =
    chapterPdfUrl ||
    (photo?.objectUrl
      ? `${photo.objectUrl}#page=${row.start_page ?? 1}`
      : photo?.base64Data
        ? `data:application/pdf;base64,${
            photo.base64Data.includes(",")
              ? photo.base64Data.slice(photo.base64Data.indexOf(",") + 1).trim()
              : photo.base64Data.trim()
          }#page=${row.start_page ?? 1}`
        : null);
  const fullDocumentPdfUrl =
    photo?.objectUrl ||
    (photo?.base64Data
      ? `data:application/pdf;base64,${
          photo.base64Data.includes(",")
            ? photo.base64Data.slice(photo.base64Data.indexOf(",") + 1).trim()
            : photo.base64Data.trim()
        }`
      : null);
  const isBoundedChapterPdf = Boolean(chapterPdfUrl);
  // A sliced chapter blob uses local page numbers; the fallback document uses
  // absolute PDF page numbers.
  const chapterViewFromPage = isBoundedChapterPdf ? 1 : Math.max(1, row.start_page ?? 1);
  const chapterViewToPage = isBoundedChapterPdf
    ? undefined
    : Math.max(chapterViewFromPage, row.end_page ?? row.start_page ?? 1);
  const isReviewPreviewActive = Boolean(showReview && reviewPreviewRange && fullDocumentPdfUrl);
  const previewPdfUrl = isReviewPreviewActive ? fullDocumentPdfUrl : effectivePdfUrl;
  const previewFromPage = isReviewPreviewActive
    ? reviewPreviewRange!.startPage
    : chapterViewFromPage;
  const previewToPage = isReviewPreviewActive ? reviewPreviewRange!.endPage : chapterViewToPage;

  // Reset scroll position to top whenever navigating to a chapter or PDF content updates
  useEffect(() => {
    if (canvasAreaRef.current) {
      canvasAreaRef.current.scrollTop = 0;
    }
  }, [row.row, previewPdfUrl]);

  useEffect(() => {
    setReviewPreviewRange(null);
    const pending = pendingCrossChapterCitationRef.current;
    if (pending && pending.row === row.row) {
      pendingCrossChapterCitationRef.current = null;
      setCitationPage(pending.pageNumber);
      setCitationRequestId((current) => current + 1);
      return;
    }
    setCitationPage(undefined);
  }, [reviewDocumentIdentity, row.row]);

  // Extract only the current chapter's pages (from start_page to end_page) with instant caching
  useEffect(() => {
    let active = true;

    async function sliceChapterPages() {
      if (!isChapter || !photo || (!photo.file && !photo.objectUrl && !photo.base64Data)) {
        setChapterPdfUrl(null);
        setChapterAspect(null);
        return;
      }

      const startPageNum = Math.max(1, row.start_page ?? 1);
      const endPageNum = Math.max(startPageNum, row.end_page ?? row.start_page ?? 1);
      const cacheKey = `${photo.id}_p${startPageNum}_${endPageNum}`;

      // 1. Instant Cache Hit (0ms latency on repeated visits)
      const cached = getCachedSlicedBlob(cacheKey);
      if (cached) {
        setChapterPdfUrl(cached.url);
        setChapterAspect(cached.aspect > 0 ? cached.aspect : null);
        setSliceFailed(false);
        return;
      }

      // Clear previous chapter's sliced URL so stale chapter doesn't linger while slicing
      setChapterPdfUrl(null);
      setSliceFailed(false);
      try {
        // 2. Reuse cached parsed PDFDocument if available
        let srcDoc = getCachedPdfDocument(photo.id);
        if (!srcDoc) {
          let arrayBuffer: ArrayBuffer;
          if (photo.file) {
            arrayBuffer = await photo.file.arrayBuffer();
          } else if (photo.objectUrl) {
            const res = await fetch(photo.objectUrl);
            arrayBuffer = await res.arrayBuffer();
          } else if (photo.base64Data) {
            const clean = photo.base64Data.includes(",")
              ? photo.base64Data.slice(photo.base64Data.indexOf(",") + 1).trim()
              : photo.base64Data.trim();
            const binaryStr = atob(clean);
            const bytes = new Uint8Array(binaryStr.length);
            for (let i = 0; i < binaryStr.length; i++) {
              bytes[i] = binaryStr.charCodeAt(i);
            }
            arrayBuffer = bytes.buffer;
          } else {
            setChapterPdfUrl(null);
            setChapterAspect(null);
            return;
          }

          srcDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
          setCachedPdfDocument(photo.id, srcDoc);
        }

        const totalDocPages = srcDoc.getPageCount();
        const boundedStart = Math.min(totalDocPages, startPageNum);
        const boundedEnd = Math.min(totalDocPages, Math.max(boundedStart, endPageNum));

        const subDoc = await PDFDocument.create();
        const pageIndices: number[] = [];
        for (let p = boundedStart; p <= boundedEnd; p++) {
          pageIndices.push(p - 1);
        }

        const copiedPages = await subDoc.copyPages(srcDoc, pageIndices);
        for (const page of copiedPages) {
          subDoc.addPage(page);
        }
        const firstSize = copiedPages[0]?.getSize();
        const aspect = firstSize && firstSize.height > 0 ? firstSize.width / firstSize.height : 0;

        const slicedBytes = await subDoc.save();
        const blob = new Blob([slicedBytes as unknown as BlobPart], {
          type: "application/pdf",
        });
        const createdUrl = URL.createObjectURL(blob);

        setCachedSlicedBlob(cacheKey, {
          url: createdUrl,
          aspect,
          photoId: photo.id,
        });

        if (active) {
          setChapterPdfUrl(createdUrl);
          setChapterAspect(aspect > 0 ? aspect : null);
          setSliceFailed(false);
        }
      } catch (err) {
        console.warn("Could not slice chapter PDF pages, falling back to document view:", err);
        if (active) {
          setChapterPdfUrl(null);
          setChapterAspect(null);
          setSliceFailed(true);
        }
      }
    }

    sliceChapterPages();

    return () => {
      active = false;
    };
  }, [isChapter, photo, row.start_page, row.end_page]);

  const canSliceChapterPdf =
    isChapter && Boolean(photo && (photo.file || photo.objectUrl || photo.base64Data));

  const activeDocIndex = row.doc_index ?? row.photo_index ?? 1;
  const activeDocName =
    row.doc_name || (photo?.displayName ?? photo?.name) || `Document ${activeDocIndex}`;
  const activeDocParts = useMemo(() => splitDocumentName(activeDocName), [activeDocName]);

  const dupTarget = useMemo(() => {
    if (!row.duplicate_of) return null;
    return allRows.find((r) => r.row === row.duplicate_of) || null;
  }, [allRows, row.duplicate_of]);

  const isCrossDocDup = useMemo(() => {
    if (!row.duplicate_of) return false;
    return (
      (row.all_flags || []).some((f) => f.type === "cross_document_duplicate") ||
      Boolean(
        row.duplicate_reason && row.duplicate_reason.toLowerCase().includes("cross-document")
      ) ||
      Boolean(dupTarget && isCrossDocumentPair(dupTarget, row))
    );
  }, [row, dupTarget]);

  const orderedNavRows = useMemo(() => {
    const base =
      navigableRows.length > 0 ? navigableRows : allRows.length > 0 ? allRows : allRowsInPhoto;
    return isChapter ? sortChapterItems(base) : base;
  }, [navigableRows, allRows, allRowsInPhoto, isChapter]);

  const currentNavIndex = useMemo(
    () => orderedNavRows.findIndex((r) => r.row === row.row),
    [orderedNavRows, row.row]
  );

  const chapterNumberByRow = useMemo(
    () =>
      new Map(
        sortChapterItems(allRowsInPhoto.filter(isChapterItem)).map((chapter, index) => [
          chapter.row,
          chapter.chapter_number ?? index + 1,
        ])
      ),
    [allRowsInPhoto]
  );

  const prevNavRow = useMemo(() => {
    if (currentNavIndex > 0) return orderedNavRows[currentNavIndex - 1];
    if (currentNavIndex === -1 && orderedNavRows.length > 0) {
      const earlier = orderedNavRows.filter((r) => r.row < row.row);
      return earlier.length > 0 ? earlier[earlier.length - 1] : null;
    }
    return null;
  }, [orderedNavRows, currentNavIndex, row.row]);

  const nextNavRow = useMemo(() => {
    if (currentNavIndex >= 0 && currentNavIndex < orderedNavRows.length - 1) {
      return orderedNavRows[currentNavIndex + 1];
    }
    if (currentNavIndex === -1 && orderedNavRows.length > 0) {
      return orderedNavRows.find((r) => r.row > row.row) ?? orderedNavRows[0];
    }
    return null;
  }, [orderedNavRows, currentNavIndex, row.row]);

  // Apple Books-Style Top Reading Breadcrumb data
  const breadcrumbDoc = useMemo(() => {
    if (activeDocParts.tag) {
      const normalizedTag = activeDocParts.tag.replace(/^Vol\b/i, "Volume");
      return `${normalizedTag}: ${activeDocParts.base}`;
    }
    return activeDocParts.base || "Document";
  }, [activeDocParts]);

  const totalDocPages = useMemo(() => {
    let max = row.doc_total_pages ?? row.end_page ?? 1;
    for (const r of allRowsInPhoto) {
      if (r.end_page && r.end_page > max) max = r.end_page;
      if (r.doc_total_pages && r.doc_total_pages > max) max = r.doc_total_pages;
    }
    return max;
  }, [row, allRowsInPhoto]);

  const breadcrumbChapter = useMemo(() => {
    return formatChapterLabel(row, chapterNumberByRow.get(row.row) ?? 1);
  }, [row, chapterNumberByRow]);

  const sourceChapters = useMemo(
    () =>
      allRowsInPhoto.flatMap((chapter) => {
        if (typeof chapter.start_page !== "number") return [];
        const chapterNumber = chapterNumberByRow.get(chapter.row) ?? chapter.row;
        return [
          {
            title: formatChapterLabel(chapter, chapterNumber),
            startPage: chapter.start_page,
            endPage: chapter.end_page ?? chapter.start_page,
          },
        ];
      }),
    [allRowsInPhoto, chapterNumberByRow]
  );

  const nextFlaggedRow = useMemo(() => {
    const pool = allRows.length > 0 ? allRows : orderedNavRows;
    if (pool.length === 0) return null;
    const poolIdx = pool.findIndex((r) => r.row === row.row);
    const startIdx = poolIdx >= 0 ? poolIdx : 0;
    for (let offset = 1; offset <= pool.length; offset++) {
      const candidate = pool[(startIdx + offset) % pool.length];
      if (candidate.row !== row.row && candidate.needs_check && !candidate.excluded) {
        return candidate;
      }
    }
    return null;
  }, [allRows, orderedNavRows, row.row]);

  // Close proof panel on Escape key; navigate receipts with ArrowUp/ArrowDown when not typing in an input
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"]:not([aria-label="Chat"])')) {
        return;
      }
      if (e.key === "Escape") {
        if (!isChapter) onClose();
        return;
      }
      const activeEl = document.activeElement as HTMLElement | null;
      const activeTag = activeEl?.tagName;
      if (
        activeTag === "INPUT" ||
        activeTag === "SELECT" ||
        activeTag === "TEXTAREA" ||
        activeEl?.isContentEditable
      ) {
        return;
      }
      if ((e.key === "ArrowUp" || e.key === "ArrowLeft") && prevNavRow) {
        e.preventDefault();
        onSelectRow(prevNavRow.row);
      } else if ((e.key === "ArrowDown" || e.key === "ArrowRight") && nextNavRow) {
        e.preventDefault();
        onSelectRow(nextNavRow.row);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, onSelectRow, prevNavRow, nextNavRow, isChapter]);

  // Run staged entrance choreography from A7:
  // 0: panel grows scaleX (450ms, soft)
  // 1 (250ms): photo fades in (250ms)
  // 2 (450ms): receipt outline draws clockwise (400ms)
  // 3 (750ms): photo pans and scales to centre the box (500ms, ease-in-out)
  // 4 (950ms): "Row N" tag pops on spring; sum lines stagger in (50ms)
  useEffect(() => {
    if (reducedMotion) {
      setStage(5);
      return;
    }
    if (phase === "exiting") {
      setStage(0);
      return;
    }

    setStage(0);
    const t1 = window.setTimeout(() => setStage(1), 220);
    const t2 = window.setTimeout(() => setStage(2), 420);
    const t3 = window.setTimeout(() => setStage(3), 750);
    const t4 = window.setTimeout(() => setStage(4), 950);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      window.clearTimeout(t4);
    };
  }, [row.row, phase, reducedMotion]);

  // Handle dragging bounding box corners locally at 60fps and commit once on pointerup (B5)
  const [draftBox, setDraftBox] = useState<[number, number, number, number] | null>(null);
  const draftBoxRef = useRef<[number, number, number, number] | null>(null);

  useEffect(() => {
    setDraftBox(null);
    draftBoxRef.current = null;
  }, [row.row]);

  useEffect(() => {
    if (!draggingCorner) return;

    const handlePointerMove = (e: PointerEvent) => {
      const container = imageContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const relX = Math.max(
        0,
        Math.min(1000, Math.round(((e.clientX - rect.left) / rect.width) * 1000))
      );
      const relY = Math.max(
        0,
        Math.min(1000, Math.round(((e.clientY - rect.top) / rect.height) * 1000))
      );

      const safeBox: [number, number, number, number] =
        Array.isArray(row.box_2d) && row.box_2d.length === 4
          ? (row.box_2d as [number, number, number, number])
          : [0, 0, 1000, 1000];
      let [ymin, xmin, ymax, xmax] = draftBoxRef.current ?? safeBox;
      const minSize = 25;
      if (draggingCorner === "nw") {
        ymin = Math.min(relY, ymax - minSize);
        xmin = Math.min(relX, xmax - minSize);
      } else if (draggingCorner === "ne") {
        ymin = Math.min(relY, ymax - minSize);
        xmax = Math.max(relX, xmin + minSize);
      } else if (draggingCorner === "sw") {
        ymax = Math.max(relY, ymin + minSize);
        xmin = Math.min(relX, xmax - minSize);
      } else if (draggingCorner === "se") {
        ymax = Math.max(relY, ymin + minSize);
        xmax = Math.max(relX, xmin + minSize);
      }
      const nextBox: [number, number, number, number] = [ymin, xmin, ymax, xmax];
      draftBoxRef.current = nextBox;
      setDraftBox(nextBox);
    };

    const handlePointerUp = () => {
      const committedBox = draftBoxRef.current;
      draftBoxRef.current = null;
      setDraftBox(null);
      frozenCameraRef.current = null;
      setDraggingCorner(null);
      if (committedBox) {
        onUpdateRow(row.row, (prev) => ({
          ...prev,
          box_2d: committedBox,
        }));
      }
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
    };
  }, [draggingCorner, row.row, row.box_2d, onUpdateRow]);

  const safeBox: [number, number, number, number] =
    Array.isArray(row.box_2d) && row.box_2d.length === 4
      ? (row.box_2d as [number, number, number, number])
      : [0, 0, 1000, 1000];
  const [ymin, xmin, ymax, xmax] = draftBox ?? safeBox;
  const boxCenterX = (xmin + xmax) / 20; // 0..100%
  const boxCenterY = (ymin + ymax) / 20; // 0..100%
  const boxWPercent = Math.max(8, (xmax - xmin) / 10);
  const boxHPercent = Math.max(8, (ymax - ymin) / 10);

  // Camera pan & scale to centre the receipt box when stage >= 3
  const shouldCameraPan = !reducedMotion && stage >= 3 && zoomToBox && ymin >= 0 && ymax <= 1000;

  const computedScale = shouldCameraPan
    ? Math.min(2.15, Math.max(1.18, 72 / Math.max(boxWPercent, boxHPercent)))
    : 1;
  const computedPanX = shouldCameraPan ? (50 - boxCenterX) * 0.55 : 0;
  const computedPanY = shouldCameraPan ? (50 - boxCenterY) * 0.55 : 0;

  const targetScale =
    draggingCorner && frozenCameraRef.current ? frozenCameraRef.current.scale : computedScale;
  const panX =
    draggingCorner && frozenCameraRef.current ? frozenCameraRef.current.panX : computedPanX;
  const panY =
    draggingCorner && frozenCameraRef.current ? frozenCameraRef.current.panY : computedPanY;

  const relevantConfidence =
    row.handwritten_tip !== null && row.handwritten_tip > 0
      ? {
          label: "tip",
          pct: Math.round((row.confidence?.handwritten_tip ?? 0.85) * 100),
        }
      : {
          label: "total",
          pct: Math.round((row.confidence?.printed_total ?? 0.95) * 100),
        };

  const currencySymbol = getCurrencySymbol(row.effective_currency);
  const sourceMeta = row.source_meta ?? photo?.sourceMeta;
  const effectiveCostCenter = row.cost_center || sourceMeta?.costCenter || "Unassigned";

  return (
    <div
      className={`w-full h-full flex flex-col justify-between ${isChapter ? "overflow-hidden" : "overflow-y-auto no-native-scrollbar"} select-none${isChapter ? " study-desk" : ""}`}
      style={{
        backgroundColor: isChapter ? undefined : "var(--blue-200)",
        color: isChapter ? "var(--text-strong, #0F172A)" : "var(--blue-900)",
        padding: isChapter ? 0 : "var(--text-inset)",
        transformOrigin: "left center",
        transform: reducedMotion ? "none" : phase === "exiting" ? "scaleX(0)" : "scaleX(1)",
        opacity: reducedMotion ? (phase === "exiting" ? 0 : 1) : 1,
        transition: reducedMotion
          ? "opacity 150ms linear"
          : phase === "exiting"
            ? "transform 300ms var(--ease-in)"
            : "transform 450ms var(--ease-soft)",
      }}
    >
      {/* Top bar inside proof panel (Receipt mode only; Document reader uses full-bleed stage) */}
      {!isChapter && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 pb-2 shrink-0">
            <div className="flex flex-wrap items-center gap-3 text-[16px] lg:text-[18px] tabular-nums">
              {!isSidebarOpen && onOpenSidebar && (
                <button
                  type="button"
                  onClick={onOpenSidebar}
                  title="Show ledger"
                  aria-label="Show ledger"
                  className="inline-flex items-center gap-1.5 h-6.5 px-2.5 rounded-full bg-[#0047FF]/10 hover:bg-[#0047FF]/20 active:bg-[#0047FF]/25 text-[#0047FF] border border-[#0047FF]/20 transition-all cursor-pointer text-[11.5px] font-medium shrink-0 animate-fade-in"
                >
                  <PanelLeftOpen size={13} strokeWidth={2} />
                  <span className="font-mono text-[10.5px] uppercase tracking-wider">Ledger</span>
                </button>
              )}
              <span>
                Row {row.row} · Photo {row.photo_index}
                {photo?.displayName ? ` · ${photo.displayName}` : ""}
              </span>
              <button
                type="button"
                onClick={() => setZoomToBox((z) => !z)}
                className="shoebox-link text-[16px] lg:text-[18px]"
              >
                {zoomToBox ? "full photo" : "focus box"}
              </button>
            </div>

            <div className="flex items-center gap-4 text-[16px] lg:text-[18px] tabular-nums">
              {onAddFiles && (
                <button
                  type="button"
                  onClick={onAddFiles}
                  className="shoebox-link text-[15px] lg:text-[17px]"
                >
                  add files
                </button>
              )}
              {onExportCsv && (
                <button
                  type="button"
                  onClick={onExportCsv}
                  className={`shoebox-link text-[15px] lg:text-[17px] ${
                    exportSweeping ? "sweeping" : ""
                  }`}
                >
                  Export CSV
                </button>
              )}
              {onNewPile && (
                <button
                  type="button"
                  onClick={onNewPile}
                  className="shoebox-link text-[15px] lg:text-[17px]"
                >
                  New pile
                </button>
              )}
              {(orderedNavRows.length > 1 || Boolean(prevNavRow || nextNavRow)) && (
                <>
                  <button
                    type="button"
                    disabled={!prevNavRow}
                    onClick={() => prevNavRow && onSelectRow(prevNavRow.row)}
                    className="shoebox-link text-[15px] lg:text-[17px] disabled:opacity-30 disabled:cursor-not-allowed"
                  >
                    ← prev
                  </button>
                  <button
                    type="button"
                    disabled={!nextNavRow}
                    onClick={() => nextNavRow && onSelectRow(nextNavRow.row)}
                    className="shoebox-link text-[15px] lg:text-[17px] disabled:opacity-30 disabled:cursor-not-allowed"
                  >
                    next →
                  </button>
                </>
              )}
              {nextFlaggedRow && nextFlaggedRow.row !== row.row && (
                <button
                  type="button"
                  onClick={() => onSelectRow(nextFlaggedRow.row)}
                  className="shoebox-link text-[15px] lg:text-[17px]"
                >
                  next to check
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="shoebox-link text-[18px] lg:text-[20px]"
              >
                close
              </button>
            </div>
          </div>

          <div className="mb-2.5 px-3 py-2 bg-white/85 border border-[#006EFF]/30 flex flex-wrap items-center justify-between gap-2 text-[13px] text-[#006EFF] shrink-0">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="truncate">
                File: <strong>{photo?.name || `Photo ${row.photo_index}`}</strong> · Cost Center:{" "}
                <strong>{effectiveCostCenter}</strong>
              </span>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              {row.duplicate_of && (
                <button
                  type="button"
                  onClick={() => onSelectRow(row.duplicate_of!)}
                  className="shoebox-link text-[13px] text-[#006EFF]"
                  title={`Duplicate of #${row.duplicate_of}${dupTarget?.doc_name ? ` in ${dupTarget.doc_name}` : ""}`}
                >
                  compare with #{row.duplicate_of}
                  {dupTarget?.doc_name && isCrossDocDup ? ` (${dupTarget.doc_name})` : ""}
                </button>
              )}
            </div>
          </div>
        </>
      )}

      {isChapter ? (
        <div className="relative flex-1 min-h-0 w-full overflow-hidden flex flex-col">
          <div
            ref={chapterSplitContainerRef}
            className={`flex min-h-0 flex-1 max-md:flex-col ${isResizingChapterSplit ? "select-none" : ""}`}
          >
            {/* PDF canvas and its document/chapter context stay together. */}
            <div
              className="relative flex min-h-0 min-w-0 flex-1 basis-full flex-col border-neutral-200/80 max-md:border-b"
              style={
                isDesktopSplit
                  ? {
                      flexBasis: `${100 - chapterChatWidthPct}%`,
                      maxWidth: `${100 - chapterChatWidthPct}%`,
                    }
                  : undefined
              }
            >
              <div
                aria-label="Reading breadcrumb"
                className="relative z-20 grid h-[52px] min-h-[52px] shrink-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 select-none border-b border-neutral-200/70 bg-white px-3 sm:gap-3 sm:px-4"
              >
                <div className="flex shrink-0 items-center gap-1">
                  {!isSidebarOpen && onOpenSidebar && (
                    <button
                      type="button"
                      onClick={onOpenSidebar}
                      title="Open chapters sidebar"
                      aria-label="Open chapters sidebar"
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-transparent text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100/70 transition-colors cursor-pointer border-0"
                    >
                      <svg
                        aria-hidden="true"
                        focusable="false"
                        width="18"
                        height="18"
                        viewBox="0 0 18 18"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.2"
                      >
                        <rect x="1.5" y="3" width="5.5" height="12" rx="1" />
                        <rect x="11" y="3" width="5.5" height="12" rx="1" />
                      </svg>
                    </button>
                  )}
                  {canReviewChapters && (
                    <button
                      type="button"
                      onClick={toggleChapterReview}
                      title={isReviewOpen ? "Hide chapter review" : "Open chapter review"}
                      aria-label={isReviewOpen ? "Hide chapter review" : "Open chapter review"}
                      aria-pressed={isReviewOpen}
                      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 cursor-pointer ${
                        isReviewOpen
                          ? "bg-neutral-100 text-neutral-900"
                          : "bg-transparent text-neutral-500 hover:bg-neutral-100/70 hover:text-neutral-900"
                      }`}
                    >
                      <BookOpenCheck size={16} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  )}
                </div>
                <div className="pointer-events-none flex min-w-0 items-center justify-center gap-1.5 overflow-hidden px-1 text-center text-[13px] tracking-normal sm:gap-2">
                  <span className="hidden min-w-0 truncate font-medium text-neutral-400 sm:inline">
                    {breadcrumbDoc}
                  </span>
                  <span className="hidden shrink-0 select-none px-0.5 font-normal text-neutral-300 sm:inline">
                    ›
                  </span>
                  <span className="min-w-0 truncate font-serif text-[15px] font-medium tracking-tight tabular-nums text-neutral-900 sm:text-[16px]">
                    {breadcrumbChapter}
                  </span>
                </div>
                <div className="flex shrink-0 items-center justify-self-end gap-2">
                  <div
                    role="group"
                    aria-label="PDF zoom controls"
                    className="inline-flex h-9 shrink-0 items-center justify-self-end gap-0.5 rounded-full bg-neutral-100/90 px-1"
                  >
                    <button
                      type="button"
                      aria-label="Zoom out"
                      title="Zoom out"
                      disabled={chapterZoom <= 0.8}
                      onClick={() => {
                        hasManualChapterZoomRef.current = true;
                        setChapterZoom((zoom) => Math.max(0.8, Number((zoom - 0.1).toFixed(1))));
                      }}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-neutral-600 hover:bg-neutral-200/70 hover:text-neutral-900 disabled:text-neutral-300 transition-colors border-0 cursor-pointer"
                    >
                      <Minus size={14} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label="Reset PDF zoom"
                      title="Reset zoom"
                      onClick={() => {
                        hasManualChapterZoomRef.current = true;
                        setChapterZoom(1);
                      }}
                      className="inline-flex h-7 min-w-[44px] shrink-0 items-center justify-center whitespace-nowrap rounded-full px-1.5 text-center font-mono text-[11px] font-medium tabular-nums text-neutral-700 hover:bg-neutral-200/70 transition-colors border-0 cursor-pointer"
                    >
                      {Math.round(chapterZoom * 100)}%
                    </button>
                    <button
                      type="button"
                      aria-label="Zoom in"
                      title="Zoom in"
                      disabled={chapterZoom >= 1.8}
                      onClick={() => {
                        hasManualChapterZoomRef.current = true;
                        setChapterZoom((zoom) => Math.min(1.8, Number((zoom + 0.1).toFixed(1))));
                      }}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-neutral-600 hover:bg-neutral-200/70 hover:text-neutral-900 disabled:text-neutral-300 transition-colors border-0 cursor-pointer"
                    >
                      <Plus size={14} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
              <div
                ref={canvasAreaRef}
                className="study-stage relative min-h-0 min-w-0 flex-1 basis-full scroll-pt-0 overflow-y-auto overflow-x-hidden flex flex-col items-center pt-0 pb-12 px-0 bg-white"
              >
                {previewPdfUrl ? (
                  <div
                    key={`page-${row.row}`}
                    className="study-page-enter w-full flex flex-col items-center mx-auto"
                  >
                    <div className="study-page w-full overflow-visible">
                      <PdfCanvasPages
                        key={previewPdfUrl}
                        url={previewPdfUrl}
                        fromPage={previewFromPage}
                        toPage={previewToPage}
                        pageNumberOffset={
                          !isReviewPreviewActive && isBoundedChapterPdf
                            ? Math.max(0, (row.start_page ?? 1) - 1)
                            : 0
                        }
                        scrollToPage={citationPage}
                        highlightPage={citationPage}
                        scrollRequestId={citationRequestId}
                        aspectHint={chapterAspect}
                        zoom={chapterZoom}
                        className="w-full flex flex-col items-center"
                      />
                    </div>
                  </div>
                ) : canSliceChapterPdf && !sliceFailed ? (
                  <div
                    key={`skeleton-${row.row}`}
                    className="study-page-enter w-full flex flex-col items-center mx-auto"
                  >
                    <div
                      className="study-page relative w-full overflow-hidden"
                      style={{ aspectRatio: String(chapterAspect || 8.5 / 11) }}
                    >
                      <div className="absolute inset-0 bg-neutral-100" />
                      <div className="absolute inset-x-0 top-1/3 h-28 overflow-hidden">
                        <div className="study-shimmer h-full w-1/2 bg-gradient-to-r from-transparent via-white to-transparent" />
                      </div>
                      <div className="absolute inset-0 flex items-center justify-center">
                        <span className="font-mono text-[10px] tracking-[0.22em] text-neutral-400 uppercase">
                          Extracting pages {row.start_page ?? 1}–
                          {row.end_page ?? row.start_page ?? 1}
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex-1 flex items-center justify-center min-h-[300px]">
                    <span className="font-mono text-[11px] tracking-[0.18em] text-neutral-400 uppercase">
                      PDF preview unavailable
                    </span>
                  </div>
                )}
              </div>
            </div>
            {isDesktopSplit && (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize chapter chat panel"
                title="Drag to resize chat panel (double-click to reset)"
                onPointerDown={(event) => {
                  event.preventDefault();
                  setIsResizingChapterSplit(true);
                }}
                onDoubleClick={() => setChapterChatWidthPct(38)}
                className={`group relative z-30 flex w-px shrink-0 cursor-col-resize items-center justify-center bg-[var(--border-weak,rgba(128,128,128,0.18))] transition-colors after:absolute after:inset-y-0 after:-left-1.5 after:-right-1.5 after:content-[''] hover:bg-[var(--text-muted,#808080)]/60 ${
                  isResizingChapterSplit ? "bg-[var(--text-strong,#e3e3e3)]/60" : ""
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-6 w-px rounded-full transition-colors ${
                    isResizingChapterSplit
                      ? "bg-[var(--text-strong,#e3e3e3)]/80"
                      : "bg-transparent group-hover:bg-[var(--text-muted,#808080)]/80"
                  }`}
                />
              </div>
            )}
            <div
              className="flex min-h-0 min-w-0 flex-1 basis-full md:min-w-[300px]"
              style={
                isDesktopSplit
                  ? {
                      flexBasis: `${chapterChatWidthPct}%`,
                      maxWidth: `${chapterChatWidthPct}%`,
                    }
                  : undefined
              }
            >
              {showReview ? (
                <ChapterReviewPanel
                  key={reviewDocumentIdentity}
                  documentHash={documentHash || ""}
                  pipelineVersion={pipelineVersion || "5a.1.0"}
                  uncertainBoundaries={uncertainBoundaries || []}
                  initialSegments={reviewInitialSegments}
                  machineSegments={reviewMachineSegments}
                  wasAutoAccepted={extractionStatus === "auto_accepted"}
                  totalPages={totalDocPages}
                  onPageSelect={(pageNumber) => {
                    setReviewPreviewRange({ startPage: pageNumber, endPage: pageNumber });
                    setCitationPage(pageNumber);
                    setCitationRequestId((current) => current + 1);
                  }}
                  onPreviewRangeChange={(startPage, endPage) => {
                    setReviewPreviewRange({ startPage, endPage });
                    setCitationPage(startPage);
                    setCitationRequestId((current) => current + 1);
                  }}
                  onSegmentsChange={onReplaceDocumentChapters}
                  onSavedCorrection={onReplaceDocumentChapters}
                  onDismissReview={() => {
                    setReviewPreviewRange(null);
                    setCitationPage(undefined);
                    setReviewVisibility({
                      documentIdentity: reviewDocumentIdentity,
                      isOpen: false,
                    });
                  }}
                />
              ) : (
                <ChapterChatPanel
                  key={chapterChatKey}
                  documentStorageId={documentChatStorageId}
                  sourceChapters={sourceChapters}
                  pdfUrl={photo?.objectUrl}
                  documentId={photo?.id ?? "missing-document"}
                  chapterId={chapterChatKey}
                  segmentId={row.segment_id || row.id}
                  title={breadcrumbChapter}
                  startPage={row.start_page ?? 1}
                  endPage={row.end_page ?? row.start_page ?? 1}
                  documentTotalPages={totalDocPages}
                  documentTitle={activeDocParts.base || breadcrumbDoc}
                  history={chapterChatHistory[chapterChatKey] ?? []}
                  onHistoryChange={(history) =>
                    setChapterChatHistory((current) => ({ ...current, [chapterChatKey]: history }))
                  }
                  documentHistory={
                    chapterChatHistory[`${photo?.id ?? "document"}:all-chapters`] ?? []
                  }
                  onDocumentHistoryChange={(history) =>
                    setChapterChatHistory((current) => ({
                      ...current,
                      [`${photo?.id ?? "document"}:all-chapters`]: history,
                    }))
                  }
                  isExpandedWidth={chapterChatWidthPct >= 52}
                  onToggleExpandWidth={
                    isDesktopSplit
                      ? () => setChapterChatWidthPct((current) => (current >= 52 ? 38 : 60))
                      : undefined
                  }
                  onOpenProviders={() => onOpenProviders?.()}
                  footerToggle={footerToggle}
                  preferredModel={preferredModel}
                  onStudyFlashcards={onStudyFlashcards}
                  onOpenCitation={(pageNumber) => {
                    const currentStart = row.start_page ?? 1;
                    const currentEnd = row.end_page ?? currentStart;
                    if (pageNumber < currentStart || pageNumber > currentEnd) {
                      const targetChapter = allRowsInPhoto.find(
                        (candidate) =>
                          isChapterItem(candidate) &&
                          typeof candidate.start_page === "number" &&
                          typeof candidate.end_page === "number" &&
                          pageNumber >= candidate.start_page &&
                          pageNumber <= candidate.end_page
                      );
                      if (targetChapter && targetChapter.row !== row.row && onSelectRow) {
                        pendingCrossChapterCitationRef.current = {
                          row: targetChapter.row,
                          pageNumber,
                        };
                        onSelectRow(targetChapter.row);
                        return;
                      }
                    }
                    setCitationPage(pageNumber);
                    setCitationRequestId((current) => current + 1);
                  }}
                />
              )}
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Photo viewport with receipt bounding boxes */}
          <div className="relative flex-1 min-h-[150px] w-full overflow-hidden flex items-center justify-center bg-[#B0D2FC]">
            {photo?.objectUrl ? (
              <div
                className="relative max-w-full max-h-full flex items-center justify-center"
                style={{
                  opacity: stage >= 1 ? 1 : 0,
                  transform: `scale(${targetScale}) translate(${panX}%, ${panY}%)`,
                  transition: draggingCorner
                    ? "none"
                    : reducedMotion
                      ? "opacity 150ms linear"
                      : "opacity 250ms var(--ease-out), transform 500ms var(--ease-in-out)",
                }}
              >
                <div ref={imageContainerRef} className="relative inline-block">
                  {photo?.mimeType === "application/pdf" ||
                  Boolean(photo?.name?.toLowerCase().endsWith(".pdf")) ? (
                    <div className="w-[340px] max-w-[calc(100vw-2rem)] sm:w-[440px] h-[30vh] lg:h-[36vh] bg-white border border-slate-200 flex flex-col overflow-hidden">
                      <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 text-[12px] text-slate-700 shrink-0">
                        <span className="font-mono-badge px-1.5 py-0.5 bg-slate-900 text-white text-[10px]">
                          DOCUMENT & CHAPTER VIEW
                        </span>
                        <span className="truncate flex-1">{photo?.name || "Document"}</span>
                        {photo?.objectUrl && (
                          <a
                            href={photo.objectUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="shoebox-link text-[12px] shrink-0"
                          >
                            open pdf ↗
                          </a>
                        )}
                      </div>
                      {photo?.objectUrl ? (
                        <PdfCanvasPages
                          url={photo.objectUrl}
                          className="w-full flex-1 min-h-0 overflow-y-auto overscroll-contain bg-white no-native-scrollbar no-scrollbar"
                        />
                      ) : (
                        <div className="flex-1 flex items-center justify-center p-4 text-xs text-slate-400 font-mono">
                          Document preview loading...
                        </div>
                      )}
                    </div>
                  ) : photo?.objectUrl ? (
                    <img
                      src={photo.objectUrl}
                      alt={`Receipt photo ${row.photo_index}`}
                      referrerPolicy="no-referrer"
                      className="block max-h-[32vh] lg:max-h-[38vh] w-auto max-w-full object-contain select-none pointer-events-none"
                    />
                  ) : (
                    <div className="flex-1 flex items-center justify-center min-h-[160px] p-4 text-xs text-slate-400 font-mono">
                      Image unavailable
                    </div>
                  )}

                  {/* Other receipts on the same photo (click to select that row) */}
                  {allRowsInPhoto
                    .filter((other) => other.row !== row.row)
                    .map((other) => {
                      const [oYmin, oXmin, oYmax, oXmax] =
                        Array.isArray(other.box_2d) && other.box_2d.length === 4
                          ? other.box_2d
                          : [0, 0, 1000, 1000];
                      return (
                        <button
                          key={other.row}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectRow(other.row);
                          }}
                          title={`Select Row ${other.row}`}
                          className="absolute border border-dashed border-[#006EFF]/60 hover:border-[#006EFF] bg-[#006EFF]/5 hover:bg-[#006EFF]/15 transition-colors cursor-pointer group"
                          style={{
                            top: `${oYmin / 10}%`,
                            left: `${oXmin / 10}%`,
                            height: `${Math.max(2, (oYmax - oYmin) / 10)}%`,
                            width: `${Math.max(2, (oXmax - oXmin) / 10)}%`,
                          }}
                        >
                          <span className="absolute -top-6 left-0 px-1.5 py-0.5 text-[13px] bg-white text-[#006EFF] tabular-nums whitespace-nowrap opacity-85 group-hover:opacity-100">
                            Row {other.row}
                          </span>
                        </button>
                      );
                    })}

                  {/* Active receipt box: 2px blue-900 clockwise SVG draw + draggable corners */}
                  <div
                    className="absolute pointer-events-none"
                    style={{
                      top: `${ymin / 10}%`,
                      left: `${xmin / 10}%`,
                      height: `${Math.max(2, (ymax - ymin) / 10)}%`,
                      width: `${Math.max(2, (xmax - xmin) / 10)}%`,
                    }}
                  >
                    <svg
                      className="w-full h-full overflow-visible"
                      viewBox="0 0 100 100"
                      preserveAspectRatio="none"
                    >
                      <rect
                        x="0"
                        y="0"
                        width="100"
                        height="100"
                        fill="rgba(0, 110, 255, 0.08)"
                        stroke="#006EFF"
                        strokeWidth="2"
                        vectorEffect="non-scaling-stroke"
                        pathLength="400"
                        strokeDasharray="400"
                        strokeDashoffset={stage >= 2 ? 0 : 400}
                        style={{
                          transition: reducedMotion
                            ? "opacity 150ms linear"
                            : "stroke-dashoffset 400ms var(--ease-out)",
                        }}
                      />
                    </svg>

                    {/* "Row N" tag popping on spring */}
                    <div
                      className="absolute -top-7 left-0 px-2.5 py-0.5 rounded-full bg-[#006EFF] text-white text-[13px] font-medium tabular-nums whitespace-nowrap shadow-xs"
                      style={{
                        transform:
                          stage >= 4 ? "scale(1) translateY(0)" : "scale(0.6) translateY(6px)",
                        opacity: stage >= 4 ? 1 : 0,
                        transformOrigin: "bottom left",
                        transition: reducedMotion
                          ? "opacity 150ms linear"
                          : "transform 300ms var(--ease-spring), opacity 200ms var(--ease-out)",
                      }}
                    >
                      Row {row.row}
                    </div>

                    {/* Draggable corner handles to adjust box_2d in code */}
                    {(["nw", "ne", "sw", "se"] as const).map((corner) => {
                      const posClass =
                        corner === "nw"
                          ? "-top-1.5 -left-1.5 cursor-nwse-resize"
                          : corner === "ne"
                            ? "-top-1.5 -right-1.5 cursor-nesw-resize"
                            : corner === "sw"
                              ? "-bottom-1.5 -left-1.5 cursor-nesw-resize"
                              : "-bottom-1.5 -right-1.5 cursor-nwse-resize";
                      return (
                        <div
                          key={corner}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            frozenCameraRef.current = {
                              scale: computedScale,
                              panX: computedPanX,
                              panY: computedPanY,
                            };
                            setDraggingCorner(corner);
                          }}
                          title="Drag corner to adjust receipt bounding box"
                          className={`pointer-events-auto absolute w-3.5 h-3.5 rounded-full bg-white border-2 border-[#006EFF] shadow-xs hover:scale-125 transition-transform ${posClass}`}
                          style={{
                            opacity: stage >= 2 ? 1 : 0,
                            transition: "opacity 200ms var(--ease-out)",
                          }}
                        />
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-[18px] text-[#006EFF]/70">
                Photo {row.photo_index} preview unavailable
              </div>
            )}
          </div>

          {/* Editable proof details + 3-line sum below the photo */}
          <div className="pt-3 shrink-0 flex flex-col gap-2.5">
            {/* Active flags & verification banner when receipt has review flags or is marked checked */}
            {(row.all_flags.length > 0 || row.checked) && (
              <div
                className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 bg-white/75 text-[#006EFF] text-[14.5px] lg:text-[15.5px] tabular-nums"
                style={{
                  opacity: stage >= 4 ? 1 : 0,
                  transition: "opacity 250ms var(--ease-out)",
                }}
              >
                <span className="truncate">
                  {row.checked && !row.needs_check
                    ? "✓ Checked — review flags resolved"
                    : `To check: ${row.all_flags.map((f) => f.note).join(" · ")}`}
                </span>

                <div className="flex flex-wrap items-center gap-4 shrink-0">
                  {row.tip_mismatch && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateRow(row.row, (prev) => ({
                          ...prev,
                          final_total: row.code_calculated_total,
                          confidence: { ...prev.confidence, printed_total: 1 },
                          flags: clearResolvedModelFlags(prev.flags, "final_total"),
                        }))
                      }
                      className="shoebox-link text-[14.5px]"
                    >
                      use code sum (
                      {formatCurrencyAmount(row.code_calculated_total, row.effective_currency)})
                    </button>
                  )}

                  {row.duplicate_of !== null && row.duplicate_of !== undefined && (
                    <button
                      type="button"
                      onClick={() => onSelectRow(row.duplicate_of!)}
                      className="shoebox-link text-[14.5px]"
                      title={`Duplicate of #${row.duplicate_of}${dupTarget?.doc_name ? ` in ${dupTarget.doc_name}` : ""}`}
                    >
                      compare with #{row.duplicate_of}
                      {dupTarget?.doc_name && isCrossDocDup ? ` (${dupTarget.doc_name})` : ""}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      onUpdateRow(row.row, (prev) => ({
                        ...prev,
                        checked: !prev.checked,
                      }))
                    }
                    className="shoebox-link text-[14.5px]"
                  >
                    {row.checked ? "uncheck" : "mark checked"}
                  </button>
                </div>
              </div>
            )}

            {/* Editable Merchant, Date, Category, Cost Center, Tax/VAT ID, Currency */}
            <div
              className="grid grid-cols-2 md:grid-cols-12 gap-2.5 pb-2.5 border-b border-[#006EFF]/25"
              style={{
                opacity: stage >= 4 ? 1 : 0,
                transform: stage >= 4 ? "translateY(0)" : "translateY(8px)",
                transition: reducedMotion
                  ? "opacity 150ms linear"
                  : "opacity 300ms var(--ease-out), transform 300ms var(--ease-out)",
              }}
            >
              <label className="col-span-2 md:col-span-3 flex flex-col gap-0.5">
                <span className="text-[13px] text-[#006EFF]/75">Merchant</span>
                <input
                  type="text"
                  value={row.merchant ?? ""}
                  placeholder="Unreadable merchant"
                  onChange={(e) =>
                    onUpdateRow(row.row, (prev) => ({
                      ...prev,
                      merchant: e.target.value || null,
                      confidence: { ...prev.confidence, merchant: 1 },
                      flags: clearResolvedModelFlags(prev.flags, "merchant"),
                    }))
                  }
                  className="bg-white/75 focus:bg-white text-[#006EFF] px-2 py-1 text-[16px] outline-none border border-transparent focus:border-[#006EFF]"
                />
              </label>

              <label className="col-span-1 md:col-span-2 flex flex-col gap-0.5">
                <span className="text-[13px] text-[#006EFF]/75">Date</span>
                <input
                  type="text"
                  value={row.date ?? ""}
                  placeholder="YYYY-MM-DD"
                  onChange={(e) =>
                    onUpdateRow(row.row, (prev) => ({
                      ...prev,
                      date: e.target.value || null,
                      confidence: { ...prev.confidence, date: 1 },
                      flags: clearResolvedModelFlags(prev.flags, "date"),
                    }))
                  }
                  className="bg-white/75 focus:bg-white text-[#006EFF] px-2 py-1 text-[16px] tabular-nums outline-none border border-transparent focus:border-[#006EFF]"
                />
              </label>

              <label className="col-span-1 md:col-span-2 flex flex-col gap-0.5">
                <span className="text-[13px] text-[#006EFF]/75">Category</span>
                <select
                  value={row.category}
                  onChange={(e) =>
                    onUpdateRow(row.row, (prev) => ({
                      ...prev,
                      category: e.target.value as ReceiptCategory,
                    }))
                  }
                  className="bg-white/75 focus:bg-white text-[#006EFF] px-2 py-1 text-[16px] outline-none border border-transparent focus:border-[#006EFF]"
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </label>

              <label className="col-span-1 md:col-span-2 flex flex-col gap-0.5">
                <span className="text-[13px] text-[#006EFF]/75">Cost Center</span>
                <select
                  value={effectiveCostCenter}
                  onChange={(e) =>
                    onUpdateRow(row.row, (prev) => ({
                      ...prev,
                      cost_center: e.target.value,
                    }))
                  }
                  className="bg-white/75 focus:bg-white text-[#006EFF] px-2 py-1 text-[15px] outline-none border border-transparent focus:border-[#006EFF]"
                >
                  {COST_CENTER_OPTIONS.map((cc) => (
                    <option key={cc} value={cc}>
                      {cc}
                    </option>
                  ))}
                </select>
              </label>

              <label className="col-span-1 md:col-span-2 flex flex-col gap-0.5">
                <span className="text-[13px] text-[#006EFF]/75">Tax / VAT ID</span>
                <input
                  type="text"
                  value={row.tax_id_or_vat ?? ""}
                  placeholder="None"
                  onChange={(e) =>
                    onUpdateRow(row.row, (prev) => ({
                      ...prev,
                      tax_id_or_vat: e.target.value || null,
                      is_tax_invoice: e.target.value.trim() ? true : prev.is_tax_invoice,
                    }))
                  }
                  className="bg-white/75 focus:bg-white text-[#006EFF] px-2 py-1 text-[15px] font-mono outline-none border border-transparent focus:border-[#006EFF]"
                />
              </label>

              <label className="col-span-2 md:col-span-1 flex flex-col gap-0.5">
                <span className="text-[13px] text-[#006EFF]/75">Curr</span>
                <input
                  type="text"
                  value={row.currency ?? ""}
                  maxLength={4}
                  onChange={(e) =>
                    onUpdateRow(row.row, (prev) => ({
                      ...prev,
                      currency: e.target.value.toUpperCase() || null,
                      confidence: { ...prev.confidence, currency: 1 },
                      flags: clearResolvedModelFlags(prev.flags, "currency"),
                    }))
                  }
                  className="bg-white/75 focus:bg-white text-[#006EFF] px-2 py-1 text-[16px] uppercase tabular-nums outline-none border border-transparent focus:border-[#006EFF]"
                />
              </label>
            </div>

            {/* Three-line sum (printed total, handwritten tip, final total) + metadata */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
              <div className="md:col-span-7 flex flex-col gap-1.5 text-[18px] tabular-nums">
                {/* Line 1: Printed total */}
                <div
                  className="flex items-center justify-between gap-4"
                  style={{
                    opacity: stage >= 4 ? 1 : 0,
                    transform: stage >= 4 ? "translateY(0)" : "translateY(6px)",
                    transition: reducedMotion
                      ? "opacity 150ms linear"
                      : "opacity 250ms var(--ease-out) 0ms, transform 250ms var(--ease-out) 0ms",
                  }}
                >
                  <span>Printed total</span>
                  <div className="flex items-center gap-1">
                    <span>{currencySymbol}</span>
                    <input
                      type="number"
                      step="0.01"
                      value={row.printed_total ?? ""}
                      placeholder="0.00"
                      onChange={(e) => {
                        const rawVal = e.target.value === "" ? null : parseFloat(e.target.value);
                        const nextPrinted = Number.isNaN(rawVal as number) ? null : rawVal;
                        onUpdateRow(row.row, (prev) => {
                          const hasNoTip =
                            prev.handwritten_tip === null || prev.handwritten_tip <= 0;
                          const shouldSyncFinal =
                            hasNoTip &&
                            (prev.final_total === prev.printed_total || prev.final_total === null);
                          return {
                            ...prev,
                            printed_total: nextPrinted,
                            final_total: shouldSyncFinal ? nextPrinted : prev.final_total,
                            confidence: { ...prev.confidence, printed_total: 1 },
                            flags: clearResolvedModelFlags(prev.flags, "printed_total"),
                          };
                        });
                      }}
                      className="w-28 text-right bg-white/75 focus:bg-white text-[#006EFF] px-2 py-0.5 tabular-nums outline-none border border-transparent focus:border-[#006EFF]"
                    />
                  </div>
                </div>

                {/* Line 2: Handwritten tip */}
                <div
                  className="flex items-center justify-between gap-4"
                  style={{
                    opacity: stage >= 4 ? 1 : 0,
                    transform: stage >= 4 ? "translateY(0)" : "translateY(6px)",
                    transition: reducedMotion
                      ? "opacity 150ms linear"
                      : "opacity 250ms var(--ease-out) 50ms, transform 250ms var(--ease-out) 50ms",
                  }}
                >
                  <span>Handwritten tip</span>
                  <div className="flex items-center gap-1">
                    <span>{currencySymbol}</span>
                    <input
                      type="number"
                      step="0.01"
                      value={row.handwritten_tip ?? ""}
                      placeholder="—"
                      onChange={(e) => {
                        const val = e.target.value === "" ? null : parseFloat(e.target.value);
                        onUpdateRow(row.row, (prev) => ({
                          ...prev,
                          handwritten_tip: Number.isNaN(val as number) ? null : val,
                          confidence: { ...prev.confidence, handwritten_tip: 1 },
                          flags: clearResolvedModelFlags(prev.flags, "handwritten_tip"),
                        }));
                      }}
                      className="w-28 text-right bg-white/75 focus:bg-white text-[#006EFF] px-2 py-0.5 tabular-nums outline-none border border-transparent focus:border-[#006EFF]"
                    />
                  </div>
                </div>

                {/* Line 3: Final total */}
                <div
                  className="flex items-center justify-between gap-4 pt-1 border-t border-[#006EFF]/30"
                  style={{
                    opacity: stage >= 4 ? 1 : 0,
                    transform: stage >= 4 ? "translateY(0)" : "translateY(6px)",
                    transition: reducedMotion
                      ? "opacity 150ms linear"
                      : "opacity 250ms var(--ease-out) 100ms, transform 250ms var(--ease-out) 100ms",
                  }}
                >
                  <span>Final total (code sum)</span>
                  <div className="flex items-center gap-3">
                    <RollingNumber
                      value={formatCurrencyAmount(
                        row.code_calculated_total,
                        row.effective_currency
                      )}
                      className="text-[20px]"
                    />
                    <input
                      type="number"
                      step="0.01"
                      value={row.final_total ?? ""}
                      placeholder="printed"
                      title="Receipt printed/written final total"
                      onChange={(e) => {
                        const val = e.target.value === "" ? null : parseFloat(e.target.value);
                        onUpdateRow(row.row, (prev) => ({
                          ...prev,
                          final_total: Number.isNaN(val as number) ? null : val,
                          confidence: { ...prev.confidence, printed_total: 1 },
                          flags: clearResolvedModelFlags(prev.flags, "final_total"),
                        }));
                      }}
                      className="w-24 text-right bg-white/55 focus:bg-white text-[#006EFF] px-2 py-0.5 text-[16px] tabular-nums outline-none border border-transparent focus:border-[#006EFF]"
                    />
                  </div>
                </div>
              </div>

              {/* Right column: Tax, Time, Items, Duplicate / Exclude, Foreign conversion */}
              <div
                className="md:col-span-5 flex flex-col gap-2 text-[16px]"
                style={{
                  opacity: stage >= 4 ? 1 : 0,
                  transition: "opacity 250ms var(--ease-out) 150ms",
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#006EFF]/80">
                    Tax {row.tax_label ? `(${row.tax_label})` : ""}
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    value={row.tax ?? ""}
                    placeholder="—"
                    onChange={(e) => {
                      const val = e.target.value === "" ? null : parseFloat(e.target.value);
                      onUpdateRow(row.row, (prev) => ({
                        ...prev,
                        tax: Number.isNaN(val as number) ? null : val,
                        confidence: { ...prev.confidence, tax: 1 },
                        flags: clearResolvedModelFlags(prev.flags, "tax"),
                      }));
                    }}
                    className="w-24 text-right bg-white/75 focus:bg-white text-[#006EFF] px-2 py-0.5 tabular-nums outline-none"
                  />
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#006EFF]/80">Items / Time</span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      value={row.item_count ?? ""}
                      placeholder="—"
                      onChange={(e) => {
                        const val = e.target.value === "" ? null : parseInt(e.target.value, 10);
                        onUpdateRow(row.row, (prev) => ({
                          ...prev,
                          item_count: Number.isNaN(val as number) ? null : val,
                        }));
                      }}
                      className="w-16 text-right bg-white/75 focus:bg-white text-[#006EFF] px-1.5 py-0.5 tabular-nums outline-none"
                    />
                    <input
                      type="text"
                      value={row.time ?? ""}
                      placeholder="—"
                      onChange={(e) =>
                        onUpdateRow(row.row, (prev) => ({
                          ...prev,
                          time: e.target.value || null,
                        }))
                      }
                      className="w-24 text-right bg-white/75 focus:bg-white text-[#006EFF] px-1.5 py-0.5 tabular-nums outline-none"
                    />
                  </div>
                </div>

                {/* Optional foreign currency rate + date conversion (B5) */}
                {row.is_foreign && (
                  <div className="pt-1 border-t border-[#006EFF]/20 flex flex-col gap-1">
                    <span className="text-[13px] text-[#006EFF]/80">
                      Convert to {mainCurrency} (requires rate &amp; date):
                    </span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        step="0.0001"
                        placeholder="Rate"
                        value={row.user_conversion_rate ?? ""}
                        onChange={(e) => {
                          const val = e.target.value === "" ? null : parseFloat(e.target.value);
                          onUpdateRow(row.row, (prev) => ({
                            ...prev,
                            user_conversion_rate: Number.isNaN(val as number) ? null : val,
                          }));
                        }}
                        className="w-20 bg-white/75 focus:bg-white text-[#006EFF] px-1.5 py-0.5 text-[14px] tabular-nums outline-none"
                      />
                      <input
                        type="text"
                        placeholder="YYYY-MM-DD"
                        value={row.user_conversion_date ?? ""}
                        onChange={(e) =>
                          onUpdateRow(row.row, (prev) => ({
                            ...prev,
                            user_conversion_date: e.target.value || null,
                          }))
                        }
                        className="flex-1 bg-white/75 focus:bg-white text-[#006EFF] px-1.5 py-0.5 text-[14px] tabular-nums outline-none"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Bottom confidence & exclusion line */}
            <div
              className="flex flex-wrap items-center justify-between gap-4 pt-1 text-[16px] text-[#006EFF]"
              style={{
                opacity: stage >= 4 ? 1 : 0,
                transition: "opacity 250ms var(--ease-out) 160ms",
              }}
            >
              <span>
                Calculated in code · {relevantConfidence.label} read at {relevantConfidence.pct}%
                confidence
                {row.converted_main_total !== null
                  ? ` · converted: ${formatCurrencyAmount(
                      row.converted_main_total,
                      mainCurrency
                    )} (${row.user_conversion_date})`
                  : ""}
              </span>

              <div className="flex items-center gap-5">
                {!row.excluded && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateRow(row.row, (prev) => ({
                        ...prev,
                        checked: !prev.checked,
                      }))
                    }
                    className="shoebox-link text-[16px]"
                  >
                    {row.checked ? "✓ checked" : "mark checked"}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() =>
                    onUpdateRow(row.row, (prev) => ({
                      ...prev,
                      excluded: !prev.excluded,
                    }))
                  }
                  className="shoebox-link text-[16px]"
                >
                  {row.excluded ? "include in totals" : "exclude from totals"}
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
