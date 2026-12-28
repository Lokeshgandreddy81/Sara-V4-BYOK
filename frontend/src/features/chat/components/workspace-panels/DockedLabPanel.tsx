import React from "react";
import {
  Bug,
  Code2,
  Database,
  Layers,
  Maximize2,
  Minimize2,
  PanelLeft,
  Pen,
  X,
} from "lucide-react";
import type {
  CodingChallengeRevealResponse,
  CodingChallengeRunResponse,
  CodingChallengeSubmitResponse,
  CodingCustomTestCase,
  CodingGradeResult,
  DebugLabGradeResult,
  DebugLabRevealResponse,
  DebugLabSubmitResponse,
  DeckStats,
  Flashcard,
  FlashcardDeck,
  FsrsIntervalPreviewMap,
  LabDockWorkspacePanelPayload,
  ReviewRating,
  SanitizedCodingChallenge,
  SanitizedDebugLabChallenge,
  SanitizedSqlChallenge,
  SqlGradeResult,
  SqlLabRevealResponse,
  SqlLabSubmitResponse,
} from "@charan-interiors/contracts";
import { CodingChallengeSession } from "../coding-challenges/CodingChallengeSession";
import {
  FlashcardWorkspaceView,
  type WorkspaceFlashcard,
} from "../flashcards/FlashcardWorkspaceView";
import type { FlashcardsMasteryResponse } from "../../state/learningCardsApi";

export interface DockedCodingSessionBinding {
  challenge: SanitizedCodingChallenge;
  grade?: CodingGradeResult | null | undefined;
  liveLanguages?: readonly string[] | undefined;
  onRun?:
    | ((
        challengeId: string,
        code: string,
        language?: string,
        customCases?: readonly CodingCustomTestCase[]
      ) => Promise<CodingChallengeRunResponse>)
    | undefined;
  onSubmit: (
    challengeId: string,
    code: string,
    language?: string
  ) => Promise<CodingChallengeSubmitResponse>;
  onReveal: (challengeId: string) => Promise<CodingChallengeRevealResponse>;
  onGraded: (challenge: SanitizedCodingChallenge, code: string) => void;
  onRequestLanguageSolution?:
    ((challenge: SanitizedCodingChallenge, languageLabel: string) => void) | undefined;
  onOpenSidebar?: (() => void) | undefined;
  isCodeMaximized?: boolean | undefined;
  onToggleCodeMaximized?: (() => void) | undefined;
  onProblemSplitterPointerDown?: ((event: React.PointerEvent<HTMLDivElement>) => void) | undefined;
  onProblemSplitterKeyDown?: ((event: React.KeyboardEvent<HTMLDivElement>) => void) | undefined;
  problemPct?: number | undefined;
}

export interface DockedFlashcardsSessionBinding {
  deck: FlashcardDeck;
  cards: readonly WorkspaceFlashcard[];
  stats?: DeckStats | undefined;
  intervalPreviewsByCardId?: Readonly<Record<string, FsrsIntervalPreviewMap>> | undefined;
  initialMastery?: FlashcardsMasteryResponse | null | undefined;
  userId?: string | undefined;
  onReveal?: ((cardId: string) => Promise<string>) | undefined;
  onRate?: ((cardId: string, rating: ReviewRating, requestId: string) => void) | undefined;
  onUndoLast?: ((cardId: string) => void) | undefined;
  onOpenSourcePage?: ((pageNumber: number, documentHash?: string) => void) | undefined;
  onOpenSidebar?: (() => void) | undefined;
}

export interface DockedLabPanelProps {
  payload: LabDockWorkspacePanelPayload;
  isDocked?: boolean | undefined;
  onToggleDock?: (() => void) | undefined;
  onClose?: (() => void) | undefined;
  coding?: DockedCodingSessionBinding | null | undefined;
  flashcards?: DockedFlashcardsSessionBinding | null | undefined;
}

const MODE_LABELS: Record<LabDockWorkspacePanelPayload["mode"], string> = {
  coding: "Coding IDE",
  debug: "Debug Lab",
  sql: "SQL Lab",
  draw: "Drawing Pad",
  flashcards: "Flashcards",
};

function renderModeIcon(mode: LabDockWorkspacePanelPayload["mode"]): React.ReactNode {
  switch (mode) {
    case "coding":
      return <Code2 size={14} strokeWidth={1.85} aria-hidden="true" />;
    case "debug":
      return <Bug size={14} strokeWidth={1.85} aria-hidden="true" />;
    case "sql":
      return <Database size={14} strokeWidth={1.85} aria-hidden="true" />;
    case "draw":
      return <Pen size={14} strokeWidth={1.85} aria-hidden="true" />;
    case "flashcards":
      return <Layers size={14} strokeWidth={1.85} aria-hidden="true" />;
  }
}

