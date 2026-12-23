import React, { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { authenticatedChatFetch } from "../../../app/api/chatApi";
import type { ReadingPhase } from "./types";
import { usePrefersReducedMotion } from "../../../app/hooks/usePrefersReducedMotion";
import { clearDocumentCache } from "../services/documentCache";
import { clearPdfDocumentCache } from "../../../app/files/pdfDocumentCache";
import { base64ToBlob, uploadBlobForProcessing } from "../../../app/files/storageUploads";
import type {
  FailedBatchInfo,
  ParsedPdfResult,
  RawReceiptFromModel,
  ReceiptRow,
  SegmentCorrectionMetadata,
  UploadedPhoto,
} from "@charan-interiors/contracts";
import {
  applySegmentsToDocumentRows,
  getSavedChapterCorrection,
  removeDocumentRows,
  rowMatchesDocument,
  type DocumentChapterTarget,
} from "../services/chapterReviewOps";
import {
  applyCodeVerifiedDuplicates,
  computeShoeboxEngine,
  isChapterItem,
  normalizeChapterNumber,
  sortChapterItems,
} from "../services/engine";
import {
  buildPhotoBatches,
  isPdfFile,
  isSupportedImageFile,
  processPhotoInBrowser,
  readBlobAsBase64,
  stripFileExtension,
} from "../services/imageProcessor";
import {
  getSupabaseAccessToken,
  subscribeToChatAuth,
} from "../../../app/integrations/supabaseAuth";
import { sanitizeRawReceipt } from "../services/sanitizeRawReceipt";
import {
  clearChapterSession,
  loadChapterSession,
  rehydratePersistedPhotos,
  saveChapterSession,
} from "../services/chapterSessionStorage";
import {
  askToSendUnredactedImages,
  confirmUnredactedImages,
  getProviderChatRequestConfig,
  isUnredactedImagesConsentRequired,
  UNREDACTED_IMAGES_DECLINED_MESSAGE,
} from "../../customize/publicApi";
import { AppContext } from "./appContextState";
import type { AppContextType } from "./appContextState";
export type { AppContextType } from "./appContextState";

const MAX_PARALLEL_BATCHES = 4;

export interface AppProviderProps {
  children: ReactNode;
}

export const AppProvider: React.FC<AppProviderProps> = ({ children }) => {
  const navigate = useNavigate();
  const reducedMotion = usePrefersReducedMotion();
  const isDemo = typeof window !== "undefined" && window.location.search.includes("demo=true");
  const isPdfDemo = false;

  const [photos, setPhotos] = useState<UploadedPhoto[]>([]);
  const [privacyAccepted, setPrivacyAccepted] = useState<boolean>(true);
  const [readingPhase, setReadingPhase] = useState<ReadingPhase>("idle");
  const [totalReceiptsFound, setTotalReceiptsFound] = useState<number>(0);
  const [recentDiscoveries, setRecentDiscoveries] = useState<
    Array<{ merchant: string; total: number | null; currency: string }>
  >([]);
  const [failedBatches, setFailedBatches] = useState<FailedBatchInfo[]>([]);
  const [receiptModel, setReceiptModel] = useState("gemini-3.8-flash");
  const [duplicateReviewError, setDuplicateReviewError] = useState<string | null>(null);
  const [rows, setRows] = useState<ReceiptRow[]>([]);
  const authenticatedUserIdRef = useRef<string | null>(null);
  const hasResolvedAuthIdentityRef = useRef(false);
  const hasHydratedSessionRef = useRef(false);

  useEffect(() => {
    const unsubscribe = subscribeToChatAuth((user) => {
      const nextUserId = user?.id ?? null;
      const previousUserId = authenticatedUserIdRef.current;
      const shouldHydrate = !hasResolvedAuthIdentityRef.current || previousUserId !== nextUserId;
      if (hasResolvedAuthIdentityRef.current && previousUserId !== nextUserId) {
        pipelineRunIdRef.current++;
        photosRef.current.forEach((photo) => {
          if (photo.objectUrl.startsWith("blob:")) URL.revokeObjectURL(photo.objectUrl);
        });
        clearDocumentCache();
        clearPdfDocumentCache();
        receiptsByPhotoIdRef.current.clear();
        savedSegmentsByPhotoIdRef.current.clear();
        photosRef.current = [];
        rowsRef.current = [];
        setPhotos([]);
        setRows([]);
        setTotalReceiptsFound(0);
        setRecentDiscoveries([]);
        setFailedBatches([]);
        setDuplicateReviewError(null);
        setReadingPhase("idle");
      }
      authenticatedUserIdRef.current = nextUserId;
      hasResolvedAuthIdentityRef.current = true;

      if (shouldHydrate) {
        const runIdAtStart = pipelineRunIdRef.current;
        hasHydratedSessionRef.current = false;
        void loadChapterSession(nextUserId).then((saved) => {
          if (
            authenticatedUserIdRef.current !== nextUserId ||
            pipelineRunIdRef.current !== runIdAtStart ||
            photosRef.current.length > 0
          ) {
            return;
          }
          hasHydratedSessionRef.current = true;
          if (saved && saved.photos.length > 0) {
            const restoredPhotos = rehydratePersistedPhotos(saved.photos);
            photosRef.current = restoredPhotos;
            rowsRef.current = saved.rows;
            setPhotos(restoredPhotos);
            setRows(saved.rows);
          }
        });
      }
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (
      !hasResolvedAuthIdentityRef.current ||
      !hasHydratedSessionRef.current ||
      readingPhase !== "idle"
    ) {
      return;
    }
    const donePhotos = photos.filter((p) => p.status === "done");
    if (donePhotos.length === 0) {
      return;
    }
    void saveChapterSession(authenticatedUserIdRef.current, {
      photos: donePhotos.map(({ objectUrl: _omit, ...rest }) => rest),
      rows,
      updatedAt: Date.now(),
    });
  }, [photos, rows, readingPhase]);

  const photosRef = useRef<UploadedPhoto[]>([]);
  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);

  const rowsRef = useRef<ReceiptRow[]>([]);
  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);

  const pipelineRunIdRef = useRef<number>(0);
  const receiptsByPhotoIdRef = useRef<Map<string, RawReceiptFromModel[]>>(new Map());
  const savedSegmentsByPhotoIdRef = useRef<Map<string, SegmentCorrectionMetadata[]>>(new Map());

  const requestReadBatch = async (
    batch: UploadedPhoto[],
    totalPhotosCount: number,
    accountUserId: string | null
  ): Promise<RawReceiptFromModel[]> => {
    const providerConfig = getProviderChatRequestConfig(receiptModel, accountUserId);
    const headers = new Headers(providerConfig.headers);
    if (!confirmUnredactedImages(headers, batch.length)) {
      throw new Error(UNREDACTED_IMAGES_DECLINED_MESSAGE);
    }
    const photosForRequest = await Promise.all(
      batch.map(async (photo) => {
        const mimeType = photo.mimeType || "image/jpeg";
        const fileBlob = photo.base64Data ? base64ToBlob(photo.base64Data, mimeType) : photo.file;
        if (!fileBlob) throw new Error(`Could not load ${photo.name} for upload.`);
        let storagePath: string | undefined;
        if (accountUserId) {
          try {
            storagePath = await uploadBlobForProcessing(
              fileBlob,
              photo.name,
              "image",
              accountUserId
            );
          } catch (storageErr) {
            console.warn("Storage upload failed for image, falling back to base64:", storageErr);
          }
        }
        const base64Data = storagePath
          ? undefined
          : photo.base64Data || (await readBlobAsBase64(fileBlob));
        return {
          globalIndex: photo.globalIndex,
          totalPhotos: totalPhotosCount,
          mimeType,
          ...(storagePath ? { storagePath } : { base64Data }),
        };
      })
    );
    const payload = {
      model: receiptModel,
      ...providerConfig.customModelFields,
      photos: photosForRequest,
    };

    const requestInit: RequestInit = {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    };
    const idToken = await getSupabaseAccessToken();
    if (idToken && !accountUserId) {
      throw new Error("The signed-in account changed. Retry this receipt batch.");
    }
    const res =
      idToken && accountUserId
        ? await authenticatedChatFetch("/api/read-receipts", requestInit, accountUserId)
        : await fetch("/api/read-receipts", requestInit);
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `Batch request failed (${res.status})`);
    }
    const data = await res.json();
    return Array.isArray(data.receipts) ? data.receipts : [];
  };

  const requestParsePdfOnce = async (
    photo: UploadedPhoto,
    accountUserId: string | null,
    headers: Headers
  ): Promise<Response> => {
    const providerConfig = getProviderChatRequestConfig(receiptModel, accountUserId);
    const pdfBlob =
      photo.file || (photo.base64Data ? base64ToBlob(photo.base64Data, "application/pdf") : null);
    if (!pdfBlob) throw new Error(`Could not load ${photo.name} for upload.`);

    let storagePath: string | undefined;
    if (accountUserId) {
      try {
        storagePath = await uploadBlobForProcessing(pdfBlob, photo.name, "pdf", accountUserId);
      } catch (storageErr) {
        console.warn("Storage upload failed, falling back to base64 PDF payload:", storageErr);
      }
    }

    const base64Data = storagePath
      ? undefined
      : photo.base64Data || (await readBlobAsBase64(pdfBlob));

    const payload = storagePath
      ? {
          mimeType: "application/pdf",
          storagePath,
          fileName: photo.name,
          model: receiptModel,
          ...providerConfig.customModelFields,
        }
      : {
          mimeType: "application/pdf",
          base64Data,
          fileName: photo.name,
          model: receiptModel,
          ...providerConfig.customModelFields,
        };

    new Headers(providerConfig.headers).forEach((value, name) => {
      if (!headers.has(name)) headers.set(name, value);
    });
    const requestInit: RequestInit = {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    };
    const idToken = await getSupabaseAccessToken();
    if (idToken && !accountUserId) {
      throw new Error("The signed-in account changed. Retry this PDF.");
    }
    return idToken && accountUserId
      ? authenticatedChatFetch("/api/parse-pdf-chapters", requestInit, accountUserId)
      : fetch("/api/parse-pdf-chapters", requestInit);
  };

  const requestParsePdf = async (
    photo: UploadedPhoto,
    accountUserId: string | null
  ): Promise<ParsedPdfResult> => {
    let response = await requestParsePdfOnce(photo, accountUserId, new Headers());
    // A scanned PDF is read as page images, which can't be redacted: ask, then send it again
    // (the server discards each upload once it answers, so the retry uploads afresh).
    if (response.status === 409) {
      const errorData = await response
        .clone()
        .json()
        .catch(() => ({}));
      if (isUnredactedImagesConsentRequired(errorData)) {
        const headers = new Headers();
        // The server says redaction is on, whatever this device's copy says, so always ask.
        if (!askToSendUnredactedImages(headers, "the scanned pages of this PDF")) {
          throw new Error(UNREDACTED_IMAGES_DECLINED_MESSAGE);
        }
        response = await requestParsePdfOnce(photo, accountUserId, headers);
      }
    }

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      const message =
        typeof errorData.error === "string"
          ? errorData.error.replace(/^MISSING_API_KEY(?::[^:]+)?:/, "")
          : `PDF parse request failed (${response.status})`;
      throw new Error(message);
    }
    return (await response.json()) as ParsedPdfResult;
  };

  const finalizeMergedReceiptsAndTransition = async (
    runId: number,
    accountUserId: string | null,
    activePhotosSnapshot?: UploadedPhoto[]
  ) => {
    const isCurrentIdentity = () =>
      pipelineRunIdRef.current === runId && authenticatedUserIdRef.current === accountUserId;
    if (!isCurrentIdentity()) return;

    const orderedPhotos = [...(activePhotosSnapshot ?? photosRef.current)].sort(
      (a, b) => a.globalIndex - b.globalIndex
    );

    const existingRowsByPhotoKey = new Map<string, ReceiptRow>();
    for (const r of rowsRef.current) {
      if (r.source_photo_id && typeof r.receipt_index_in_photo === "number") {
        existingRowsByPhotoKey.set(`${r.source_photo_id}__${r.receipt_index_in_photo}`, r);
      }
    }

    const orderedRaw: Array<{
      raw: RawReceiptFromModel;
      photo: UploadedPhoto;
      receiptIndexInPhoto: number;
    }> = [];

    for (const photo of orderedPhotos) {
      const list = receiptsByPhotoIdRef.current.get(photo.id) || [];
      for (let rIdx = 0; rIdx < list.length; rIdx++) {
        orderedRaw.push({
          raw: {
            ...list[rIdx],
            photo_index: photo.globalIndex,
            doc_index: photo.docIndex ?? photo.globalIndex,
            doc_name: photo.displayName || photo.name,
          },
          photo,
          receiptIndexInPhoto: rIdx,
        });
      }
    }

    let initialRows: ReceiptRow[] = orderedRaw.map((entry, idx) => {
      const rowNumber = idx + 1;
      const existing = existingRowsByPhotoKey.get(
        `${entry.photo.id}__${entry.receiptIndexInPhoto}`
      );
      if (existing) {
        return {
          ...existing,
          row: rowNumber,
          photo_index: entry.photo.globalIndex,
          doc_index: entry.photo.docIndex ?? entry.photo.globalIndex,
          doc_name: entry.photo.displayName || entry.photo.name,
          source_meta: existing.source_meta ?? entry.photo.sourceMeta,
        };
      }
      return sanitizeRawReceipt(
        entry.raw,
        rowNumber,
        entry.photo.globalIndex,
        entry.photo.sourceMeta,
        entry.photo.id,
        entry.receiptIndexInPhoto,
        entry.photo.docIndex ?? entry.photo.globalIndex,
        entry.photo.displayName || entry.photo.name
      );
    });

    for (const photo of orderedPhotos) {
      const savedSegments = savedSegmentsByPhotoIdRef.current.get(photo.id);
      if (!savedSegments || savedSegments.length === 0) continue;
      const hasExistingRows = rowsRef.current.some((r) => r.source_photo_id === photo.id);
      if (hasExistingRows) continue;
      initialRows = applySegmentsToDocumentRows(
        initialRows,
        {
          photoId: photo.id,
          docIndex: photo.docIndex ?? photo.globalIndex,
          photoIndex: photo.globalIndex,
        },
        savedSegments,
        photo
      );
    }

    const isPurePdfDocument =
      orderedPhotos.length > 0 &&
      orderedPhotos.every((p) => isPdfFile(p.file, p.name) || p.mimeType === "application/pdf");
    const isDocChapters =
      isPurePdfDocument || (initialRows.length > 0 && initialRows.every((r) => isChapterItem(r)));

    const sortedInitialRows = isDocChapters
      ? sortChapterItems(initialRows).map((r, i) => ({ ...r, row: i + 1 }))
      : initialRows;

    let modelDuplicates: Array<{
      row: number;
      duplicate_of: number;
      reason: string;
    }> = [];
    setDuplicateReviewError(null);

    if (!isPurePdfDocument && !isDocChapters) {
      setReadingPhase("checking_duplicates");
      let hasCandidatePair = false;
      for (let i = 0; i < sortedInitialRows.length && !hasCandidatePair; i++) {
        const a = sortedInitialRows[i].final_total ?? sortedInitialRows[i].printed_total ?? null;
        if (a === null) continue;
        for (let j = i + 1; j < sortedInitialRows.length; j++) {
          const b = sortedInitialRows[j].final_total ?? sortedInitialRows[j].printed_total ?? null;
          if (b !== null && Math.abs(a - b) <= Math.max(1.5, a * 0.05)) {
            hasCandidatePair = true;
            break;
          }
        }
      }

      if (sortedInitialRows.length >= 2 && hasCandidatePair) {
        try {
          const providerConfig = getProviderChatRequestConfig(receiptModel, accountUserId);
          const requestInit: RequestInit = {
            method: "POST",
            headers: providerConfig.headers,
            body: JSON.stringify({
              model: receiptModel,
              ...providerConfig.customModelFields,
              rows: sortedInitialRows.map((r) => ({
                row: r.row,
                photo_index: r.photo_index,
                merchant: r.merchant,
                date: r.date,
                time: r.time,
                final_total: r.final_total,
                printed_total: r.printed_total,
                currency: r.currency,
                card_last4: r.card_last4,
                source_type: r.source_meta?.sourceType || "manual_upload",
              })),
            }),
          };
          // Signed-in users can resolve saved vault credentials; anonymous users send BYOK headers.
          const idToken = await getSupabaseAccessToken();
          if (!isCurrentIdentity()) return;
          if (idToken && !accountUserId) {
            throw new Error("The signed-in account changed. Retry duplicate review.");
          }
          const dupRes = idToken
            ? await authenticatedChatFetch(
                "/api/check-duplicates",
                requestInit,
                accountUserId ?? undefined
              )
            : await fetch("/api/check-duplicates", requestInit);
          if (!isCurrentIdentity()) return;
          if (!dupRes.ok) {
            const failure = (await dupRes.json().catch(() => null)) as { error?: unknown } | null;
            throw new Error(
              typeof failure?.error === "string"
                ? failure.error.replace(/^MISSING_API_KEY:[^:]+:/, "")
                : "Duplicate review failed. Check the selected model and provider connection."
            );
          }
          const dupData = (await dupRes.json()) as { duplicates?: unknown };
          if (!isCurrentIdentity()) return;
          if (!Array.isArray(dupData.duplicates)) {
            throw new Error("The selected model returned an invalid duplicate review response.");
          }
          modelDuplicates = dupData.duplicates;
        } catch (e) {
          if (!isCurrentIdentity()) return;
          const message = e instanceof Error ? e.message : "Duplicate review failed.";
          setDuplicateReviewError(message);
          console.warn("Duplicate review failed; retaining deterministic receipt checks.");
        }
      }
    }

    if (!isCurrentIdentity()) return;

    setReadingPhase("adding_up");
    const verifiedRows = applyCodeVerifiedDuplicates(sortedInitialRows, modelDuplicates);
    const finalVerifiedRows = isDocChapters
      ? sortChapterItems(verifiedRows).map((r, i) => ({ ...r, row: i + 1 }))
      : verifiedRows;
    rowsRef.current = finalVerifiedRows;
    setRows(finalVerifiedRows);
    setReadingPhase("idle");

    if (
      typeof window !== "undefined" &&
      !window.location.pathname.includes("/chat") &&
      !window.location.search.includes("view=chapters") &&
      window.location.pathname !== "/results"
    ) {
      navigate("/chat?view=chapters");
    }
  };

  const runBatchesPipeline = useCallback(
    async (
      targetPhotos: UploadedPhoto[],
      overrideTotalCount?: number,
      allPhotosSnapshot?: UploadedPhoto[]
    ) => {
      const runId = ++pipelineRunIdRef.current;
      const accountUserId = authenticatedUserIdRef.current;
      const isCurrentIdentity = () =>
        pipelineRunIdRef.current === runId && authenticatedUserIdRef.current === accountUserId;
      setReadingPhase("reading_photos");
      setFailedBatches([]);

      const targetIds = new Set(targetPhotos.map((p) => p.id));
      setPhotos((prev) => {
        const next = prev.map((p) =>
          targetIds.has(p.id) ? { ...p, status: "reading" as const, errorText: undefined } : p
        );
        photosRef.current = next;
        return next;
      });

      const processedPhotos: UploadedPhoto[] = [];
      const newFailedBatches: FailedBatchInfo[] = [];

      const prepResults = await Promise.all(
        targetPhotos.map(async (p) => {
          try {
            const ready = await processPhotoInBrowser({
              ...p,
              status: "reading" as const,
              errorText: undefined,
            });
            return { ok: true as const, photo: ready };
          } catch (err: unknown) {
            const message = err instanceof Error ? err.message : `Could not process ${p.name}`;
            return { ok: false as const, photo: p, message };
          }
        })
      );

      if (!isCurrentIdentity()) return;

      const processedById = new Map<string, UploadedPhoto>();
      const failedPrepIds = new Map<string, string>();

      for (const res of prepResults) {
        if (res.ok) {
          processedPhotos.push(res.photo);
          processedById.set(res.photo.id, res.photo);
        } else {
          failedPrepIds.set(res.photo.id, res.message);
          newFailedBatches.push({
            batchId: 900 + res.photo.globalIndex,
            startPhotoIndex: res.photo.globalIndex,
            endPhotoIndex: res.photo.globalIndex,
            photoIds: [res.photo.id],
            errorMessage: res.message,
          });
        }
      }

      setPhotos((prev) => {
        const next = prev.map((p) => {
          if (processedById.has(p.id)) return processedById.get(p.id)!;
          if (failedPrepIds.has(p.id)) {
            return {
              ...p,
              status: "error" as const,
              errorText: failedPrepIds.get(p.id),
            };
          }
          return p;
        });
        photosRef.current = next;
        return next;
      });

      if (processedPhotos.length === 0) {
        setFailedBatches(newFailedBatches);
        setReadingPhase("idle");
        return;
      }

      const totalCount =
        overrideTotalCount ?? allPhotosSnapshot?.length ?? photosRef.current.length;
      const batches = buildPhotoBatches(processedPhotos);

      let nextBatchIndex = 0;

      const worker = async () => {
        while (nextBatchIndex < batches.length) {
          if (!isCurrentIdentity()) return;
          const bIdx = nextBatchIndex++;
          const batch = batches[bIdx];
          const batchPhotoIds = new Set(batch.map((p) => p.id));
          const photoByGlobalIdx = new Map<number, UploadedPhoto>();
          for (const p of batch) {
            photoByGlobalIdx.set(p.globalIndex, p);
          }

          try {
            const isSinglePdf =
              batch.length === 1 &&
              (isPdfFile(batch[0].file, batch[0].name) || batch[0].mimeType === "application/pdf");

            let batchReceipts: RawReceiptFromModel[] = [];
            let parsedPdfPhotoMeta: Partial<UploadedPhoto> | undefined;

            if (isSinglePdf) {
              const pdfPhoto = batch[0];
              const parsedPdf = await requestParsePdf(pdfPhoto, accountUserId);
              if (!isCurrentIdentity()) return;

              parsedPdfPhotoMeta = {
                extractionResult: parsedPdf,
                documentHash: parsedPdf.document_hash,
                pipelineVersion: parsedPdf.pipeline_version,
                extractionStatus: parsedPdf.status,
                extractionConfidence: parsedPdf.confidence,
                uncertainBoundaries: parsedPdf.uncertain_boundaries,
              };
              Object.assign(pdfPhoto, parsedPdfPhotoMeta);

              if (parsedPdf.document_hash) {
                const savedCorrection = await getSavedChapterCorrection(
                  parsedPdf.document_hash,
                  parsedPdf.pipeline_version || "5a.3.0"
                ).catch(() => null);
                if (!isCurrentIdentity()) return;
                if (savedCorrection && savedCorrection.userSegments.length > 0) {
                  savedSegmentsByPhotoIdRef.current.set(pdfPhoto.id, savedCorrection.userSegments);
                } else {
                  savedSegmentsByPhotoIdRef.current.delete(pdfPhoto.id);
                }
              }

              const rawChapters = parsedPdf.chapters || [];
              const chaptersWithDoc = rawChapters.map((ch) => ({
                ...ch,
                doc_index: pdfPhoto.docIndex ?? pdfPhoto.globalIndex,
                doc_name: pdfPhoto.displayName || pdfPhoto.name,
              }));
              const chapters = sortChapterItems(chaptersWithDoc);
              batchReceipts = chapters.map((ch, chIdx) => {
                const normChNum =
                  normalizeChapterNumber(ch.chapter_number) ??
                  normalizeChapterNumber(ch.title) ??
                  normalizeChapterNumber(ch.chapter_title) ??
                  chIdx + 1;
                return {
                  photo_index: pdfPhoto.globalIndex,
                  doc_index: pdfPhoto.docIndex ?? pdfPhoto.globalIndex,
                  doc_name: pdfPhoto.displayName || pdfPhoto.name,
                  segment_id: ch.id,
                  segment_type: ch.segment_type,
                  section_type: ch.section_type,
                  box_2d: [100, 100, 900, 900],
                  merchant: ch.title || `Chapter ${normChNum}`,
                  date: null,
                  time: null,
                  item_count: ch.word_count || null,
                  printed_total: null,
                  handwritten_tip: null,
                  final_total: null,
                  currency: "USD",
                  tax: null,
                  tax_label: null,
                  tax_id_or_vat: null,
                  is_tax_invoice: null,
                  category: "Other",
                  card_last4: null,
                  confidence: {
                    merchant: 0.98,
                    date: 1.0,
                    printed_total: 1.0,
                    handwritten_tip: 1.0,
                    currency: 1.0,
                    tax: 1.0,
                  },
                  flags: [
                    ...(!ch.is_explicit_chapter
                      ? [
                          {
                            type: "low_confidence" as const,
                            note: "Inferred chapter boundary from topical flow",
                            source: "model" as const,
                          },
                        ]
                      : []),
                    ...(ch.is_scanned || (parsedPdf.is_scanned_pdf && (ch.word_count ?? 0) === 0)
                      ? [
                          {
                            type: "unreadable_field" as const,
                            note: "Scanned image-only PDF: plain text unavailable; OCR recommended",
                            source: "model" as const,
                          },
                        ]
                      : []),
                  ],
                  chapter_number: normChNum,
                  chapter_title: ch.chapter_title || ch.title,
                  start_page: ch.start_page,
                  end_page: ch.end_page,
                  content: ch.content || ch.extracted_text || "",
                  extracted_text: ch.extracted_text || ch.content || "",
                  summary: ch.summary,
                  key_topics: ch.key_topics,
                  word_count: ch.word_count,
                  is_explicit_chapter: ch.is_explicit_chapter,
                  is_scanned:
                    ch.is_scanned ?? (parsedPdf.is_scanned_pdf && (ch.word_count ?? 0) === 0),
                  extraction_status: parsedPdf.status,
                  uncertain_boundaries: parsedPdf.uncertain_boundaries,
                  pipeline_version: parsedPdf.pipeline_version,
                  document_hash: parsedPdf.document_hash,
                  extraction_confidence: parsedPdf.confidence,
                };
              });
            } else {
              batchReceipts = await requestReadBatch(batch, totalCount, accountUserId);
            }
            if (!isCurrentIdentity()) return;

            const byPhotoId = new Map<string, RawReceiptFromModel[]>();
            for (const p of batch) {
              byPhotoId.set(p.id, []);
            }

            for (const rec of batchReceipts) {
              const matchedPhoto =
                photoByGlobalIdx.get(rec.photo_index) ??
                (typeof rec.photo_index === "number" &&
                rec.photo_index >= 1 &&
                rec.photo_index <= batch.length
                  ? batch[rec.photo_index - 1]
                  : batch[0]);
              const list = byPhotoId.get(matchedPhoto.id) || [];
              list.push({ ...rec, photo_index: matchedPhoto.globalIndex });
              byPhotoId.set(matchedPhoto.id, list);
            }

            for (const [photoId, list] of byPhotoId.entries()) {
              receiptsByPhotoIdRef.current.set(photoId, list);
            }

            let runningTotal = 0;
            const latestMerchants: Array<{
              merchant: string;
              total: number | null;
              currency: string;
            }> = [];
            receiptsByPhotoIdRef.current.forEach((list) => {
              runningTotal += list.length;
              for (const item of list) {
                if (item.merchant) {
                  latestMerchants.push({
                    merchant: item.merchant,
                    total: item.final_total ?? item.printed_total ?? null,
                    currency: item.currency || "USD",
                  });
                }
              }
            });
            setTotalReceiptsFound(runningTotal);
            setRecentDiscoveries(latestMerchants.slice(-6));

            setPhotos((prev) => {
              const next = prev.map((p) => {
                if (!batchPhotoIds.has(p.id)) return p;
                const foundForPhoto = byPhotoId.get(p.id)?.length ?? 0;
                return {
                  ...p,
                  ...(parsedPdfPhotoMeta ?? {}),
                  status: "done" as const,
                  receiptsCount: foundForPhoto,
                };
              });
              photosRef.current = next;
              return next;
            });
          } catch (err: unknown) {
            if (!isCurrentIdentity()) return;
            const message = err instanceof Error ? err.message : "Batch read failed";
            const startPhotoIndex = batch[0].globalIndex;
            const endPhotoIndex = batch[batch.length - 1].globalIndex;
            newFailedBatches.push({
              batchId: bIdx + 1,
              startPhotoIndex,
              endPhotoIndex,
              photoIds: batch.map((p) => p.id),
              errorMessage: message,
            });

            setPhotos((prev) => {
              const next = prev.map((p) =>
                batchPhotoIds.has(p.id) ? { ...p, status: "error" as const, errorText: message } : p
              );
              photosRef.current = next;
              return next;
            });
          }
        }
      };

      const workers = Array.from({ length: Math.min(MAX_PARALLEL_BATCHES, batches.length) }, () =>
        worker()
      );
      await Promise.all(workers);

      if (!isCurrentIdentity()) return;

      if (newFailedBatches.length > 0) {
        setFailedBatches(newFailedBatches);
        if (
          (typeof window !== "undefined" &&
            (window.location.pathname === "/results" ||
              window.location.search.includes("view=chapters") ||
              window.location.pathname === "/chat")) ||
          receiptsByPhotoIdRef.current.size > 0 ||
          rowsRef.current.length > 0
        ) {
          await finalizeMergedReceiptsAndTransition(runId, accountUserId, allPhotosSnapshot);
        } else {
          setReadingPhase("idle");
        }
        return;
      }

      await finalizeMergedReceiptsAndTransition(runId, accountUserId, allPhotosSnapshot);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [reducedMotion, receiptModel]
  );

  const runBatchesPipelineRef = useRef(runBatchesPipeline);
  runBatchesPipelineRef.current = runBatchesPipeline;

  const handleAddFiles = useCallback((fileList: FileList | File[]) => {
    const incoming = Array.from(fileList)
      .filter(isSupportedImageFile)
      .sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" })
      );
    if (incoming.length === 0) return;

    const startIdx = photosRef.current.length;
    const newlyAdded: UploadedPhoto[] = incoming.map((file, idx) => ({
      id: `${file.name}-${file.size}-${Date.now()}-${idx}-${Math.random()
        .toString(36)
        .slice(2, 7)}`,
      globalIndex: startIdx + idx + 1,
      docIndex: startIdx + idx + 1,
      file,
      name: file.name,
      displayName: stripFileExtension(file.name),
      objectUrl: URL.createObjectURL(file),
      status: "idle",
      receiptsCount: 0,
      sourceMeta: {
        sourceType: "manual_upload",
        costCenter: "Unassigned",
      },
    }));

    const combined = [...photosRef.current, ...newlyAdded].map((p, i) => ({
      ...p,
      globalIndex: i + 1,
      docIndex: p.docIndex ?? i + 1,
    }));
    photosRef.current = combined;
    setPhotos(combined);

    const pendingPhotos = combined.filter(
      (p) => p.status !== "done" || !receiptsByPhotoIdRef.current.has(p.id)
    );
    void runBatchesPipelineRef.current(
      pendingPhotos.length > 0 ? pendingPhotos : combined.slice(startIdx),
      combined.length,
      combined
    );
  }, []);

  const handleRemovePhoto = useCallback((id: string) => {
    const currentPhotos = photosRef.current;
    const target = currentPhotos.find((p) => p.id === id);

    receiptsByPhotoIdRef.current.delete(id);
    savedSegmentsByPhotoIdRef.current.delete(id);
    let runningTotal = 0;
    receiptsByPhotoIdRef.current.forEach((list) => {
      runningTotal += list.length;
    });
    setTotalReceiptsFound(runningTotal);
    if (runningTotal === 0) {
      setRecentDiscoveries([]);
    }

    setFailedBatches((prev) =>
      prev
        .map((b) => ({
          ...b,
          photoIds: b.photoIds.filter((pid) => pid !== id),
        }))
        .filter((b) => b.photoIds.length > 0)
    );

    if (target) {
      if (target.objectUrl.startsWith("blob:")) {
        URL.revokeObjectURL(target.objectUrl);
      }
      clearDocumentCache(target.id);
      if (target.objectUrl) {
        clearPdfDocumentCache(target.objectUrl);
      }
    }

    const survivingPhotos = currentPhotos.filter((p) => p.id !== id);
    const nextPhotos = survivingPhotos.map((p, i) => ({
      ...p,
      globalIndex: i + 1,
      docIndex: i + 1,
    }));
    const photoDescriptors = survivingPhotos.map((p, i) => ({
      id: p.id,
      globalIndex: i + 1,
      docIndex: i + 1,
      previousGlobalIndex: p.globalIndex,
      previousDocIndex: p.docIndex ?? p.globalIndex,
    }));

    photosRef.current = nextPhotos;
    setPhotos(nextPhotos);
    if (nextPhotos.length === 0) {
      void clearChapterSession(authenticatedUserIdRef.current);
    }

    const nextRows = removeDocumentRows(
      rowsRef.current,
      target
        ? {
            photoId: target.id,
            photoIndex: target.globalIndex,
            docIndex: target.docIndex ?? target.globalIndex,
          }
        : { photoId: id },
      photoDescriptors
    );
    rowsRef.current = nextRows;
    setRows(nextRows);
  }, []);

  const handleStartVisualise = () => {
    if (photos.length === 0 || !privacyAccepted || readingPhase !== "idle") {
      return;
    }
    const pendingPhotos = photos.filter(
      (p) => p.status !== "done" || !receiptsByPhotoIdRef.current.has(p.id)
    );
    if (pendingPhotos.length === 0) {
      const runId = ++pipelineRunIdRef.current;
      setFailedBatches([]);
      void finalizeMergedReceiptsAndTransition(runId, authenticatedUserIdRef.current, photos);
      return;
    }
    if (pendingPhotos.length < photos.length) {
      void runBatchesPipeline(pendingPhotos, photos.length, photos);
      return;
    }
    receiptsByPhotoIdRef.current.clear();
    setTotalReceiptsFound(0);
    setRecentDiscoveries([]);
    void runBatchesPipeline(photos, photos.length, photos);
  };

  const handleRetryFailedBatches = () => {
    if (failedBatches.length === 0 || readingPhase !== "idle") return;
    const failedIds = new Set(failedBatches.flatMap((b) => b.photoIds));
    const toRetry = photos.filter((p) => failedIds.has(p.id));
    if (toRetry.length > 0) {
      void runBatchesPipeline(toRetry, photos.length, photos);
    }
  };

  const handleUpdateRow = useCallback(
    (rowNumber: number, updater: (prev: ReceiptRow) => ReceiptRow) => {
      setRows((prevRows) => {
        const next = prevRows.map((r) => (r.row === rowNumber ? updater(r) : r));
        rowsRef.current = next;
        return next;
      });
    },
    []
  );

  const handleReplaceDocumentChapters = useCallback(
    (
      target: DocumentChapterTarget,
      segments: readonly SegmentCorrectionMetadata[]
    ): ReceiptRow[] => {
      const targetPhoto = photosRef.current.find((p) =>
        target.photoId
          ? p.id === target.photoId
          : target.docIndex !== undefined
            ? (p.docIndex ?? p.globalIndex) === target.docIndex
            : target.photoIndex !== undefined
              ? p.globalIndex === target.photoIndex
              : false
      );
      const next = applySegmentsToDocumentRows(rowsRef.current, target, segments, targetPhoto);
      rowsRef.current = next;
      setRows(next);
      if (targetPhoto) {
        const docRowCount = next.filter((r) => rowMatchesDocument(r, target)).length;
        setPhotos((prev) => {
          const updatedPhotos = prev.map((p) =>
            p.id === targetPhoto.id ? { ...p, receiptsCount: docRowCount } : p
          );
          photosRef.current = updatedPhotos;
          return updatedPhotos;
        });
      }
      return next;
    },
    []
  );

  const handleChangeCostCenter = useCallback((rowId: string, newCostCenter: string) => {
    setRows((prevRows) => {
      const next = prevRows.map((r) => (r.id === rowId ? { ...r, cost_center: newCostCenter } : r));
      rowsRef.current = next;
      return next;
    });
  }, []);

  const handleNewPile = useCallback(() => {
    pipelineRunIdRef.current++;
    photosRef.current.forEach((p) => {
      if (p.objectUrl.startsWith("blob:")) {
        URL.revokeObjectURL(p.objectUrl);
      }
    });
    clearDocumentCache();
    clearPdfDocumentCache();
    void clearChapterSession(authenticatedUserIdRef.current);
    receiptsByPhotoIdRef.current.clear();
    savedSegmentsByPhotoIdRef.current.clear();
    photosRef.current = [];
    rowsRef.current = [];
    setPhotos([]);
    setRows([]);
    setTotalReceiptsFound(0);
    setRecentDiscoveries([]);
    setFailedBatches([]);
    setReadingPhase("idle");
    setDuplicateReviewError(null);
    if (typeof window === "undefined" || window.location.pathname !== "/chat") {
      navigate("/");
    }
  }, [navigate]);

  const engineOutput = useMemo(
    () => computeShoeboxEngine(rows, Math.max(1, photos.length)),
    [rows, photos.length]
  );

  const contextValue: AppContextType = {
    photos,
    setPhotos,
    rows,
    setRows,
    privacyAccepted,
    setPrivacyAccepted,
    readingPhase,
    totalReceiptsFound,
    recentDiscoveries,
    failedBatches,
    receiptModel,
    setReceiptModel,
    duplicateReviewError,
    setDuplicateReviewError,
    isDemo,
    isPdfDemo,
    engineOutput,
    handleAddFiles,
    handleRemovePhoto,
    handleStartVisualise,
    handleRetryFailedBatches,
    handleUpdateRow,
    handleReplaceDocumentChapters,
    handleChangeCostCenter,
    handleNewPile,
  };

  if (typeof window !== "undefined") {
    window.__SHOBOX_APP_CONTEXT_VALUE__ = contextValue;
  }

  return <AppContext.Provider value={contextValue}>{children}</AppContext.Provider>;
};
