/**
 * Files stay with the conversation they are attached to. In a saved chat, the server keeps their
 * text. Otherwise it is only here, apart from the messages, and goes along with every question.
 */

import {
  modelSupportsInput,
  type ChatRequest,
  type StoreDocumentTextRequest,
} from "@charan-interiors/contracts";
import { authenticatedChatFetch } from "../api/chatApi";
import { cutText, isPhoto, requestBytes, type ChatAttachmentFile } from "./chatAttachments";

/** A file as a message remembers it. */
export type AttachedFile = Omit<ChatAttachmentFile, "id"> & { id?: string };
type RequestFile = Exclude<
  NonNullable<NonNullable<ChatRequest["context"]>["projectFiles"]>[number],
  string
>;

const MAX_EARLIER_PHOTOS = 4;
const MAX_PHOTOS = 10;

/** By document ID: what was read since the app was opened, and for whom the server has it too. */
const texts = new Map<string, { content: string; storedFor?: string }>();

const documentIdOf = ({ documentHash, id, name }: AttachedFile) =>
  (documentHash ?? id ?? name).slice(0, 200);

export function rememberText(files: readonly AttachedFile[]): void {
  for (const file of files) {
    if (!isPhoto(file) && file.content?.trim()) {
      texts.set(documentIdOf(file), { content: file.content });
    }
  }
}

/** Whether the server has the text of a file. */
export const textIsStored = (file: AttachedFile, userId: string): boolean =>
  texts.get(documentIdOf(file))?.storedFor === userId;

/** Gives the server the text it doesn't have yet. Returns the IDs of the files that are new to it. */
export async function storeText(
  files: readonly AttachedFile[],
  userId: string,
  signal: AbortSignal,
  fetcher: typeof authenticatedChatFetch = authenticatedChatFetch
): Promise<string[]> {
  const byHash = new Map(
    files.flatMap((file) => (file.documentHash ? [[file.documentHash, file]] : []))
  );
  const stored = await Promise.all(
    [...byHash].map(async ([documentId, { name }]) => {
      const text = texts.get(documentId);
      if (!text || text.storedFor === userId) return [];
      const body: StoreDocumentTextRequest = { title: name.slice(0, 500), content: text.content };
      const response = await fetcher(
        `/api/documents/${encodeURIComponent(documentId)}/text`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal,
        },
        userId
      ).catch(() => null);
      if (!response?.ok) return [];
      text.storedFor = userId;
      return [documentId];
    })
  );
  return stored.flat();
}

/** The text that the server doesn't have, newest files first until the request is full. */
export function textToSend(
  files: readonly AttachedFile[],
  userId: string | null,
  maxBytes: number
): RequestFile[] {
  const sent = new Map<string, RequestFile>();
  let room = maxBytes;
  for (const file of [...files].reverse()) {
    const documentId = documentIdOf(file);
    const text = texts.get(documentId);
    if (!text || sent.has(documentId) || (userId && text.storedFor === userId)) continue;
    const content = cutText(text.content, room);
    if (!content.trim()) break;
    room -= requestBytes(content);
    sent.set(documentId, { documentId, name: file.name, content });
  }
  return [...sent.values()].reverse();
}

/**
 * The text of files for a request with little room: short files whole, and an equal part of every
 * long one from its beginning.
 */
export function textThatFits(files: readonly AttachedFile[], maxBytes: number) {
  const known = new Map(
    files.flatMap((file) => {
      const content = texts.get(documentIdOf(file))?.content;
      return content ? [[documentIdOf(file), { name: file.name, content, isCut: false }]] : [];
    })
  );
  let room = maxBytes;
  let count = known.size;
  for (const file of [...known.values()].sort((a, b) => a.content.length - b.content.length)) {
    const part = cutText(file.content, room / count);
    room -= requestBytes(part);
    count -= 1;
    file.isCut = part.length < file.content.length;
    file.content = part;
  }
  return [...known.values()];
}

/** The files of a question as its message keeps them: without their text, but with a preview. */
export const filesForMessage = (files: readonly ChatAttachmentFile[]) =>
  files.map(({ content: _content, ...file }) => ({
    ...file,
    id: file.id || `file-${crypto.randomUUID()}`,
    previewUrl:
      file.previewUrl ||
      (file.base64Data
        ? `data:${file.mimeType || file.type || "image/jpeg"};base64,${file.base64Data}`
        : undefined),
  }));

/** The files of a message, for sending the same question again. */
export const filesToResend = (message?: { attachments?: AttachedFile[] }): ChatAttachmentFile[] =>
  (message?.attachments ?? []).map((file) => ({ ...file, id: file.id ?? documentIdOf(file) }));

/** What a message of a request says about its files. */
export const namesForRequest = (files: readonly AttachedFile[]) =>
  files.slice(0, 20).map((file) => ({
    ...(isPhoto(file) ? {} : { documentId: documentIdOf(file) }),
    name: file.name.trim().slice(0, 500) || "file",
  }));

export const photosOf = (files: readonly AttachedFile[]) =>
  files
    .filter((file) => isPhoto(file) && (file.base64Data || file.storagePath))
    .slice(0, MAX_PHOTOS);

/** The latest photos from before this question, for models that can see them. */
export function earlierPhotos(
  files: readonly AttachedFile[],
  model: string,
  newPhotoCount: number
): AttachedFile[] {
  const count = Math.min(MAX_EARLIER_PHOTOS, MAX_PHOTOS - newPhotoCount);
  if (count <= 0 || !modelSupportsInput(model, "image")) return [];
  return files
    .filter((file) => isPhoto(file) && (file.base64Data || file.storagePath))
    .slice(-count);
}
