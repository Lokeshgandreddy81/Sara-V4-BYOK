export const FSRS_STATE_NAMES = ["new", "learning", "review", "relearning"] as const;
export type FsrsStateName = (typeof FSRS_STATE_NAMES)[number];

export const REVIEW_RATINGS = [1, 2, 3, 4] as const;
export type ReviewRating = (typeof REVIEW_RATINGS)[number];

export const REVIEW_RATING_LABELS: Readonly<Record<ReviewRating, string>> = {
  1: "Again",
  2: "Hard",
  3: "Good",
  4: "Easy",
};

export const FLASHCARDS_TOOL_NAMES = ["generate_flashcards", "review_flashcard"] as const;
export type FlashcardsToolName = (typeof FLASHCARDS_TOOL_NAMES)[number];

export interface FsrsSettings {
  /** Target retention in (0, 1]. Default: 0.9 */
  retention?: number | undefined;
  /** Positive learning step intervals in minutes. Default: [1, 10] */
  learningSteps?: number[] | undefined;
  /** Positive relearning step intervals in minutes. Default: [10] */
  relearningSteps?: number[] | undefined;
  /** Hour (0-23) when a study day rolls over. Default: 4 */
  dayStart?: number | undefined;
}

export interface FsrsState {
  /** Epoch milliseconds when the card is next due. */
  due: number;
  /** Logical YYYY-MM-DD study day for review-state cards (survives timezone/rollover edits). */
  dueDay?: string | undefined;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  reps: number;
  lapses: number;
  learning_steps: number;
  state: FsrsStateName;
  last_review: number | null;
}

export interface FsrsIntervalPreview {
  rating: ReviewRating;
  label: string;
  due: number;
  intervalMs: number;
  intervalLabel: string;
  scheduledDays: number;
  state: FsrsStateName;
  nextState: FsrsState;
}

export type FsrsPreviewMap = Record<ReviewRating, FsrsState>;
export type FsrsIntervalPreviewMap = Record<ReviewRating, FsrsIntervalPreview>;

export interface Flashcard {
  id: string;
  deckId: string;
  front: string;
  back: string;
  hint?: string | undefined;
  tags: string[];
  propositionName?: string | undefined;
  sourceDocumentHash?: string | undefined;
  sourcePageNumber?: number | undefined;
  sourceExcerpt?: string | undefined;
  /** Roadmap node the card was made for, set only from a validated catalog anchor. */
  roadmapId?: string | undefined;
  nodeId?: string | undefined;
  schedule: FsrsState;
  latestRating?: ReviewRating | undefined;
  archived?: boolean | undefined;
  createdAt: number;
  updatedAt: number;
}

export interface FlashcardDeck {
  id: string;
  ownerId: string;
  conversationId?: string | undefined;
  title: string;
  description?: string | undefined;
  topic?: string | undefined;
  cardIds: string[];
  createdAt: number;
  updatedAt: number;
}

export interface FlashcardReviewLog {
  id: string;
  requestId?: string | undefined;
  cardId: string;
  deckId: string;
  rating: ReviewRating;
  at: number;
  previousState: FsrsState;
  nextState: FsrsState;
}

export interface DeckDayCount {
  /** YYYY-MM-DD study day, or null for the overdue bucket. */
  day: string | null;
  count: number;
}

export interface DeckStats {
  states: Record<FsrsStateName, number>;
  /** Overdue bucket ({ day: null }) followed by today..+7 days (9 entries total). */
  due: DeckDayCount[];
  /** Past 14 study days ending today (oldest first). */
  activity: Array<{ day: string; count: number }>;
  totalCards: number;
  dueNow: number;
  totalReviews: number;
  /** Fraction of reviews rated Hard/Good/Easy (>= 2), or null if no reviews yet. */
  retentionRate: number | null;
}

export interface FlashcardsSlashCommandPayload {
  command: "flashcards";
  mode: "flashcards";
  topic: string;
  rawInput: string;
}

