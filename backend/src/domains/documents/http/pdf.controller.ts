import type { Request, Response } from "express";
import {
  ChapterDocumentIndexStatusSchema,
  getChatModels,
  GetChapterCorrectionQuerySchema,
  GetChapterCorrectionResponseSchema,
  type IndexChapterDocumentRequest,
  type ParsePdfChaptersRequest,
  type SaveChapterCorrectionRequest,
  type StoreDocumentTextRequest,
} from "@charan-interiors/contracts";
import { parsePdfChapters } from "../application/pdf.service.js";
import {
  getLatestChapterCorrection,
  saveChapterCorrection,
} from "../application/chapterCorrections.service.js";
import {
  buildChapterDocumentChunks,
  embedStoredDocument,
  indexChapterDocument,
} from "../application/chapterIndexing.service.js";
import { DocumentChunkRepository } from "../../../platform/rag/documentChunkRepository.js";
import { splitDocumentPages } from "../../../platform/rag/documentText.js";
import { embedTextsForUser } from "../../../composition/embeddingProvider.js";
import { extractHumanErrorMessage } from "../../../platform/errors/errors.js";
import { ProviderImagesNeedConsentError } from "../../../platform/privacy/providerPiiBoundary.js";
import { logEvent } from "../../../platform/observability/logger.js";
import { classifyProviderFailure } from "../../chat/providers/providerErrors.js";
import { isValidApiKey } from "../../../platform/config/index.js";
import {
  providerForModelRequest,
  resolveRequestProviderCredential,
} from "../../credentials/application/requestCredential.js";
import { CredentialDecryptionError } from "../../credentials/application/credentialVault.js";
import {
  deleteUserUploads,
  downloadUserUpload,
} from "../../../platform/storage/supabaseStorage.js";

export async function handleParsePdfChapters(req: Request, res: Response): Promise<void> {
  const startTime = Date.now();
  const payload = req.body as ParsePdfChaptersRequest;
  const uploadedPath = payload.storagePath;
  if (uploadedPath && req.principal?.uid) {
    res.once("finish", () => void deleteUserUploads(req.principal!.uid, [uploadedPath]));
  }
  const provider = providerForModelRequest(payload);
  try {
    let downloadedBuffer: Buffer | undefined;
    if (uploadedPath) {
      if (!req.principal?.uid) {
        res.status(401).json({ error: "Sign in to process this upload.", requestId: req.id });
        return;
      }
      downloadedBuffer = await downloadUserUpload(req.principal.uid, uploadedPath, "pdf");
    }
    const isConfiguredCustomModel =
      payload.model === "custom-model" &&
      Boolean(payload.customModel?.trim()) &&
      Boolean(payload.customProvider);
    const selectableModel =
      isConfiguredCustomModel ||
      getChatModels().some(
        (model) => model.id === payload.model && model.catalogStatus === "verified"
      );
    if (!selectableModel) {
      res.status(400).json({
        error: `Model "${payload.model}" is not a verified catalog model.`,
        requestId: req.id,
      });
      return;
    }
    const { apiKey, baseUrl } = await resolveRequestProviderCredential(req, payload);
    const result = await parsePdfChapters({
      mimeType: payload.mimeType,
      base64Data: payload.base64Data,
      ...(downloadedBuffer ? { pdfBuffer: downloadedBuffer } : {}),
      ...(payload.fileName ? { fileName: payload.fileName } : {}),
      modelId: payload.model,
      ...(payload.customModel ? { customModel: payload.customModel } : {}),
      ...(payload.customProvider ? { customProvider: payload.customProvider } : {}),
      ...(isValidApiKey(apiKey) ? { apiKey } : {}),
      ...(baseUrl ? { baseUrl } : {}),
      ...(req.principal?.uid ? { userId: req.principal.uid } : {}),
    });
    res.json(result);
  } catch (error: unknown) {
    const elapsedMs = Date.now() - startTime;
    const message = extractHumanErrorMessage(
      error,
      "Failed to parse PDF document. Please verify the file is a valid PDF."
    );
    logEvent("ERROR /api/parse-pdf-chapters", {
      requestId: req.id,
      provider,
      errorType: error instanceof Error ? error.name : "UnknownError",
      failureCategory: classifyProviderFailure(error),
      elapsedMs,
    });

    const statusCode =
      typeof (error as { statusCode?: number })?.statusCode === "number"
        ? (error as { statusCode: number }).statusCode
        : 500;

    const credentialUnavailable = error instanceof CredentialDecryptionError;
    res.status(statusCode).json({
      error: credentialUnavailable
        ? "The saved provider key could not be opened. Re-enter it in Customize → Providers."
        : message,
      ...(credentialUnavailable ? { code: "PROVIDER_CREDENTIAL_UNAVAILABLE" } : {}),
      // Scanned PDFs are read as page images; with PII redaction on the client asks, then retries.
      ...(error instanceof ProviderImagesNeedConsentError ? { code: error.code } : {}),
      requestId: req.id,
    });
  }
}

