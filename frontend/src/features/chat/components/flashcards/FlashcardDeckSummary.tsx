import React, { useState } from "react";
import { BarChart3, Layers, PanelRightOpen, Sparkles } from "lucide-react";
import type { DeckStats, FlashcardDeck } from "@charan-interiors/contracts";
import { FsrsMasteryPanel } from "./FsrsMasteryPanel";

export interface FlashcardDeckSummaryProps {
  deck: FlashcardDeck;
  stats: DeckStats;
  userId?: string | undefined;
  onOpenWorkspace?: (() => void) | undefined;
}

/** The deck of a chat: how many cards are due, in which state, and how well they are known. */
export const FlashcardDeckSummary: React.FC<FlashcardDeckSummaryProps> = ({
  deck,
  stats,
  userId,
  onOpenWorkspace,
}) => {
  const [showMastery, setShowMastery] = useState(false);
  const retentionPercent =
    stats.retentionRate !== null ? `${Math.round(stats.retentionRate * 100)}%` : "—";

  return (
    <div
      data-testid="flashcard-deck-summary"
      data-deck-id={deck.id}
      className="rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-strong,#161616)]">
              <Layers size={11.5} strokeWidth={1.9} aria-hidden="true" />
              <span>Flashcards Deck</span>
            </span>
            {deck.topic && (
              <span className="rounded-full bg-[var(--surface-base,#ffffff)] px-2 py-0.5 text-[11px] text-[var(--text-muted,#737373)]">
                {deck.topic}
              </span>
            )}
          </div>
          <h3 className="mt-2 text-sm font-semibold text-[var(--text-strong,#161616)]">
            {deck.title}
          </h3>
          {deck.description && (
            <p className="mt-0.5 text-xs text-[var(--text-muted,#737373)]">{deck.description}</p>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base,#ffffff)] px-3 py-1.5 text-center">
            <div
              data-testid="deck-due-now"
              className="text-base font-semibold text-[var(--text-strong,#161616)]"
            >
              {stats.dueNow}
            </div>
            <div className="text-[10px] text-[var(--text-muted,#737373)]">Due now</div>
          </div>
          <div className="rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base,#ffffff)] px-3 py-1.5 text-center">
            <div
              data-testid="deck-retention"
              className="text-base font-semibold text-[var(--text-strong,#161616)]"
            >
              {retentionPercent}
            </div>
            <div className="text-[10px] text-[var(--text-muted,#737373)]">Retention</div>
          </div>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px]">
        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-base,#ffffff)] px-2.5 py-0.5 text-[var(--text-muted,#737373)]">
          <BarChart3 size={11} strokeWidth={1.9} aria-hidden="true" />
          <span>{stats.totalCards} cards</span>
        </span>
        <span className="rounded-full bg-sky-500/10 px-2.5 py-0.5 text-sky-700">
          New: {stats.states.new}
        </span>
        <span className="rounded-full bg-amber-500/10 px-2.5 py-0.5 text-amber-700">
          Learning: {stats.states.learning}
        </span>
        <span className="rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-emerald-700">
          Review: {stats.states.review}
        </span>
        <span className="rounded-full bg-rose-500/10 px-2.5 py-0.5 text-rose-700">
          Relearning: {stats.states.relearning}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {onOpenWorkspace && (
          <button
            type="button"
            data-testid="dock-flashcards-button"
            onClick={onOpenWorkspace}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-base,#ffffff)] px-3 py-1.5 text-xs font-medium text-[var(--text-strong,#161616)] transition-colors hover:bg-[var(--surface-inset,rgba(0,0,0,0.05))]"
          >
            <PanelRightOpen size={12} strokeWidth={1.9} aria-hidden="true" />
            <span>Open workspace</span>
          </button>
        )}
        <button
          type="button"
          data-testid="deck-toggle-mastery-btn"
          aria-expanded={showMastery}
          onClick={() => setShowMastery((prev) => !prev)}
          className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-500 transition-colors hover:bg-emerald-500/15 cursor-pointer"
        >
          <Sparkles size={12} strokeWidth={2} aria-hidden="true" />
          <span>{showMastery ? "Hide progress" : "Progress"}</span>
        </button>
      </div>
      {showMastery && (
        <div className="mt-3">
          <FsrsMasteryPanel
            {...(deck.conversationId ? { conversationId: deck.conversationId } : {})}
            {...(userId ? { userId } : {})}
            deckId={deck.id}
          />
        </div>
      )}
    </div>
  );
};
