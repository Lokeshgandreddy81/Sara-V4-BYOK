export interface ChatAttachmentFile {
  id: string;
  name: string;
  size: number;
  type?: string;
  uploadedAt?: number;
  content?: string;
  base64Data?: string;
  mimeType?: string;
  previewUrl?: string;
  storagePath?: string;
  documentHash?: string;
}

/**
 * Computes the canonical lowercase SHA-256 hex digest of raw PDF bytes,
 * matching backend `pdf.service.ts` (`createHash("sha256")`).
 */
export async function computePdfSha256Hex(bytes: Uint8Array): Promise<string | undefined> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle || bytes.byteLength === 0) return undefined;
  try {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const digest = await subtle.digest("SHA-256", copy);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return undefined;
  }
}

export function revokeChatAttachmentPreviewUrls(
  attachments: ChatAttachmentFile[],
  retainedUrls: ReadonlySet<string> = new Set()
): void {
  for (const attachment of attachments) {
    if (attachment.previewUrl?.startsWith("blob:") && !retainedUrls.has(attachment.previewUrl)) {
      URL.revokeObjectURL(attachment.previewUrl);
    }
  }
}

const MAX_TEXT_FILE_BYTES = 100_000;
const MAX_PDF_FILE_BYTES = 5_000_000;
const MAX_IMAGE_FILE_BYTES = 10_000_000;
const MAX_CONTEXT_CHARS = 120_000;
const TEXT_TYPES = new Set([
  "text/plain",
  "text/markdown",
  "text/csv",
  "application/json",
  "application/xml",
]);
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/jpg", "image/webp", "image/gif"]);

function normalizeMimeType(mime: string): string {
  const lower = (mime || "").toLowerCase().split(";")[0].trim();
  if (lower === "image/jpg" || lower === "image/pjpeg" || lower === "image/jfif")
    return "image/jpeg";
  return lower || "image/jpeg";
}

async function readFileText(file: File) {
  if (typeof file.text === "function") return file.text();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(reader.error || new Error("Could not read file."));
    reader.readAsText(file);
  });
}

async function readFileBytes(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === "function") return file.arrayBuffer();
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      reader.result instanceof ArrayBuffer
        ? resolve(reader.result)
        : reject(new Error("Could not read file."));
    reader.onerror = () => reject(reader.error || new Error("Could not read file."));
    reader.readAsArrayBuffer(file);
  });
}

async function readFileDataUrl(file: File): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(reader.error || new Error("Could not read file."));
    reader.readAsDataURL(file);
  });
}

