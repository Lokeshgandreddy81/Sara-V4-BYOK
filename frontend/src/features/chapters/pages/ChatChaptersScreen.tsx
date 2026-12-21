import React, { useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Upload } from "lucide-react";
import { ResultsView } from "../components/ResultsView";
import { useAppContext } from "../state/useAppContext";
import { ChaptersIntroModal } from "../components/ChaptersIntroModal";
import { useFeatureIntroModal } from "../../../app/hooks/useFeatureIntroModal";
import { normalizeChapterDocumentId } from "../services/chapterIndexClient";
import { computeShoeboxEngine } from "../services/engine";
import { isPdfFile } from "../services/imageProcessor";
import type {
  LinkThreadDocumentInput,
  LinkedThreadDocument,
} from "../services/threadDocumentLinks";

export interface ChatChaptersScreenProps {
  onClose?: () => void;
  onOpenProviders?: () => void;
  linkedDocument?: LinkedThreadDocument | null;
  onRelinkDocument?: (nextDocument: LinkThreadDocumentInput) => void;
}

function matchesLinkedDocumentId(
  targetId: string | null,
  ...candidateIds: Array<string | null | undefined>
): boolean {
  if (!targetId) return false;
  return candidateIds.some((candidate) => normalizeChapterDocumentId(candidate ?? undefined) === targetId);
}

