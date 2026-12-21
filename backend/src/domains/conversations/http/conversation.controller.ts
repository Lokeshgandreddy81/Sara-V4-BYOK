import type { Request, Response } from "express";
import { ConversationNotesRepository } from "../repositories/conversationNotesRepository.js";
import type {
  AppendConversationNoteRequest,
  SaveConversationNoteRequest,
} from "@charan-interiors/contracts";
import {
  ConversationSearchQuerySchema,
  type AppendConversationMessageRequest,
  type CreateConversationRequest,
  type ForkConversationRequest,
  type UpdateConversationMessageAttachmentsRequest,
  type UpdateConversationRequest,
} from "@charan-interiors/contracts";
import { createConversationRepository } from "../../../composition/conversationRepository.js";
import { getRequestIdentity } from "../../../platform/auth/identity.js";
import {
  deleteUserUploads,
  downloadUserImage,
  downloadUserPdf,
  isOwnedUploadPath,
} from "../../../platform/storage/supabaseStorage.js";

function attachmentStoragePaths(messages: Array<{ metadata: Record<string, unknown> }>): string[] {
  return messages.flatMap((message) => {
    const attachments = message.metadata["attachments"];
    if (!Array.isArray(attachments)) return [];
    return attachments.flatMap((attachment) =>
      attachment &&
      typeof attachment === "object" &&
      "storagePath" in attachment &&
      typeof attachment.storagePath === "string"
        ? [attachment.storagePath]
        : []
    );
  });
}

const conversations = createConversationRepository();

async function deleteUnreferencedUserUploads(userId: string, objectPaths: string[]): Promise<void> {
  const referencedPaths = await conversations.getReferencedUploadPaths();
  const unreferencedPaths = [...new Set(objectPaths)].filter((path) => !referencedPaths.has(path));
  await deleteUserUploads(userId, unreferencedPaths);
}

function hasInvalidAttachmentReference(
  userId: string,
  attachments: Array<{
    storagePath?: string | undefined;
    mimeType?: string | undefined;
  }>
): boolean {
  const allowedImageMimeTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
  return attachments.some((attachment) => {
    if (attachment.storagePath === undefined) return false;
    if (!attachment.mimeType) return true;
    if (attachment.mimeType === "application/pdf") {
      return !isOwnedUploadPath(userId, attachment.storagePath, "pdf");
    }
    return (
      !allowedImageMimeTypes.has(attachment.mimeType) ||
      !isOwnedUploadPath(userId, attachment.storagePath, "image")
    );
  });
}

export async function listConversations(req: Request, res: Response): Promise<void> {
  res.json({ conversations: await conversations.list(req.principal!.uid) });
}

export async function searchConversations(req: Request, res: Response): Promise<void> {
  const parsed = ConversationSearchQuerySchema.safeParse({
    q: req.query["q"],
    limit: req.query["limit"],
  });
  if (!parsed.success) {
    res.status(400).json({
      error: "Search query must be between 1 and 200 characters.",
      requestId: req.id,
    });
    return;
  }
  const results = await conversations.search(req.principal!.uid, parsed.data.q, {
    ...(parsed.data.limit ? { limit: parsed.data.limit } : {}),
  });
  res.json({ results });
}

export async function getConversation(req: Request, res: Response): Promise<void> {
  const conversation = await conversations.get(req.principal!.uid, req.params["id"]!);
  if (!conversation) {
    res.status(404).json({ error: "Conversation not found.", requestId: req.id });
    return;
  }
  res.json({ conversation });
}

export async function createConversation(req: Request, res: Response): Promise<void> {
  const body = req.body as CreateConversationRequest;
  const identity = getRequestIdentity(req);
  const requestBody = req.body as CreateConversationRequest & {
    projectId?: unknown;
    project_id?: unknown;
  };
  const requestedProjectId = requestBody.projectId ?? requestBody.project_id;
  const projectId = typeof requestedProjectId === "string" ? requestedProjectId : undefined;
  res.status(201).json({
    conversation: await conversations.create(
      identity.userId,
      body.title,
      body.model,
      projectId,
      identity.orgId
    ),
  });
}

export async function updateConversation(req: Request, res: Response): Promise<void> {
  const body = req.body as UpdateConversationRequest;
  if (!(await conversations.update(req.principal!.uid, req.params["id"]!, body))) {
    res.status(404).json({ error: "Conversation not found.", requestId: req.id });
    return;
  }
  res.json({ conversation: await conversations.get(req.principal!.uid, req.params["id"]!) });
}

export async function forkConversation(req: Request, res: Response): Promise<void> {
  const body = req.body as ForkConversationRequest;
  const conversation = await conversations.fork(
    req.principal!.uid,
    req.params["id"]!,
    body.throughMessageId,
    body.title
  );
  if (!conversation) {
    res.status(404).json({ error: "Conversation or message not found.", requestId: req.id });
    return;
  }
  res.status(201).json({ conversation });
}

