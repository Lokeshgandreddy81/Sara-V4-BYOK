import type {
  CodingChallengeRunRequest,
  CodingChallengeSubmitRequest,
  DebugLabSubmitRequest,
  FlashcardBatchSaveRequest,
  FlashcardDueQueueItem,
  FlashcardRateRequest,
  FlashcardRevealRequest,
  FlashcardUpdateRequest,
  SqlLabSubmitRequest,
} from "@charan-interiors/contracts";
import type { Request, Response } from "express";
import { getRequestIdentity } from "../../../platform/auth/identity.js";
import {
  executeCodingChallengeTool,
  runCodingChallengePreview,
  sanitizeCodingChallenge,
} from "../application/codingChallengesTools.js";
import { getAvailableCodingLanguages } from "../application/codingMultiLangRunner.js";
import { executeDebugLabTool, sanitizeDebugLabChallenge } from "../application/debugLabTools.js";
import type { ExerciseGrade, ExerciseRecord, ExerciseStore } from "../application/exerciseStore.js";
import { resolveDocumentDeckConversationId } from "../application/flashcardsDraftService.js";
import { isDue, isLearnedAhead, previewIntervals } from "../application/flashcardsScheduler.js";
import { toLearnerFlashcard, type FlashcardsStore } from "../application/flashcardsStore.js";
import {
  computeConceptMasterySummary,
  forecastRetentionCurve,
  planExamReadiness,
} from "../application/fsrsMasteryEngine.js";
import { executeSqlLabTool, sanitizeSqlChallenge } from "../application/sqlLabTools.js";
import {
  codingSessions,
  debugSessions,
  flashcardSessions,
  listFlashcardSnapshots,
  sqlSessions,
  type StudySessions,
  type StudyStateOwner,
} from "../application/studySessions.js";

function ownerOf(req: Request, conversationId: string): StudyStateOwner {
  return { userId: getRequestIdentity(req).userId, conversationId };
}

function queryText(req: Request, name: string): string {
  const value = req.query[name];
  return typeof value === "string" ? value.trim() : "";
}

/** A card with its deck, as far as this learner has it in this conversation. */
function findCard(cards: FlashcardsStore, cardId: string, owner: StudyStateOwner) {
  const deck = cards
    .listDecks({ ownerId: owner.userId, conversationId: owner.conversationId })
    .find(({ cardIds }) => cardIds.includes(cardId));
  const card = deck && cards.getCard(cardId);
  return card ? { deck, card } : null;
}

function cardNotFound(req: Request, res: Response): void {
  res.status(404).json({ error: "Flashcard not found.", requestId: req.id });
}

/** The cards of a conversation as the app shows them, without the answers. */
export async function handleGetFlashcardDeck(req: Request, res: Response): Promise<void> {
  const owner = ownerOf(req, queryText(req, "conversationId"));
  if (!owner.conversationId) {
    res.status(400).json({ error: "conversationId is required.", requestId: req.id });
    return;
  }
  const cards = await flashcardSessions.read(owner);
  res.status(200).json({
    flashcards: cards.buildFlashcardsMetadata(owner.userId, owner.conversationId) ?? null,
  });
}

/** Reveals the back of a card once the learner asks for it. */
export async function handleRevealFlashcard(req: Request, res: Response): Promise<void> {
  const { conversationId } = req.body as FlashcardRevealRequest;
  const owner = ownerOf(req, conversationId);
  const found = findCard(await flashcardSessions.read(owner), req.params["cardId"] ?? "", owner);
  if (!found) return cardNotFound(req, res);
  res.status(200).json({ cardId: found.card.id, back: found.card.back });
}

/** Schedules a card by the learner's rating and returns the next due one. */
export async function handleRateFlashcard(req: Request, res: Response): Promise<void> {
  const { conversationId, rating, requestId } = req.body as FlashcardRateRequest;
  const owner = ownerOf(req, conversationId);
  const now = Date.now();
  const rated = await flashcardSessions.change(owner, (cards) => {
    const found = findCard(cards, req.params["cardId"] ?? "", owner);
    if (!found) return null;
    const { card, deduplicated } = cards.recordReview({
      cardId: found.card.id,
      rating,
      ...(requestId ? { requestId } : {}),
      now,
    });
    const nextCard = cards.nextCard(found.deck.id, now);
    return {
      card: toLearnerFlashcard(card),
      deduplicated,
      stats: cards.getDeckStats(found.deck.id, now),
      ...(nextCard
        ? {
            nextDueCard: toLearnerFlashcard(nextCard),
            intervalPreviews: previewIntervals(nextCard.schedule, now, cards.getSettings()),
          }
        : {}),
    };
  });
  if (!rated) return cardNotFound(req, res);
  res.status(200).json(rated);
}

