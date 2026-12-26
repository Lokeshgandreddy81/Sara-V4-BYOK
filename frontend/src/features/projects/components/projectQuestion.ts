/** Asks the model a question in a project: with its instructions, its files and the chat so far. */

import {
  authenticatedChatFetch,
  consumeChatStream,
  formatChatRequestError,
} from "../../../app/api/chatApi";
import { rememberText, storeText, textToSend } from "../../../app/files/attachedFiles";
import {
  chatImageAttachments,
  isPhoto,
  requestBytes,
  type ChatAttachmentFile,
} from "../../../app/files/chatAttachments";
import {
  confirmUnredactedImages,
  getProviderChatRequestConfig,
  UNREDACTED_IMAGES_DECLINED_MESSAGE,
} from "../../customize/publicApi";
import { buildRequestMessages, type AiModelId, type EffortLevel } from "../../chat/publicApi";
import type { ProjectItem, ProjectSessionMessage } from "./projectTypes";

const MAX_REQUEST_BYTES = 4_000_000;
const STORE_TIMEOUT_MS = 45_000;
/** Models can think for minutes. What counts is how long nothing at all has arrived. */
const SILENCE_TIMEOUT_MS = 195_000;

/** Nobody was asked: there is no key for this model. */
export class ProviderKeyMissingError extends Error {
  override readonly name = "ProviderKeyMissingError";
}

/** The files of a question, as its message remembers them. */
export const attachmentsForMessage = (
  files: readonly ChatAttachmentFile[]
): Pick<ProjectSessionMessage, "attachments"> =>
  files.length === 0
    ? {}
    : {
        attachments: files.map(({ id, name, size, type, documentHash }) => ({
          id,
          name,
          size,
          type,
          ...(documentHash ? { documentHash } : {}),
        })),
      };

const filesForRequest = (files: readonly ChatAttachmentFile[] = []) =>
  files
    .filter((file) => !isPhoto(file) && (file.documentHash || file.content?.trim()))
    .map(({ documentHash, name, content = "" }) => ({
      ...(documentHash ? { documentId: documentHash } : {}),
      name,
      content,
    }));

async function requestError(response: Response): Promise<Error> {
  const body = (await response.json().catch(() => ({}))) as {
    error?: string;
    details?: Array<{ path?: unknown; message?: unknown }>;
  };
  const details = Array.isArray(body.details)
    ? body.details.map(({ path, message }) => [path, message].filter(Boolean).join(": ")).join("; ")
    : "";
  return new Error(
    [formatChatRequestError(body, response.status), details].filter(Boolean).join("\n")
  );
}

export async function askInProject({
  project,
  messages,
  attachments,
  model,
  effort,
  userId,
  controller,
  onText,
}: {
  project: ProjectItem;
  /** The chat with the new question at the end. */
  messages: readonly ProjectSessionMessage[];
  /** The files of the new question. */
  attachments: ChatAttachmentFile[];
  model: AiModelId;
  effort: EffortLevel;
  userId: string | null;
  controller: AbortController;
  /** The whole answer so far, whenever there is more of it. */
  onText: (text: string) => void;
}): Promise<string> {
  let silence: ReturnType<typeof setTimeout> | undefined;
  const heardSomething = () => {
    clearTimeout(silence);
    silence = setTimeout(() => controller.abort(), SILENCE_TIMEOUT_MS);
  };
  heardSomething();
  try {
    const { headers: providerHeaders, ...provider } = getProviderChatRequestConfig(model, userId);
    const images = chatImageAttachments([...attachments, ...(project.files ?? [])]);
    const headers = new Headers(providerHeaders);
    if (!confirmUnredactedImages(headers, images)) {
      throw new Error(UNREDACTED_IMAGES_DECLINED_MESSAGE);
    }
    rememberText(attachments);
    if (userId) {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(STORE_TIMEOUT_MS)]);
      await storeText(attachments, userId, signal);
    }
    const requestMessages = buildRequestMessages(messages);
    const projectFiles = filesForRequest(project.files);
    const room =
      MAX_REQUEST_BYTES - requestBytes(JSON.stringify([requestMessages, projectFiles, images]));
    const request = {
      method: "POST",
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        messages: requestMessages,
        ...(images.length > 0 ? { images } : {}),
        model,
        ...provider.customModelFields,
        effort,
        context: {
          docTitle: project.name,
          projectInstructions: project.customInstructions,
          projectFiles: [
            ...projectFiles,
            ...textToSend(
              messages.flatMap((message) => message.attachments ?? []),
              userId,
              room
            ),
          ],
        },
      }),
    };
    const response = await (userId
      ? authenticatedChatFetch("/api/chat/stream", request, userId)
      : fetch("/api/chat/stream", request));
    if (!response.ok) {
      const error = await requestError(response);
      throw response.status === 401 && error.message.startsWith("MISSING_API_KEY:")
        ? new ProviderKeyMissingError(error.message)
        : error;
    }

    let text = "";
    const show = (next: string) => {
      text = next;
      onText(text);
    };
    return await consumeChatStream(
      response,
      (delta) => show(text + delta),
      ({ type, data }) => {
        if (type === "ai-sdk-ui" && data["type"] === "reset-step") {
          show(typeof data["content"] === "string" ? data["content"] : "");
        }
      },
      { onActivity: heardSomething, signal: controller.signal }
    );
  } finally {
    clearTimeout(silence);
  }
}
