import assert from "node:assert/strict";
import test from "node:test";
import { inflateSync } from "node:zlib";
import {
  OCR_MAX_PAGES_PER_REQUEST,
  OCR_PAGE_DIMENSIONS,
  liveProbeImage,
  solidRedPng,
  summarizeImageCost,
} from "./byokLiveMatrixSupport.js";

function readChunks(png: Buffer): Array<{ type: string; data: Buffer; crc: number }> {
  const chunks = [];
  for (let offset = 8; offset < png.length;) {
    const length = png.readUInt32BE(offset);
    const type = png.toString("ascii", offset + 4, offset + 8);
    const data = png.subarray(offset + 8, offset + 8 + length);
    chunks.push({ type, data, crc: png.readUInt32BE(offset + 8 + length) });
    offset += 12 + length;
  }
  return chunks;
}

test("the OCR-page probe is a valid PNG at the scanned-PDF renderer's page size", () => {
  const image = liveProbeImage("ocr-page");
  const png = Buffer.from(image.base64Data, "base64");
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(image.bytes, png.length);
  assert.deepEqual({ width: image.width, height: image.height }, OCR_PAGE_DIMENSIONS);
  assert.equal(Math.max(image.width, image.height), 1600);

  const chunks = readChunks(png);
  assert.deepEqual(
    chunks.map((chunk) => chunk.type),
    ["IHDR", "IDAT", "IEND"]
  );
  const ihdr = chunks[0]!.data;
  assert.equal(ihdr.readUInt32BE(0), 1236);
  assert.equal(ihdr.readUInt32BE(4), 1600);
  const pixels = inflateSync(chunks[1]!.data);
  assert.equal(pixels.length, 1600 * (1 + 1236 * 3));
  assert.deepEqual([...pixels.subarray(1, 4)], [0xff, 0x00, 0x00], "first pixel is red");

  // Re-encoding the same size yields byte-identical output (deterministic CRCs and deflate).
  assert.deepEqual(solidRedPng(1236, 1600), png);
  assert.equal(liveProbeImage("probe").width, 2);
});

test("image cost summary isolates per-page image tokens from passing runs only", () => {
  const base = { provider: "openai", modelId: "gpt-6-astra", outcome: "pass" };
  const observations = summarizeImageCost([
    { ...base, probe: "text", imageSize: null, usage: { inputTokens: 40 } },
    { ...base, probe: "image", imageSize: "ocr-page", usage: { inputTokens: 1140 } },
    { ...base, probe: "image", imageSize: "ocr-page", usage: { inputTokens: 1190 } },
    // Ignored: the 2×2 probe, failed runs, and runs without provider usage.
    { ...base, probe: "image", imageSize: "probe", usage: { inputTokens: 125 } },
    { ...base, probe: "image", imageSize: "ocr-page", outcome: "request_failed", usage: null },
    { ...base, probe: "image", imageSize: "ocr-page", usage: null },
    // A model with no text baseline still reports its raw page usage.
    {
      provider: "google",
      modelId: "gemini-3.8-flash",
      outcome: "pass",
      probe: "image",
      imageSize: "ocr-page",
      usage: { inputTokens: 300 },
    },
  ]);
  assert.deepEqual(observations, [
    {
      provider: "google",
      modelId: "gemini-3.8-flash",
      ocrPageInputTokens: 300,
      textInputTokens: null,
      imageTokensPerPage: null,
      maxOcrRequestImageTokens: null,
      samples: 1,
    },
    {
      provider: "openai",
      modelId: "gpt-6-astra",
      ocrPageInputTokens: 1190,
      textInputTokens: 40,
      imageTokensPerPage: 1150,
      maxOcrRequestImageTokens: 1150 * OCR_MAX_PAGES_PER_REQUEST,
      samples: 2,
    },
  ]);
});