export interface FlashcardsMetadata {
  mode: "flashcards";
  deckId?: string | undefined;
  deckTitle?: string | undefined;
  topic?: string | undefined;
  dueCount?: number | undefined;
  totalCards?: number | undefined;
  /** Deck overview shown once when created or updated. */
  deck?: FlashcardDeck | undefined;
  /** FSRS state counts and retention metrics for the active deck. */
  stats?: DeckStats | undefined;
  /** Learner-safe next due card (no `back` field until explicitly revealed). */
  dueCard?: LearnerFlashcard | undefined;
  /** Precomputed next-interval labels for rating buttons 1-4 on `dueCard`. */
  intervalPreviews?: FsrsIntervalPreviewMap | undefined;
}

/** Learner-safe flashcard projection sent to the client before reveal (never includes `back`). */
export interface LearnerFlashcard {
  id: string;
  deckId: string;
  front: string;
  hint?: string | undefined;
  tags: string[];
  propositionName?: string | undefined;
  sourceDocumentHash?: string | undefined;
  sourcePageNumber?: number | undefined;
  sourceExcerpt?: string | undefined;
  schedule: FsrsState;
  latestRating?: ReviewRating | undefined;
  archived?: boolean | undefined;
  createdAt: number;
  updatedAt: number;
}

export interface FlashcardsConversationSnapshot {
  version: 1;
  ownerId: string;
  conversationId: string;
  settings: Required<
    Pick<FsrsSettings, "retention" | "learningSteps" | "relearningSteps" | "dayStart">
  >;
  decks: FlashcardDeck[];
  cards: Record<string, Flashcard>;
  reviews: FlashcardReviewLog[];
  updatedAt: number;
}

export interface FlashcardRevealRequest {
  conversationId: string;
}

export interface FlashcardRevealResponse {
  cardId: string;
  back: string;
}

export interface FlashcardRateRequest {
  conversationId: string;
  rating: ReviewRating;
  requestId?: string | undefined;
}

export interface FlashcardRateResponse {
  card: LearnerFlashcard;
  stats: DeckStats;
  deduplicated: boolean;
  nextDueCard?: LearnerFlashcard | undefined;
  intervalPreviews?: FsrsIntervalPreviewMap | undefined;
}

export interface FlashcardUpdateRequest {
  conversationId: string;
  front?: string | undefined;
  back?: string | undefined;
  hint?: string | null | undefined;
  archived?: boolean | undefined;
}

export interface FlashcardUpdateResponse {
  card: LearnerFlashcard;
  stats: DeckStats;
}

export interface FlashcardDueQueueItem {
  conversationId: string;
  deckId: string;
  deckTitle: string;
  card: LearnerFlashcard;
  intervalPreviews: FsrsIntervalPreviewMap;
}

export interface FlashcardDueQueueResponse {
  totalDue: number;
  totalCards: number;
  dueCards: FlashcardDueQueueItem[];
  nextDue: number | null;
}

export interface FlashcardDraftRequest {
  model: string;
  customModel?: string | undefined;
  customProvider?: string | undefined;
  documentHash?: string | undefined;
  documentTitle: string;
  chapterTitle: string;
  pageNumber?: number | undefined;
  sourceExcerpt?: string | undefined;
  sourceText: string;
  count?: number | undefined;
}

export interface FlashcardDraftCard {
  front: string;
  back: string;
  hint?: string | undefined;
  tags?: string[] | undefined;
  propositionName?: string | undefined;
  sourceDocumentHash?: string | undefined;
  sourcePageNumber?: number | undefined;
  sourceExcerpt?: string | undefined;
}

export interface FlashcardDraftResponse {
  cards: FlashcardDraftCard[];
}

export interface FlashcardBatchSaveRequest {
  documentHash: string;
  deckTitle: string;
  topic?: string | undefined;
  cards: FlashcardDraftCard[];
}

export interface FlashcardBatchSaveResponse {
  conversationId: string;
  deck: FlashcardDeck;
  savedCards: LearnerFlashcard[];
  stats: DeckStats;
}

export interface PracticeQueueCard {
  cardId: string;
  deckId: string;
  propositionName?: string | undefined;
  front: string;
  back: string;
  hint?: string | undefined;
  tags: string[];
}
