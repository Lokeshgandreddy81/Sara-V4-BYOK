import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type {
  DeckStats,
  Flashcard,
  FlashcardDeck,
  FlashcardReviewLog,
  FlashcardsConversationSnapshot,
  FlashcardsMetadata,
  FsrsSettings,
  LearnerFlashcard,
  PracticeQueueCard,
  ReviewRating,
} from "@charan-interiors/contracts";
import {
  computeDeckStats,
  createSchedule,
  isDue,
  isLearnedAhead,
  previewIntervals,
  rate,
} from "./flashcardsScheduler.js";

/**
 * Learner-safe projection of a flashcard. Explicitly copies allowed fields so
 * `back` can never leak into metadata or pre-reveal client payloads.
 */
export function toLearnerFlashcard(card: Flashcard): LearnerFlashcard {
  return {
    id: card.id,
    deckId: card.deckId,
    front: card.front,
    ...(card.hint !== undefined ? { hint: card.hint } : {}),
    tags: [...card.tags],
    ...(card.propositionName !== undefined ? { propositionName: card.propositionName } : {}),
    ...(card.sourceDocumentHash !== undefined
      ? { sourceDocumentHash: card.sourceDocumentHash }
      : {}),
    ...(card.sourcePageNumber !== undefined ? { sourcePageNumber: card.sourcePageNumber } : {}),
    ...(card.sourceExcerpt !== undefined ? { sourceExcerpt: card.sourceExcerpt } : {}),
    schedule: structuredClone(card.schedule),
    ...(card.latestRating !== undefined ? { latestRating: card.latestRating } : {}),
    ...(card.archived !== undefined ? { archived: card.archived } : {}),
    createdAt: card.createdAt,
    updatedAt: card.updatedAt,
  };
}

export interface UpsertFlashcardInput {
  id?: string | undefined;
  front: string;
  back: string;
  hint?: string | undefined;
  tags?: string[] | undefined;
  propositionName?: string | undefined;
  sourceDocumentHash?: string | undefined;
  sourcePageNumber?: number | undefined;
  sourceExcerpt?: string | undefined;
}

export interface UpdateFlashcardInput {
  front?: string | undefined;
  back?: string | undefined;
  hint?: string | null | undefined;
  archived?: boolean | undefined;
}

export interface CreateDeckInput {
  id?: string | undefined;
  ownerId: string;
  conversationId?: string | undefined;
  title: string;
  description?: string | undefined;
  topic?: string | undefined;
}

export interface PracticeQueueScope {
  deckIds?: readonly string[] | undefined;
  cardIds?: readonly string[] | undefined;
}

export interface DueQueueResult {
  dueCards: Flashcard[];
  remaining: number;
  nextDue: number | null;
}

export interface RecordReviewInput {
  cardId: string;
  rating: ReviewRating;
  requestId?: string | undefined;
  now?: number | undefined;
  settings?: FsrsSettings | undefined;
}

export interface RecordReviewResult {
  card: Flashcard;
  reviewLog: FlashcardReviewLog;
  deduplicated: boolean;
}

interface PersistedFlashcardsState {
  version: 1;
  revision: number;
  settings: Required<
    Pick<FsrsSettings, "retention" | "learningSteps" | "relearningSteps" | "dayStart">
  >;
  decks: FlashcardDeck[];
  cards: Record<string, Flashcard>;
  reviews: FlashcardReviewLog[];
}

function defaultSettings(): PersistedFlashcardsState["settings"] {
  return {
    retention: 0.9,
    learningSteps: [1, 10],
    relearningSteps: [10],
    dayStart: 4,
  };
}

/**
 * Atomic JSON write ported from learnharness/plugins/flashcards/src/store.cjs.
 */
function atomicWriteJson(filePath: string, content: string): void {
  const temporary = `${filePath}.${randomUUID()}.tmp`;
  let fd: number | undefined;
  let succeeded = false;
  try {
    fd = fs.openSync(temporary, "wx", 0o600);
    fs.writeFileSync(fd, content);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(temporary, filePath);
    succeeded = true;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
    if (!succeeded) {
      try {
        fs.unlinkSync(temporary);
      } catch {
        // Ignore secondary temp-file cleanup failure while unwinding.
      }
    }
  }
}

/**
 * Deck, card, due-queue, practice-queue, and review-log store.
 * Mirrors learnharness/plugins/flashcards/src/store.cjs and practice-queue.js semantics.
 */
