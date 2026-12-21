import type { ChatConversation, ChatMessage, ChatMessageAttachment } from "../components/chatTypes";

export type ConversationExportFormat = "markdown" | "json";

export interface ConversationExportInput {
  id?: string;
  title: string;
  model?: string;
  exportedAt?: string;
  checkpoint?: ChatConversation["checkpoint"];
  messages: readonly ChatMessage[];
}

export interface SanitizedExportAttachment {
  id?: string;
  name: string;
  size: number;
  type?: string;
  mimeType?: string;
  storagePath?: string;
  documentHash?: string;
  uploadedAt?: number;
}

const MAX_EXPORT_SLUG_LENGTH = 60;
const DEFAULT_EXPORT_SLUG = "conversation";
const DEFAULT_EXPORT_TITLE = "Untitled chat";

function sanitizeAttachment(attachment: ChatMessageAttachment): SanitizedExportAttachment {
  return {
    ...(attachment.id !== undefined ? { id: attachment.id } : {}),
    name: attachment.name,
    size: attachment.size,
    ...(attachment.type !== undefined ? { type: attachment.type } : {}),
    ...(attachment.mimeType !== undefined ? { mimeType: attachment.mimeType } : {}),
    ...(attachment.storagePath !== undefined ? { storagePath: attachment.storagePath } : {}),
    ...(attachment.documentHash !== undefined ? { documentHash: attachment.documentHash } : {}),
    ...(attachment.uploadedAt !== undefined ? { uploadedAt: attachment.uploadedAt } : {}),
  };
}

function sanitizeMessage(message: ChatMessage) {
  return {
    ...message,
    ...(message.attachments ? { attachments: message.attachments.map(sanitizeAttachment) } : {}),
    ...(message.retryPayload
      ? {
          retryPayload: {
            ...message.retryPayload,
            attachments: message.retryPayload.attachments.map(sanitizeAttachment),
          },
        }
      : {}),
  };
}

function formatMessageMarkdown(message: ChatMessage): string {
  const speaker = message.role === "user" ? "You" : "Sara";
  const timestamp = message.timestamp?.trim();
  const heading = timestamp ? `## ${speaker} (${timestamp})` : `## ${speaker}`;
  const blocks: string[] = [heading];

  if (message.attachments?.length) {
    blocks.push(
      message.attachments.map((att) => `- Attachment: ${att.name} (${att.size} bytes)`).join("\n")
    );
  }

  if (message.taskPlan?.length) {
    blocks.push(
      message.taskPlan
        .map((task) => `- [${task.status === "completed" ? "x" : " "}] ${task.title}`)
        .join("\n")
    );
  }

  if (message.swarmState?.agents?.length) {
    blocks.push(
      message.swarmState.agents
        .map((agent) => `- **${agent.name}** (${agent.status}): ${agent.objective}`)
        .join("\n")
    );
  }

  if (message.content.trim()) {
    blocks.push(message.content);
  } else if (message.generationStatus === "stopped" || message.generationStatus === "error") {
    blocks.push("_(No text response)_");
  }

  return blocks.join("\n\n");
}

/** Builds a safe, bounded filename for exporting a conversation in the requested format. */
export function buildExportFilename(title: string, format: ConversationExportFormat): string {
  const slug =
    title
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, MAX_EXPORT_SLUG_LENGTH)
      .replace(/-+$/g, "") || DEFAULT_EXPORT_SLUG;

  return `${slug}.${format === "markdown" ? "md" : "json"}`;
}

/** Formats a conversation and its messages into a self-contained Markdown document. */
export function formatConversationAsMarkdown(input: ConversationExportInput): string {
  const title = input.title.trim() || DEFAULT_EXPORT_TITLE;
  const exportedAt = input.exportedAt ?? new Date().toISOString();
  const model = input.model?.trim() || "Unspecified";

  const sections: string[] = [
    `# ${title}`,
    [
      `- **Model:** ${model}`,
      `- **Exported:** ${exportedAt}`,
      `- **Messages:** ${input.messages.length}`,
    ].join("\n"),
  ];

  const checkpointSummary = input.checkpoint?.summary?.trim();
  if (checkpointSummary) {
    const quoted = checkpointSummary
      .split(/\r?\n/)
      .map((line) => (line ? `> ${line}` : ">"))
      .join("\n");
    sections.push(`## Context Checkpoint\n\n${quoted}`);
  }

  for (const message of input.messages) {
    sections.push(formatMessageMarkdown(message));
  }

  return sections.join("\n\n");
}

/** Formats a conversation as structured JSON while stripping bulky or ephemeral attachment fields. */
export function formatConversationAsJson(input: ConversationExportInput): string {
  const exportedAt = input.exportedAt ?? new Date().toISOString();
  const payload = {
    version: 1 as const,
    exportedAt,
    id: input.id,
    title: input.title,
    model: input.model,
    checkpoint: input.checkpoint ?? null,
    messages: input.messages.map(sanitizeMessage),
  };

  return JSON.stringify(payload, null, 2);
}

/** Triggers a client-side text file download when running in a browser DOM environment. */
export function triggerTextDownload(filename: string, content: string, mimeType: string): boolean {
  if (
    typeof document === "undefined" ||
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    return false;
  }

  const blob = new Blob([content], { type: mimeType });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  if (anchor.style) {
    anchor.style.display = "none";
  }

  const container = document.body ?? document.documentElement;
  try {
    container?.appendChild(anchor);
    anchor.click();
  } finally {
    if (typeof anchor.remove === "function") {
      anchor.remove();
    } else {
      anchor.parentNode?.removeChild(anchor);
    }
    if (typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(objectUrl);
    }
  }

  return true;
}