export async function readChatAttachments(
  files: File[],
  existing: ChatAttachmentFile[] = [],
  onProgress?: (progress: {
    current: number;
    total: number;
    fileName: string;
    phase?: "reading" | "extracting";
  }) => void
) {
  let remaining = Math.max(
    0,
    MAX_CONTEXT_CHARS - existing.reduce((total, file) => total + (file.content?.length || 0), 0)
  );
  const attachments: ChatAttachmentFile[] = [];
  const errors: string[] = [];

  for (const [index, file] of files.entries()) {
    onProgress?.({
      current: index + 1,
      total: files.length,
      fileName: file.name,
      phase: "reading",
    });
    if (existing.length + attachments.length >= 20) {
      errors.push(`${file.name}: you can attach up to 20 files per message.`);
      continue;
    }
    const normalizedType = (file.type || "").toLowerCase().split(";")[0].trim();
    const isImage = IMAGE_TYPES.has(normalizedType) || /\.(png|jpe?g|webp|gif)$/i.test(file.name);
    const isPdf = normalizedType === "application/pdf" || /\.pdf$/i.test(file.name);
    const isText =
      TEXT_TYPES.has(normalizedType) || /\.(txt|md|csv|json|xml|ya?ml|log)$/i.test(file.name);

    if (!isText && !isPdf && !isImage) {
      errors.push(
        `${file.name}: supported formats are images (PNG, JPG, WebP, GIF), PDF, text, Markdown, CSV, JSON, XML, YAML, or log files.`
      );
      continue;
    }

    if (isImage) {
      const currentImagesCount =
        existing.filter((f) => Boolean(f.base64Data)).length +
        attachments.filter((f) => Boolean(f.base64Data)).length;
      if (currentImagesCount >= 10) {
        errors.push(`${file.name}: you can attach up to 10 images per message.`);
        continue;
      }
      if (file.size > MAX_IMAGE_FILE_BYTES) {
        errors.push(`${file.name}: images must be 10 MB or smaller.`);
        continue;
      }
      try {
        const dataUrl = await readFileDataUrl(file);
        const base64Data = dataUrl.replace(/^data:[^;]+;base64,/, "");
        let detectedMime = normalizedType;
        if (!IMAGE_TYPES.has(detectedMime)) {
          detectedMime = /\.png$/i.test(file.name)
            ? "image/png"
            : /\.webp$/i.test(file.name)
              ? "image/webp"
              : /\.gif$/i.test(file.name)
                ? "image/gif"
                : "image/jpeg";
        }
        const mimeType = normalizeMimeType(detectedMime);
        attachments.push({
          id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          name: file.name,
          size: file.size,
          type: mimeType,
          mimeType,
          uploadedAt: Date.now(),
          base64Data,
          previewUrl: dataUrl,
          content: `[Attached image: ${file.name}]`,
        });
      } catch (error) {
        const reason = error instanceof Error ? error.message : "Could not read image.";
        errors.push(`${file.name}: could not load image (${reason}).`);
      }
      continue;
    }

    const maxFileBytes = isPdf ? MAX_PDF_FILE_BYTES : MAX_TEXT_FILE_BYTES;
    if (file.size > maxFileBytes) {
      errors.push(
        `${file.name}: ${isPdf ? "PDFs must be 5 MB or smaller." : "Text files must be 100 KB or smaller."}`
      );
      continue;
    }
    if (remaining <= 0) {
      errors.push(`${file.name}: attached text context is full (120 KB maximum).`);
      continue;
    }

    try {
      let text = isPdf ? "" : await readFileText(file);
      let documentHash: string | undefined;
      if (isPdf) {
        const [{ getDocument, GlobalWorkerOptions }, worker] = await Promise.all([
          import("pdfjs-dist"),
          import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
        ]);
        GlobalWorkerOptions.workerSrc = worker.default;
        const pdfBytes = new Uint8Array(await readFileBytes(file));
        // Hash before handing the buffer to pdf.js, which may transfer/detach it to its worker.
        documentHash = await computePdfSha256Hex(pdfBytes);
        const document = await getDocument({ data: pdfBytes }).promise;
        const pageText: string[] = [];
        try {
          for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
            onProgress?.({
              current: pageNumber,
              total: document.numPages,
              fileName: file.name,
              phase: "extracting",
            });
            const page = await document.getPage(pageNumber);
            const content = await page.getTextContent();
            const words = content.items
              .map((item) => ("str" in item ? item.str : ""))
              .filter(Boolean);
            pageText.push(`--- Page ${pageNumber} ---\n${words.join(" ")}`);
          }
          text = pageText.join("\n\n");
          if (!pageText.some((page) => page.replace(/--- Page \d+ ---/, "").trim())) {
            errors.push(
              `${file.name}: no selectable text was found. Scanned PDFs need OCR before they can be used in chat.`
            );
            continue;
          }
        } finally {
          await document.destroy();
        }
      }

      const content = text.slice(0, remaining);
      remaining -= content.length;
      const previewUrl =
        isPdf && typeof URL !== "undefined" && typeof URL.createObjectURL === "function"
          ? URL.createObjectURL(file)
          : undefined;
      attachments.push({
        id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name: file.name,
        size: file.size,
        type: file.type || (isPdf ? "application/pdf" : "text/plain"),
        uploadedAt: Date.now(),
        content,
        previewUrl,
        ...(documentHash ? { documentHash } : {}),
      });
      if (content.length < text.length) {
        errors.push(`${file.name}: text was truncated to fit the 120 KB context limit.`);
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Could not read file.";
      errors.push(`${file.name}: could not read or parse this file (${reason}).`);
    }
  }

  return { files: attachments, errors };
}

export function chatAttachmentsForContext(files: ChatAttachmentFile[] = []) {
  return files
    .filter((file) => Boolean(file.content?.trim()) && !file.base64Data)
    .map(({ name, content }) => ({ name, content: content || "" }));
}

export function chatImageAttachments(files: ChatAttachmentFile[] = []) {
  return files
    .filter((file) => Boolean(file.base64Data))
    .slice(0, 10)
    .map(({ id, name, size, mimeType, type, base64Data }) => ({
      id,
      name,
      size,
      mimeType: normalizeMimeType(mimeType || type || "image/jpeg"),
      base64Data: (base64Data || "").replace(/^data:[^;]+;base64,/, ""),
    }));
}
