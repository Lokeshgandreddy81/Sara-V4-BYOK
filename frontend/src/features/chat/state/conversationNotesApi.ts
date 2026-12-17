import type { ConversationNote } from "@charan-interiors/contracts";
import { authenticatedChatFetch } from "../../../app/api/chatApi";

export type NoteSaveOutcome =
  { status: "saved"; note: ConversationNote } | { status: "conflict"; note: ConversationNote };

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

function notesUrl(conversationId: string, suffix = ""): string {
  return `/api/conversations/${encodeURIComponent(conversationId)}/notes${suffix}`;
}

function defaultFetch(userId: string | undefined): Fetch {
  return (input, init) => authenticatedChatFetch(input, init ?? {}, userId);
}

async function readNote(response: Response): Promise<ConversationNote> {
  const body = (await response.json()) as { note?: ConversationNote };
  if (!body.note) throw new Error("The notes service returned no note.");
  return body.note;
}

/** Loads the conversation's notes (an empty note when none is saved yet). */
export async function fetchConversationNote(
  conversationId: string,
  userId?: string,
  fetcher: Fetch = defaultFetch(userId)
): Promise<ConversationNote> {
  const response = await fetcher(notesUrl(conversationId));
  if (!response.ok) throw new Error("Could not load your notes.");
  return readNote(response);
}

/** Saves a draft based on `expectedRevision`; a newer saved note comes back as a conflict. */
export async function saveConversationNote(
  conversationId: string,
  content: string,
  expectedRevision: string | null,
  userId?: string,
  fetcher: Fetch = defaultFetch(userId)
): Promise<NoteSaveOutcome> {
  const response = await fetcher(notesUrl(conversationId), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content, expectedRevision }),
  });
  if (response.status !== 200 && response.status !== 409) {
    throw new Error("Could not save your notes.");
  }
  return (await response.json()) as NoteSaveOutcome;
}

/** "Add to Notes": appends text as a new paragraph without opening the notes. */
export async function appendConversationNote(
  conversationId: string,
  text: string,
  userId?: string,
  fetcher: Fetch = defaultFetch(userId)
): Promise<ConversationNote> {
  const response = await fetcher(notesUrl(conversationId, "/append"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
  if (!response.ok) throw new Error("Could not add to your notes.");
  return readNote(response);
}

/** `/notes` opens the notes panel; it is a client action, not a message to the model. */
export function isOpenNotesCommand(text: string): boolean {
  return /^\/notes(\s|$)/i.test(text.trim());
}
