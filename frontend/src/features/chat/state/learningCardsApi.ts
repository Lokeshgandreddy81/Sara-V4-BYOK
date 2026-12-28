import type {
  CodingCapabilitiesResponse,
  CodingChallengeRevealResponse,
  CodingChallengeRunResponse,
  CodingChallengeSubmitResponse,
  CodingCustomTestCase,
  DebugLabRevealResponse,
  DebugLabSubmitResponse,
  FlashcardDueQueueResponse,
  FlashcardRateResponse,
  FlashcardRevealResponse,
  FlashcardUpdateRequest,
  FlashcardUpdateResponse,
  FlashcardsMetadata,
  LearnerFlashcard,
  ReviewRating,
  SqlLabRevealResponse,
  SqlLabSubmitResponse,
} from "@charan-interiors/contracts";
import { authenticatedChatFetch } from "../../../app/api/chatApi";
import { parseFlashcardsMetadata } from "./flashcardsMessage";

/**
 * /flashcards, /coding, /debug, and /sql card actions. Flashcard review never calls
 * the model (as in LearnHarness); coding, debug, and SQL submissions are graded here
 * and then sent to Sara as the learner's next message.
 */
export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

function defaultFetch(userId: string | undefined): Fetch {
  return (input, init) => authenticatedChatFetch(input, init ?? {}, userId);
}

async function post<T>(fetcher: Fetch, url: string, body: unknown, failure: string): Promise<T> {
  const response = await fetcher(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const detail = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(detail?.error ? `${failure} ${detail.error}` : failure);
  }
  return (await response.json()) as T;
}

const id = (value: string) => encodeURIComponent(value);

export async function revealFlashcard(
  conversationId: string,
  cardId: string,
  userId?: string,
  fetcher: Fetch = defaultFetch(userId)
): Promise<string> {
  const body = await post<FlashcardRevealResponse>(
    fetcher,
    `/api/chat/flashcards/${id(cardId)}/reveal`,
    { conversationId },
    "Could not reveal the answer."
  );
  return body.back;
}

/** Counts once for each time the card is shown, however often the request is sent. */
export function rateFlashcard(
  conversationId: string,
  card: Pick<LearnerFlashcard, "id" | "schedule">,
  rating: ReviewRating,
  userId?: string,
  fetcher: Fetch = defaultFetch(userId)
): Promise<FlashcardRateResponse> {
  return post<FlashcardRateResponse>(
    fetcher,
    `/api/chat/flashcards/${id(card.id)}/rate`,
    { conversationId, rating, requestId: `${card.id}-${card.schedule.reps}` },
    "Could not save your rating."
  );
}

const DEFAULT_CODING_CAPABILITIES: CodingCapabilitiesResponse = {
  liveLanguages: ["javascript", "typescript"],
  osSandboxAvailable: false,
};

export async function fetchCodingCapabilities(
  userId?: string,
  fetcher: Fetch = defaultFetch(userId)
): Promise<CodingCapabilitiesResponse> {
  try {
    const response = await fetcher("/api/chat/coding/capabilities", { method: "GET" });
    if (!response.ok) return DEFAULT_CODING_CAPABILITIES;
    const body = (await response.json()) as Partial<CodingCapabilitiesResponse>;
    if (!Array.isArray(body.liveLanguages) || body.liveLanguages.length === 0) {
      return DEFAULT_CODING_CAPABILITIES;
    }
    return {
      liveLanguages: body.liveLanguages.filter((l): l is string => typeof l === "string"),
      osSandboxAvailable: Boolean(body.osSandboxAvailable),
    };
  } catch {
    return DEFAULT_CODING_CAPABILITIES;
  }
}

