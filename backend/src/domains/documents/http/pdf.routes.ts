import { Router } from "express";
import {
  IndexChapterDocumentRequestSchema,
  ParsePdfChaptersRequestSchema,
  SaveChapterCorrectionRequestSchema,
} from "@charan-interiors/contracts";
import {
  handleDeleteDocumentIndex,
  handleGetChapterCorrection,
  handleGetDocumentIndexStatus,
  handleIndexChapterDocument,
  handleParsePdfChapters,
  handleSaveChapterCorrection,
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

pdfRouter.get(
  "/documents/:documentId/index-status",
  asyncHandler(handleGetDocumentIndexStatus)
);

pdfRouter.delete(
  "/documents/:documentId/index",
  asyncHandler(handleDeleteDocumentIndex)
);