export async function handleSaveChapterCorrection(req: Request, res: Response): Promise<void> {
  const userId = req.principal?.uid;
  if (!userId) {
    res
      .status(401)
      .json({ error: "Authentication required to submit chapter corrections.", requestId: req.id });
    return;
  }

  try {
    const payload = req.body as SaveChapterCorrectionRequest;
    const result = await saveChapterCorrection({ userId, request: payload });
    res.status(200).json(result);
  } catch (error: unknown) {
    const message = extractHumanErrorMessage(error, "Failed to save chapter correction.");
    logEvent("ERROR /api/chapter-corrections", {
      requestId: req.id,
      userId,
      errorType: error instanceof Error ? error.name : "UnknownError",
    });
    res.status(500).json({ error: message, requestId: req.id });
  }
}

export async function handleGetChapterCorrection(req: Request, res: Response): Promise<void> {
  const userId = req.principal?.uid;
  if (!userId) {
    res.status(401).json({
      error: "Authentication required to retrieve chapter corrections.",
      requestId: req.id,
    });
    return;
  }

  const query = GetChapterCorrectionQuerySchema.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({
      error: "A valid document hash and pipeline version are required.",
      requestId: req.id,
    });
    return;
  }

  try {
    const correction = await getLatestChapterCorrection({ userId, ...query.data });
    res.json(GetChapterCorrectionResponseSchema.parse({ correction }));
  } catch (error: unknown) {
    logEvent("ERROR GET /api/chapter-corrections", {
      requestId: req.id,
      userId,
      errorType: error instanceof Error ? error.name : "UnknownError",
    });
    res
      .status(500)
      .json({ error: "Failed to retrieve saved chapter corrections.", requestId: req.id });
  }
}

const VALID_DOCUMENT_ID = /^[a-zA-Z0-9._:-]{1,200}$/;

function parseDocumentIdParam(req: Request, res: Response): string | null {
  const raw = typeof req.params["documentId"] === "string" ? req.params["documentId"].trim() : "";
  if (!VALID_DOCUMENT_ID.test(raw)) {
    res.status(400).json({ error: "A valid documentId is required.", requestId: req.id });
    return null;
  }
  return raw;
}

export async function handleIndexChapterDocument(req: Request, res: Response): Promise<void> {
  const userId = req.principal?.uid;
  if (!userId) {
    res.status(401).json({ error: "Sign in to index document chapters.", requestId: req.id });
    return;
  }
  const documentId = parseDocumentIdParam(req, res);
  if (!documentId) return;

  try {
    const payload = req.body as IndexChapterDocumentRequest;
    const repository = new DocumentChunkRepository();
    const status = await indexChapterDocument({
      repository,
      userId,
      documentId,
      request: payload,
      embedBatch: (texts) => embedTextsForUser(userId, texts),
    });
    res.status(200).json(ChapterDocumentIndexStatusSchema.parse(status));
  } catch (error: unknown) {
    logEvent("ERROR POST /api/documents/:documentId/index-chapters", {
      requestId: req.id,
      userId,
      documentId,
      errorType: error instanceof Error ? error.name : "UnknownError",
    });
    res.status(500).json({ error: "Failed to index document chapters.", requestId: req.id });
  }
}

