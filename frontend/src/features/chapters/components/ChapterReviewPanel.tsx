import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Eye,
  GitMerge,
  MoreHorizontal,
  Plus,
  Scissors,
  Save,
  Trash2,
  RotateCcw,
  X,
} from "lucide-react";
import type { SegmentCorrectionMetadata, UncertainBoundary } from "@charan-interiors/contracts";
import { SegmentTypePicker } from "./SegmentTypePicker";
import {
  addSegmentAfter,
  autoMergeSubheadingSegments,
  changeSegmentType,
  deleteSegment,
  getSavedChapterCorrection,
  mergeAdjacentSegments,
  renameSegment,
  setSegmentPageRange,
  splitSegment,
  submitChapterCorrection,
  summarizeReviewNotes,
  validateSegmentsForReview,
} from "../services/chapterReviewOps";

interface PageNumberInputProps {
  value: number;
  min: number;
  max?: number;
  disabled?: boolean;
  ariaLabel: string;
  onCommit: (nextValue: number) => void;
}

/**
 * Buffered numeric input so users can clear or type multi-digit page numbers smoothly.
 */
const PageNumberInput: React.FC<PageNumberInputProps> = ({
  value,
  min,
  max,
  disabled,
  ariaLabel,
  onCommit,
}) => {
  const [draft, setDraft] = useState(String(value));
  const [isFocused, setIsFocused] = useState(false);

  useEffect(() => {
    if (!isFocused) {
      setDraft(String(value));
    }
  }, [value, isFocused]);

  const commitDraft = (raw: string) => {
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isInteger(parsed) || parsed < 1) {
      setDraft(String(value));
      return;
    }
    const clampedMin = Math.max(min, parsed);
    const bounded = max && max >= min ? Math.min(max, clampedMin) : clampedMin;
    if (bounded !== value) {
      onCommit(bounded);
    }
    setDraft(String(bounded));
  };

  return (
    <input
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      value={isFocused ? draft : String(value)}
      disabled={disabled}
      onFocus={(e) => {
        setDraft(String(value));
        setIsFocused(true);
        e.currentTarget.select();
      }}
      onChange={(e) => {
        const cleaned = e.target.value.replace(/[^\d]/g, "");
        setDraft(cleaned);
        if (cleaned) {
          const parsed = Number.parseInt(cleaned, 10);
          if (Number.isInteger(parsed) && parsed >= min && (!max || parsed <= max)) {
            onCommit(parsed);
          }
        }
      }}
      onBlur={() => {
        setIsFocused(false);
        commitDraft(draft);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.currentTarget.blur();
        } else if (e.key === "Escape") {
          setDraft(String(value));
          setIsFocused(false);
        }
      }}
      aria-label={ariaLabel}
      className="chapter-review-page-input h-7 w-9 appearance-none border-0 bg-transparent px-0 py-1 text-center font-mono text-xs font-medium text-neutral-900 outline-none focus-visible:ring-2 focus-visible:ring-brand-purple/50 focus-visible:ring-offset-2 tabular-nums"
    />
  );
};

export interface ChapterReviewPanelProps {
  documentHash: string;
  pipelineVersion: string;
  uncertainBoundaries: UncertainBoundary[];
  initialSegments: SegmentCorrectionMetadata[];
  machineSegments?: SegmentCorrectionMetadata[];
  wasAutoAccepted?: boolean;
  totalPages?: number;
  onPageSelect?: (pageNumber: number) => void;
  onPreviewRangeChange?: (startPage: number, endPage: number) => void;
  onSegmentsChange?: (updatedSegments: SegmentCorrectionMetadata[]) => void;
  onDismissReview: () => void;
  onSavedCorrection?: (updatedSegments: SegmentCorrectionMetadata[]) => void;
}