/** Saves cards that the learner has checked into the deck of a document (`doc:<hash>`). */
export async function handleSaveFlashcardBatch(req: Request, res: Response): Promise<void> {
  const body = req.body as FlashcardBatchSaveRequest;
  const owner = ownerOf(req, resolveDocumentDeckConversationId(body.documentHash));
  const now = Date.now();
  const saved = await flashcardSessions.change(owner, (cards) => {
    const deck =
      cards.findDeckByConversation(owner.conversationId, owner.userId) ??
      cards.createDeck(
        {
          ownerId: owner.userId,
          conversationId: owner.conversationId,
          title: body.deckTitle,
          ...(body.topic ? { topic: body.topic } : {}),
        },
        now
      );
    const savedCards = cards.upsertCards(
      deck.id,
      body.cards.map((card) => ({
        front: card.front,
        back: card.back,
        ...(card.hint ? { hint: card.hint } : {}),
        ...(card.tags?.length ? { tags: card.tags } : {}),
        ...(card.propositionName ? { propositionName: card.propositionName } : {}),
        sourceDocumentHash: card.sourceDocumentHash || body.documentHash,
        ...(card.sourcePageNumber !== undefined ? { sourcePageNumber: card.sourcePageNumber } : {}),
        ...(card.sourceExcerpt ? { sourceExcerpt: card.sourceExcerpt } : {}),
      })),
      now
    );
    return {
      deck: cards.getDeck(deck.id) ?? deck,
      savedCards: savedCards.map(toLearnerFlashcard),
      stats: cards.getDeckStats(deck.id, now),
    };
  });
  res.status(201).json({ conversationId: owner.conversationId, ...saved });
}

/** Changes the text of a card or archives it. Its schedule stays. */
export async function handleUpdateFlashcard(req: Request, res: Response): Promise<void> {
  const { conversationId, front, back, hint, archived } = req.body as FlashcardUpdateRequest;
  const owner = ownerOf(req, conversationId);
  const now = Date.now();
  const updated = await flashcardSessions.change(owner, (cards) => {
    const found = findCard(cards, req.params["cardId"] ?? "", owner);
    const card = found && cards.updateCard(found.card.id, { front, back, hint, archived }, now);
    return card
      ? { card: toLearnerFlashcard(card), stats: cards.getDeckStats(found.deck.id, now) }
      : null;
  });
  if (!updated) return cardNotFound(req, res);
  res.status(200).json(updated);
}

/**
 * The due cards of all conversations and documents of the learner, and after them the cards that
 * come back in the same sitting.
 */
export async function handleGetFlashcardsDue(req: Request, res: Response): Promise<void> {
  const snapshots = await listFlashcardSnapshots(getRequestIdentity(req).userId);
  const now = Date.now();
  let totalCards = 0;
  let nextDue: number | null = null;
  const due: FlashcardDueQueueItem[] = [];
  const ahead: FlashcardDueQueueItem[] = [];

  for (const snapshot of snapshots) {
    const deckById = new Map(snapshot.decks.map((deck) => [deck.id, deck]));
    for (const card of Object.values(snapshot.cards)) {
      if (card.archived) continue;
      const deck = deckById.get(card.deckId);
      if (!deck) continue;
      totalCards += 1;
      const isCardDue = isDue(card.schedule, now, snapshot.settings.dayStart);
      if (!isCardDue && (nextDue === null || card.schedule.due < nextDue)) {
        nextDue = card.schedule.due;
      }
      if (!isCardDue && !isLearnedAhead(card.schedule, now)) continue;
      (isCardDue ? due : ahead).push({
        conversationId: snapshot.conversationId,
        deckId: deck.id,
        deckTitle: deck.title,
        card: toLearnerFlashcard(card),
        intervalPreviews: previewIntervals(card.schedule, now, snapshot.settings),
      });
    }
  }

  const byDueTime = (a: FlashcardDueQueueItem, b: FlashcardDueQueueItem) =>
    a.card.schedule.due - b.card.schedule.due;
  res.status(200).json({
    totalDue: due.length,
    totalCards,
    dueCards: [...due.sort(byDueTime), ...ahead.sort(byDueTime)].slice(0, 50),
    nextDue,
  });
}

/** How well the learner knows each concept, how that fades, and what an exam still needs. */
export async function handleGetFlashcardsMastery(req: Request, res: Response): Promise<void> {
  const conversationId = queryText(req, "conversationId");
  const deckId = queryText(req, "deckId");
  const examDate = queryText(req, "examDate");
  const askedRetention = Number(queryText(req, "targetRetention") || 0.9);
  const askedHorizonDays = Number(queryText(req, "horizonDays") || 14);

  const snapshots = await listFlashcardSnapshots(getRequestIdentity(req).userId);
  const cards = snapshots
    .filter((snapshot) => !conversationId || snapshot.conversationId === conversationId)
    .flatMap((snapshot) => Object.values(snapshot.cards))
    .filter((card) => !card.archived && (!deckId || card.deckId === deckId));

  const now = Date.now();
  const horizonDays = Number.isFinite(askedHorizonDays)
    ? Math.max(1, Math.min(60, Math.floor(askedHorizonDays)))
    : 14;
  const targetRetention = Number.isFinite(askedRetention)
    ? Math.max(0.5, Math.min(0.99, askedRetention))
    : 0.9;
  const examTime = Number(examDate) > 1_000_000_000_000 ? Number(examDate) : Date.parse(examDate);

  res.status(200).json({
    totalCards: cards.length,
    concepts: computeConceptMasterySummary(cards, now),
    forecast: forecastRetentionCurve(cards, { nowMs: now, horizonDays }),
    ...(examTime > now
      ? {
          examReadiness: planExamReadiness({
            cards,
            examDateMs: examTime,
            nowMs: now,
            targetRetention,
          }),
        }
      : {}),
  });
}

