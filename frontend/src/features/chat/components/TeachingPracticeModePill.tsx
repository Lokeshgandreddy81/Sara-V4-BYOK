import React from "react";
import {
  BookOpen,
  Bug,
  Code2,
  Database,
  GraduationCap,
  Layers,
  Pen,
  ScanSearch,
  StickyNote,
  Target,
  X,
} from "lucide-react";
import type {
  CodingChallengeMetadata,
  DebugLabMetadata,
  DrawingPadMetadata,
  FlashcardsMetadata,
  SessionNotesMetadata,
  SqlLabMetadata,
  TeachbackMetadata,
  TeachingPracticeMetadata,
} from "@charan-interiors/contracts";

export interface TeachingPracticeModePillProps {
  metadata:
    | TeachingPracticeMetadata
    | FlashcardsMetadata
    | CodingChallengeMetadata
    | DebugLabMetadata
    | TeachbackMetadata
    | SqlLabMetadata
    | SessionNotesMetadata
    | DrawingPadMetadata;
  onExit?: (() => void) | undefined;
  /** /practice, after a conclusion: ask for the next problem (LearnHarness's "Next problem"). */
  onNextProblem?: (() => void) | undefined;
}

/**
 * Displays the active `/teaching` (Prober or Teacher phase), `/practice`, `/diagnose`,
 * `/flashcards`, `/coding`, `/debug`, `/teachback`, `/sql`, `/notes`, or `/draw` session
 * mode pill above the chat composer with an optional exit control.
 */
