import type {
  CodingChallengeRevealResponse,
  CodingChallengeSubmitResponse,
  DebugLabRevealResponse,
  DebugLabSubmitResponse,
  FlashcardRateResponse,
  FlashcardRevealResponse,
  ReviewRating,
  SqlLabRevealResponse,
  SqlLabSubmitResponse,
} from "@charan-interiors/contracts";
import { authenticatedChatFetch } from "../../../app/api/chatApi";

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

export function rateFlashcard(
  conversationId: string,
  cardId: string,
  rating: ReviewRating,
  userId?: string,
  fetcher: Fetch = defaultFetch(userId)
): Promise<FlashcardRateResponse> {
  return post<FlashcardRateResponse>(
    fetcher,
    `/api/chat/flashcards/${id(cardId)}/rate`,
    { conversationId, rating, requestId: `${cardId}-${Date.now()}` },
    "Could not save your rating."
  );
}

export function submitCodingChallenge(
  conversationId: string,
  challengeId: string,
  code: string,
  userId?: string,
  fetcher: Fetch = defaultFetch(userId)
): Promise<CodingChallengeSubmitResponse> {
  return post<CodingChallengeSubmitResponse>(
    fetcher,
    `/api/chat/coding/${id(challengeId)}/submit`,
    { conversationId, code },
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

/** The learner's message carrying a submission; the server adds the graded result for Sara. */
export function formatCodingSubmissionMessage(
  title: string,
  language: string,
  code: string
): string {
  return `My submission for **${title}**:\n\n\`\`\`${language.toLowerCase()}\n${code}\n\`\`\``;
}

/** The learner's message carrying a debug patch submission. */
export function formatDebugSubmissionMessage(
  title: string,
  language: string,
  code: string
): string {
  return `My fix for **${title}**:\n\n\`\`\`${language.toLowerCase()}\n${code}\n\`\`\``;
}

/** The learner's message carrying a SQL query submission. */
export function formatSqlSubmissionMessage(title: string, sql: string): string {
  return `My SQL query for **${title}**:\n\n\`\`\`sql\n${sql}\n\`\`\``;
}
