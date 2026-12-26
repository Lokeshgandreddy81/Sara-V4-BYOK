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
  pageCount?: number;
}

/**
 * Computes the canonical lowercase SHA-256 hex digest of a file's bytes,
 * matching backend `pdf.service.ts` (`createHash("sha256")`).
 */
export async function computeSha256Hex(bytes: Uint8Array): Promise<string | undefined> {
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

const MAX_PDF_FILE_BYTES = 100_000_000;
const MAX_IMAGE_FILE_BYTES = 10_000_000;
/** The text of one message's files: about 1,500 pages, and what fits in one request. */
export const MAX_ATTACHED_TEXT_BYTES = 3_000_000;
const TEXT_TYPES = new Set([
  "text/plain",
  "text/markdown",
  "text/csv",
  "application/json",
  "application/xml",
]);
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/jpg", "image/webp", "image/gif"]);

export function isPhoto({
  name,
  type,
  mimeType,
}: Pick<ChatAttachmentFile, "name" | "type" | "mimeType">): boolean {
  return (mimeType || type || "").startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(name);
}

export function isPdfFile({
  name,
  type,
  mimeType,
}: {
  name?: string;
  type?: string;
  mimeType?: string;
}): boolean {
  return (mimeType || type) === "application/pdf" || /\.pdf$/i.test(name ?? "");
}

/** What a text takes in a request, where a quote or a line break needs two bytes. */
export const requestBytes = (text: string) => new TextEncoder().encode(JSON.stringify(text)).length;

/** As many whole pages as fit, or as much of the text as fits if it has no pages. */
export function cutText(text: string, maxBytes: number): string {
  const needed = requestBytes(text);
  if (needed <= maxBytes) return text;
  const bytes = new TextEncoder().encode(text);
  const cut = new TextDecoder()
    .decode(bytes.subarray(0, Math.floor((bytes.length * maxBytes) / needed)))
    .replace(/\uFFFD+$/, "");
  const lastPage = cut.lastIndexOf("\n\n--- Page ");
  return lastPage > 0 ? cut.slice(0, lastPage) : cut;
}

function normalizeMimeType(mime: string): string {
  const lower = (mime || "").toLowerCase().split(";")[0].trim();
  if (lower === "image/jpg" || lower === "image/pjpeg" || lower === "image/jfif")
    return "image/jpeg";
  return lower || "image/jpeg";
}

async function readFileText(file: Blob) {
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

/** "1.5 MB", or "120 KB" where that says more. */
const formatLimit = (bytes: number) =>
  bytes >= 1_000_000 ? `${bytes / 1_000_000} MB` : `${bytes / 1_000} KB`;

export async function readChatAttachments(
  files: File[],
  existing: ChatAttachmentFile[] = [],
  onProgress?: (progress: {
    current: number;
    total: number;
    fileName: string;
    phase?: "reading" | "extracting";
  }) => void,
  maxTextBytes: number = MAX_ATTACHED_TEXT_BYTES
) {
  let remaining =
    maxTextBytes - existing.reduce((total, file) => total + requestBytes(file.content ?? ""), 0);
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

    if (isPdf && file.size > MAX_PDF_FILE_BYTES) {
      errors.push(`${file.name}: PDFs must be ${formatLimit(MAX_PDF_FILE_BYTES)} or smaller.`);
      continue;
    }
    // A few words of a file are worse than none.
    if (file.size > remaining && remaining < maxTextBytes / 50) {
      errors.push(
        `${file.name}: the files already have ${formatLimit(maxTextBytes)} of text, which is all that fits.`
      );
      continue;
    }

    try {
      let text = "";
      let documentHash: string | undefined;
      let pageCount: number | undefined;
      if (isPdf) {
        const [{ getDocument, GlobalWorkerOptions }, worker] = await Promise.all([
          import("pdfjs-dist"),
          import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
        ]);
        GlobalWorkerOptions.workerSrc = worker.default;
        const pdfBytes = new Uint8Array(await readFileBytes(file));
        // Hash before handing the buffer to pdf.js, which may transfer/detach it to its worker.
        documentHash = await computeSha256Hex(pdfBytes);
        const document = await getDocument({ data: pdfBytes }).promise;
        const pageText: string[] = [];
        let readBytes = 0;
        try {
          pageCount = document.numPages;
          for (
            let pageNumber = 1;
            pageNumber <= pageCount && readBytes <= remaining;
            pageNumber++
          ) {
            onProgress?.({
              current: pageNumber,
              total: document.numPages,
              fileName: file.name,
              phase: "extracting",
            });
            const page = await document.getPage(pageNumber);
            const content = await page.getTextContent();
            const words = content.items
              .map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : " ") : ""))
              .join("");
            pageText.push(`--- Page ${pageNumber} ---\n${words.trim()}`);
            readBytes += requestBytes(words);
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
      } else {
        text = await readFileText(file.slice(0, remaining + 1));
      }

      const content = cutText(text, remaining);
      remaining -= requestBytes(content);
      // The text itself stands for a text file. A PDF has the same ID in Chapters.
      documentHash ??= await computeSha256Hex(new TextEncoder().encode(content));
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
        ...(pageCount ? { pageCount } : {}),
      });
      if (content.length < text.length) {
        const lastPage = /.*--- Page (\d+) ---/s.exec(content)?.[1];
        const part =
          lastPage && pageCount ? `pages 1 to ${lastPage} of ${pageCount}` : "the beginning";
        errors.push(
          `${file.name}: only ${part} can be used, because files can have ${formatLimit(maxTextBytes)} of text.`
        );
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