/**
 * Full-height right-side workspace host for interactive `/coding` and `/flashcards` labs.
 */
export const DockedLabPanel: React.FC<DockedLabPanelProps> = ({
  payload,
  isDocked = true,
  onToggleDock,
  onClose,
  coding,
  flashcards,
}) => {
  const modeLabel = MODE_LABELS[payload.mode];
  const heading =
    payload.title ||
    (payload.mode === "coding" && coding?.challenge.title) ||
    (payload.mode === "flashcards" && flashcards?.deck.title) ||
    modeLabel;

  const renderBody = (): React.ReactNode => {
    if (payload.mode === "flashcards") {
      if (!flashcards) {
        return (
          <div
            data-testid="docked-lab-empty"
            className="rounded-xl border border-dashed border-[var(--border-weak,rgba(0,0,0,0.14))] p-6 text-center text-[13px] text-[var(--text-muted,#737373)]"
          >
            Flashcard deck <span className="font-mono">{payload.targetId}</span> is not active in
            this thread yet.
          </div>
        );
      }
      return (
        <FlashcardWorkspaceView
          deck={flashcards.deck}
          cards={flashcards.cards}
          stats={flashcards.stats}
          intervalPreviewsByCardId={flashcards.intervalPreviewsByCardId}
          initialMastery={flashcards.initialMastery}
          userId={flashcards.userId}
          onReveal={flashcards.onReveal}
          onRate={flashcards.onRate}
          onUndoLast={flashcards.onUndoLast}
          onOpenSourcePage={flashcards.onOpenSourcePage}
          onOpenSidebar={flashcards.onOpenSidebar}
        />
      );
    }

    if (payload.mode === "coding") {
      if (!coding) {
        return (
          <div
            data-testid="docked-lab-empty"
            className="rounded-xl border border-dashed border-[var(--border-weak,rgba(0,0,0,0.14))] p-6 text-center text-[13px] text-[var(--text-muted,#737373)]"
          >
            Coding challenge <span className="font-mono">{payload.targetId}</span> is not active in
            this thread yet.
          </div>
        );
      }
      return (
        <CodingChallengeSession
          key={coding.challenge.id}
          challenge={coding.challenge}
          grade={coding.grade ?? null}
          liveLanguages={coding.liveLanguages}
          onRun={coding.onRun}
          onSubmit={coding.onSubmit}
          onReveal={coding.onReveal}
          onGraded={coding.onGraded}
          onRequestLanguageSolution={coding.onRequestLanguageSolution}
          workspacePresentation
          isCodeMaximized={coding.isCodeMaximized}
          onToggleCodeMaximized={coding.onToggleCodeMaximized}
          renderSections={({ problemHeader, codeHeader, problemContent, codeContent }) => (
            <div
              className="coding-challenge-workspace-sections"
              data-testid="coding-workspace-sections"
              data-code-maximized={coding.isCodeMaximized ? "true" : "false"}
            >
              <section
                id="coding-workspace-problem"
                className="coding-challenge-workspace-problem coding-workspace-focus-region"
                aria-label="Problem"
                tabIndex={-1}
              >
                <header className="coding-challenge-workspace-pane-header">
                  <div className="flex min-w-0 items-center gap-2">
                    {coding.onOpenSidebar && (
                      <button
                        type="button"
                        data-testid="coding-workspace-open-sidebar-wide"
                        onClick={coding.onOpenSidebar}
                        title="Open sidebar"
                        aria-label="Open sidebar"
                        className="coding-workspace-wide-open-sidebar h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[7px] border-0 bg-transparent text-[var(--text-weak,#52525b)] transition-colors hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#3b5cf6)]"
                      >
                        <PanelLeft size={16} strokeWidth={1.75} aria-hidden="true" />
                      </button>
                    )}
                    {problemHeader}
                  </div>
                </header>
                <div className="coding-challenge-workspace-pane-content">{problemContent}</div>
              </section>
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize problem and code panes"
                aria-valuemin={20}
                aria-valuemax={55}
                aria-valuenow={Math.round(coding.problemPct ?? 32)}
                tabIndex={0}
                data-testid="coding-splitter-problem-code"
                onPointerDown={coding.onProblemSplitterPointerDown}
                onKeyDown={coding.onProblemSplitterKeyDown}
                className="coding-workspace-splitter coding-workspace-splitter-problem"
              />
              <section
                id="coding-workspace-code"
                className="coding-challenge-workspace-code coding-workspace-focus-region"
                aria-label="Code"
                tabIndex={-1}
              >
                <header className="coding-challenge-workspace-pane-header">
                  <span className="coding-challenge-workspace-code-title inline-flex items-center gap-1.5">
                    <Code2
                      size={14}
                      strokeWidth={2.1}
                      className="text-emerald-500"
                      aria-hidden="true"
                    />
                    <span>Code</span>
                  </span>
                  <div className="coding-challenge-workspace-code-header-actions flex items-center gap-1">
                    {codeHeader}
                    {onClose && (
                      <button
                        type="button"
                        aria-label="Close coding workspace"
                        title="Close coding workspace"
                        data-testid="docked-lab-close-wide"
                        onClick={onClose}
                        className="coding-workspace-wide-close inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent text-[var(--text-muted,#737373)] transition-colors hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#3b5cf6)]"
                      >
                        <X size={15} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </header>
                <div className="coding-challenge-workspace-pane-content">{codeContent}</div>
              </section>
            </div>
          )}
        />
      );
    }

    return (
      <div
        data-testid="docked-lab-empty"
        className="rounded-xl border border-dashed border-[var(--border-weak,rgba(0,0,0,0.14))] p-6 text-center text-[13px] text-[var(--text-muted,#737373)]"
      >
        This lab mode ({modeLabel}) has been retired.
      </div>
    );
  };

  return (
    <section
      data-testid="docked-lab-panel"
      data-lab-mode={payload.mode}
      data-coding-workspace-panel={
        payload.mode === "coding" || payload.mode === "sql" ? "true" : "false"
      }
      data-target-id={payload.targetId}
      className="flex h-full min-h-0 flex-col bg-[var(--surface-base,#ffffff)] text-[var(--text-strong,#161616)]"
    >
      <header
        data-coding-lab-panel-header={
          payload.mode === "coding" || payload.mode === "sql" ? "true" : undefined
        }
        className={`flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] px-4 ${
          payload.mode === "flashcards" ? "h-11 py-0" : "py-3"
        }`}
      >
        <div className="flex min-w-0 items-center gap-2">
          {payload.mode === "flashcards" && flashcards?.onOpenSidebar && (
            <button
              type="button"
              data-testid="flashcards-workspace-open-sidebar"
              onClick={flashcards.onOpenSidebar}
              title="Open sidebar"
              aria-label="Open sidebar"
              className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[7px] border-0 bg-transparent text-[var(--text-weak,#52525b)] transition-colors hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#3b5cf6)]"
            >
              <PanelLeft size={15} strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
          {payload.mode === "flashcards" ? (
            <Layers
              size={14}
              strokeWidth={1.8}
              className="shrink-0 text-[var(--text-muted,#737373)]"
              aria-hidden="true"
            />
          ) : (
            <span
              data-coding-lab-mode-badge={
                payload.mode === "coding" || payload.mode === "sql" ? "true" : undefined
              }
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-strong,#161616)]"
            >
              {renderModeIcon(payload.mode)}
              <span>{modeLabel}</span>
            </span>
          )}
          <h2
            data-coding-lab-title={
              payload.mode === "coding" || payload.mode === "sql" ? "true" : undefined
            }
            className={`m-0 truncate font-serif font-medium text-[var(--text-strong,#161616)] ${
              payload.mode === "flashcards" ? "text-[15.5px]" : "text-[16px]"
            }`}
          >
            {heading}
          </h2>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {onToggleDock && (
            <button
              type="button"
              data-testid="docked-lab-toggle"
              onClick={onToggleDock}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-strong,#161616)] transition-colors hover:bg-[var(--surface-inset,#ededed)]"
            >
              {isDocked ? (
                <>
                  <Maximize2 size={11} aria-hidden="true" />
                  <span>Pop out</span>
                </>
              ) : (
                <>
                  <Minimize2 size={11} aria-hidden="true" />
                  <span>Dock right</span>
                </>
              )}
            </button>
          )}
          {onClose && (
            <button
              type="button"
              aria-label="Close lab panel"
              data-testid="docked-lab-close"
              onClick={onClose}
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-muted,#737373)] transition-colors hover:bg-[var(--surface-raised,#f5f5f5)] hover:text-[var(--text-strong,#161616)]"
            >
              <X size={15} aria-hidden="true" />
            </button>
          )}
        </div>
      </header>

      <div
        data-coding-workspace-body={
          payload.mode === "coding" || payload.mode === "sql" || payload.mode === "flashcards"
            ? "true"
            : "false"
        }
        className={`min-h-0 flex-1 ${
          payload.mode === "flashcards" ? "overflow-hidden p-0" : "overflow-y-auto p-4"
        }`}
      >
        {renderBody()}
      </div>
    </section>
  );
};
