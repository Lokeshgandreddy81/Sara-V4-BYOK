import { z } from "zod";
import { FLASHCARDS_TOOL_NAMES, FSRS_STATE_NAMES } from "../types/flashcards.js";

export const FsrsStateNameSchema = z.enum(FSRS_STATE_NAMES);

export const ReviewRatingSchema = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]);

export const FlashcardsToolNameSchema = z.enum(FLASHCARDS_TOOL_NAMES);

const StudyDaySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD study day.");

export const FsrsSettingsSchema = z.object({
  retention: z.number().gt(0).lte(1).optional(),
  learningSteps: z.array(z.number().positive()).optional(),
  relearningSteps: z.array(z.number().positive()).optional(),
  dayStart: z.number().int().min(0).max(23).optional(),
});

export const FsrsStateSchema = z.object({
  due: z.number().finite(),
  dueDay: StudyDaySchema.optional(),
  stability: z.number().finite().nonnegative(),
  difficulty: z.number().finite().min(0).max(10),
  elapsed_days: z.number().finite().nonnegative(),
  scheduled_days: z.number().finite().nonnegative(),
  reps: z.number().int().nonnegative(),
  lapses: z.number().int().nonnegative(),
  learning_steps: z.number().int().nonnegative(),
  state: FsrsStateNameSchema,
  last_review: z.number().finite().nullable(),
});

export const FlashcardSchema = z.object({
  id: z.string().trim().min(1).max(200),
  deckId: z.string().trim().min(1).max(200),
  front: z.string().trim().min(1, "Flashcard front (question) is required.").max(8_000),
  back: z.string().trim().min(1, "Flashcard back (answer) is required.").max(8_000),
  hint: z.string().trim().max(2_000).optional(),
  tags: z.array(z.string().trim().min(1).max(64)).max(20).default([]),
  propositionName: z.string().trim().min(1).max(300).optional(),
  schedule: FsrsStateSchema,
  latestRating: ReviewRatingSchema.optional(),
  archived: z.boolean().optional(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
});

export const FlashcardDeckSchema = z.object({
  id: z.string().trim().min(1).max(200),
  ownerId: z.string().trim().min(1).max(200),
  conversationId: z.string().trim().min(1).max(200).optional(),
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2_000).optional(),
  topic: z.string().trim().max(500).optional(),
  cardIds: z.array(z.string().trim().min(1).max(200)).max(5_000),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
});

export const FlashcardReviewLogSchema = z.object({
  id: z.string().trim().min(1).max(200),
  requestId: z.string().trim().min(1).max(200).optional(),
  cardId: z.string().trim().min(1).max(200),
  deckId: z.string().trim().min(1).max(200),
  rating: ReviewRatingSchema,
  at: z.number().finite(),
  previousState: FsrsStateSchema,
  nextState: FsrsStateSchema,
});

export const DeckDayCountSchema = z.object({
  day: StudyDaySchema.nullable(),
  count: z.number().int().nonnegative(),
});

export const DeckStatsSchema = z.object({
  states: z.object({
    new: z.number().int().nonnegative(),
    learning: z.number().int().nonnegative(),
    review: z.number().int().nonnegative(),
    relearning: z.number().int().nonnegative(),
  }),
  due: z.array(DeckDayCountSchema).min(1),
  activity: z.array(
    z.object({
      day: StudyDaySchema,
      count: z.number().int().nonnegative(),
    })
  ),
  totalCards: z.number().int().nonnegative(),
  dueNow: z.number().int().nonnegative(),
  totalReviews: z.number().int().nonnegative(),
  retentionRate: z.number().min(0).max(1).nullable(),
});

export const FlashcardsSlashCommandPayloadSchema = z.object({
  command: z.literal("flashcards"),
  mode: z.literal("flashcards"),
  topic: z.string().trim().max(4_000).default(""),
  rawInput: z.string().max(40_000),
});

export const GeneratedFlashcardDraftSchema = z
  .object({
    front: z.string().trim().min(1, "Card front (question) is required.").max(8_000),
    back: z.string().trim().min(1, "Card back (answer) is required.").max(8_000),
    hint: z.string().trim().min(1).max(2_000).optional(),
    tags: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
    propositionName: z.string().trim().min(1).max(300).optional(),
  })
  .strict();

