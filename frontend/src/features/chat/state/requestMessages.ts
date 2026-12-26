import {
  MAX_CHAT_MESSAGE_CHARS,
  MAX_CHAT_REQUEST_MESSAGES,
  type ChatRequest,
} from "@charan-interiors/contracts";
import { namesForRequest, textThatFits } from "../../../app/files/attachedFiles";
import type { ChatMessage } from "../components/chatTypes";
import { buildPromptWithQuotes } from "./chatQuotes";

/** The server takes 4 MB per request, and attached files need room too. */
const MAX_HISTORY_CHARS = 2_000_000;
const MAX_FILES_PER_MESSAGE = 20;
/** A model on the user's own computer often reads only a few thousand tokens. */
const MAX_LOCAL_FILE_BYTES = 24_000;

/** The newest messages that fit, from a question on. */
function newestThatFit(messages: ChatRequest["messages"]): ChatRequest["messages"] {
  let start = messages.length;
  let chars = 0;
  while (start > 0 && messages.length - start < MAX_CHAT_REQUEST_MESSAGES) {
    chars += messages[start - 1]!.content.length;
    if (chars > MAX_HISTORY_CHARS && start < messages.length) break;
    start -= 1;
  }
  if (start === 0) return messages;
  const firstQuestion = messages.findIndex((message, i) => i >= start && message.role === "user");
  const [question, ...rest] = messages.slice(firstQuestion);
  // The files of a message that is left out are still part of the conversation.
  const files = messages
    .slice(0, firstQuestion + 1)
    .flatMap(({ attachments = [] }) => attachments)
    .slice(-MAX_FILES_PER_MESSAGE);
  return [{ ...question!, ...(files.length > 0 ? { attachments: files } : {}) }, ...rest];
}

/**
 * The conversation as the model gets it. What the user said while Sara was working is saved among
 * the steps of the answer, and goes back to the request that it was part of.
 */
export function buildRequestMessages(messages: readonly ChatMessage[]): ChatRequest["messages"] {
  const result: ChatRequest["messages"] = [];
  for (const message of messages) {
    const notes = message.activities?.flatMap((activity) =>
      activity.kind === "note" && activity.text ? [activity.text] : []
    );
    const request = result.at(-1);
    if (notes?.length && request?.role === "user") {
      request.content =
        `${request.content}\n\n[Sent while you were answering]:\n${notes.join("\n\n")}`.slice(
          0,
          MAX_CHAT_MESSAGE_CHARS
        );
    }
    result.push({
      role: message.role,
      content: message.quotes?.length
        ? buildPromptWithQuotes(message.content, message.quotes)
        : message.content,
      ...(message.attachments?.length ? { attachments: namesForRequest(message.attachments) } : {}),
      ...(message.sequence !== undefined ? { sequence: message.sequence } : {}),
    });
  }
  return newestThatFit(result);
}

/**
 * The conversation for a model on the user's own computer. The text of its files goes right before
 * the newest question, because such a server drops the oldest messages when it runs out of room.
 */
export function buildLocalMessages(messages: readonly ChatMessage[]) {
  const files = textThatFits(
    messages.flatMap(({ attachments = [] }) => attachments),
    MAX_LOCAL_FILE_BYTES
  ).map(({ name, content, isCut }) => {
    const part = isCut ? ", only the beginning" : "";
    return `[Attached file: ${name}${part}]\n${content}`;
  });
  const request = buildRequestMessages(messages).filter(({ content }) => content.trim());
  return request.map(({ role, content }, index) => ({
    role,
    content: index === request.length - 1 ? [...files, content].join("\n\n") : content,
  }));
}
