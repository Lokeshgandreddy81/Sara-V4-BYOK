import React, { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CornerDownLeft,
  FileText,
  Layers,
  Lightbulb,
  RotateCcw,
  Search,
  TrendingUp,
} from "lucide-react";
import {
  REVIEW_RATINGS,
  REVIEW_RATING_LABELS,
  type DeckStats,
  type Flashcard,
  type FlashcardDeck,
  type FsrsIntervalPreviewMap,
  type LearnerFlashcard,
  type ReviewRating,
} from "@charan-interiors/contracts";
import { ExerciseText } from "../TextWithCodeBlocks";
import { FsrsMasteryPanel } from "./FsrsMasteryPanel";
import type { FlashcardsMasteryResponse } from "../../state/learningCardsApi";

export type FlashcardQueueFilter = "all" | "due" | "fragile";
export type WorkspaceFlashcard = Flashcard | (LearnerFlashcard & { back?: string | undefined });

export interface FlashcardWorkspaceViewProps {
  deck: FlashcardDeck;
  cards: readonly WorkspaceFlashcard[];
  stats?: DeckStats | undefined;
  intervalPreviewsByCardId?: Readonly<Record<string, FsrsIntervalPreviewMap>> | undefined;
  initialMastery?: FlashcardsMasteryResponse | null | undefined;
  initialTab?: "queue" | "mastery" | undefined;
  initialCardId?: string | undefined;
  initialFlipped?: boolean | undefined;
  userId?: string | undefined;
  onReveal?: ((cardId: string) => Promise<string>) | undefined;
  onRate?: ((cardId: string, rating: ReviewRating, requestId: string) => void) | undefined;
  onUndoLast?: ((cardId: string) => void) | undefined;
  onOpenSourcePage?: ((pageNumber: number, documentHash?: string) => void) | undefined;
  onOpenSidebar?: (() => void) | undefined;
}

function getCardStatusMeta(
  card: WorkspaceFlashcard,
  now: number
): {
  kind: "due" | "fragile" | "learning" | "mastered";
  label: string;
} {
  if (card.schedule.due <= now) {
    if (card.schedule.lapses > 0 || card.schedule.state === "relearning") {
      return { kind: "fragile", label: "Lapsed" };
    }
    return { kind: "due", label: "Due" };
  }
  const days = Math.max(1, Math.round(card.schedule.scheduled_days || 1));
  if (days >= 14) {
    return { kind: "mastered", label: `${days}d` };
  }
  if (card.schedule.lapses >= 2) {
    return { kind: "fragile", label: `${days}d` };
  }
  return { kind: "learning", label: `${days}d` };
}

/**
 * Monochrome editorial Flashcards study workspace — zero dead text, zero colored dots,
 * Sara Newsreader prompt typography, collapsible source excerpt, and clean rating bar.
 */
