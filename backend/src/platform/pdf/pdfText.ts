import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  pdfSubprocessSemaphore,
  pythonEnvironment,
  resolvePythonBinary,
  resolvePythonScript,
} from "./pythonTools.js";

const execFileAsync = promisify(execFile);
const TIMEOUT_MS = 20_000;

export interface PdfText {
  title: string;
  pageCount: number;
  /** From the first page on, until there is as much text as was asked for. */
  pages: string[];
}

/**
 * The text of a PDF from anywhere. Another process opens it, which ends after a while and doesn't
 * get the server's secrets.
 */
export async function readPdfText(
  pdf: Uint8Array,
  { maxChars, signal }: { maxChars: number; signal: AbortSignal }
): Promise<PdfText> {
  const script = resolvePythonScript("pdf_text.py");
  if (!script) throw new Error("The PDF reader isn't installed.");
  const release = await pdfSubprocessSemaphore.acquire();
  try {
    const reading = execFileAsync(resolvePythonBinary(), [script, String(maxChars)], {
      env: pythonEnvironment(),
      killSignal: "SIGKILL",
      maxBuffer: 64 * 1024 * 1024,
      signal,
      timeout: TIMEOUT_MS,
    });
    // It can end before it has read everything; the exit code says why.
    reading.child.stdin?.on("error", () => undefined).end(pdf);
    return JSON.parse((await reading).stdout) as PdfText;
  } finally {
    release();
  }
}
