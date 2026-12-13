import { readFile } from "node:fs/promises";
import {
  OCR_MAX_PAGES_PER_REQUEST,
  summarizeImageCost,
  type LiveMatrixRecordLike,
} from "./byokLiveMatrixSupport.js";

/**
 * Summarizes a live-matrix results file (`BYOK_LIVE_RESULTS_FILE`) into per-model image token
 * usage for OCR-sized pages. Prints JSON only; records hold no keys, prompts, or outputs.
 */
const file = process.argv[2] ?? process.env.BYOK_LIVE_RESULTS_FILE?.trim();
if (!file) {
  process.stderr.write("Usage: npm run byok-live:summary -- <results.jsonl>\n");
  process.exit(2);
}
const records = (await readFile(file, "utf8"))
  .split("\n")
  .filter((line) => line.trim())
  .map((line) => JSON.parse(line) as LiveMatrixRecordLike);
process.stdout.write(
  `${JSON.stringify(
    { ocrMaxPagesPerRequest: OCR_MAX_PAGES_PER_REQUEST, models: summarizeImageCost(records) },
    null,
    2
  )}\n`
);