export const ChatChaptersScreen: React.FC<ChatChaptersScreenProps> = ({
  onClose,
  onOpenProviders,
  linkedDocument = null,
  onRelinkDocument,
}) => {
  const { isOpen: isIntroOpen, closeIntro: handleCloseIntro } = useFeatureIntroModal("chapters");
  const reattachInputRef = useRef<HTMLInputElement | null>(null);
  const [isDraggingPdf, setIsDraggingPdf] = useState(false);
  const reattachBaselineIdsRef = useRef<Set<string> | null>(null);
  const reattachedPhotoIdRef = useRef<string | null>(null);
  const reattachedUpgradedHashRef = useRef<string | null>(null);
  const previousTargetDocIdRef = useRef<string | null>(null);

  const {
    photos,
    rows,
    engineOutput,
    readingPhase,
    failedBatches,
    receiptModel,
    setReceiptModel,
    duplicateReviewError,
    setDuplicateReviewError,
    handleRetryFailedBatches,
    handleUpdateRow,
    handleReplaceDocumentChapters,
    handleChangeCostCenter,
    handleAddFiles,
    handleRemovePhoto,
    handleNewPile,
  } = useAppContext();

  const targetDocumentId = useMemo(
    () => normalizeChapterDocumentId(linkedDocument?.documentId),
    [linkedDocument?.documentId]
  );

  // When a user re-attaches a PDF from this screen, bind the thread to the exact newly added photo ID
  // and upgrade it to the canonical SHA-256 documentHash once parsing finishes.
  useEffect(() => {
    const baseline = reattachBaselineIdsRef.current;
    if (baseline && onRelinkDocument) {
      const addedPdf = photos.find(
        (photo) =>
          !baseline.has(photo.id) &&
          (isPdfFile(photo.file) ||
            photo.mimeType === "application/pdf" ||
            /\.pdf$/i.test(photo.name || ""))
      );
      if (addedPdf) {
        reattachBaselineIdsRef.current = null;
        reattachedPhotoIdRef.current = addedPdf.id;
        reattachedUpgradedHashRef.current = null;
        onRelinkDocument({
          documentId: addedPdf.documentHash || addedPdf.id,
          documentTitle: addedPdf.name || linkedDocument?.documentTitle || "Document.pdf",
          hybridRagIndexed: false,
        });
      }
      return;
    }

    const trackedId = reattachedPhotoIdRef.current;
    if (!trackedId || !onRelinkDocument) return;
    const trackedPhoto = photos.find((photo) => photo.id === trackedId);
    if (!trackedPhoto) {
      reattachedPhotoIdRef.current = null;
      reattachedUpgradedHashRef.current = null;
      return;
    }
    if (
      trackedPhoto.documentHash &&
      trackedPhoto.documentHash !== reattachedUpgradedHashRef.current
    ) {
      reattachedUpgradedHashRef.current = trackedPhoto.documentHash;
      const photoRows = rows.filter(
        (row) =>
          row.source_photo_id === trackedPhoto.id ||
          row.document_hash === trackedPhoto.documentHash
      );
      const maxEndPage = photoRows.reduce((max, row) => Math.max(max, row.end_page ?? 0), 0);
      const pageCount =
        trackedPhoto.extractionResult?.total_pages ?? (maxEndPage > 0 ? maxEndPage : undefined);
      onRelinkDocument({
        documentId: trackedPhoto.documentHash,
        documentTitle: trackedPhoto.name || linkedDocument?.documentTitle || "Document.pdf",
        ...(pageCount ? { pageCount } : {}),
        ...(photoRows.length > 0 ? { chapterCount: photoRows.length } : {}),
        hybridRagIndexed: false,
      });
    }
  }, [linkedDocument?.documentTitle, onRelinkDocument, photos, rows]);

  useEffect(() => {
    const previousTarget = previousTargetDocIdRef.current;
    previousTargetDocIdRef.current = targetDocumentId;
    if (previousTarget === targetDocumentId) return;

    const trackedId = reattachedPhotoIdRef.current;
    if (!trackedId || !targetDocumentId) return;
    const trackedPhoto = photos.find((photo) => photo.id === trackedId);
    if (!trackedPhoto) return;
    const matchesTracked = matchesLinkedDocumentId(
      targetDocumentId,
      trackedPhoto.id,
      trackedPhoto.documentHash
    );
    if (!matchesTracked) {
      reattachedPhotoIdRef.current = null;
      reattachedUpgradedHashRef.current = null;
    }
  }, [photos, targetDocumentId]);

  const scopedPhotos = useMemo(() => {
    if (!linkedDocument) return photos;
    return photos.filter((photo) =>
      matchesLinkedDocumentId(targetDocumentId, photo.id, photo.documentHash)
    );
  }, [linkedDocument, photos, targetDocumentId]);

  const scopedPhotoIds = useMemo(
    () => new Set(scopedPhotos.map((photo) => photo.id)),
    [scopedPhotos]
  );

  const scopedRawRows = useMemo(() => {
    if (!linkedDocument) return rows;
    return rows.filter(
      (row) =>
        (row.source_photo_id && scopedPhotoIds.has(row.source_photo_id)) ||
        matchesLinkedDocumentId(targetDocumentId, row.source_photo_id, row.document_hash)
    );
  }, [linkedDocument, rows, scopedPhotoIds, targetDocumentId]);

  const scopedEngineOutput = useMemo(() => {
    if (!linkedDocument) return engineOutput;
    return computeShoeboxEngine(scopedRawRows, Math.max(1, scopedPhotos.length));
  }, [engineOutput, linkedDocument, scopedPhotos.length, scopedRawRows]);

  const isLinkedFileMissingLocally = Boolean(
    linkedDocument && scopedPhotos.length === 0 && scopedEngineOutput.computedRows.length === 0
  );

  const handleReattachFiles = (files: File[]) => {
    const pdfs = files.filter(
      (file) => file.type === "application/pdf" || /\.pdf$/i.test(file.name)
    );
    if (pdfs.length === 0) return;
    reattachBaselineIdsRef.current = new Set(photos.map((photo) => photo.id));
    void handleAddFiles(pdfs);
  };

  return (
    <div className="flex-1 w-full h-full min-h-0 overflow-hidden flex flex-col bg-[var(--surface-base)] relative">
      {isLinkedFileMissingLocally && linkedDocument ? (
        <div className="flex-1 w-full flex items-center justify-center p-6 bg-[var(--surface-base)]">
          <div
            onDragOver={(event) => {
              event.preventDefault();
              setIsDraggingPdf(true);
            }}
            onDragLeave={() => setIsDraggingPdf(false)}
            onDrop={(event) => {
              event.preventDefault();
              setIsDraggingPdf(false);
              handleReattachFiles(Array.from(event.dataTransfer.files));
            }}
            className={`w-full max-w-[460px] rounded-2xl border-0 bg-[var(--surface-raised)] p-7 flex flex-col gap-5 transition-shadow ${
              isDraggingPdf ? "ring-2 ring-[var(--accent-brand,var(--text-muted))]/50" : ""
            }`}
          >
            <div className="flex items-start gap-3.5">
              <span
                aria-hidden="true"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-inset)] text-[var(--text-strong)]"
              >
                <BookOpen size={18} strokeWidth={1.7} />
              </span>
              <div className="min-w-0 flex flex-col gap-1">
                <h2 className="m-0 font-serif text-[21px] font-normal leading-snug text-[var(--text-strong)] break-words">
                  {linkedDocument.documentTitle}
                </h2>
                <span className="text-[11.5px] text-[var(--text-muted)] tabular-nums">
                  {[
                    linkedDocument.pageCount
                      ? `${linkedDocument.pageCount} ${linkedDocument.pageCount === 1 ? "page" : "pages"}`
                      : null,
                    linkedDocument.chapterCount
                      ? `${linkedDocument.chapterCount} ${linkedDocument.chapterCount === 1 ? "chapter" : "chapters"}`
                      : null,
                    linkedDocument.hybridRagIndexed ? "Hybrid RAG ready" : "Linked thread PDF",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </div>
            </div>
            <p className="m-0 text-[13.5px] text-[var(--text-weak)] leading-relaxed">
              {linkedDocument.hybridRagIndexed
                ? "Drop the PDF here or re-attach it to open the 3-pane reader, or switch back to Chat to continue querying its cloud index."
                : "Drop the PDF here or re-attach it to open the 3-pane reader, or switch back to Chat to continue discussing it."}
            </p>
            <input
              ref={reattachInputRef}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={(event) => {
                const files = event.target.files ? Array.from(event.target.files) : [];
                if (files.length > 0) {
                  handleReattachFiles(files);
                }
                event.target.value = "";
              }}
            />
            <div className="flex items-center gap-2.5 pt-0.5">
              <button
                type="button"
                data-testid="reattach-linked-pdf-button"
                onClick={() => reattachInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-full border-0 bg-[var(--text-strong)] hover:opacity-90 px-4.5 py-2 text-[12.5px] font-medium text-[var(--surface-base)] transition-opacity cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,var(--border-weak))]"
              >
                <Upload size={13} strokeWidth={2} aria-hidden="true" />
                <span>Re-attach PDF</span>
              </button>
              {onClose ? (
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-full border-0 bg-transparent px-3.5 py-2 text-[12.5px] font-medium text-[var(--text-weak)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)] transition-colors cursor-pointer"
                >
                  Back to Chat
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : (
        <ResultsView
          photos={scopedPhotos}
          computedRows={scopedEngineOutput.computedRows}
          merchantTiles={scopedEngineOutput.merchantTiles}
          reconciliation={scopedEngineOutput.reconciliation}
          readingPhase={readingPhase}
          failedBatches={failedBatches}
          receiptModel={receiptModel}
          onReceiptModelChange={(model) => {
            setReceiptModel(model);
            setDuplicateReviewError(null);
          }}
          duplicateReviewError={duplicateReviewError}
          onRetryFailedBatches={handleRetryFailedBatches}
          onUpdateRow={handleUpdateRow}
          onReplaceDocumentChapters={handleReplaceDocumentChapters}
          onChangeCostCenter={handleChangeCostCenter}
          onAddFiles={handleAddFiles}
          onRemovePhoto={handleRemovePhoto}
          onOpenProviders={onOpenProviders}
          onNewPile={handleNewPile}
          onBack={linkedDocument ? undefined : onClose}
          isEmbedded={true}
        />
      )}

      {/* First-Time Welcome Intro Modal */}
      <ChaptersIntroModal isOpen={isIntroOpen} onClose={handleCloseIntro} />
    </div>
  );
};

export default ChatChaptersScreen;
