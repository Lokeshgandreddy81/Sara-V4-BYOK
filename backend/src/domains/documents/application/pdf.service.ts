import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { z } from "zod";
import { PDFDocument } from "pdf-lib";
import {
  ExtractionResultSchema,
  getUnsupportedInputMessage,
  modelSupportsInput,
  type ParsedPdfResult,
  type ProviderId,
} from "@charan-interiors/contracts";
import { generateMultiProviderChat } from "../../chat/providers/llm.service.js";
import { validateAndRepairChapters } from "../../receipts/application/chapterRepair.js";
import { AppError } from "../../../platform/errors/errors.js";
import { logEvent } from "../../../platform/observability/logger.js";
import { getDatabaseClient } from "../../../platform/database/databaseClient.js";
import { recordAutoAcceptedRun } from "./chapterCorrections.service.js";

const execFileAsync = promisify(execFile);

const DEFAULT_CHAPTER_ENGINE_TIMEOUT_MS = 30_000;

function resolveChapterEngineTimeoutMs(): number {
  const raw = process.env["CHAPTER_ENGINE_TIMEOUT_MS"];
  if (raw) {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 1_000 && parsed <= 120_000) {
      return Math.floor(parsed);
    }
  }
  return DEFAULT_CHAPTER_ENGINE_TIMEOUT_MS;
}

function resolvePythonBinary(): string {
  const candidates = [
    path.join(process.cwd(), ".venv", "bin", "python"),
    path.join(process.cwd(), "..", ".venv", "bin", "python"),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate)) || "python3";
}

const PDF_PARSE_SYSTEM_INSTRUCTION = `You are an expert document structuring engine. Your task is to analyze an entire PDF document and extract clean, sequential chapter and section boundaries.

Guiding Principles:
1. Complete Document Coverage: Every page from page 1 to the final page must be accounted for across the chapters. There must be NO skipped pages and NO overlapping page ranges.
2. Structure Recognition:
   - If the document has a Table of Contents (TOC) or outline bookmarks, inspect ALL levels of the hierarchy. If chapters are nested under 'Parts' or 'Units', extract the individual chapters (or include standalone un-nested sections like Preface, Introduction, Appendix, Conclusion). Do NOT discard the TOC just because headings are across multiple indentation levels or have an overarching book title. Use explicit TOC entries as exact chapter boundaries. Set is_explicit_chapter = true.
   - Front-Matter & Back-Matter Recognition: Treat preliminary materials (Cover, Table of Contents, Preface, Foreword, Acknowledgments, Dedication, Executive Summary) as distinct front-matter sections starting on page 1 rather than lumping them into Chapter 1. Similarly, treat reference sections (Appendices, Bibliography, References, Works Cited, Index, Glossary, Endnotes) as distinct back-matter sections rather than swallowing them into the final chapter.
   - FALLBACK (Unstructured Documents): Only if the document genuinely has NO Table of Contents, headings, or structural divisions, semantically partition it into 3 to 10 balanced chapters based on topical progression. Set is_explicit_chapter = false.
3. For each chapter:
   - title: Clear, concise chapter title.
   - start_page: Starting page number in the PDF (1-based integer).
   - end_page: Ending page number in the PDF (1-based integer, inclusive).
   - summary: High-value 2-4 sentence summary of core insights.
   - content: Detailed chapter overview (100–300 words), highlighting key arguments and section anchors.
   - key_topics: 2-5 core concepts or tags.
   - word_count: Word count estimate for this chapter.
4. Strict Ordering: Chapters must be ordered sequentially (chapter_number = 1, 2, 3...).
5. If the PDF is completely blank or corrupt, return an empty chapters list with total_chapters = 0.
6. Scanned / Image-Only PDFs: If the document contains scanned images or photocopies without an embedded text layer, perform visual OCR on each page to read chapter titles, section boundaries, and page contents accurately.`;

const PdfModelResponseSchema = z.object({
  document_title: z.string().optional(),
  total_pages: z.number().int().positive().optional(),
  has_explicit_structure: z.boolean().optional(),
  chapters: z.array(z.record(z.string(), z.unknown())).max(500),
});

export interface ParsePdfModelOptions {
  modelId: string;
  customModel?: string;
  customProvider?: ProviderId;
  apiKey?: string;
  baseUrl?: string;
  userId?: string;
}