export class FlashcardsStore {
  private state: PersistedFlashcardsState;
  private readonly persistFilePath: string | null;

  constructor(options?: { persistDir?: string | undefined; settings?: FsrsSettings | undefined }) {
    const baseSettings = {
      ...defaultSettings(),
      ...(options?.settings?.retention !== undefined
        ? { retention: options.settings.retention }
        : {}),
      ...(options?.settings?.learningSteps !== undefined
        ? { learningSteps: options.settings.learningSteps }
        : {}),
      ...(options?.settings?.relearningSteps !== undefined
        ? { relearningSteps: options.settings.relearningSteps }
        : {}),
      ...(options?.settings?.dayStart !== undefined ? { dayStart: options.settings.dayStart } : {}),
    };

    if (options?.persistDir) {
      fs.mkdirSync(options.persistDir, { recursive: true });
      this.persistFilePath = path.join(options.persistDir, "flashcards.json");
      this.state = this.loadFromDisk(this.persistFilePath, baseSettings);
    } else {
      this.persistFilePath = null;
      this.state = {
        version: 1,
        revision: 0,
        settings: baseSettings,
        decks: [],
        cards: {},
        reviews: [],
      };
    }
  }

  private loadFromDisk(
    filePath: string,
    fallbackSettings: PersistedFlashcardsState["settings"]
  ): PersistedFlashcardsState {
    try {
      const raw = fs.readFileSync(filePath, "utf8");
      const parsed = JSON.parse(raw) as Partial<PersistedFlashcardsState>;
      if (
        parsed.version !== 1 ||
        !Number.isSafeInteger(parsed.revision) ||
        !Array.isArray(parsed.decks) ||
        !Array.isArray(parsed.reviews) ||
        !parsed.cards ||
        typeof parsed.cards !== "object"
      ) {
        throw new Error("Unsupported or invalid Flashcards data. No data was changed.");
      }
      return {
        version: 1,
        revision: parsed.revision ?? 0,
        settings: { ...fallbackSettings, ...(parsed.settings ?? {}) },
        decks: parsed.decks,
        cards: parsed.cards,
        reviews: parsed.reviews,
      };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENOENT") {
        return {
          version: 1,
          revision: 0,
          settings: fallbackSettings,
          decks: [],
          cards: {},
          reviews: [],
        };
      }
      throw error;
    }
  }

  private commit(): void {
    this.state.revision += 1;
    if (this.persistFilePath) {
      atomicWriteJson(this.persistFilePath, JSON.stringify(this.state));
    }
  }

  getSettings(): FsrsSettings {
    return { ...this.state.settings };
  }

  createDeck(input: CreateDeckInput, now = Date.now()): FlashcardDeck {
    const deck: FlashcardDeck = {
      id: input.id?.trim() || randomUUID(),
      ownerId: input.ownerId,
      conversationId: input.conversationId,
      title: input.title.trim(),
      description: input.description?.trim() || undefined,
      topic: input.topic?.trim() || undefined,
      cardIds: [],
      createdAt: now,
      updatedAt: now,
    };
    this.state.decks.push(deck);
    this.commit();
    return structuredClone(deck);
  }

  getDeck(deckId: string): FlashcardDeck | null {
    const found = this.state.decks.find((deck) => deck.id === deckId);
    return found ? structuredClone(found) : null;
  }

  findDeckByConversation(conversationId: string, ownerId?: string): FlashcardDeck | null {
    for (let i = this.state.decks.length - 1; i >= 0; i -= 1) {
      const deck = this.state.decks[i];
      if (!deck) continue;
      if (deck.conversationId !== conversationId) continue;
      if (ownerId && deck.ownerId !== ownerId) continue;
      return structuredClone(deck);
    }
    return null;
  }

  listDecks(filter?: {
    ownerId?: string | undefined;
    conversationId?: string | undefined;
  }): FlashcardDeck[] {
    return this.state.decks
      .filter((deck) => {
        if (filter?.ownerId && deck.ownerId !== filter.ownerId) return false;
        if (filter?.conversationId && deck.conversationId !== filter.conversationId) return false;
        return true;
      })
      .map((deck) => structuredClone(deck));
  }

  deleteDeck(deckId: string): boolean {
    const idx = this.state.decks.findIndex((deck) => deck.id === deckId);
    if (idx === -1) return false;
    const [removed] = this.state.decks.splice(idx, 1);
    if (removed) {
      for (const cardId of removed.cardIds) {
        delete this.state.cards[cardId];
      }
    }
    this.commit();
    return true;
  }

  /**
   * `roadmapNode` labels newly created cards only; an edit never relabels an existing card. The
   * caller must have validated it against the roadmap catalog.
   */
  upsertCards(
    deckId: string,
    inputs: readonly UpsertFlashcardInput[],
    now = Date.now(),
    roadmapNode?: { roadmapId: string; nodeId: string }
  ): Flashcard[] {
    const deck = this.state.decks.find((d) => d.id === deckId);
    if (!deck) {
      throw new Error(`Flashcard deck "${deckId}" not found.`);
    }

    const saved: Flashcard[] = [];
    for (const item of inputs) {
      const existingId = item.id?.trim();
      const existing = existingId ? this.state.cards[existingId] : undefined;

      if (existing && existing.deckId === deckId) {
        existing.front = item.front.trim();
        existing.back = item.back.trim();
        existing.hint = item.hint?.trim() || undefined;
        existing.tags = item.tags ? [...item.tags] : existing.tags;
        existing.propositionName = item.propositionName?.trim() || existing.propositionName;
        if (item.sourceDocumentHash !== undefined) {
          existing.sourceDocumentHash = item.sourceDocumentHash.trim() || undefined;
        }
        if (item.sourcePageNumber !== undefined) {
          existing.sourcePageNumber = item.sourcePageNumber;
        }
        if (item.sourceExcerpt !== undefined) {
          existing.sourceExcerpt = item.sourceExcerpt.trim() || undefined;
        }
        existing.updatedAt = now;
        saved.push(structuredClone(existing));
      } else {
        const cardId = existingId || randomUUID();
        const card: Flashcard = {
          id: cardId,
          deckId,
          front: item.front.trim(),
          back: item.back.trim(),
          hint: item.hint?.trim() || undefined,
          tags: item.tags ? [...item.tags] : [],
          propositionName: item.propositionName?.trim() || undefined,
          ...(item.sourceDocumentHash?.trim()
            ? { sourceDocumentHash: item.sourceDocumentHash.trim() }
            : {}),
          ...(item.sourcePageNumber !== undefined
            ? { sourcePageNumber: item.sourcePageNumber }
            : {}),
          ...(item.sourceExcerpt?.trim() ? { sourceExcerpt: item.sourceExcerpt.trim() } : {}),
          ...(roadmapNode ? { roadmapId: roadmapNode.roadmapId, nodeId: roadmapNode.nodeId } : {}),
          schedule: createSchedule(now),
          createdAt: now,
          updatedAt: now,
        };
        this.state.cards[cardId] = card;
        if (!deck.cardIds.includes(cardId)) {
          deck.cardIds.push(cardId);
        }
        saved.push(structuredClone(card));
      }
    }

    deck.updatedAt = now;
    this.commit();
    return saved;
  }

  getCard(cardId: string): Flashcard | null {
    const found = this.state.cards[cardId];
    return found ? structuredClone(found) : null;
  }

  listCardsByDeck(
    deckId: string,
    options?: { includeArchived?: boolean | undefined }
  ): Flashcard[] {
    const deck = this.state.decks.find((d) => d.id === deckId);
    if (!deck) return [];
    const cards: Flashcard[] = [];
    for (const cardId of deck.cardIds) {
      const card = this.state.cards[cardId];
      if (!card) continue;
      if (!options?.includeArchived && card.archived) continue;
      cards.push(structuredClone(card));
    }
    return cards;
  }

  updateCard(cardId: string, updates: UpdateFlashcardInput, now = Date.now()): Flashcard | null {
    const card = this.state.cards[cardId];
    if (!card) return null;
    if (updates.front !== undefined) {
      const nextFront = updates.front.trim();
      if (nextFront) card.front = nextFront;
    }
    if (updates.back !== undefined) {
      const nextBack = updates.back.trim();
      if (nextBack) card.back = nextBack;
    }
    if (updates.hint !== undefined) {
      card.hint = updates.hint === null ? undefined : updates.hint.trim() || undefined;
    }
    if (updates.archived !== undefined) {
      card.archived = updates.archived;
    }
    card.updatedAt = now;
    this.commit();
    return structuredClone(card);
  }

  archiveCard(cardId: string, archived = true, now = Date.now()): Flashcard | null {
    const card = this.state.cards[cardId];
    if (!card) return null;
    card.archived = archived;
    card.updatedAt = now;
    this.commit();
    return structuredClone(card);
  }

  /**
   * Returns all currently due cards in deck order, along with the earliest
   * upcoming `nextDue` timestamp for cards not yet ready.
   */
  getDueQueue(
    scope?: { deckIds?: readonly string[] | undefined },
    now = Date.now()
  ): DueQueueResult {
    const deckFilter = scope?.deckIds ? new Set(scope.deckIds) : null;
    const dueCards: Flashcard[] = [];
    let nextDue: number | null = null;

    for (const deck of this.state.decks) {
      if (deckFilter && !deckFilter.has(deck.id)) continue;
      for (const cardId of deck.cardIds) {
        const card = this.state.cards[cardId];
        if (!card || card.archived) continue;
        if (isDue(card.schedule, now, this.state.settings.dayStart)) {
          dueCards.push(structuredClone(card));
        } else if (nextDue === null || card.schedule.due < nextDue) {
          nextDue = card.schedule.due;
        }
      }
    }

    return {
      dueCards,
      remaining: dueCards.length,
      nextDue,
    };
  }

  /** The card to review next in a deck: a due one, or else one that is still being learned. */
  nextCard(deckId: string, now = Date.now()): Flashcard | undefined {
    const [due] = this.getDueQueue({ deckIds: [deckId] }, now).dueCards;
    if (due) return due;
    const [ahead] = this.listCardsByDeck(deckId)
      .filter(({ archived, schedule }) => !archived && isLearnedAhead(schedule, now))
      .sort((a, b) => a.schedule.due - b.schedule.due);
    return ahead;
  }

  /**
   * Read-only practice snapshot ordered by saved deck/card order, ported from
   * learnharness/plugins/flashcards/src/practice-queue.js.
   */
  buildPracticeQueue(scope: PracticeQueueScope = {}): PracticeQueueCard[] {
    const decks = scope.deckIds === undefined ? null : new Set(scope.deckIds);
    const cardIds = scope.cardIds === undefined ? null : new Set(scope.cardIds);
    const seen = new Set<string>();
    const queue: PracticeQueueCard[] = [];

    for (const deck of this.state.decks) {
      if (decks && !decks.has(deck.id)) continue;
      for (const id of deck.cardIds) {
        const card = this.state.cards[id];
        if (!card || card.archived || seen.has(card.id)) continue;
        if (cardIds && !cardIds.has(card.id)) continue;
        seen.add(card.id);
        queue.push({
          cardId: card.id,
          deckId: card.deckId,
          propositionName: card.propositionName,
          front: card.front,
          back: card.back,
          hint: card.hint,
          tags: [...card.tags],
        });
      }
    }

    return queue;
  }

  /**
   * Applies an FSRS rating to a card and appends a review log entry.
   * Supports idempotent retry receipts via `requestId`.
   */
  recordReview(input: RecordReviewInput): RecordReviewResult {
    const card = this.state.cards[input.cardId];
    if (!card) {
      throw new Error(`Flashcard "${input.cardId}" not found.`);
    }

    if (input.requestId) {
      const existingLog = this.state.reviews.find(
        (log) => log.requestId === input.requestId && log.cardId === input.cardId
      );
      if (existingLog) {
        return {
          card: structuredClone(card),
          reviewLog: structuredClone(existingLog),
          deduplicated: true,
        };
      }
    }

    const now = input.now ?? Date.now();
    const effectiveSettings: FsrsSettings = {
      ...this.state.settings,
      ...(input.settings ?? {}),
    };
    const previousState = structuredClone(card.schedule);
    const nextState = rate(previousState, input.rating, now, effectiveSettings);

    card.schedule = nextState;
    card.latestRating = input.rating;
    card.updatedAt = now;

    const reviewLog: FlashcardReviewLog = {
      id: randomUUID(),
      requestId: input.requestId,
      cardId: card.id,
      deckId: card.deckId,
      rating: input.rating,
      at: now,
      previousState,
      nextState,
    };
    this.state.reviews.push(reviewLog);
    this.commit();

    return {
      card: structuredClone(card),
      reviewLog: structuredClone(reviewLog),
      deduplicated: false,
    };
  }

  listReviews(filter?: {
    deckId?: string | undefined;
    cardId?: string | undefined;
  }): FlashcardReviewLog[] {
    return this.state.reviews
      .filter((log) => {
        if (filter?.deckId && log.deckId !== filter.deckId) return false;
        if (filter?.cardId && log.cardId !== filter.cardId) return false;
        return true;
      })
      .map((log) => structuredClone(log));
  }

  getDeckStats(deckId: string, now = Date.now()): DeckStats {
    const cards = this.listCardsByDeck(deckId, { includeArchived: false });
    const reviews = this.listReviews({ deckId });
    return computeDeckStats(cards, reviews, now, this.state.settings);
  }

  /**
   * Builds a learner-safe metadata snapshot for a conversation's active deck.
   * Never includes `back` on `dueCard`.
   */
  buildFlashcardsMetadata(
    ownerId: string,
    conversationId: string,
    fallbackTopic?: string,
    now = Date.now()
  ): FlashcardsMetadata | undefined {
    const deck = this.findDeckByConversation(conversationId, ownerId);
    if (!deck) return undefined;
    const stats = this.getDeckStats(deck.id, now);
    const nextCard = this.nextCard(deck.id, now);
    const topic = deck.topic ?? fallbackTopic;
    return {
      mode: "flashcards",
      deckId: deck.id,
      deckTitle: deck.title,
      ...(topic ? { topic } : {}),
      dueCount: stats.dueNow,
      totalCards: stats.totalCards,
      deck,
      stats,
      ...(nextCard
        ? {
            dueCard: toLearnerFlashcard(nextCard),
            intervalPreviews: previewIntervals(nextCard.schedule, now, this.state.settings),
          }
        : {}),
    };
  }

  /**
   * Exports all decks, cards, and review logs belonging to an owner + conversation
   * so they can be persisted in `flashcards_sessions` and survive a restart.
   */
  exportConversationSnapshot(
    ownerId: string,
    conversationId: string
  ): FlashcardsConversationSnapshot | null {
    const decks = this.state.decks.filter(
      (deck) => deck.ownerId === ownerId && deck.conversationId === conversationId
    );
    if (decks.length === 0) return null;
    const deckIds = new Set(decks.map((d) => d.id));
    const cards: Record<string, Flashcard> = {};
    for (const deck of decks) {
      for (const cardId of deck.cardIds) {
        const card = this.state.cards[cardId];
        if (card) cards[cardId] = structuredClone(card);
      }
    }
    const reviews = this.state.reviews
      .filter((log) => deckIds.has(log.deckId))
      .map((log) => structuredClone(log));
    const updatedAt = Math.max(
      ...decks.map((d) => d.updatedAt),
      ...Object.values(cards).map((c) => c.updatedAt),
      ...reviews.map((r) => r.at),
      0
    );
    return {
      version: 1,
      ownerId,
      conversationId,
      settings: structuredClone(this.state.settings),
      decks: decks.map((d) => structuredClone(d)),
      cards,
      reviews,
      updatedAt,
    };
  }

  /**
   * Restores a persisted conversation snapshot into memory without clobbering
   * decks/cards belonging to other conversations.
   */
  restoreConversationSnapshot(snapshot: FlashcardsConversationSnapshot): void {
    const replacingDeckIds = new Set(snapshot.decks.map((d) => d.id));
    const existingForConv = this.state.decks.filter(
      (d) =>
        (d.ownerId === snapshot.ownerId && d.conversationId === snapshot.conversationId) ||
        replacingDeckIds.has(d.id)
    );
    const oldDeckIds = new Set(existingForConv.map((d) => d.id));
    const oldCardIds = new Set<string>();
    for (const deck of existingForConv) {
      for (const cardId of deck.cardIds) oldCardIds.add(cardId);
    }

    this.state.decks = [
      ...this.state.decks.filter((d) => !oldDeckIds.has(d.id)),
      ...snapshot.decks.map((d) => structuredClone(d)),
    ];
    for (const cardId of oldCardIds) {
      delete this.state.cards[cardId];
    }
    for (const [cardId, card] of Object.entries(snapshot.cards)) {
      this.state.cards[cardId] = structuredClone(card);
    }
    this.state.reviews = [
      ...this.state.reviews.filter((r) => !oldDeckIds.has(r.deckId)),
      ...snapshot.reviews.map((r) => structuredClone(r)),
    ];
    this.state.revision += 1;
  }
}