export const TeachingPracticeModePill: React.FC<TeachingPracticeModePillProps> = ({
  metadata,
  onExit,
  onNextProblem,
}) => {
  if (metadata.mode === "default") {
    return null;
  }

  const isDraw = metadata.mode === "draw";
  const isNotes = metadata.mode === "notes";
  const isCoding = metadata.mode === "coding";
  const isDebug = metadata.mode === "debug";
  const isTeachback = metadata.mode === "teachback";
  const isSql = metadata.mode === "sql";
  const isFlashcards = metadata.mode === "flashcards";
  const isTeaching = metadata.mode === "teaching";
  const isDiagnose = metadata.mode === "diagnose";
  const phaseLabel = isDraw
    ? "Drawing Pad"
    : isNotes
      ? "Notes"
      : isSql
        ? "SQL Lab"
        : isTeachback
          ? "Teach-Back"
          : isDebug
            ? "Debug Lab"
            : isCoding
              ? "Coding"
              : isFlashcards
                ? "Flashcards"
                : isTeaching
                  ? metadata.phase === "teacher"
                    ? "Teaching · Teacher"
                    : "Teaching · Prober"
                  : isDiagnose
                    ? "Diagnose"
                    : "Practice";
  const diagnoseProgress =
    metadata.mode === "diagnose" && metadata.diagnostic
      ? `${metadata.diagnostic.answered}/${metadata.diagnostic.maxQuestions} checks`
      : undefined;

  const showPausedBadge = metadata.mode === "practice" && Boolean(metadata.concludePaused);
  const dueCount =
    metadata.mode === "flashcards" && typeof metadata.dueCount === "number"
      ? metadata.dueCount
      : undefined;
  const codingProgress =
    metadata.mode === "coding" &&
    typeof metadata.passedCount === "number" &&
    typeof metadata.totalCount === "number" &&
    metadata.totalCount > 0
      ? `${metadata.passedCount}/${metadata.totalCount} tests`
      : undefined;
  const debugProgress =
    metadata.mode === "debug" &&
    typeof metadata.passedCount === "number" &&
    typeof metadata.totalCount === "number" &&
    metadata.totalCount > 0
      ? `${metadata.passedCount}/${metadata.totalCount} tests`
      : undefined;
  const debugLanguage =
    metadata.mode === "debug" && metadata.language ? metadata.language : undefined;
  const teachbackProgress =
    metadata.mode === "teachback"
      ? (metadata.verdict?.level ??
        // Only the server counts them, from the first answer on.
        (metadata.maxTurns ? `${metadata.turnCount}/${metadata.maxTurns} turns` : undefined))
      : undefined;
  const sqlBadge =
    metadata.mode === "sql"
      ? metadata.passed
        ? "Passed"
        : metadata.lastGrade
          ? `${metadata.lastGrade.attemptNumber} ${metadata.lastGrade.attemptNumber === 1 ? "attempt" : "attempts"}`
          : undefined
      : undefined;
  const notesHighlights =
    metadata.mode === "notes" && typeof metadata.highlightCount === "number"
      ? metadata.highlightCount
      : undefined;
  const notesSections =
    metadata.mode === "notes" && typeof metadata.sectionCount === "number"
      ? metadata.sectionCount
      : undefined;
  const drawStatus = metadata.mode === "draw" && metadata.status ? metadata.status : undefined;
  const drawSubmissionCount =
    metadata.mode === "draw" &&
    typeof metadata.submissionCount === "number" &&
    metadata.submissionCount > 0
      ? metadata.submissionCount
      : undefined;

  const nestedMetaClass =
    "text-[11px] font-medium tabular-nums text-[var(--text-muted,#737373)] whitespace-nowrap";
  const metaDot = (
    <span aria-hidden="true" className="text-[var(--text-muted,#737373)] opacity-55">
      ·
    </span>
  );

  return (
    <div
      data-testid="teaching-practice-mode-pill"
      data-mode={metadata.mode}
      data-phase={metadata.mode === "teaching" ? (metadata.phase ?? "") : ""}
      className="inline-flex flex-wrap items-center gap-1.5"
    >
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-strong,#161616)] ${
          isCoding ? "coding-pill-graphite" : ""
        }`}
      >
        {isDraw ? (
          <Pen size={12.5} strokeWidth={1.85} className="shrink-0" aria-hidden="true" />
        ) : isNotes ? (
          <StickyNote size={12.5} strokeWidth={1.85} className="shrink-0" aria-hidden="true" />
        ) : isSql ? (
          <Database size={12.5} strokeWidth={1.85} className="shrink-0" aria-hidden="true" />
        ) : isTeachback ? (
          <GraduationCap size={12.5} strokeWidth={1.85} className="shrink-0" aria-hidden="true" />
        ) : isDebug ? (
          <Bug size={12.5} strokeWidth={1.85} className="shrink-0" aria-hidden="true" />
        ) : isCoding ? (
          <Code2
            size={12.5}
            strokeWidth={1.85}
            className="coding-pill-graphite-icon shrink-0"
            aria-hidden="true"
          />
        ) : isFlashcards ? (
          <Layers size={12.5} strokeWidth={1.85} className="shrink-0" aria-hidden="true" />
        ) : isTeaching ? (
          <BookOpen size={12.5} strokeWidth={1.85} className="shrink-0" aria-hidden="true" />
        ) : isDiagnose ? (
          <ScanSearch size={12.5} strokeWidth={1.85} className="shrink-0" aria-hidden="true" />
        ) : (
          <Target size={12.5} strokeWidth={1.85} className="shrink-0" aria-hidden="true" />
        )}
        <span className={isCoding ? "coding-pill-graphite-label" : undefined}>{phaseLabel}</span>
        {diagnoseProgress && (
          <>
            {metaDot}
            <span data-testid="diagnose-progress-badge" className={nestedMetaClass}>
              {diagnoseProgress}
            </span>
          </>
        )}
        {drawStatus && (
          <>
            {metaDot}
            <span data-testid="draw-status-badge" className={nestedMetaClass}>
              {drawStatus}
            </span>
          </>
        )}
        {drawSubmissionCount !== undefined && (
          <>
            {metaDot}
            <span data-testid="draw-submissions-badge" className={nestedMetaClass}>
              {drawSubmissionCount} {drawSubmissionCount === 1 ? "submission" : "submissions"}
            </span>
          </>
        )}
        {notesSections !== undefined && (
          <>
            {metaDot}
            <span data-testid="notes-sections-badge" className={nestedMetaClass}>
              {notesSections} {notesSections === 1 ? "section" : "sections"}
            </span>
          </>
        )}
        {notesHighlights !== undefined && (
          <>
            {metaDot}
            <span data-testid="notes-highlights-badge" className={nestedMetaClass}>
              {notesHighlights} {notesHighlights === 1 ? "highlight" : "highlights"}
            </span>
          </>
        )}
        {codingProgress && (
          <>
            {metaDot}
            <span data-testid="coding-progress-badge" className={nestedMetaClass}>
              {codingProgress}
            </span>
          </>
        )}
        {debugLanguage && (
          <>
            {metaDot}
            <span data-testid="debug-language-badge" className={nestedMetaClass}>
              {debugLanguage}
            </span>
          </>
        )}
        {debugProgress && (
          <>
            {metaDot}
            <span data-testid="debug-progress-badge" className={nestedMetaClass}>
              {debugProgress}
            </span>
          </>
        )}
        {teachbackProgress && (
          <>
            {metaDot}
            <span data-testid="teachback-progress-badge" className={nestedMetaClass}>
              {teachbackProgress}
            </span>
          </>
        )}
        {sqlBadge && (
          <>
            {metaDot}
            <span data-testid="sql-progress-badge" className={nestedMetaClass}>
              {sqlBadge}
            </span>
          </>
        )}
        {dueCount !== undefined && (
          <>
            {metaDot}
            <span data-testid="flashcards-due-badge" className={nestedMetaClass}>
              {dueCount} due
            </span>
          </>
        )}
        {showPausedBadge &&
          (onNextProblem ? (
            <button
              type="button"
              data-testid="next-problem-button"
              onClick={onNextProblem}
              className="cursor-pointer rounded-full border-0 bg-[var(--text-strong,#161616)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--surface-base,#ffffff)] hover:opacity-90"
            >
              Next problem
            </button>
          ) : (
            <>
              {metaDot}
              <span data-testid="practice-paused-badge" className={nestedMetaClass}>
                Paused — Next Problem
              </span>
            </>
          ))}
        {onExit && (
          <button
            type="button"
            data-testid="teaching-practice-mode-exit"
            onClick={onExit}
            aria-label={`Exit ${phaseLabel} mode`}
            title={`Exit ${phaseLabel} mode`}
            className="ml-0.5 inline-flex h-4 w-4 items-center justify-center rounded-full border-0 bg-transparent p-0 text-[var(--text-muted,#737373)] transition-colors hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.2))]"
          >
            <X size={11} strokeWidth={2.2} aria-hidden="true" />
          </button>
        )}
      </span>
    </div>
  );
};