interface RenderedPdfPage {
  pageNumber: number;
  mimeType: "image/jpeg";
  base64Data: string;
}

class AsyncSemaphore {
  private running = 0;
  private readonly queue: Array<() => void> = [];

  constructor(private readonly maxConcurrent: number) {}

  async acquire(): Promise<() => void> {
    if (this.running < this.maxConcurrent) {
      this.running += 1;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        this.running -= 1;
        const next = this.queue.shift();
        if (next) {
          this.running += 1;
          next();
        }
      };
    }

    return new Promise<() => void>((resolve) => {
      this.queue.push(() => {
        let released = false;
        resolve(() => {
          if (released) return;
          released = true;
          this.running -= 1;
          const next = this.queue.shift();
          if (next) {
            this.running += 1;
            next();
          }
        });
      });
    });
  }
}

const pdfSubprocessSemaphore = new AsyncSemaphore(
  parseInt(process.env["PDF_MAX_CONCURRENT_SUBPROCESSES"] || "4", 10)
);

export async function renderPdfPagesForOcr(pdfBuffer: Buffer): Promise<RenderedPdfPage[]> {
  const tempDirectory = await fs.promises.mkdtemp(path.join(os.tmpdir(), "shoebox_pdf_ocr_"));
  const sourcePath = path.join(tempDirectory, "source.pdf");
  const outputDirectory = path.join(tempDirectory, "pages");
  try {
    await fs.promises.writeFile(sourcePath, pdfBuffer);
    const scriptCandidates = [
      path.join(process.cwd(), "python", "src", "pdf_page_renderer.py"),
      path.join(process.cwd(), "..", "python", "src", "pdf_page_renderer.py"),
      fileURLToPath(new URL("../../../../../python/src/pdf_page_renderer.py", import.meta.url)),
    ];
    const rendererPath = scriptCandidates.find((candidate) => fs.existsSync(candidate));
    if (!rendererPath) throw new AppError("The local scanned-PDF renderer is unavailable.", 503);

    let stdout: string;
    const release = await pdfSubprocessSemaphore.acquire();
    try {
      ({ stdout } = await execFileAsync(
        resolvePythonBinary(),
        [rendererPath, sourcePath, outputDirectory],
        { maxBuffer: 1_000_000, timeout: 20_000 }
      ));
    } catch (error) {
      const details =
        error && typeof error === "object" ? (error as { stderr?: unknown; stdout?: unknown }) : {};
      const output = `${String(details.stderr || "")} ${String(details.stdout || "")}`;
      if (output.includes("page_limit_exceeded")) {
        throw new AppError("Scanned PDFs must have eight pages or fewer for provider OCR.", 400);
      }
      throw new AppError("Could not render scanned PDF pages for the selected provider.", 422);
    } finally {
      release();
    }
    const response = JSON.parse(stdout) as {
      pages?: Array<{
        pageNumber?: number;
        mimeType?: string;
        fileName?: string;
        encodedByteCount?: number;
      }>;
    };
    if (!Array.isArray(response.pages) || response.pages.length < 1 || response.pages.length > 8) {
      throw new AppError(
        "The scanned PDF could not be rendered within the eight-page OCR limit.",
        400
      );
    }

    const pages: RenderedPdfPage[] = [];
    let totalEncodedBytes = 0;
    for (const [index, metadata] of response.pages.entries()) {
      if (
        metadata.pageNumber !== index + 1 ||
        metadata.mimeType !== "image/jpeg" ||
        !metadata.fileName ||
        path.basename(metadata.fileName) !== metadata.fileName
      ) {
        throw new AppError("The local PDF renderer returned invalid page metadata.", 500);
      }
      const imageBytes = await fs.promises.readFile(path.join(outputDirectory, metadata.fileName));
      const base64Data = imageBytes.toString("base64");
      if (base64Data.length > 1_500_000) {
        throw new AppError("A scanned PDF page exceeds the image input limit.", 400);
      }
      totalEncodedBytes += base64Data.length;
      if (totalEncodedBytes > 8_000_000) {
        throw new AppError("Scanned PDF pages exceed the image input limit.", 400);
      }
      pages.push({ pageNumber: metadata.pageNumber, mimeType: "image/jpeg", base64Data });
    }
    return pages;
  } finally {
    await fs.promises.rm(tempDirectory, { recursive: true, force: true });
  }
}