export async function deleteConversation(req: Request, res: Response): Promise<void> {
  const userId = req.principal!.uid;
  const conversation = await conversations.get(userId, req.params["id"]!);
  await conversations.delete(userId, req.params["id"]!);
  if (conversation) {
    await deleteUnreferencedUserUploads(userId, attachmentStoragePaths(conversation.messages));
  }
  res.status(204).end();
}

export async function deleteMessagesFrom(req: Request, res: Response): Promise<void> {
  const userId = req.principal!.uid;
  const conversationId = req.params["id"]!;
  const conversation = await conversations.get(userId, conversationId);
  const messageIndex = conversation?.messages.findIndex(
    (message) => message.id === req.params["messageId"]
  );
  if (!(await conversations.deleteMessagesFrom(userId, conversationId, req.params["messageId"]!))) {
    res.status(404).json({ error: "Conversation message not found.", requestId: req.id });
    return;
  }
  if (conversation && messageIndex !== undefined && messageIndex >= 0) {
    await deleteUnreferencedUserUploads(
      userId,
      attachmentStoragePaths(conversation.messages.slice(messageIndex))
    );
  }
  res.status(204).end();
}

export async function appendConversationMessage(req: Request, res: Response): Promise<void> {
  const body = req.body as AppendConversationMessageRequest;
  if (
    body.metadata?.attachments &&
    hasInvalidAttachmentReference(req.principal!.uid, body.metadata.attachments)
  ) {
    res.status(400).json({ error: "Attachment reference is invalid.", requestId: req.id });
    return;
  }
  const message = await conversations.appendMessage(req.principal!.uid, req.params["id"]!, {
    ...body,
    metadata: body.metadata ?? {},
  });
  if (!message) {
    res.status(404).json({ error: "Conversation not found.", requestId: req.id });
    return;
  }
  res.status(201).json({ message });
}

export async function updateConversationMessageAttachments(
  req: Request,
  res: Response
): Promise<void> {
  const body = req.body as UpdateConversationMessageAttachmentsRequest;
  if (hasInvalidAttachmentReference(req.principal!.uid, body.attachments)) {
    res.status(400).json({ error: "Attachment reference is invalid.", requestId: req.id });
    return;
  }
  if (
    !(await conversations.updateMessageAttachments(
      req.principal!.uid,
      req.params["id"]!,
      req.params["messageId"]!,
      body.attachments
    ))
  ) {
    res.status(404).json({ error: "User message not found.", requestId: req.id });
    return;
  }
  res.status(204).end();
}

export async function getConversationMessageAttachment(req: Request, res: Response): Promise<void> {
  const conversation = await conversations.get(req.principal!.uid, req.params["id"]!);
  const message = conversation?.messages.find((item) => item.id === req.params["messageId"]);
  const index = Number(req.params["attachmentIndex"]);
  const attachments = message?.metadata["attachments"];
  const attachment = Array.isArray(attachments) ? attachments[index] : undefined;
  if (
    !message ||
    message.role !== "user" ||
    !Number.isInteger(index) ||
    index < 0 ||
    !attachment ||
    typeof attachment !== "object" ||
    !("storagePath" in attachment) ||
    typeof attachment.storagePath !== "string" ||
    !("mimeType" in attachment) ||
    typeof attachment.mimeType !== "string"
  ) {
    res.status(404).json({ error: "Attachment not found.", requestId: req.id });
    return;
  }
  const bytes =
    attachment.mimeType === "application/pdf"
      ? await downloadUserPdf(req.principal!.uid, attachment.storagePath)
      : await downloadUserImage(
          req.principal!.uid,
          attachment.storagePath,
          attachment.mimeType
        );
  res
    .set("Content-Type", attachment.mimeType)
    .set("Content-Disposition", "inline")
    .set("Cache-Control", "private, no-store")
    .set("X-Content-Type-Options", "nosniff")
    .send(bytes);
}

const conversationNotes = new ConversationNotesRepository();

export async function getConversationNote(req: Request, res: Response): Promise<void> {
  res.json({ note: await conversationNotes.get(req.principal!.uid, req.params["id"]!) });
}

export async function saveConversationNote(req: Request, res: Response): Promise<void> {
  const body = req.body as SaveConversationNoteRequest;
  const outcome = await conversationNotes.save(
    req.principal!.uid,
    req.params["id"]!,
    body.content,
    body.expectedRevision
  );
  res.status(outcome.status === "conflict" ? 409 : 200).json(outcome);
}

export async function appendConversationNote(req: Request, res: Response): Promise<void> {
  const body = req.body as AppendConversationNoteRequest;
  res.json({
    note: await conversationNotes.append(req.principal!.uid, req.params["id"]!, body.text),
  });
}