export const FlashcardWorkspaceView: React.FC<FlashcardWorkspaceViewProps> = ({
  deck,
  cards,
  stats,
  intervalPreviewsByCardId,
  initialMastery = null,
  initialTab = "queue",
  initialCardId,
  initialFlipped = false,
  userId,
  onReveal,
  onRate,
  onUndoLast,
  onOpenSourcePage,
}) => {
  const [leftTab, setLeftTab] = useState<"queue" | "mastery">(initialTab);
  const [filter, setFilter] = useState<FlashcardQueueFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [activeCardId, setActiveCardId] = useState<string | null>(
    initialCardId ?? cards[0]?.id ?? null
  );
  const [isFlipped, setIsFlipped] = useState(initialFlipped);
  const [isRevealing, setIsRevealing] = useState(false);
  const [revealedBacks, setRevealedBacks] = useState<Record<string, string>>({});
  const [revealError, setRevealError] = useState<string | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [showExcerpt, setShowExcerpt] = useState(false);
  const [practiceMode, setPracticeMode] = useState(false);
  const [recallDraft, setRecallDraft] = useState("");
  const [reviewedIds, setReviewedIds] = useState<string[]>([]);
  const [lastUndoId, setLastUndoId] = useState<string | null>(null);

  const now = useMemo(() => Date.now(), [cards.length]);

  const counts = useMemo(() => {
    let due = 0;
    let fragile = 0;
    for (const card of cards) {
      const meta = getCardStatusMeta(card, now);
      if (card.schedule.due <= now) due += 1;
      if (meta.kind === "fragile") fragile += 1;
    }
    return { all: cards.length, due, fragile };
  }, [cards, now]);

  const displayTotalCards = Math.max(cards.length, stats?.totalCards ?? 0);
  const displayDueCount = Math.max(counts.due, stats?.dueNow ?? 0);
  const isSingleDueMode = displayDueCount > cards.length || displayTotalCards > cards.length;
  const remainingDueAfterActive = Math.max(0, displayDueCount - cards.length);
  const scheduledLaterCount = Math.max(0, displayTotalCards - displayDueCount);
  const accuracyLabel =
    stats?.retentionRate !== null && stats?.retentionRate !== undefined
      ? `${Math.round(stats.retentionRate * 100)}%`
      : null;

  const filteredCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return cards.filter((card) => {
      if (filter === "due" && card.schedule.due > now) return false;
      if (filter === "fragile" && getCardStatusMeta(card, now).kind !== "fragile") return false;
      if (!q) return true;
      const hay =
        `${card.propositionName ?? ""} ${card.front} ${card.tags.join(" ")}`.toLowerCase();
      return hay.includes(q);
    });
  }, [cards, filter, now, searchQuery]);

  const activeCard = useMemo(
    () => cards.find((c) => c.id === activeCardId) ?? filteredCards[0] ?? cards[0] ?? null,
    [cards, filteredCards, activeCardId]
  );

  const activeIndex = activeCard
    ? Math.max(
        0,
        filteredCards.findIndex((c) => c.id === activeCard.id)
      )
    : 0;
  const previews = activeCard ? intervalPreviewsByCardId?.[activeCard.id] : undefined;
  const progressPct =
    displayTotalCards > 0
      ? Math.min(100, Math.round((reviewedIds.length / displayTotalCards) * 100))
      : 0;
  const stackDepth = displayDueCount >= 3 ? 2 : displayDueCount >= 2 ? 1 : 0;

  const selectCard = (cardId: string) => {
    setActiveCardId(cardId);
    setIsFlipped(false);
    setShowHint(false);
    setShowExcerpt(false);
    setRevealError(null);
    setRecallDraft("");
  };

  const stepCard = (delta: -1 | 1) => {
    if (filteredCards.length <= 1) return;
    const nextIdx = (activeIndex + delta + filteredCards.length) % filteredCards.length;
    const next = filteredCards[nextIdx];
    if (next) selectCard(next.id);
  };

  const activeBack = activeCard ? (activeCard.back ?? revealedBacks[activeCard.id] ?? "") : "";

  const handleReveal = async () => {
    if (!activeCard || isRevealing) return;
    if (activeBack) {
      setIsFlipped(true);
      return;
    }
    if (!onReveal) {
      setRevealError("Answer unavailable.");
      return;
    }
    setIsRevealing(true);
    setRevealError(null);
    try {
      const back = await onReveal(activeCard.id);
      setRevealedBacks((prev) => ({ ...prev, [activeCard.id]: back }));
      setIsFlipped(true);
    } catch (err) {
      setRevealError(err instanceof Error ? err.message : "Could not load answer.");
    } finally {
      setIsRevealing(false);
    }
  };

  const handleRate = (rating: ReviewRating) => {
    if (!activeCard) return;
    if (!practiceMode) {
      const requestId =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `rev-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      onRate?.(activeCard.id, rating, requestId);
      setLastUndoId(activeCard.id);
    }
    setReviewedIds((prev) => (prev.includes(activeCard.id) ? prev : [...prev, activeCard.id]));
    const nextCard = filteredCards[(activeIndex + 1) % Math.max(1, filteredCards.length)];
    if (nextCard && nextCard.id !== activeCard.id) {
      selectCard(nextCard.id);
    } else {
      setIsFlipped(false);
      setRecallDraft("");
    }
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)
      ) {
        return;
      }
      if (event.key === " " || event.key === "Enter") {
        if (!isFlipped && activeCard) {
          event.preventDefault();
          void handleReveal();
        }
        return;
      }
      if (event.key === "ArrowLeft") {
        stepCard(-1);
        return;
      }
      if (event.key === "ArrowRight") {
        stepCard(1);
        return;
      }
      if (event.key.toLowerCase() === "h" && activeCard?.hint) {
        event.preventDefault();
        setShowHint((prev) => !prev);
        return;
      }
      if (event.key.toLowerCase() === "z" && lastUndoId) {
        event.preventDefault();
        onUndoLast?.(lastUndoId);
        selectCard(lastUndoId);
        setLastUndoId(null);
        return;
      }
      if (isFlipped && ["1", "2", "3", "4"].includes(event.key)) {
        event.preventDefault();
        handleRate(Number(event.key) as ReviewRating);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const leftPane = (
    <section
      aria-label="Deck queue and mastery"
      className="flex h-full min-h-0 flex-col border-r border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base,#ffffff)]"
    >
      <div className="flex h-11 shrink-0 items-center gap-1 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] px-3">
        <button
          type="button"
          onClick={() => setLeftTab("queue")}
          className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border-0 px-2.5 text-[12.5px] font-medium transition-colors ${
            leftTab === "queue"
              ? "bg-[var(--surface-inset,rgba(0,0,0,0.065))] text-[var(--text-strong,#161616)]"
              : "bg-transparent text-[var(--text-muted,#737373)] hover:text-[var(--text-strong,#161616)]"
          }`}
        >
          <Layers size={13} strokeWidth={1.8} aria-hidden="true" />
          <span>Queue</span>
        </button>
        <button
          type="button"
          data-testid="fc-tab-mastery"
          onClick={() => setLeftTab("mastery")}
          className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border-0 px-2.5 text-[12.5px] font-medium transition-colors ${
            leftTab === "mastery"
              ? "bg-[var(--surface-inset,rgba(0,0,0,0.065))] text-[var(--text-strong,#161616)]"
              : "bg-transparent text-[var(--text-muted,#737373)] hover:text-[var(--text-strong,#161616)]"
          }`}
        >
          <TrendingUp size={13} strokeWidth={1.8} aria-hidden="true" />
          <span>Mastery</span>
        </button>
      </div>

      {leftTab === "queue" ? (
        <div className="flex min-h-0 flex-1 flex-col">
          {cards.length > 1 && (
            <div className="flex shrink-0 items-center gap-4 border-b border-[var(--border-weak,rgba(0,0,0,0.06))] px-4">
              {(
                [
                  { id: "all", label: "All", count: counts.all },
                  { id: "due", label: "Due", count: counts.due },
                  { id: "fragile", label: "Fragile", count: counts.fragile },
                ] as const
              ).map((tab) => {
                const active = filter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilter(tab.id)}
                    className={`relative cursor-pointer border-0 bg-transparent py-2.5 text-[12px] font-medium transition-colors ${
                      active
                        ? "text-[var(--text-strong,#161616)]"
                        : "text-[var(--text-muted,#737373)] hover:text-[var(--text-strong,#161616)]"
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span className="ml-1 tabular-nums text-[11px] opacity-60">{tab.count}</span>
                    {active && (
                      <span className="absolute inset-x-0 bottom-0 h-[1.5px] rounded-full bg-[var(--text-strong,#161616)]" />
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {cards.length >= 6 && (
            <div className="shrink-0 px-3 pt-2.5">
              <div className="flex items-center gap-2 rounded-lg bg-[var(--surface-inset,rgba(0,0,0,0.045))] px-2.5 py-1.5">
                <Search size={12.5} className="shrink-0 text-[var(--text-muted,#737373)]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter…"
                  aria-label="Filter cards"
                  className="w-full border-0 bg-transparent text-[12px] text-[var(--text-strong,#161616)] outline-none placeholder:text-[var(--text-muted,#737373)]"
                />
              </div>
            </div>
          )}

          <div className="coding-slim-scroll min-h-0 flex-1 overflow-y-auto px-3 py-2.5">
            {filteredCards.length > 0 ? (
              <div className="flex flex-col gap-0.5">
                {filteredCards.map((card) => {
                  const meta = getCardStatusMeta(card, now);
                  const isSelected = activeCard?.id === card.id;
                  const title = card.propositionName?.trim() || card.front;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => selectCard(card.id)}
                      className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg border-0 px-2.5 py-2 text-left transition-colors ${
                        isSelected
                          ? "bg-[var(--surface-inset,rgba(0,0,0,0.065))] text-[var(--text-strong,#161616)]"
                          : "bg-transparent text-[var(--text-muted,#737373)] hover:bg-[var(--surface-inset,rgba(0,0,0,0.04))] hover:text-[var(--text-strong,#161616)]"
                      }`}
                    >
                      <span className="truncate text-[12.5px] font-medium">{title}</span>
                      <span className="shrink-0 tabular-nums text-[11px] text-[var(--text-muted,#737373)]">
                        {meta.label}
                      </span>
                    </button>
                  );
                })}
                {isSingleDueMode && (remainingDueAfterActive > 0 || scheduledLaterCount > 0) && (
                  <p className="m-0 mt-2 px-2.5 text-[11.5px] tabular-nums text-[var(--text-muted,#737373)]/80">
                    {[
                      remainingDueAfterActive > 0 ? `+${remainingDueAfterActive} due` : null,
                      scheduledLaterCount > 0 ? `${scheduledLaterCount} later` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                )}
              </div>
            ) : (
              <p className="m-0 px-2.5 py-6 text-center text-[12px] text-[var(--text-muted,#737373)]">
                No matching cards.
              </p>
            )}
          </div>

          <div className="shrink-0 border-t border-[var(--border-weak,rgba(0,0,0,0.07))] px-4 py-3">
            <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums text-[var(--text-muted,#737373)]">
              <span>
                {displayTotalCards} {displayTotalCards === 1 ? "card" : "cards"} · {displayDueCount}{" "}
                due
              </span>
              {accuracyLabel && (
                <span className="font-medium text-[var(--text-strong,#161616)]">
                  {accuracyLabel}
                </span>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div
          data-testid="fc-mastery-queue"
          aria-label="Cards in deck"
          className="coding-slim-scroll min-h-0 flex-1 overflow-y-auto px-3 py-3"
        >
          <h3 className="m-0 px-2.5 pb-2 text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--text-muted,#737373)]">
            Cards
          </h3>
          <div className="flex flex-col gap-0.5">
            {cards.map((card) => {
              const meta = getCardStatusMeta(card, now);
              const isSelected = activeCard?.id === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  data-testid={`fc-mastery-card-${card.id}`}
                  onClick={() => {
                    selectCard(card.id);
                    setLeftTab("queue");
                  }}
                  className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg border-0 px-2.5 py-2 text-left transition-colors ${
                    isSelected
                      ? "bg-[var(--surface-inset,rgba(0,0,0,0.065))] text-[var(--text-strong,#161616)]"
                      : "bg-transparent text-[var(--text-muted,#737373)] hover:bg-[var(--surface-inset,rgba(0,0,0,0.04))] hover:text-[var(--text-strong,#161616)]"
                  }`}
                >
                  <span className="truncate text-[12.5px] font-medium">
                    {card.propositionName?.trim() || card.front}
                  </span>
                  <span className="shrink-0 tabular-nums text-[11px] text-[var(--text-muted,#737373)]">
                    {meta.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );

  const stagePane =
    leftTab === "mastery" ? (
      <section
        data-testid="fc-mastery-canvas"
        aria-label="Deck mastery"
        className="coding-slim-scroll h-full min-h-0 overflow-y-auto bg-[var(--surface-base,#ffffff)] px-6 py-6 sm:px-9 sm:py-8"
      >
        <div className="mx-auto flex min-h-full w-full max-w-[900px] flex-col justify-center">
          <FsrsMasteryPanel
            variant="workspace"
            {...(deck.conversationId ? { conversationId: deck.conversationId } : {})}
            {...(userId ? { userId } : {})}
            deckId={deck.id}
            initialData={initialMastery}
          />
        </div>
      </section>
    ) : (
      <section
        aria-label="Flashcard review stage"
        className="flex h-full min-h-0 flex-col bg-[var(--surface-base,#ffffff)]"
      >
        <div data-testid="fc-review-stage-header" className="shrink-0">
          <div className="flex h-11 items-center justify-between gap-3 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] px-6">
            <div className="flex items-center gap-2 text-[12px] text-[var(--text-muted,#737373)]">
              {filteredCards.length > 1 && (
                <div className="mr-1 flex items-center gap-0.5">
                  <button
                    type="button"
                    aria-label="Previous card"
                    onClick={() => stepCard(-1)}
                    className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-muted,#737373)] hover:bg-[var(--surface-inset,rgba(0,0,0,0.06))] hover:text-[var(--text-strong,#161616)]"
                  >
                    <ChevronLeft size={14} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next card"
                    onClick={() => stepCard(1)}
                    className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-muted,#737373)] hover:bg-[var(--surface-inset,rgba(0,0,0,0.06))] hover:text-[var(--text-strong,#161616)]"
                  >
                    <ChevronRight size={14} aria-hidden="true" />
                  </button>
                </div>
              )}
              {isSingleDueMode && displayDueCount > 0 ? (
                <span className="tabular-nums">
                  <span className="font-medium text-[var(--text-strong,#161616)]">
                    {Math.min(reviewedIds.length + 1, displayDueCount)} of {displayDueCount}
                  </span>{" "}
                  due
                </span>
              ) : (
                <span className="tabular-nums">
                  <span className="font-medium text-[var(--text-strong,#161616)]">
                    {Math.min(activeIndex + 1, Math.max(1, filteredCards.length))} /{" "}
                    {Math.max(1, filteredCards.length)}
                  </span>
                </span>
              )}
            </div>
            <div className="flex items-center gap-3">
              {lastUndoId && (
                <button
                  type="button"
                  onClick={() => {
                    onUndoLast?.(lastUndoId);
                    selectCard(lastUndoId);
                    setLastUndoId(null);
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border-0 bg-transparent px-2 py-1 text-[11.5px] font-medium text-[var(--text-muted,#737373)] transition-colors hover:text-[var(--text-strong,#161616)]"
                >
                  <RotateCcw size={11.5} aria-hidden="true" />
                  <span>Undo</span>
                  <kbd className="fc-keycap ml-0.5">Z</kbd>
                </button>
              )}
              <label className="inline-flex cursor-pointer items-center gap-2 text-[12px] text-[var(--text-muted,#737373)]">
                <span>Practice</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={practiceMode}
                  aria-label="Practice mode"
                  onClick={() => setPracticeMode((prev) => !prev)}
                  className={`relative inline-flex h-[18px] w-8 shrink-0 cursor-pointer items-center rounded-full border-0 p-0.5 transition-colors ${
                    practiceMode
                      ? "bg-[var(--text-strong,#161616)]"
                      : "bg-[var(--text-muted,#737373)]/35"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`block h-3.5 w-3.5 rounded-full bg-[var(--surface-base,#ffffff)] transition-transform ${
                      practiceMode ? "translate-x-3.5" : "translate-x-0"
                    }`}
                  />
                </button>
              </label>
            </div>
          </div>
          {reviewedIds.length > 0 && (
            <div className="h-[1.5px] w-full bg-[var(--border-weak,rgba(0,0,0,0.06))]">
              <div
                className="h-full bg-[var(--text-strong,#161616)] transition-all duration-300"
                style={{ width: `${Math.max(4, progressPct)}%` }}
              />
            </div>
          )}
        </div>

        <div
          data-testid="fc-review-body"
          className="coding-slim-scroll flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-4 py-6 sm:px-6 [@media(min-height:1000px)]:justify-start [@media(min-height:1000px)]:pb-8 [@media(min-height:1000px)]:pt-[clamp(1.5rem,4vh,3.5rem)]"
        >
          {activeCard ? (
            <div data-testid="fc-review-group" className="flex w-full max-w-[600px] flex-col gap-5">
              <div
                className={`relative ${stackDepth === 2 ? "pb-3" : stackDepth === 1 ? "pb-1.5" : ""}`}
              >
                {stackDepth >= 2 && (
                  <div
                    aria-hidden="true"
                    className="fc-stack-back-2 pointer-events-none absolute inset-x-5 bottom-0 top-4 rounded-2xl"
                  />
                )}
                {stackDepth >= 1 && (
                  <div
                    aria-hidden="true"
                    className="fc-stack-back-1 pointer-events-none absolute inset-x-2.5 bottom-1.5 top-2 rounded-2xl"
                  />
                )}

                <div className="fc-card-elevation relative rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-raised,#fafafa)] px-8 py-7">
                  <div className="mb-6 flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      {activeCard.propositionName && (
                        <span className="truncate text-[11px] font-medium uppercase tracking-[0.07em] text-[var(--text-muted,#737373)]">
                          {activeCard.propositionName}
                        </span>
                      )}
                      {activeCard.sourcePageNumber !== undefined && (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenSourcePage?.(
                              activeCard.sourcePageNumber!,
                              activeCard.sourceDocumentHash
                            )
                          }
                          className="inline-flex shrink-0 cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[11px] font-medium tabular-nums text-[var(--text-muted,#737373)] transition-colors hover:text-[var(--text-strong,#161616)]"
                        >
                          <FileText size={10.5} aria-hidden="true" />
                          <span>p.{activeCard.sourcePageNumber}</span>
                        </button>
                      )}
                    </div>
                    {activeCard.hint && (
                      <button
                        type="button"
                        onClick={() => setShowHint((prev) => !prev)}
                        className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-[11.5px] font-medium text-[var(--text-muted,#737373)] transition-colors hover:text-[var(--text-strong,#161616)]"
                      >
                        <Lightbulb size={12} aria-hidden="true" />
                        <span>{showHint ? "Hide" : "Hint"}</span>
                        <kbd className="fc-keycap">H</kbd>
                      </button>
                    )}
                  </div>

                  <div className="fc-serif-prompt max-w-[44ch] text-[25px] font-normal leading-[1.35] tracking-[-0.014em] text-[var(--text-strong,#161616)]">
                    <ExerciseText text={activeCard.front} />
                  </div>

                  {showHint && activeCard.hint && (
                    <p className="fc-answer-reveal m-0 mt-4 rounded-lg bg-[var(--surface-inset,rgba(0,0,0,0.045))] px-3.5 py-2.5 text-[13px] leading-relaxed text-[var(--text-muted,#737373)]">
                      {activeCard.hint}
                    </p>
                  )}

                  {!isFlipped ? (
                    <div className="mt-7 flex items-center gap-2 rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.09))] bg-[var(--surface-base,#ffffff)] px-3.5 py-2.5 transition-colors focus-within:border-[var(--text-strong,#161616)]/30">
                      <input
                        type="text"
                        value={recallDraft}
                        onChange={(event) => setRecallDraft(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" && !event.shiftKey) {
                            event.preventDefault();
                            void handleReveal();
                          }
                        }}
                        placeholder="Recall in your own words…"
                        className="min-w-0 flex-1 border-0 bg-transparent text-[13px] text-[var(--text-strong,#161616)] outline-none placeholder:text-[var(--text-muted,#737373)]/70"
                      />
                      <button
                        type="button"
                        aria-label="Reveal answer"
                        onClick={() => void handleReveal()}
                        className="inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-[var(--text-muted,#737373)] transition-colors hover:text-[var(--text-strong,#161616)]"
                      >
                        <CornerDownLeft size={12.5} aria-hidden="true" />
                      </button>
                    </div>
                  ) : (
                    <div className="fc-answer-reveal mt-6 border-t border-[var(--border-weak,rgba(0,0,0,0.09))] pt-5">
                      {recallDraft.trim() && (
                        <div className="mb-3.5 text-[12.5px] text-[var(--text-muted,#737373)]">
                          <span className="font-medium text-[var(--text-strong,#161616)]">
                            You:{" "}
                          </span>
                          {recallDraft.trim()}
                        </div>
                      )}
                      <div className="text-[14.5px] leading-[1.68] text-[var(--text-strong,#161616)]">
                        <ExerciseText text={activeBack} />
                      </div>
                      {activeCard.sourceExcerpt && (
                        <div className="mt-5">
                          <button
                            type="button"
                            aria-expanded={showExcerpt}
                            onClick={() => setShowExcerpt((prev) => !prev)}
                            className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[12px] font-semibold text-[var(--text-weak,#52525b)] transition-colors hover:text-[var(--text-strong,#161616)]"
                          >
                            {showExcerpt ? (
                              <ChevronDown size={12.5} aria-hidden="true" />
                            ) : (
                              <ChevronRight size={12.5} aria-hidden="true" />
                            )}
                            <span>Source excerpt</span>
                          </button>
                          {showExcerpt && (
                            <blockquote
                              data-testid="flashcard-source-excerpt"
                              className="m-0 mt-2 border-l-2 border-[var(--border-weak,rgba(0,0,0,0.16))] pl-3.5 text-[12.5px] italic leading-relaxed text-[var(--text-muted,#737373)]"
                            >
                              {activeCard.sourceExcerpt}
                            </blockquote>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {!isFlipped ? (
                <div className="flex flex-col items-center gap-2 pt-0.5">
                  {revealError && (
                    <p role="alert" className="m-0 text-[12px] text-rose-500">
                      {revealError}
                    </p>
                  )}
                  <button
                    type="button"
                    data-testid="fc-show-answer"
                    disabled={isRevealing}
                    onClick={() => void handleReveal()}
                    className="inline-flex h-10 cursor-pointer items-center gap-2.5 rounded-full border-0 bg-[var(--text-strong,#161616)] px-6 text-[13px] font-medium text-[var(--surface-base,#ffffff)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <span>{isRevealing ? "Loading…" : "Show answer"}</span>
                    <kbd className="fc-keycap-inv">Space</kbd>
                  </button>
                </div>
              ) : (
                <div className="fc-answer-reveal grid w-full grid-cols-4 gap-2 pt-0.5">
                  {REVIEW_RATINGS.map((rating) => {
                    const label = REVIEW_RATING_LABELS[rating];
                    const interval = previews?.[rating]?.intervalLabel ?? "—";
                    return (
                      <button
                        key={rating}
                        type="button"
                        data-testid={`fc-rate-${rating}`}
                        onClick={() => handleRate(rating)}
                        className="flex cursor-pointer flex-col items-start gap-1 rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-raised,#fafafa)] px-3.5 py-2.5 transition-colors hover:border-[var(--text-strong,#161616)]/35 hover:bg-[var(--surface-inset,rgba(0,0,0,0.05))]"
                      >
                        <span className="inline-flex w-full items-center justify-between gap-1 text-[12.5px] font-medium text-[var(--text-strong,#161616)]">
                          <span>{label}</span>
                          <kbd className="fc-keycap">{rating}</kbd>
                        </span>
                        <span className="tabular-nums text-[11px] text-[var(--text-muted,#737373)]">
                          {practiceMode ? "No change" : interval}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="flex max-w-[340px] flex-col items-center gap-3 text-center">
              <CheckCircle2 size={24} strokeWidth={1.6} className="text-[var(--text-muted)]" />
              <h3 className="fc-serif-prompt m-0 text-[22px] font-normal text-[var(--text-strong,#161616)]">
                All caught up
              </h3>
              <div className="mt-1 flex items-center gap-2">
                {filter !== "all" && (
                  <button
                    type="button"
                    onClick={() => setFilter("all")}
                    className="cursor-pointer rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-4 py-1.5 text-[12px] font-medium text-[var(--text-strong,#161616)] hover:bg-[var(--surface-inset,rgba(0,0,0,0.06))]"
                  >
                    Show all
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setLeftTab("mastery")}
                  className="cursor-pointer rounded-full border-0 bg-[var(--text-strong,#161616)] px-4 py-1.5 text-[12px] font-medium text-[var(--surface-base,#ffffff)] hover:opacity-90"
                >
                  Mastery
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
    );

  return (
    <div
      data-testid="flashcard-workspace-view"
      className="grid h-full min-h-0 w-full grid-cols-[minmax(240px,29%)_1fr] overflow-hidden"
    >
      {leftPane}
      {stagePane}
    </div>
  );
};