export function shouldUseChapterEngineV2(
  documentHash: string,
  env: NodeJS.ProcessEnv = process.env
): { enabled: boolean; reason: string; bucket: number } {
  const hashPrefix = documentHash.slice(0, 8);
  const parsedInt = parseInt(hashPrefix, 16);
  const bucket = Number.isFinite(parsedInt) ? Math.abs(parsedInt) % 100 : 0;

  if (env["CHAPTER_ENGINE_V2_ENABLED"] === "true") {
    return { enabled: true, reason: "flag_enabled", bucket };
  }

  const rawPct = env["CHAPTER_ENGINE_V2_ROLLOUT_PCT"];
  if (rawPct !== undefined && rawPct !== "") {
    if (!/^(?:100|[1-9]?\d)$/.test(rawPct)) {
      return { enabled: false, reason: "flag_disabled", bucket };
    }
    const rolloutPct = Number(rawPct);
    if (rolloutPct > 0 && bucket < rolloutPct) {
      return { enabled: true, reason: "rollout_bucket", bucket };
    }
  }

  return { enabled: false, reason: "flag_disabled", bucket };
}

async function runShadowComparison(params: {
  pdfBuffer: Buffer;
  documentHash: string;
  accurateTitle?: string | undefined;
  fileName?: string | undefined;
  legacyResult: ParsedPdfResult;
  legacyMs: number;
  pythonBinary: string;
  v2CliPath: string;
  shadowLogPath?: string | undefined;
}): Promise<void> {
  const v2Start = Date.now();
  const tempId = `shadow_${Date.now()}_${Math.random().toString(36).substring(2, 9)}.pdf`;
  const tempFilePath = path.join(os.tmpdir(), tempId);
  const release = await pdfSubprocessSemaphore.acquire();
  try {
    await fs.promises.writeFile(tempFilePath, params.pdfBuffer);
    const isOcrEnabled = process.env["CHAPTER_ENGINE_OCR_ENABLED"] === "true";
    const v2Args = [
      params.v2CliPath,
      tempFilePath,
      params.accurateTitle || params.fileName || "Document",
    ];
    if (isOcrEnabled) {
      v2Args.push("--ocr");
    }
    const { stdout } = await execFileAsync(params.pythonBinary, v2Args, {
      maxBuffer: 64 * 1024 * 1024,
      timeout: resolveChapterEngineTimeoutMs(),
      env: isOcrEnabled ? { ...process.env, CHAPTER_ENGINE_OCR_ENABLED: "true" } : process.env,
    });
    const v2Ms = Date.now() - v2Start;
    if (!stdout || !stdout.trim()) return;
    const v2Output = JSON.parse(stdout.trim());
    if (!v2Output || typeof v2Output !== "object") return;

    const legacyChapters = params.legacyResult.chapters || [];
    const v2Chapters = Array.isArray(v2Output["chapters"]) ? v2Output["chapters"] : [];
    const legacyCount = legacyChapters.length;
    const v2Count = v2Chapters.length;
    const v2Status = (v2Output["status"] as string) || "unknown";
    const v2Confidence = typeof v2Output["confidence"] === "number" ? v2Output["confidence"] : 0.0;
    const pipelineVersion = (v2Output["pipeline_version"] as string) || "5a.3.0";

    const boundaryDiffs: Array<{
      chapter_index: number;
      legacy_start?: number | undefined;
      v2_start?: number | undefined;
    }> = [];
    const maxLen = Math.max(legacyCount, v2Count);
    for (let i = 0; i < maxLen; i++) {
      const leg = legacyChapters[i];
      const v2c = v2Chapters[i];
      if (!leg || !v2c || leg.start_page !== v2c.start_page || leg.end_page !== v2c.end_page) {
        boundaryDiffs.push({
          chapter_index: i + 1,
          legacy_start: leg?.start_page,
          v2_start: v2c?.start_page,
        });
      }
    }

    const hasDisagreement = legacyCount !== v2Count || boundaryDiffs.length > 0;
    if (hasDisagreement) {
      logEvent("TELEMETRY chapter_shadow_disagreement", {
        document_hash: params.documentHash,
        pipeline_version: pipelineVersion,
        legacy_count: legacyCount,
        v2_count: v2Count,
        v2_status: v2Status,
        v2_confidence: v2Confidence,
        boundary_diffs: boundaryDiffs.length,
        legacy_ms: params.legacyMs,
        v2_ms: v2Ms,
      });

      const shadowLogPath = params.shadowLogPath ?? process.env["CHAPTER_SHADOW_LOG_PATH"];
      if (shadowLogPath && shadowLogPath !== "undefined") {
        const record = {
          timestamp: new Date().toISOString(),
          document_hash: params.documentHash,
          total_pages: params.legacyResult.total_pages,
          pipeline_version: pipelineVersion,
          legacy: {
            chapter_count: legacyCount,
            chapters: legacyChapters.map((c) => ({
              chapter_number: c.chapter_number,
              start_page: c.start_page,
              end_page: c.end_page,
            })),
            latency_ms: params.legacyMs,
          },
          v2: {
            chapter_count: v2Count,
            status: v2Status,
            confidence: v2Confidence,
            chapters: v2Chapters.map((c: any) => ({
              chapter_number: c.chapter_number,
              start_page: c.start_page,
              end_page: c.end_page,
            })),
            latency_ms: v2Ms,
          },
          boundary_diffs: boundaryDiffs,
        };
        try {
          await fs.promises.appendFile(shadowLogPath, JSON.stringify(record) + "\n", "utf8");
        } catch (logErr) {
          logEvent("WARN shadow log append error", {
            errorType: logErr instanceof Error ? logErr.name : "LogWriteError",
          });
        }
      }
    }
  } catch (shadowErr) {
    logEvent("WARN chapter_shadow execution failed", {
      errorType: shadowErr instanceof Error ? shadowErr.name : "ShadowError",
    });
  } finally {
    release();
    try {
      if (fs.existsSync(tempFilePath)) {
        await fs.promises.unlink(tempFilePath);
      }
    } catch {
      // ignore cleanup
    }
  }
}

