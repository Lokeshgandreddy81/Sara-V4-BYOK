import { deflateSync } from "node:zlib";

/**
 * Live-matrix helpers kept free of I/O so they can be tested offline.
 *
 * Image probes come in two sizes. `probe` is a 2×2 PNG that only proves the adapter can send an
 * image. `ocr-page` matches a scanned-PDF page as the renderer emits it (1600 px long edge,
 * US-Letter aspect). Providers bill images by pixel dimensions, so only `ocr-page` usage says
 * anything about OCR cost.
 */
export type ImageProbeSize = "probe" | "ocr-page";

export const OCR_PAGE_DIMENSIONS = { width: 1236, height: 1600 } as const;
/** Mirrors the scanned-PDF OCR page cap (`pdf_page_renderer.py`). */
export const OCR_MAX_PAGES_PER_REQUEST = 8;

const PROBE_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==";

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeAndData = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData));
  return Buffer.concat([length, typeAndData, crc]);
}

/** Encodes a solid-red 8-bit RGB PNG of the given size. */
export function solidRedPng(width: number, height: number): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8); // bit depth 8, RGB, deflate, no filter, no interlace
  const row = Buffer.alloc(1 + width * 3);
  for (let x = 0; x < width; x += 1) row[1 + x * 3] = 0xff;
  const pixels = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(pixels)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

export function liveProbeImage(size: ImageProbeSize): {
  base64Data: string;
  width: number;
  height: number;
  bytes: number;
} {
  if (size === "probe") {
    const bytes = Buffer.from(PROBE_PNG_BASE64, "base64").length;
    return { base64Data: PROBE_PNG_BASE64, width: 2, height: 2, bytes };
  }
  const png = solidRedPng(OCR_PAGE_DIMENSIONS.width, OCR_PAGE_DIMENSIONS.height);
  return { base64Data: png.toString("base64"), ...OCR_PAGE_DIMENSIONS, bytes: png.length };
}

export interface LiveMatrixRecordLike {
  provider: string;
  modelId: string;
  probe: "text" | "image";
  imageSize?: ImageProbeSize | null;
  outcome: string;
  usage: { inputTokens?: number } | null;
}

export interface ImageCostObservation {
  provider: string;
  modelId: string;
  /** Largest provider-reported input tokens for one OCR-page probe. */
  ocrPageInputTokens: number;
  /** Largest input tokens for the same model's text probe, when one passed. */
  textInputTokens: number | null;
  /** `ocrPageInputTokens - textInputTokens`: the cost of the page image itself. */
  imageTokensPerPage: number | null;
  /** Upper bound for a full OCR request (`OCR_MAX_PAGES_PER_REQUEST` pages). */
  maxOcrRequestImageTokens: number | null;
  samples: number;
}

/**
 * Turns live-matrix JSONL records into per-model image token observations. Only passing runs
 * with provider-reported usage count, and the maximum is kept so limits stay conservative.
 */
export function summarizeImageCost(records: LiveMatrixRecordLike[]): ImageCostObservation[] {
  const byModel = new Map<string, { page: number[]; text: number[]; provider: string }>();
  for (const record of records) {
    const tokens = record.usage?.inputTokens;
    if (record.outcome !== "pass" || typeof tokens !== "number" || tokens <= 0) continue;
    const key = `${record.provider}\u0000${record.modelId}`;
    const entry = byModel.get(key) ?? { page: [], text: [], provider: record.provider };
    if (record.probe === "text") entry.text.push(tokens);
    else if (record.imageSize === "ocr-page") entry.page.push(tokens);
    byModel.set(key, entry);
  }
  const observations: ImageCostObservation[] = [];
  for (const [key, { page, text, provider }] of byModel) {
    if (page.length === 0) continue;
    const modelId = key.split("\u0000")[1]!;
    const ocrPageInputTokens = Math.max(...page);
    const textInputTokens = text.length > 0 ? Math.max(...text) : null;
    const imageTokensPerPage =
      textInputTokens === null ? null : Math.max(0, ocrPageInputTokens - textInputTokens);
    observations.push({
      provider,
      modelId,
      ocrPageInputTokens,
      textInputTokens,
      imageTokensPerPage,
      maxOcrRequestImageTokens:
        imageTokensPerPage === null ? null : imageTokensPerPage * OCR_MAX_PAGES_PER_REQUEST,
      samples: page.length,
    });
  }
  return observations.sort(
    (a, b) => a.provider.localeCompare(b.provider) || a.modelId.localeCompare(b.modelId)
  );
}