interface Exercises<Exercise extends { id: string }, Grade extends ExerciseGrade> {
  /** "Coding challenge", for the learner. */
  name: string;
  sessions: StudySessions<ExerciseStore<Exercise, Grade>>;
  /** Without the solution and the hidden tests, as long as they are not revealed. */
  sanitize: (record: ExerciseRecord<Exercise, Grade>) => object;
}

async function submitExercise<Exercise extends { id: string }, Grade extends ExerciseGrade>(
  req: Request,
  res: Response,
  { name, sessions, sanitize }: Exercises<Exercise, Grade>,
  grade: (
    store: ExerciseStore<Exercise, Grade>,
    challengeId: string
  ) => Promise<{ content: string; grade?: Grade | undefined }>
): Promise<void> {
  const challengeId = req.params["challengeId"] ?? "";
  const owner = ownerOf(req, (req.body as { conversationId: string }).conversationId);
  const result = await sessions.change(owner, async (store) => {
    if (!store.find(challengeId)) return null;
    const graded = await grade(store, challengeId);
    const record = store.find(challengeId);
    return graded.grade && record
      ? { grade: graded.grade, challenge: sanitize(record) }
      : { error: graded.content };
  });
  if (!result) {
    res.status(404).json({ error: `${name} not found.`, requestId: req.id });
    return;
  }
  if (result.error !== undefined) {
    res.status(400).json({ error: result.error, requestId: req.id });
    return;
  }
  res.status(200).json(result);
}

async function revealExercise<Exercise extends { id: string }, Grade extends ExerciseGrade>(
  req: Request,
  res: Response,
  { name, sessions, sanitize }: Exercises<Exercise, Grade>
): Promise<void> {
  const owner = ownerOf(req, (req.body as { conversationId: string }).conversationId);
  const challenge = await sessions.change(owner, (store) => {
    const record = store.reveal(req.params["challengeId"] ?? "");
    return record ? sanitize(record) : null;
  });
  if (!challenge) {
    res.status(404).json({ error: `${name} not found.`, requestId: req.id });
    return;
  }
  res.status(200).json({ challenge });
}

const CODING = {
  name: "Coding challenge",
  sessions: codingSessions,
  sanitize: sanitizeCodingChallenge,
};
const DEBUG = {
  name: "Debug lab challenge",
  sessions: debugSessions,
  sanitize: sanitizeDebugLabChallenge,
};
const SQL = { name: "SQL lab challenge", sessions: sqlSessions, sanitize: sanitizeSqlChallenge };

export async function handleGetCodingCapabilities(_req: Request, res: Response): Promise<void> {
  const caps = await getAvailableCodingLanguages();
  res.status(200).json(caps);
}

export async function handleRunCodingChallenge(req: Request, res: Response): Promise<void> {
  const challengeId = req.params["challengeId"] ?? "";
  const { conversationId, code, language, customCases } = req.body as CodingChallengeRunRequest;
  const owner = ownerOf(req, conversationId);
  const store = await codingSessions.read(owner);
  const outcome = await runCodingChallengePreview(
    { challengeId, code, language, customCases },
    store
  );
  if (outcome.notFound) {
    res.status(404).json({ error: outcome.error, requestId: req.id });
    return;
  }
  if (!outcome.result) {
    res.status(400).json({ error: outcome.error ?? "Could not run code.", requestId: req.id });
    return;
  }
  res.status(200).json(outcome.result);
}

export function handleSubmitCodingChallenge(req: Request, res: Response): Promise<void> {
  const { conversationId: _, ...submission } = req.body as CodingChallengeSubmitRequest;
  return submitExercise(req, res, CODING, (store, challengeId) =>
    executeCodingChallengeTool("grade_coding_submission", { challengeId, ...submission }, { store })
  );
}

export function handleRevealCodingSolution(req: Request, res: Response): Promise<void> {
  return revealExercise(req, res, CODING);
}

export function handleSubmitDebugLab(req: Request, res: Response): Promise<void> {
  const { conversationId: _, ...submission } = req.body as DebugLabSubmitRequest;
  return submitExercise(req, res, DEBUG, (store, challengeId) =>
    executeDebugLabTool("grade_debug_patch", { challengeId, ...submission }, store)
  );
}

export function handleRevealDebugLab(req: Request, res: Response): Promise<void> {
  return revealExercise(req, res, DEBUG);
}

export function handleSubmitSqlLab(req: Request, res: Response): Promise<void> {
  const { conversationId: _, ...submission } = req.body as SqlLabSubmitRequest;
  return submitExercise(req, res, SQL, (store, challengeId) =>
    executeSqlLabTool("grade_sql_query", { challengeId, ...submission }, store)
  );
}

export function handleRevealSqlLab(req: Request, res: Response): Promise<void> {
  return revealExercise(req, res, SQL);
}