/** Keeps the text of a file that was attached to a chat, for the questions that follow. */
export async function handleStoreDocumentText(req: Request, res: Response): Promise<void> {
  const userId = req.principal?.uid;
  if (!userId) {
    res.status(401).json({ error: "Sign in to store a document.", requestId: req.id });
    return;
  }
  const documentId = parseDocumentIdParam(req, res);
  if (!documentId) return;

  try {
    const { title, content } = req.body as StoreDocumentTextRequest;
    await new DocumentChunkRepository().upsertDocumentChunks(
      userId,
      {
        documentId,
        documentTitle: title,
        chunks: buildChapterDocumentChunks({
          documentTitle: title,
          pages: splitDocumentPages(content),
        }),
      },
      // The same file may be stored already, with embeddings.
      { keepExisting: true }
    );
    res.status(204).end();
  } catch (error: unknown) {
    logEvent("ERROR PUT /api/documents/:documentId/text", {
      requestId: req.id,
      userId,
      documentId,
      errorType: error instanceof Error ? error.name : "UnknownError",
    });
    res.status(500).json({ error: "Failed to store the document.", requestId: req.id });
  }
}

export async function handleEmbedStoredDocument(req: Request, res: Response): Promise<void> {
  const userId = req.principal?.uid;
  if (!userId) {
    res.status(401).json({ error: "Sign in to index a document.", requestId: req.id });
    return;
  }
  const documentId = parseDocumentIdParam(req, res);
  if (!documentId) return;

  try {
    const status = await embedStoredDocument({
      repository: new DocumentChunkRepository(),
      userId,
      documentId,
      embedBatch: (texts) => embedTextsForUser(userId, texts),
    });
    res.status(200).json(ChapterDocumentIndexStatusSchema.parse(status));
  } catch (error: unknown) {
    logEvent("ERROR POST /api/documents/:documentId/embeddings", {
      requestId: req.id,
      userId,
      documentId,
      errorType: error instanceof Error ? error.name : "UnknownError",
    });
    res.status(500).json({ error: "Failed to index the document.", requestId: req.id });
  }
}

export async function handleGetDocumentIndexStatus(req: Request, res: Response): Promise<void> {
  const userId = req.principal?.uid;
  if (!userId) {
    res.status(401).json({ error: "Sign in to check document index status.", requestId: req.id });
    return;
  }
  const documentId = parseDocumentIdParam(req, res);
  if (!documentId) return;

  try {
    const repository = new DocumentChunkRepository();
    const status = await repository.getDocumentIndexStatus(userId, documentId);
    res.status(200).json(ChapterDocumentIndexStatusSchema.parse(status));
  } catch (error: unknown) {
    logEvent("ERROR GET /api/documents/:documentId/index-status", {
      requestId: req.id,
      userId,
      documentId,
      errorType: error instanceof Error ? error.name : "UnknownError",
    });
    res.status(500).json({ error: "Failed to load document index status.", requestId: req.id });
  }
}

export async function handleDeleteDocumentIndex(req: Request, res: Response): Promise<void> {
  const userId = req.principal?.uid;
  if (!userId) {
    res.status(401).json({ error: "Sign in to delete a document index.", requestId: req.id });
    return;
  }
  const documentId = parseDocumentIdParam(req, res);
  if (!documentId) return;

  try {
    const repository = new DocumentChunkRepository();
    const deletedCount = await repository.deleteDocumentChunks(userId, documentId);
    res.status(200).json({ documentId, deletedCount });
  } catch (error: unknown) {
    logEvent("ERROR DELETE /api/documents/:documentId/index", {
      requestId: req.id,
      userId,
      documentId,
      errorType: error instanceof Error ? error.name : "UnknownError",
    });
    res.status(500).json({ error: "Failed to delete document index.", requestId: req.id });
  }
}
