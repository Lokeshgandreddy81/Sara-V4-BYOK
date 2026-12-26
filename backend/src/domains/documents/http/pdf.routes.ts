import { Router } from "express";
import {
  IndexChapterDocumentRequestSchema,
  ParsePdfChaptersRequestSchema,
  SaveChapterCorrectionRequestSchema,
  StoreDocumentTextRequestSchema,
} from "@charan-interiors/contracts";
import {
  handleDeleteDocumentIndex,
  handleEmbedStoredDocument,
  handleGetChapterCorrection,
  handleGetDocumentIndexStatus,
  handleIndexChapterDocument,
  handleParsePdfChapters,
  handleSaveChapterCorrection,
  handleStoreDocumentText,
} from "./pdf.controller.js";
import { validateBody } from "../../../platform/http/middleware/validate.js";
import { asyncHandler } from "../../../platform/http/middleware/asyncHandler.js";

export const pdfRouter = Router();

pdfRouter.post(
  "/parse-pdf-chapters",
  validateBody(ParsePdfChaptersRequestSchema),
  asyncHandler(handleParsePdfChapters)
);

pdfRouter.post(
  "/chapter-corrections",
  validateBody(SaveChapterCorrectionRequestSchema),
  asyncHandler(handleSaveChapterCorrection)
);

pdfRouter.get("/chapter-corrections", asyncHandler(handleGetChapterCorrection));

pdfRouter.post(
  "/documents/:documentId/index-chapters",
  validateBody(IndexChapterDocumentRequestSchema),
  asyncHandler(handleIndexChapterDocument)
);

pdfRouter.put(
  "/documents/:documentId/text",
  validateBody(StoreDocumentTextRequestSchema),
  asyncHandler(handleStoreDocumentText)
);

pdfRouter.post("/documents/:documentId/embeddings", asyncHandler(handleEmbedStoredDocument));

pdfRouter.get("/documents/:documentId/index-status", asyncHandler(handleGetDocumentIndexStatus));

pdfRouter.delete("/documents/:documentId/index", asyncHandler(handleDeleteDocumentIndex));