export function runCodingChallenge(
  conversationId: string,
  challengeId: string,
  code: string,
  language?: string,
  customCases?: readonly CodingCustomTestCase[],
  userId?: string,
  fetcher: Fetch = defaultFetch(userId)
): Promise<CodingChallengeRunResponse> {
  return post<CodingChallengeRunResponse>(
    fetcher,
    `/api/chat/coding/${id(challengeId)}/run`,
    {
      conversationId,
      code,
      ...(language ? { language } : {}),
      ...(customCases && customCases.length > 0 ? { customCases } : {}),
    },
    "Could not run your code."
  );
}

export function submitCodingChallenge(
  conversationId: string,
  challengeId: string,
  code: string,
  userId?: string,
  fetcher: Fetch = defaultFetch(userId),
  language?: string
): Promise<CodingChallengeSubmitResponse> {
  return post<CodingChallengeSubmitResponse>(
    fetcher,
    `/api/chat/coding/${id(challengeId)}/submit`,
    { conversationId, code, ...(language ? { language } : {}) },
    "Could not run your code."
  );
}

export function revealCodingSolution(
  conversationId: string,
  challengeId: string,
  userId?: string,
  fetcher: Fetch = defaultFetch(userId)
): Promise<CodingChallengeRevealResponse> {
  return post<CodingChallengeRevealResponse>(
    fetcher,
    `/api/chat/coding/${id(challengeId)}/reveal`,
    { conversationId },
    "Could not reveal the solution."
  );
}

export function submitDebugLabPatch(
  conversationId: string,
  challengeId: string,
  code: string,
  hypothesis?: string,
  userId?: string,
  fetcher: Fetch = defaultFetch(userId)
): Promise<DebugLabSubmitResponse> {
  return post<DebugLabSubmitResponse>(
    fetcher,
    `/api/chat/debug-lab/${id(challengeId)}/submit`,
    { conversationId, code, ...(hypothesis ? { hypothesis } : {}) },
    "Could not run your patch."
  );
}

export function revealDebugLabFix(
  conversationId: string,
  challengeId: string,
  userId?: string,
  fetcher: Fetch = defaultFetch(userId)
): Promise<DebugLabRevealResponse> {
  return post<DebugLabRevealResponse>(
    fetcher,
    `/api/chat/debug-lab/${id(challengeId)}/reveal`,
    { conversationId },
    "Could not reveal the reference fix."
  );
}

export function submitSqlLabQuery(
  conversationId: string,
  challengeId: string,
  sql: string,
  userId?: string,
  fetcher: Fetch = defaultFetch(userId)
): Promise<SqlLabSubmitResponse> {
  return post<SqlLabSubmitResponse>(
    fetcher,
    `/api/chat/sql-lab/${id(challengeId)}/submit`,
    { conversationId, sql },
    "Could not run your SQL query."
  );
}

export function revealSqlLabQuery(
  conversationId: string,
  challengeId: string,
  userId?: string,
  fetcher: Fetch = defaultFetch(userId)
): Promise<SqlLabRevealResponse> {
  return post<SqlLabRevealResponse>(
    fetcher,
    `/api/chat/sql-lab/${id(challengeId)}/reveal`,
    { conversationId },
    "Could not reveal the reference SQL."
  );
}

/** The learner's message with an answer; the server adds the result for Sara. */
export function formatSubmissionMessage(
  kind: "solution" | "fix" | "query",
  title: string,
  language: string,
  code: string
): string {
  return `My ${kind} for “${title}”:\n\n\`\`\`${language.toLowerCase()}\n${code}\n\`\`\``;
}

export type FsrsMasteryBand = "unseen" | "fragile" | "developing" | "proficient" | "mastered";

export interface FsrsConceptMasteryItem {
  conceptKey: string;
  cardCount: number;
  reviewedCount: number;
  dueCount: number;
  averageRetrievability: number;
  averageStabilityDays: number;
  averageDifficulty: number;
  totalLapses: number;
  masteryScore: number;
  band: FsrsMasteryBand;
  nextDueAt: number | null;
}

