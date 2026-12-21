import {
  FlashcardBatchSaveResponseSchema,
  FlashcardDraftResponseSchema,
  type FlashcardBatchSaveRequest,
  type FlashcardBatchSaveResponse,
  type FlashcardDraftCard,
  type FlashcardDraftRequest,
} from "@charan-interiors/contracts";
import { authenticatedChatFetch } from "../../../app/api/chatApi";

export async function draftChapterFlashcards(
  request: FlashcardDraftRequest,
  userId?: string | null,
  signal?: AbortSignal,
  extraHeaders?: Record<string, string>
): Promise<FlashcardDraftCard[]> {
  const response = await authenticatedChatFetch(
    "/api/chat/flashcards/draft",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", ...extraHeaders },
      body: JSON.stringify(request),
      ...(signal ? { signal } : {}),
    },
    userId ?? undefined
  );
  if (!response.ok) {
    const detail = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(detail?.error || "Could not draft flashcards from this chapter.");
  }
  const parsed = FlashcardDraftResponseSchema.safeParse(await response.json());
  if (!parsed.success) {
    throw new Error("Received invalid flashcard drafts from server.");
  }
  return parsed.data.cards;
}

export async function saveChapterFlashcardBatch(
  request: FlashcardBatchSaveRequest,
  userId?: string | null
): Promise<FlashcardBatchSaveResponse> {
  const response = await authenticatedChatFetch(
    "/api/chat/flashcards/save",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
    },
    userId ?? undefined
  );
  if (!response.ok) {
    const detail = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(detail?.error || "Could not save flashcards.");
  }
  const parsed = FlashcardBatchSaveResponseSchema.safeParse(await response.json());
  if (!parsed.success) {
    throw new Error("Received unexpected save response from server.");
  }
  return parsed.data;
}