export async function parsePdfChapters(
  params: {
    mimeType?: string;
    base64Data?: string;
    pdfBuffer?: Buffer;
    fileName?: string;
  } & ParsePdfModelOptions
): Promise<ParsedPdfResult> {
  const startTime = Date.now();
  const { mimeType, base64Data, fileName } = params;

  let pdfBuffer: Buffer;
  if (params.pdfBuffer) {
    pdfBuffer = params.pdfBuffer;
  } else {
    const raw = base64Data || "";
    const cleanBase64 = raw.includes(",") ? raw.slice(raw.indexOf(",") + 1).trim() : raw.trim();

    if (!cleanBase64) {
      throw new AppError("No PDF data provided.", 400);
    }

    try {
      pdfBuffer = Buffer.from(cleanBase64, "base64");
    } catch {
      throw new AppError("Failed to decode base64 PDF payload.", 400);
    }
  }

  const effectiveMime = (mimeType || "").toLowerCase().trim();
  const isPdfLike =
    !effectiveMime ||
    effectiveMime.includes("pdf") ||
    effectiveMime === "application/octet-stream" ||
    (Boolean(fileName) && fileName!.toLowerCase().endsWith(".pdf"));

  if (!isPdfLike) {
    throw new AppError(`Invalid MIME type "${mimeType}". Expected a PDF document.`, 400);
  }

  const headerChunk = pdfBuffer.slice(0, 1024).toString("latin1");
  if (!headerChunk.includes("%PDF-")) {
    throw new AppError("The provided file is not a valid PDF document (missing %PDF header).", 400);
  }

  const pdfSizeKB = Math.round(pdfBuffer.length / 1024);
  logEvent("START /api/parse-pdf-chapters", {
    method: "local-text-extraction",
    pdfSizeKB,
  });

  let accuratePageCount = 1;
  let accurateTitle = fileName || "Document";
  try {
    const preDoc = await PDFDocument.load(pdfBuffer, { ignoreEncryption: true });
    accuratePageCount = Math.max(1, preDoc.getPageCount());
    const t = preDoc.getTitle()?.trim();
    if (t) {
      accurateTitle = t.toLowerCase().endsWith(".pdf") ? t.slice(0, -4) : t;
    }
  } catch (preErr) {
    logEvent("WARN pdf-lib pre-check notice", {
      errorType: preErr instanceof Error ? preErr.name : "UnknownError",
    });
  }

  const documentHash = createHash("sha256").update(pdfBuffer).digest("hex");
  const rolloutDecision = shouldUseChapterEngineV2(documentHash, process.env);
  const isEngineV2Enabled = rolloutDecision.enabled;

  const pythonBinary = resolvePythonBinary();

  // When V2 engine flag is enabled, invoke chapter_engine/cli.py
  if (isEngineV2Enabled) {
    const v2CliCandidates = [
      path.join(process.cwd(), "chapter_engine", "cli.py"),
      path.join(process.cwd(), "..", "chapter_engine", "cli.py"),
      fileURLToPath(new URL("../../../../../chapter_engine/cli.py", import.meta.url)),
    ];
    const v2CliPath = v2CliCandidates.find((cand) => fs.existsSync(cand));

    if (v2CliPath) {
      const tempId = `shoebox_v2_${Date.now()}_${Math.random().toString(36).substring(2, 9)}.pdf`;
      const tempFilePath = path.join(os.tmpdir(), tempId);
      let v2Output: Record<string, unknown> | null = null;
      const release = await pdfSubprocessSemaphore.acquire();
      try {
        await fs.promises.writeFile(tempFilePath, pdfBuffer);
        const isOcrEnabled = process.env["CHAPTER_ENGINE_OCR_ENABLED"] === "true";
        const v2Args = [v2CliPath, tempFilePath, accurateTitle || fileName || "Document"];
        if (isOcrEnabled) {
          v2Args.push("--ocr");
        }
        const { stdout } = await execFileAsync(pythonBinary, v2Args, {
          maxBuffer: 64 * 1024 * 1024,
          timeout: resolveChapterEngineTimeoutMs(),
          env: isOcrEnabled ? { ...process.env, CHAPTER_ENGINE_OCR_ENABLED: "true" } : process.env,
        });
        if (stdout && stdout.trim()) {
          v2Output = JSON.parse(stdout.trim());
        }
      } catch (v2Err: unknown) {
        logEvent("WARN chapter_engine_v2 execution failed", {
          errorType: v2Err instanceof Error ? v2Err.name : "UnknownError",
        });
      } finally {
        release();
        try {
          if (fs.existsSync(tempFilePath)) {
            await fs.promises.unlink(tempFilePath);
          }
        } catch {
          // ignore cleanup error
        }
      }

      if (v2Output && typeof v2Output === "object") {
        if (v2Output["status"] === "failed") {
          logEvent("WARN chapter_engine_v2 reported status=failed, falling back to legacy", {
            documentHash,
            error:
              typeof v2Output["error"] === "string"
                ? v2Output["error"]
                : "Engine returned status=failed",
          });
        } else {
          const rawExtraction = v2Output["extraction_result"];
          let validatedExtraction = undefined;
          let schemaValidationFailed = false;
          if (rawExtraction && typeof rawExtraction === "object") {
            try {
              const cleanForZod = (obj: unknown): unknown => {
                if (Array.isArray(obj)) return obj.map(cleanForZod);
                if (obj && typeof obj === "object") {
                  const out: Record<string, unknown> = {};
                  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
                    if (v === null) {
                      if (["display_number", "parent_part_id", "secondary_model"].includes(k)) {
                        out[k] = null;
                      }
                      continue;
                    }
                    out[k] = cleanForZod(v);
                  }
                  return out;
                }
                return obj;
              };
              validatedExtraction = ExtractionResultSchema.parse(cleanForZod(rawExtraction));
            } catch (schemaErr) {
              schemaValidationFailed = true;
              logEvent("WARN v2 extraction_result schema validation warning", {
                errorType: schemaErr instanceof Error ? schemaErr.message : "SchemaError",
              });
            }
          }

          const rawChapters = Array.isArray(v2Output["chapters"]) ? v2Output["chapters"] : [];
          const v2ScannedNeedsOcr =
            Boolean(v2Output["is_scanned_pdf"]) &&
            Boolean(v2Output["ocr_recommended"]) &&
            rawChapters.length === 0;

          // A scanned PDF needs vision OCR through the user's provider; never return an empty
          // local result in its place.
          if (v2ScannedNeedsOcr && !params.apiKey) {
            throw new AppError(
              "MISSING_API_KEY:Connect your selected provider API key to analyze this PDF.",
              401
            );
          }
          if (v2ScannedNeedsOcr) {
            logEvent(
              "INFO chapter_engine_v2 scanned PDF without local OCR, falling through to vision OCR",
              {
                documentHash,
                totalPages: Math.max(accuratePageCount, Number(v2Output["total_pages"]) || 1),
              }
            );
          } else {
            const reportedPages = Math.max(accuratePageCount, Number(v2Output["total_pages"]) || 1);
            const { chapters: normalizedChapters, totalPages: calculatedTotal } =
              validateAndRepairChapters(
                rawChapters,
                reportedPages,
                accurateTitle || fileName || "Document"
              );

            const rawFlags = Array.isArray(v2Output["flags"])
              ? (v2Output["flags"] as string[])
              : [];
            const effectiveFlags = schemaValidationFailed
              ? Array.from(new Set([...rawFlags, "SCHEMA_VALIDATION_WARNING"]))
              : rawFlags.length > 0
                ? rawFlags
                : undefined;
            const rawStatus = v2Output["status"] as ParsedPdfResult["status"];
            const effectiveStatus =
              schemaValidationFailed && rawStatus === "auto_accepted" ? "needs_review" : rawStatus;

            const v2Result: ParsedPdfResult = {
              document_title:
                (v2Output["document_title"] as string) ||
                accurateTitle ||
                fileName ||
                "Untitled Document",
              total_pages: calculatedTotal,
              total_chapters: normalizedChapters.length,
              has_explicit_structure: Boolean(v2Output["has_explicit_structure"] ?? true),
              is_scanned_pdf: Boolean(v2Output["is_scanned_pdf"]),
              ocr_recommended: Boolean(v2Output["ocr_recommended"]),
              total_words:
                typeof v2Output["total_words"] === "number" ? v2Output["total_words"] : undefined,
              chapters: normalizedChapters,
              document_hash: documentHash,
              pipeline_version: (v2Output["pipeline_version"] as string) || "5a.3.0",
              status: effectiveStatus,
              confidence:
                typeof v2Output["confidence"] === "number" ? v2Output["confidence"] : undefined,
              uncertain_boundaries: v2Output[
                "uncertain_boundaries"
              ] as ParsedPdfResult["uncertain_boundaries"],
              flags: effectiveFlags,
              extraction_result: validatedExtraction,
            };

            const elapsedMs = Date.now() - startTime;
            logEvent("TELEMETRY chapter_extraction", {
              document_hash: documentHash,
              pipeline_version: v2Result.pipeline_version,
              status: v2Result.status,
              confidence: v2Result.confidence,
              latency_ms: elapsedMs,
              llm_usage: validatedExtraction?.llm_usage ?? null,
            });

            if (v2Result.status === "auto_accepted") {
              recordAutoAcceptedRun(documentHash);
            }

            // Best-effort run persistence
            try {
              const db = getDatabaseClient();
              await db
                .prepare(
                  `INSERT INTO chapter_extraction_runs (
                  id, user_id, document_hash, pipeline_version, schema_version, status, confidence, uncertain_boundaries, flags, signals_used, timings, llm_usage, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
                )
                .run(
                  `run_${Date.now()}_${documentHash.substring(0, 8)}`,
                  params.userId || "system",
                  documentHash,
                  v2Result.pipeline_version,
                  (v2Output["schema_version"] as string) || "1.0.0",
                  v2Result.status || "no_structure",
                  v2Result.confidence ?? 0.0,
                  JSON.stringify(v2Result.uncertain_boundaries || []),
                  JSON.stringify(v2Result.flags || []),
                  JSON.stringify(validatedExtraction?.signals_used || []),
                  JSON.stringify(validatedExtraction?.timings || {}),
                  validatedExtraction?.llm_usage
                    ? JSON.stringify(validatedExtraction.llm_usage)
                    : null,
                  Date.now()
                );
            } catch {
              // Ignore persistence errors in test environments
            }

            return v2Result;
          }
        }
      }
    }
  }

  // Find python script
  const scriptCandidates = [
    path.join(process.cwd(), "python", "src", "pdf_chapter_extractor.py"),
    path.join(process.cwd(), "..", "python", "src", "pdf_chapter_extractor.py"),
    fileURLToPath(new URL("../../../../../python/src/pdf_chapter_extractor.py", import.meta.url)),
  ];
  let scriptPath = scriptCandidates[0]!;
  for (const cand of scriptCandidates) {
    if (fs.existsSync(cand)) {
      scriptPath = cand;
      break;
    }
  }

  const tempId = `shoebox_${Date.now()}_${Math.random().toString(36).substring(2, 9)}.pdf`;
  const tempFilePath = path.join(os.tmpdir(), tempId);

  let pyResult: {
    chapters?: unknown[];
    total_pages?: number;
    total_words?: number;
    document_title?: string;
    has_explicit_structure?: boolean;
    is_scanned_pdf?: boolean;
    ocr_recommended?: boolean;
  } | null = null;
  let pythonSuccess = false;

  try {
    await fs.promises.writeFile(tempFilePath, pdfBuffer);
    const { stdout } = await execFileAsync(
      pythonBinary,
      [scriptPath, tempFilePath, accurateTitle || fileName || "Document"],
      { maxBuffer: 64 * 1024 * 1024, timeout: 60_000 }
    );

    if (stdout && stdout.trim()) {
      pyResult = JSON.parse(stdout.trim());
      if (pyResult && Array.isArray(pyResult.chapters) && pyResult.chapters.length > 0) {
        pythonSuccess = true;
      }
    }
  } catch (pyErr: unknown) {
    logEvent("WARN local PDF text extraction failed; selected provider analysis is required", {
      errorType: pyErr instanceof Error ? pyErr.name : "UnknownError",
    });
  } finally {
    try {
      if (fs.existsSync(tempFilePath)) {
        await fs.promises.unlink(tempFilePath);
      }
    } catch {
      // ignore cleanup error
    }
  }

  const totalPages = Math.max(accuratePageCount, pyResult?.total_pages || 1);
  const isScannedPdf = Boolean(pyResult?.is_scanned_pdf);
  if (pythonSuccess && pyResult && !isScannedPdf) {
    const { chapters: normalizedChapters, totalPages: calculatedTotal } = validateAndRepairChapters(
      pyResult.chapters || [],
      totalPages,
      accurateTitle || fileName || "Document"
    );

    const hasExplicit = Boolean(pyResult.has_explicit_structure ?? true);
    const result: ParsedPdfResult = {
      document_title: pyResult.document_title || accurateTitle || fileName || "Untitled Document",
      total_pages: calculatedTotal,
      total_chapters: normalizedChapters.length,
      has_explicit_structure: hasExplicit,
      is_scanned_pdf: false,
      ocr_recommended: false,
      total_words: pyResult.total_words,
      chapters: normalizedChapters,
      document_hash: documentHash,
      pipeline_version: "legacy-1.0.0",
      status: hasExplicit ? "auto_accepted" : "no_structure",
      uncertain_boundaries: [],
    };

    const elapsedMs = Date.now() - startTime;
    logEvent("DONE /api/parse-pdf-chapters (Python Local Text)", {
      method: "python-local",
      chaptersFound: normalizedChapters.length,
      totalPages: result.total_pages,
      elapsedMs,
    });

    if (process.env["CHAPTER_ENGINE_V2_SHADOW"] === "true") {
      const v2CliCandidates = [
        path.join(process.cwd(), "chapter_engine", "cli.py"),
        path.join(process.cwd(), "..", "chapter_engine", "cli.py"),
        fileURLToPath(new URL("../../../../../chapter_engine/cli.py", import.meta.url)),
      ];
      const v2CliPath = v2CliCandidates.find((cand) => fs.existsSync(cand));
      if (v2CliPath) {
        const capturedShadowLogPath = process.env["CHAPTER_SHADOW_LOG_PATH"];
        void runShadowComparison({
          pdfBuffer,
          documentHash,
          accurateTitle,
          fileName,
          legacyResult: result,
          legacyMs: elapsedMs,
          pythonBinary,
          v2CliPath,
          shadowLogPath: capturedShadowLogPath,
        }).catch((shadowErr) => {
          logEvent("WARN chapter_shadow unhandled failure", {
            errorType: shadowErr instanceof Error ? shadowErr.name : "ShadowError",
          });
        });
      }
    }

    return result;
  }

  if (!modelSupportsInput(params.modelId, "image")) {
    throw new AppError(getUnsupportedInputMessage(params.modelId, "image"), 400);
  }
  if (!params.apiKey) {
    throw new AppError(
      "MISSING_API_KEY:Connect your selected provider API key to analyze this PDF.",
      401
    );
  }

  logEvent("ROUTE /api/parse-pdf-chapters to selected provider", {
    model: params.modelId,
    isScannedPdf,
  });
  const renderedPages = await renderPdfPagesForOcr(pdfBuffer);
  const pageMap = renderedPages
    .map((page, index) => `Image ${index + 1} is PDF page ${page.pageNumber}.`)
    .join("\n");
  const prompt = `Read the rendered pages of this PDF in order. The PDF has ${totalPages} pages and every page is included as an image. ${pageMap} Extract chapter and section boundaries across the whole document. Return only JSON matching {"document_title":"title","total_pages":${totalPages},"has_explicit_structure":true,"chapters":[{"chapter_number":1,"title":"Chapter title","start_page":1,"end_page":${totalPages},"content":"Detailed overview","summary":"Brief summary","key_topics":["topic"],"word_count":100,"is_explicit_chapter":true}]}. Do not include markdown or commentary.`;
  const generated = await generateMultiProviderChat({
    modelId: params.modelId,
    ...(params.customModel ? { customModel: params.customModel } : {}),
    ...(params.customProvider ? { customProvider: params.customProvider } : {}),
    injectedApiKey: params.apiKey,
    ...(params.baseUrl ? { injectedBaseUrl: params.baseUrl } : {}),
    images: renderedPages.map((page) => ({
      mimeType: page.mimeType,
      base64Data: page.base64Data,
    })),
    systemInstruction: PDF_PARSE_SYSTEM_INSTRUCTION,
    effort: "Low",
    signal: AbortSignal.timeout(90_000),
    messages: [{ role: "user", content: prompt }],
  });

  let decoded: unknown;
  try {
    decoded = JSON.parse(generated.text.trim().replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    throw new AppError("The selected model returned invalid PDF chapter data.", 502);
  }
  const parsedResult = PdfModelResponseSchema.safeParse(decoded);
  // OCR saw exactly `totalPages` rendered pages; any range outside them is fabricated.
  const pageRangeInvalid = (chapter: { start_page?: unknown; end_page?: unknown }) => {
    const start = Number(chapter.start_page);
    const end = Number(chapter.end_page ?? chapter.start_page);
    return !(start >= 1 && end >= start && end <= totalPages);
  };
  if (!parsedResult.success || parsedResult.data.chapters.some(pageRangeInvalid)) {
    throw new AppError("The selected model returned invalid PDF chapter data.", 502);
  }

  const { chapters: normalizedChapters, totalPages: calculatedTotal } = validateAndRepairChapters(
    parsedResult.data.chapters,
    totalPages,
    accurateTitle || fileName || "Document"
  );
  const hasExplicit = Boolean(parsedResult.data.has_explicit_structure ?? true);
  const result: ParsedPdfResult = {
    document_title:
      parsedResult.data.document_title || accurateTitle || fileName || "Untitled Document",
    total_pages: calculatedTotal,
    total_chapters: normalizedChapters.length,
    has_explicit_structure: hasExplicit,
    is_scanned_pdf: isScannedPdf,
    ocr_recommended: false,
    chapters: normalizedChapters,
    document_hash: documentHash,
    pipeline_version: "vision-1.0.0",
    status: isScannedPdf ? "needs_review" : hasExplicit ? "auto_accepted" : "no_structure",
    uncertain_boundaries: [],
  };

  logEvent("DONE /api/parse-pdf-chapters (Selected Provider)", {
    model: generated.modelUsed,
    provider: generated.providerUsed,
    chaptersFound: normalizedChapters.length,
    totalPages: result.total_pages,
    elapsedMs: Date.now() - startTime,
  });
  return result;
}