export interface FsrsRetentionForecastPoint {
  day: string;
  offsetDays: number;
  averageRetrievability: number;
  dueCount: number;
}

export interface FsrsExamReadinessPlan {
  examDateIso: string;
  daysUntilExam: number;
  targetRetention: number;
  totalActiveCards: number;
  projectedExamRetention: number;
  atRiskCardCount: number;
  recommendedDailyReviews: number;
  priorityQueue: Array<{
    cardId: string;
    deckId: string;
    tags: string[];
    currentRetrievability: number;
    examDayRetrievability: number;
    atRisk: boolean;
    stabilityDays: number;
    difficulty: number;
  }>;
}

export interface FlashcardsMasteryResponse {
  totalCards: number;
  concepts: FsrsConceptMasteryItem[];
  forecast: FsrsRetentionForecastPoint[];
  examReadiness?: FsrsExamReadinessPlan;
}

/**
 * Fetches stateful FSRS-6 concept mastery decay, retention forecast, and optional
 * exam-date readiness plan for the authenticated learner.
 */
export async function fetchFlashcardsMastery(
  params?: {
    conversationId?: string;
    deckId?: string;
    examDate?: string;
    targetRetention?: number;
    horizonDays?: number;
  },
  userId?: string,
  fetcher: Fetch = defaultFetch(userId)
): Promise<FlashcardsMasteryResponse> {
  const query = new URLSearchParams();
  if (params?.conversationId) query.set("conversationId", params.conversationId);
  if (params?.deckId) query.set("deckId", params.deckId);
  if (params?.examDate) query.set("examDate", params.examDate);
  if (typeof params?.targetRetention === "number") {
    query.set("targetRetention", String(params.targetRetention));
  }
  if (typeof params?.horizonDays === "number") {
    query.set("horizonDays", String(params.horizonDays));
  }
  const qs = query.toString();
  const url = qs ? `/api/chat/flashcards/mastery?${qs}` : "/api/chat/flashcards/mastery";
  const response = await fetcher(url, { method: "GET" });
  if (!response.ok) {
    const detail = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(
      detail?.error
        ? `Could not load mastery summary. ${detail.error}`
        : "Could not load mastery summary."
    );
  }
  return (await response.json()) as FlashcardsMasteryResponse;
}

/** Fetches the learner's cross-thread / cross-book FSRS-6 due queue (no `back` field). */
export async function fetchDueFlashcards(
  userId?: string,
  fetcher: Fetch = defaultFetch(userId)
): Promise<FlashcardDueQueueResponse> {
  const response = await fetcher("/api/chat/flashcards/due", { method: "GET" });
  if (!response.ok) {
    const detail = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(detail?.error || "Could not load due flashcards.");
  }
  return (await response.json()) as FlashcardDueQueueResponse;
}

/** The cards of a chat as they are now; an answer only has them as they were back then. */
export async function fetchFlashcardDeck(
  conversationId: string,
  userId?: string,
  fetcher: Fetch = defaultFetch(userId)
): Promise<FlashcardsMetadata | null> {
  const response = await fetcher(`/api/chat/flashcards/deck?conversationId=${id(conversationId)}`, {
    method: "GET",
  });
  if (!response.ok) throw new Error("Could not load the flashcards of this chat.");
  const { flashcards } = (await response.json()) as { flashcards: unknown };
  return parseFlashcardsMetadata(flashcards) ?? null;
}

/** Edits or archives an owned flashcard while keeping its FSRS-6 schedule intact. */
export async function updateFlashcard(
  cardId: string,
  request: FlashcardUpdateRequest,
  userId?: string,
  fetcher: Fetch = defaultFetch(userId)
): Promise<FlashcardUpdateResponse> {
  const response = await fetcher(`/api/chat/flashcards/${encodeURIComponent(cardId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  if (!response.ok) {
    const detail = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(detail?.error || "Could not update flashcard.");
  }
  return (await response.json()) as FlashcardUpdateResponse;
}