export const GenerateFlashcardsInputSchema = z
  .object({
    deckId: z.string().trim().min(1).max(200).optional(),
    deckTitle: z.string().trim().min(1, "Deck title is required.").max(200),
    topic: z.string().trim().max(500).optional(),
    description: z.string().trim().max(2_000).optional(),
    cards: z
      .array(GeneratedFlashcardDraftSchema)
      .min(1, "Provide at least one flashcard.")
      .max(50, "Generate at most 50 flashcards per batch."),
  })
  .strict();

export const ReviewFlashcardInputSchema = z
  .object({
    cardId: z.string().trim().min(1, "cardId is required.").max(200),
    rating: ReviewRatingSchema,
    requestId: z.string().trim().min(1).max(200).optional(),
  })
  .strict();

/** Strict learner-safe flashcard schema: rejects any object containing `back`. */
export const LearnerFlashcardSchema = z
  .object({
    id: z.string().trim().min(1).max(200),
    deckId: z.string().trim().min(1).max(200),
    front: z.string().trim().min(1).max(8_000),
    hint: z.string().trim().max(2_000).optional(),
    tags: z.array(z.string().trim().min(1).max(64)).max(20).default([]),
    propositionName: z.string().trim().min(1).max(300).optional(),
    schedule: FsrsStateSchema,
    latestRating: ReviewRatingSchema.optional(),
    archived: z.boolean().optional(),
    createdAt: z.number().int().nonnegative(),
    updatedAt: z.number().int().nonnegative(),
  })
  .strict();

export const FsrsIntervalPreviewSchema = z
  .object({
    rating: ReviewRatingSchema,
    label: z.string().min(1).max(32),
    due: z.number().finite(),
    intervalMs: z.number().finite().nonnegative(),
    intervalLabel: z.string().min(1).max(64),
    scheduledDays: z.number().finite().nonnegative(),
    state: FsrsStateNameSchema,
    nextState: FsrsStateSchema,
  })
  .strict();

export const FsrsIntervalPreviewMapSchema = z
  .object({
    1: FsrsIntervalPreviewSchema,
    2: FsrsIntervalPreviewSchema,
    3: FsrsIntervalPreviewSchema,
    4: FsrsIntervalPreviewSchema,
  })
  .strict();

export const FlashcardsConversationSnapshotSchema = z.object({
  version: z.literal(1),
  ownerId: z.string().trim().min(1).max(200),
  conversationId: z.string().trim().min(1).max(200),
  settings: z.object({
    retention: z.number().gt(0).lte(1),
    learningSteps: z.array(z.number().positive()),
    relearningSteps: z.array(z.number().positive()),
    dayStart: z.number().int().min(0).max(23),
  }),
  decks: z.array(FlashcardDeckSchema),
  cards: z.record(z.string(), FlashcardSchema),
  reviews: z.array(FlashcardReviewLogSchema),
  updatedAt: z.number().int().nonnegative(),
});

export const FlashcardRevealRequestSchema = z
  .object({
    conversationId: z.string().trim().min(1).max(200),
  })
  .strict();

export const FlashcardRevealResponseSchema = z
  .object({
    cardId: z.string().trim().min(1).max(200),
    back: z.string().max(8_000),
  })
  .strict();

export const FlashcardRateRequestSchema = z
  .object({
    conversationId: z.string().trim().min(1).max(200),
    rating: ReviewRatingSchema,
    requestId: z.string().trim().min(1).max(200).optional(),
  })
  .strict();

export const FlashcardRateResponseSchema = z
  .object({
    card: LearnerFlashcardSchema,
    stats: DeckStatsSchema,
    deduplicated: z.boolean(),
    nextDueCard: LearnerFlashcardSchema.optional(),
    intervalPreviews: FsrsIntervalPreviewMapSchema.optional(),
  })
  .strict();

export const FlashcardsMetadataSchema = z
  .object({
    mode: z.literal("flashcards"),
    deckId: z.string().max(200).optional(),
    deckTitle: z.string().max(200).optional(),
    topic: z.string().max(500).optional(),
    dueCount: z.number().int().nonnegative().optional(),
    totalCards: z.number().int().nonnegative().optional(),
    deck: FlashcardDeckSchema.optional(),
    stats: DeckStatsSchema.optional(),
    dueCard: LearnerFlashcardSchema.optional(),
    intervalPreviews: FsrsIntervalPreviewMapSchema.optional(),
  })
  .strict();

export type GeneratedFlashcardDraft = z.infer<typeof GeneratedFlashcardDraftSchema>;
export type GenerateFlashcardsInput = z.infer<typeof GenerateFlashcardsInputSchema>;
export type ReviewFlashcardInput = z.infer<typeof ReviewFlashcardInputSchema>;
