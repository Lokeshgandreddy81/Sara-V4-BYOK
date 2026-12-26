import { MAX_PROJECT_FILE_TEXT_CHARS } from "@charan-interiors/contracts";
import { rememberText, storeText, textIsStored } from "../../../app/files/attachedFiles";
import { isPhoto, readChatAttachments } from "../../../app/files/chatAttachments";
import { embedStoredDocument } from "../../chapters/publicApi";
import type { ProjectFile } from "./projectTypes";

const STORE_TIMEOUT_MS = 60_000;

/**
 * Reads files for a project. The document store keeps their text, so a project has room for whole
 * books. Without an account the text stays in the project itself, where there is less room.
 */
export async function readProjectFiles(
  selected: File[],
  existing: ProjectFile[],
  userId: string | null
): Promise<{ files: ProjectFile[]; errors: string[] }> {
  if (!userId) {
    return readChatAttachments(selected, existing, undefined, MAX_PROJECT_FILE_TEXT_CHARS);
  }
  const read = await readChatAttachments(selected, existing);
  rememberText(read.files);
  await storeText(read.files, userId, AbortSignal.timeout(STORE_TIMEOUT_MS));
  const files: ProjectFile[] = [];
  const errors = [...read.errors];
  for (const file of read.files) {
    if (isPhoto(file)) {
      files.push(file);
    } else if (file.documentHash && textIsStored(file, userId)) {
      const { content: _stored, ...reference } = file;
      files.push(reference);
      // Lets the search go by meaning too. Nothing waits for it.
      void embedStoredDocument(file.documentHash, userId);
    } else {
      errors.push(`${file.name}: could not be saved. Check your connection and add it again.`);
    }
  }
  return { files, errors };
}
