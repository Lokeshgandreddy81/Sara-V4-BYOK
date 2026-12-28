import React, { useState } from "react";
import { Layers, PanelRightOpen, Sparkles } from "lucide-react";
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
      className="rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] p-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-5 gap-y-2">
        <div className="min-w-0 flex-1">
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
          <h3 className="mt-1.5 font-serif text-[17px] font-medium tracking-tight text-[var(--text-strong,#161616)]">
            {deck.title}
          </h3>
          {deck.description && (
            <p className="mt-0.5 text-xs text-[var(--text-muted,#737373)]">{deck.description}</p>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-3 pt-0.5">
          <div className="flex items-baseline gap-1.5">
            <span
              data-testid="deck-due-now"
              className="tabular-nums text-base font-semibold text-[var(--text-strong,#161616)]"
            >
              {stats.dueNow}
            </span>
            <span className="text-xs text-[var(--text-muted,#737373)]">Due now</span>
          </div>
          <span className="h-4 w-px bg-[var(--border-weak,rgba(0,0,0,0.12))]" aria-hidden="true" />
          <div className="flex items-baseline gap-1.5">
            <span
              data-testid="deck-retention"
              className="tabular-nums text-base font-semibold text-[var(--text-strong,#161616)]"
            >
              {retentionPercent}
            </span>
            <span className="text-xs text-[var(--text-muted,#737373)]">Retention</span>
          </div>
        </div>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-muted,#737373)]">
          <span className="font-medium tabular-nums text-[var(--text-strong,#161616)]">
            {stats.totalCards} cards
          </span>
          <span aria-hidden="true">·</span>
          <span>
            New: <span className="tabular-nums">{stats.states.new}</span>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Learning: <span className="tabular-nums">{stats.states.learning}</span>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Review: <span className="tabular-nums">{stats.states.review}</span>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Relearning: <span className="tabular-nums">{stats.states.relearning}</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