export const ChapterReviewPanel: React.FC<ChapterReviewPanelProps> = ({
  documentHash,
  pipelineVersion,
  uncertainBoundaries,
  initialSegments,
  machineSegments,
  wasAutoAccepted = false,
  totalPages,
  onPageSelect,
  onPreviewRangeChange,
  onSegmentsChange,
  onDismissReview,
  onSavedCorrection,
}) => {
  const [segments, setSegments] = useState<SegmentCorrectionMetadata[]>(initialSegments);
  const [baselineSegments, setBaselineSegments] =
    useState<SegmentCorrectionMetadata[]>(initialSegments);
  const [correctionVersion, setCorrectionVersion] = useState(0);
  const [isLoadingSavedCorrection, setIsLoadingSavedCorrection] = useState(true);
  const [showUncertainties, setShowUncertainties] = useState(false);
  const [showAllUncertainties, setShowAllUncertainties] = useState(false);
  const [preAutoMergeSnapshot, setPreAutoMergeSnapshot] = useState<
    SegmentCorrectionMetadata[] | null
  >(null);
  const [openActionsId, setOpenActionsId] = useState<string | null>(null);
  const [customSplitPage, setCustomSplitPage] = useState("");
  const [customSplitTitle, setCustomSplitTitle] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionError, setSubmissionError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const actionsMenuRef = useRef<HTMLDivElement | null>(null);
  const actionTriggerRef = useRef<HTMLButtonElement | null>(null);
  const contentScrollRef = useRef<HTMLDivElement | null>(null);
  const dismissTimerRef = useRef<number | null>(null);
  const initialSegmentsRef = useRef(initialSegments);
  initialSegmentsRef.current = initialSegments;
  const machineSegmentsRef = useRef(machineSegments ?? initialSegments);
  machineSegmentsRef.current = machineSegments ?? initialSegments;
  const onSegmentsChangeRef = useRef(onSegmentsChange);
  onSegmentsChangeRef.current = onSegmentsChange;
  const hasEdits = JSON.stringify(segments) !== JSON.stringify(baselineSegments);

  useEffect(() => {
    return () => {
      if (dismissTimerRef.current !== null) {
        window.clearTimeout(dismissTimerRef.current);
        dismissTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    let active = true;
    const currentInitial = initialSegmentsRef.current;
    setSegments(currentInitial);
    setBaselineSegments(currentInitial);
    setCorrectionVersion(0);
    setIsLoadingSavedCorrection(true);
    setSubmissionError(null);

    if (!/^[a-f0-9]{64}$/i.test(documentHash)) {
      setIsLoadingSavedCorrection(false);
      return () => {
        active = false;
      };
    }

    void getSavedChapterCorrection(documentHash, pipelineVersion)
      .then((saved) => {
        if (!active || !saved) return;
        setSegments(saved.userSegments);
        setBaselineSegments(saved.userSegments);
        setCorrectionVersion(saved.version);
        if (JSON.stringify(saved.userSegments) !== JSON.stringify(initialSegmentsRef.current)) {
          onSegmentsChangeRef.current?.(saved.userSegments);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setSubmissionError(
            err instanceof Error
              ? `Saved edits could not be loaded: ${err.message}`
              : "Saved edits could not be loaded."
          );
        }
      })
      .finally(() => {
        if (active) setIsLoadingSavedCorrection(false);
      });

    return () => {
      active = false;
    };
  }, [documentHash, pipelineVersion]);

  useEffect(() => {
    if (!openActionsId) return;

    const dismissOnOutsideClick = (event: PointerEvent) => {
      const target = event.target;
      if (
        target instanceof Node &&
        !actionsMenuRef.current?.contains(target) &&
        !actionTriggerRef.current?.contains(target)
      ) {
        setOpenActionsId(null);
      }
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenActionsId(null);
        actionTriggerRef.current?.focus();
      }
    };

    document.addEventListener("pointerdown", dismissOnOutsideClick);
    document.addEventListener("keydown", dismissOnEscape);
    return () => {
      document.removeEventListener("pointerdown", dismissOnOutsideClick);
      document.removeEventListener("keydown", dismissOnEscape);
    };
  }, [openActionsId]);

  const validateSubmission = () => {
    if (!/^[a-f0-9]{64}$/i.test(documentHash)) {
      return "This document is missing its review ID. Reload the chapter extraction before saving.";
    }
    return validateSegmentsForReview(segments, totalPages);
  };

  const handleSaveCorrections = async () => {
    const validationMessage = validateSubmission();
    if (validationMessage) {
      setSubmissionError(validationMessage);
      return;
    }
    setIsSubmitting(true);
    setSubmissionError(null);
    const machineBaseline = machineSegmentsRef.current;
    try {
      const saved = await submitChapterCorrection({
        documentHash,
        pipelineVersion,
        version: correctionVersion + 1,
        machineSegments: machineBaseline,
        userSegments: segments,
        wasAutoAccepted,
        approvedAsIs: false,
      });
      setCorrectionVersion(saved.version);
      setBaselineSegments(segments);
      setPreAutoMergeSnapshot(null);
      setSuccessMessage("Corrections saved successfully.");
      onSegmentsChangeRef.current?.(segments);
      if (onSavedCorrection) {
        onSavedCorrection(segments);
      }
      if (dismissTimerRef.current !== null) window.clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = window.setTimeout(() => {
        dismissTimerRef.current = null;
        onDismissReview();
      }, 1200);
    } catch (err) {
      setSubmissionError(err instanceof Error ? err.message : "Failed to save corrections.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const groupedUncertainties = React.useMemo(
    () => summarizeReviewNotes(uncertainBoundaries),
    [uncertainBoundaries]
  );
  const autoMergePreview = React.useMemo(() => autoMergeSubheadingSegments(segments), [segments]);
  const visibleUncertainties = showAllUncertainties
    ? groupedUncertainties
    : groupedUncertainties.slice(0, 2);
  const commitSegments = (
    updatedSegments: SegmentCorrectionMetadata[],
    previewSegmentId?: string
  ) => {
    setSegments(updatedSegments);
    onSegmentsChangeRef.current?.(updatedSegments);
    if (previewSegmentId) {
      const previewSegment = updatedSegments.find((segment) => segment.id === previewSegmentId);
      if (previewSegment) {
        onPreviewRangeChange?.(previewSegment.start_page, previewSegment.end_page);
      }
    }
  };

  return (
    <div
      className="relative flex h-full w-full flex-col overflow-hidden bg-white text-neutral-900"
      aria-busy={isLoadingSavedCorrection}
    >
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between gap-3 bg-white px-4 py-3">
        <div className="min-w-0">
          <h2 className="truncate font-serif text-xl font-medium tracking-tight text-neutral-950">
            Review chapters
          </h2>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {preAutoMergeSnapshot ? (
            <button
              type="button"
              onClick={() => {
                commitSegments(preAutoMergeSnapshot);
                setPreAutoMergeSnapshot(null);
                setSuccessMessage("Restored chapters before auto-merge.");
              }}
              disabled={isSubmitting || isLoadingSavedCorrection}
              className="inline-flex h-7 items-center justify-center gap-1 rounded-full border border-neutral-300 bg-white px-2.5 text-[11px] font-medium text-neutral-800 transition-colors hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-700 focus-visible:ring-offset-2 cursor-pointer disabled:opacity-50"
              title="Undo auto-merge"
              aria-label="Undo auto-merge"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Undo</span>
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => {
              if (autoMergePreview.mergedCount === 0) return;
              setPreAutoMergeSnapshot(segments);
              setSubmissionError(null);
              commitSegments(autoMergePreview.segments);
              setSuccessMessage(
                `Merged ${autoMergePreview.mergedCount} subheading${autoMergePreview.mergedCount === 1 ? "" : "s"} into parent chapters. Review and click Save to keep.`
              );
            }}
            disabled={
              isSubmitting || isLoadingSavedCorrection || autoMergePreview.mergedCount === 0
            }
            className="inline-flex h-7 items-center justify-center gap-1 rounded-full border border-neutral-300 bg-white px-2.5 text-[11px] font-medium text-neutral-800 transition-colors hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-700 focus-visible:ring-offset-2 cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
            title="Collapse cover lines and same-page or single-page subheadings into parent chapters"
            aria-label="Auto-merge subheadings"
          >
            <GitMerge className="h-3 w-3" aria-hidden="true" />
            <span>Auto-merge subheadings</span>
          </button>
          <button
            type="button"
            onClick={handleSaveCorrections}
            disabled={isSubmitting || isLoadingSavedCorrection}
            className="inline-flex h-7 items-center justify-center gap-1 rounded-full bg-neutral-950 px-2.5 text-[11px] font-medium text-white transition-colors hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-700 focus-visible:ring-offset-2 cursor-pointer disabled:opacity-50"
            title="Save edits"
            aria-label="Save edits"
          >
            <Save className="h-3 w-3" aria-hidden="true" />
            <span>Save</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (hasEdits) {
                setSegments(baselineSegments);
                onSegmentsChange?.(baselineSegments);
              }
              onDismissReview();
            }}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-purple focus-visible:ring-offset-2 cursor-pointer"
            aria-label="Close review panel"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Messages */}
      {submissionError && (
        <div
          role="alert"
          className="flex items-center gap-2 border-b border-red-200 bg-red-50 px-4 py-2 text-xs text-red-800"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
          <span>{submissionError}</span>
        </div>
      )}
      {successMessage && (
        <div
          role="status"
          className="flex items-center gap-2 border-b border-neutral-200 bg-neutral-50 px-4 py-2 text-xs text-neutral-700"
        >
          <Check className="h-4 w-4 shrink-0 text-neutral-600" />
          <span>{successMessage}</span>
        </div>
      )}

      {/* Content Area */}
      <div ref={contentScrollRef} className="flex-1 space-y-4 overflow-y-auto px-4 py-2">
        {/* Uncertain Boundaries Section */}
        {uncertainBoundaries.length > 0 && (
          <section className="space-y-1">
            <button
              type="button"
              onClick={() => setShowUncertainties((showing) => !showing)}
              aria-expanded={showUncertainties}
              className="flex h-8 w-full items-center justify-between rounded-full px-1.5 text-left text-xs text-neutral-600 transition-colors hover:bg-neutral-50 hover:text-neutral-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-700 cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <AlertTriangle className="h-3.5 w-3.5 text-neutral-500" aria-hidden="true" />
                <span>Review notes</span>
                <span className="font-mono text-[11px] text-neutral-500 tabular-nums">
                  {groupedUncertainties.length}
                </span>
              </span>
              <ChevronDown
                className={`h-3.5 w-3.5 text-neutral-400 transition-transform ${showUncertainties ? "rotate-180" : ""}`}
                aria-hidden="true"
              />
            </button>
            {showUncertainties && (
              <>
                <div className="space-y-0.5 pl-1.5">
                  {visibleUncertainties.map((note) => (
                    <div
                      key={`ub_p${note.pageNumber}`}
                      className="flex min-h-8 items-center justify-between gap-3 rounded-md px-1.5 py-1 hover:bg-neutral-50"
                    >
                      <span
                        className="min-w-0 truncate text-xs text-neutral-700"
                        title={note.rawReasons.join("\n")}
                      >
                        {note.label}
                      </span>
                      <button
                        type="button"
                        onClick={() => onPageSelect && onPageSelect(note.pageNumber)}
                        disabled={!onPageSelect || isLoadingSavedCorrection}
                        className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-2 font-mono text-[11px] text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 tabular-nums disabled:opacity-40 cursor-pointer"
                        aria-label={`View page ${note.pageNumber}`}
                      >
                        <span>p. {note.pageNumber}</span>
                        <ChevronRight className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
                {groupedUncertainties.length > 2 && (
                  <button
                    type="button"
                    onClick={() => setShowAllUncertainties((showing) => !showing)}
                    className="ml-2 rounded-full px-2 py-1 text-[11px] font-medium text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-700 cursor-pointer"
                  >
                    {showAllUncertainties
                      ? "Show fewer"
                      : `Show all ${groupedUncertainties.length}`}
                  </button>
                )}
              </>
            )}
          </section>
        )}

        <section className="space-y-1">
          <div className="grid grid-cols-[minmax(0,1fr)_112px_64px] items-baseline gap-x-1">
            <h3 className="font-serif text-lg font-medium tracking-tight text-neutral-900">
              Chapters{" "}
              <span className="ml-1 font-sans text-xs font-normal text-neutral-500 tabular-nums">
                {segments.length}
              </span>
            </h3>
            <span className="text-center text-[10px] font-medium tracking-wide text-neutral-500 uppercase">
              Pages
            </span>
          </div>

          <div className="space-y-0.5">
            {segments.map((seg, idx) => {
              const canMergeWithNext = idx < segments.length - 1;
              const canSplit = seg.end_page > seg.start_page;
              const isActionsOpen = openActionsId === seg.id;
              return (
                <div
                  key={seg.id}
                  className="grid min-w-0 grid-cols-[minmax(0,1fr)_112px_64px] items-center gap-x-1 rounded-md px-1 py-1 transition-colors hover:bg-neutral-50"
                >
                  <div className="flex min-w-0 items-center gap-1">
                    <input
                      type="text"
                      value={seg.title}
                      disabled={isLoadingSavedCorrection}
                      onChange={(e) =>
                        commitSegments(renameSegment(segments, seg.id, e.target.value))
                      }
                      className="h-8 min-w-0 flex-1 truncate border-0 bg-transparent px-0.5 py-1 text-[13px] font-medium text-neutral-900 outline-none placeholder:text-neutral-400 focus-visible:ring-2 focus-visible:ring-brand-purple/50 focus-visible:ring-offset-2"
                      placeholder="Segment title"
                      aria-label={`Chapter title ${idx + 1}`}
                      title={seg.title}
                    />
                  </div>

                  <div className="flex shrink-0 items-center justify-self-center gap-0.5 text-neutral-700">
                    <span aria-hidden="true" className="font-mono text-[10px] text-neutral-400">
                      p.
                    </span>
                    <PageNumberInput
                      value={seg.start_page}
                      min={1}
                      max={totalPages}
                      disabled={isLoadingSavedCorrection}
                      ariaLabel={`Start page for ${seg.title}`}
                      onCommit={(nextPage) => {
                        const updatedSegments = setSegmentPageRange(
                          segments,
                          seg.id,
                          nextPage,
                          seg.end_page,
                          totalPages
                        );
                        commitSegments(updatedSegments, seg.id);
                      }}
                    />
                    <span aria-hidden="true" className="px-0.5 text-neutral-500">
                      –
                    </span>
                    <PageNumberInput
                      value={seg.end_page}
                      min={seg.start_page}
                      max={totalPages}
                      disabled={isLoadingSavedCorrection}
                      ariaLabel={`End page for ${seg.title}`}
                      onCommit={(nextPage) => {
                        const updatedSegments = setSegmentPageRange(
                          segments,
                          seg.id,
                          seg.start_page,
                          nextPage,
                          totalPages
                        );
                        commitSegments(updatedSegments, seg.id);
                      }}
                    />
                  </div>

                  <div className="relative flex min-w-0 items-center justify-self-end gap-0">
                    <button
                      type="button"
                      onClick={() => onPageSelect && onPageSelect(seg.start_page)}
                      disabled={!onPageSelect || isLoadingSavedCorrection}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-full text-neutral-600 hover:bg-neutral-200/70 hover:text-neutral-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-700 disabled:opacity-40 cursor-pointer"
                      aria-label={`View page ${seg.start_page}`}
                      title={`View page ${seg.start_page}`}
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      ref={isActionsOpen ? actionTriggerRef : undefined}
                      type="button"
                      onClick={() => {
                        if (isActionsOpen) {
                          setOpenActionsId(null);
                          return;
                        }
                        const defaultSplit =
                          seg.start_page + Math.ceil((seg.end_page - seg.start_page) / 2);
                        setCustomSplitPage(String(defaultSplit));
                        setCustomSplitTitle("");
                        setOpenActionsId(seg.id);
                      }}
                      disabled={isLoadingSavedCorrection}
                      aria-expanded={isActionsOpen}
                      aria-haspopup="true"
                      aria-controls={`chapter-actions-${seg.id}`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-full text-neutral-600 transition-colors hover:bg-neutral-200/70 hover:text-neutral-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-700 disabled:opacity-50 cursor-pointer"
                      title="More chapter actions"
                      aria-label={`More actions for ${seg.title}`}
                    >
                      <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                    </button>
                    {isActionsOpen && (
                      <div
                        ref={actionsMenuRef}
                        id={`chapter-actions-${seg.id}`}
                        className="absolute right-0 top-full z-20 mt-1 w-56 rounded-xl bg-white p-2.5 shadow-lg shadow-black/10 ring-1 ring-neutral-200"
                      >
                        <SegmentTypePicker
                          id={`chapter-type-${seg.id}`}
                          value={seg.segment_type}
                          disabled={isLoadingSavedCorrection}
                          onChange={(type) =>
                            commitSegments(changeSegmentType(segments, seg.id, type))
                          }
                        />
                        <div className="mt-2 space-y-1 border-t border-neutral-100 pt-1.5">
                          {canMergeWithNext && (
                            <button
                              type="button"
                              disabled={isLoadingSavedCorrection}
                              onClick={() => {
                                commitSegments(mergeAdjacentSegments(segments, seg.id), seg.id);
                                setOpenActionsId(null);
                              }}
                              className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-xs text-neutral-700 hover:bg-neutral-50 hover:text-neutral-950 disabled:opacity-50 cursor-pointer"
                            >
                              <GitMerge className="h-3.5 w-3.5" aria-hidden="true" />
                              Merge with next
                            </button>
                          )}
                          {canSplit && (
                            <div className="space-y-1.5 rounded-lg bg-neutral-50 p-2">
                              <button
                                type="button"
                                disabled={isLoadingSavedCorrection}
                                onClick={() => {
                                  const splitAt =
                                    seg.start_page + Math.ceil((seg.end_page - seg.start_page) / 2);
                                  const updatedSegments = splitSegment(segments, seg.id, splitAt);
                                  commitSegments(updatedSegments, seg.id);
                                  setOpenActionsId(null);
                                }}
                                className="flex h-7 w-full items-center gap-2 rounded-md px-1.5 text-left text-xs font-medium text-neutral-700 hover:bg-white hover:text-neutral-950 disabled:opacity-50 cursor-pointer"
                              >
                                <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
                                Split at midpoint (p.
                                {seg.start_page + Math.ceil((seg.end_page - seg.start_page) / 2)})
                              </button>
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  pattern="[0-9]*"
                                  value={customSplitPage}
                                  disabled={isLoadingSavedCorrection}
                                  onChange={(e) =>
                                    setCustomSplitPage(e.target.value.replace(/[^\d]/g, ""))
                                  }
                                  placeholder={`p.${seg.start_page + 1}–${seg.end_page}`}
                                  aria-label={`Custom split page for ${seg.title}`}
                                  className="h-7 w-16 rounded-md border border-neutral-200 bg-white px-2 font-mono text-[11px] text-neutral-900 outline-none focus:border-neutral-400 tabular-nums"
                                />
                                <input
                                  type="text"
                                  value={customSplitTitle}
                                  disabled={isLoadingSavedCorrection}
                                  onChange={(e) => setCustomSplitTitle(e.target.value)}
                                  placeholder="New title (optional)"
                                  aria-label={`New chapter title when splitting ${seg.title}`}
                                  className="h-7 min-w-0 flex-1 rounded-md border border-neutral-200 bg-white px-2 text-[11px] text-neutral-900 outline-none focus:border-neutral-400"
                                />
                              </div>
                              <button
                                type="button"
                                disabled={
                                  isLoadingSavedCorrection ||
                                  !(() => {
                                    const p = Number.parseInt(customSplitPage, 10);
                                    return (
                                      Number.isInteger(p) && p > seg.start_page && p <= seg.end_page
                                    );
                                  })()
                                }
                                onClick={() => {
                                  const splitAt = Number.parseInt(customSplitPage, 10);
                                  if (
                                    Number.isInteger(splitAt) &&
                                    splitAt > seg.start_page &&
                                    splitAt <= seg.end_page
                                  ) {
                                    const updatedSegments = splitSegment(
                                      segments,
                                      seg.id,
                                      splitAt,
                                      customSplitTitle || undefined
                                    );
                                    commitSegments(updatedSegments, seg.id);
                                    setOpenActionsId(null);
                                  }
                                }}
                                className="flex h-7 w-full items-center justify-center rounded-md bg-neutral-900 px-2 text-[11px] font-medium text-white hover:bg-neutral-800 disabled:opacity-40 cursor-pointer"
                              >
                                Split at page
                              </button>
                            </div>
                          )}
                          <button
                            type="button"
                            disabled={isLoadingSavedCorrection}
                            onClick={() => {
                              const updatedSegments = addSegmentAfter(segments, seg.id, totalPages);
                              const addedSegment = updatedSegments[idx + 1];
                              commitSegments(updatedSegments, addedSegment?.id);
                              setOpenActionsId(null);
                            }}
                            className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-xs text-neutral-700 hover:bg-neutral-50 hover:text-neutral-950 disabled:opacity-50 cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            Add chapter below
                          </button>
                          {segments.length > 1 && (
                            <button
                              type="button"
                              disabled={isLoadingSavedCorrection}
                              onClick={() => {
                                const updatedSegments = deleteSegment(segments, seg.id);
                                commitSegments(updatedSegments);
                                setOpenActionsId(null);
                              }}
                              className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-xs text-red-700 hover:bg-red-50 hover:text-red-800 disabled:opacity-50 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              Delete chapter
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
      <div className="absolute bottom-4 right-4 z-30 flex flex-col gap-1">
        <button
          type="button"
          onClick={() => contentScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" })}
          aria-label="Scroll review to start"
          title="Back to start"
          className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-white text-neutral-600 shadow-sm ring-1 ring-neutral-200 transition-colors hover:bg-neutral-100 hover:text-neutral-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-700"
        >
          <ArrowUp className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => {
            const content = contentScrollRef.current;
            content?.scrollTo({ top: content.scrollHeight, behavior: "smooth" });
          }}
          aria-label="Scroll review to end"
          title="Go to end"
          className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-white text-neutral-600 shadow-sm ring-1 ring-neutral-200 transition-colors hover:bg-neutral-100 hover:text-neutral-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-700"
        >
          <ArrowDown className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};
