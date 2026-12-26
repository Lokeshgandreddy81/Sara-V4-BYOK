import { DocumentChunkRepository } from "../platform/rag/documentChunkRepository.js";
import { deleteUserUploads } from "../platform/storage/supabaseStorage.js";
import type { AttachedFiles } from "../domains/conversations/repositories/conversationRepository.js";
import { createConversationRepository } from "./conversationRepository.js";
import { createProjectRepository } from "./projectRepository.js";

const conversations = createConversationRepository();
const projects = createProjectRepository();
const documentTexts = new DocumentChunkRepository();

/** Deletes files that a chat or project doesn't have any more, unless another one uses them. */
export async function deleteUnusedFiles(
  userId: string,
  { storagePaths = new Set(), documentIds }: Partial<AttachedFiles>
): Promise<void> {
  if (storagePaths.size + (documentIds?.size ?? 0) === 0) return;
  const inChats = await conversations.getAttachedFiles(userId);
  await deleteUserUploads(
    userId,
    [...storagePaths].filter((path) => !inChats.storagePaths.has(path))
  );
  for (const documentId of documentIds ?? []) {
    if (inChats.documentIds.has(documentId)) continue;
    if (await projects.usesDocument(userId, documentId)) continue;
    await documentTexts.deleteDocumentChunks(userId, documentId);
  }
}
