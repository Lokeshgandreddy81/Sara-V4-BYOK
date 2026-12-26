import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

/** A longer result is saved to a file, and the model gets its beginning and end, up to this size. */
export const DEFAULT_SPILL_MAX_LINES = 2_000;
export const DEFAULT_SPILL_MAX_CHARS = 50_000;
export const SPILL_DIR_NAME = ".sara-tool-outputs";

const HEAD_PREVIEW_RATIO = 0.7;
const MIN_NEWLINE_SPLIT_RATIO = 0.3;
const DEFAULT_KEEP_RECENT_TURNS = 2;
const DEFAULT_MIN_PRUNE_CHARS = 900;
const PRUNED_MARKER = "[Pruned tool output";

export interface SpillToolOutputParams {
  toolName: string;
  output: string;
  workspaceDir?: string | undefined;
  maxLines?: number | undefined;
  maxChars?: number | undefined;
  previewChars?: number | undefined;
}

export interface SpillToolOutputResult {
  content: string;
  spilled: boolean;
  relativePath?: string;
  totalLines: number;
  totalChars: number;
}

export interface PruneToolResultMessage {
  role: "user" | "assistant";
  content: unknown;
}

export interface PruneStaleToolResultsOptions {
  keepRecentTurns?: number | undefined;
  minPruneChars?: number | undefined;
  /** Stop once this much is freed, oldest results first. Without it, every old result goes. */
  charsToFree?: number | undefined;
}

export interface PruneStaleToolResultsResult {
  messages: PruneToolResultMessage[];
  prunedCount: number;
  charsSaved: number;
}

function countLines(text: string): number {
  const len = text.length;
  if (len === 0) return 0;
  let lines = 1;
  let end = len;
  if (text.charCodeAt(end - 1) === 10) {
    end -= 1;
    if (end > 0 && text.charCodeAt(end - 1) === 13) end -= 1;
  } else if (text.charCodeAt(end - 1) === 13) {
    end -= 1;
  }
  for (let i = 0; i < end; i += 1) {
    const code = text.charCodeAt(i);
    if (code === 13) {
      lines += 1;
      if (i + 1 < end && text.charCodeAt(i + 1) === 10) i += 1;
    } else if (code === 10) {
      lines += 1;
    }
  }
  return lines;
}

function normalizeNonNegativeInt(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.floor(value));
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

function clampHeadEndIndex(text: string, index: number): number {
  const clamped = Math.max(0, Math.min(text.length, index));
  if (clamped > 0 && clamped < text.length && isHighSurrogate(text.charCodeAt(clamped - 1))) {
    return clamped - 1;
  }
  return clamped;
}

function clampTailStartIndex(text: string, index: number): number {
  const clamped = Math.max(0, Math.min(text.length, index));
  if (clamped > 0 && clamped < text.length && isLowSurrogate(text.charCodeAt(clamped))) {
    return clamped + 1;
  }
  return clamped;
}

function findNthNewlineEnd(text: string, lineCount: number): number {
  if (lineCount <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) {
      seen += 1;
      if (seen >= lineCount) return i;
    }
  }
  return text.length;
}

function findLastNLinesStart(text: string, lineCount: number): number {
  if (lineCount <= 0) return text.length;
  let end = text.length;
  if (end > 0 && text.charCodeAt(end - 1) === 10) end -= 1;
  let seen = 0;
  for (let i = end - 1; i >= 0; i -= 1) {
    if (text.charCodeAt(i) === 10) {
      seen += 1;
      if (seen >= lineCount) return i + 1;
    }
  }
  return 0;
}

function buildHeadTailPreview(
  output: string,
  totalLines: number,
  maxLines: number,
  previewChars: number
): { head: string; tail: string; omittedLines: number; omittedBytes: number } {
  const effectiveChars =
    output.length <= 1 ? output.length : Math.min(previewChars, Math.max(1, output.length - 1));
  const headCharBudget = Math.max(1, Math.floor(effectiveChars * HEAD_PREVIEW_RATIO));
  const tailCharBudget = Math.max(0, effectiveChars - headCharBudget);

  const shouldCapLines = maxLines >= 2 && totalLines > maxLines;
  const headLineCap = shouldCapLines ? Math.max(1, Math.floor(maxLines * HEAD_PREVIEW_RATIO)) : 0;

  let rawHeadEnd = clampHeadEndIndex(output, headCharBudget);
  if (shouldCapLines) {
    rawHeadEnd = Math.min(rawHeadEnd, findNthNewlineEnd(output, headLineCap));
  }

  const headAtLineBoundary = rawHeadEnd === output.length || output.charCodeAt(rawHeadEnd) === 10;
  let headEnd = rawHeadEnd;
  if (!headAtLineBoundary) {
    const headCandidate = output.slice(0, rawHeadEnd);
    const lastNewline = headCandidate.lastIndexOf("\n");
    if (lastNewline > 0 && lastNewline >= Math.floor(rawHeadEnd * MIN_NEWLINE_SPLIT_RATIO)) {
      headEnd = lastNewline;
    }
  }

  let rawTailStart = clampTailStartIndex(output, Math.max(headEnd, output.length - tailCharBudget));
  if (shouldCapLines) {
    const tailLineCap = Math.max(1, maxLines - headLineCap);
    rawTailStart = Math.max(rawTailStart, findLastNLinesStart(output, tailLineCap));
  }
  rawTailStart = Math.max(headEnd, rawTailStart);

  let tailStart = output.length;
  if (tailCharBudget > 0 && rawTailStart < output.length) {
    const tailAtLineBoundary = rawTailStart === 0 || output.charCodeAt(rawTailStart - 1) === 10;
    if (tailAtLineBoundary) {
      tailStart = rawTailStart;
    } else {
      const tailCandidate = output.slice(rawTailStart);
      const firstNewline = tailCandidate.indexOf("\n");
      const afterNewlineLen = firstNewline === -1 ? 0 : tailCandidate.length - (firstNewline + 1);
      tailStart =
        firstNewline !== -1 &&
        afterNewlineLen >= Math.floor(tailCharBudget * MIN_NEWLINE_SPLIT_RATIO)
          ? rawTailStart + firstNewline + 1
          : rawTailStart;
    }
  }
  tailStart = Math.max(headEnd, tailStart);

  const head = output
    .slice(0, headEnd)
    .replace(/\r?\n$/, "")
    .replace(/\r$/, "");
  const tail = output.slice(tailStart).replace(/^\r?\n/, "");
  const omittedLines = Math.max(0, totalLines - countLines(head) - countLines(tail));
  const omittedBytes = Math.max(
    0,
    Buffer.byteLength(output, "utf8") -
      Buffer.byteLength(head, "utf8") -
      Buffer.byteLength(tail, "utf8")
  );

  return { head, tail, omittedLines, omittedBytes };
}

function sanitizeToolNameForFile(toolName: string): string {
  const cleaned = toolName
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 24);
  return cleaned || "output";
}

function isPathStrictlyInside(parentReal: string, childReal: string): boolean {
  const rel = path.relative(parentReal, childReal);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

async function trySpillToWorkspace(
  workspaceDir: string | undefined,
  toolName: string,
  output: string
): Promise<string | null> {
  const trimmed = workspaceDir?.trim();
  if (!trimmed) return null;

  try {
    const resolvedWorkspace = path.resolve(trimmed);
    const existingWs = await fs.lstat(resolvedWorkspace).catch(() => null);
    if (existingWs) {
      if (existingWs.isSymbolicLink() || !existingWs.isDirectory()) return null;
    } else {
      await fs.mkdir(resolvedWorkspace, { recursive: true });
    }

    const rootReal = await fs.realpath(resolvedWorkspace);
    const spillDirCandidate = path.join(rootReal, SPILL_DIR_NAME);
    const existingSpillDir = await fs.lstat(spillDirCandidate).catch(() => null);
    if (existingSpillDir) {
      if (existingSpillDir.isSymbolicLink() || !existingSpillDir.isDirectory()) return null;
    } else {
      await fs.mkdir(spillDirCandidate, { recursive: true });
    }

    const spillDirReal = await fs.realpath(spillDirCandidate);
    if (!isPathStrictlyInside(rootReal, spillDirReal)) return null;

    const safeTool = sanitizeToolNameForFile(toolName);
    const shortHash = createHash("sha256")
      .update(output)
      .update("\0")
      .update(randomBytes(8))
      .digest("hex")
      .slice(0, 8);
    const fileName = `tool_${safeTool}_${Date.now().toString(36)}_${shortHash}.txt`;
    if (!/^[a-zA-Z0-9._-]+$/.test(fileName) || fileName.includes("..")) return null;

    const targetPath = path.resolve(spillDirReal, fileName);
    if (
      path.dirname(targetPath) !== spillDirReal ||
      !isPathStrictlyInside(spillDirReal, targetPath)
    ) {
      return null;
    }

    await fs.writeFile(targetPath, output, { encoding: "utf8", flag: "wx" });
    return `${SPILL_DIR_NAME}/${fileName}`;
  } catch {
    return null;
  }
}

function formatBoundedPreview(
  head: string,
  tail: string,
  omittedLines: number,
  omittedBytes: number,
  footer: string
): string {
  const marker = `... [${omittedLines} lines / ${omittedBytes} bytes omitted] ...`;
  const parts = [head, marker, tail, footer].filter((part) => part.length > 0);
  return parts.join("\n\n");
}

/**
 * Spills oversized tool output to `<workspaceDir>/.sara-tool-outputs/` and returns
 * a bounded head/tail preview with an inspection footer, falling back safely if no
 * workspace directory is available or the write fails.
 */
export async function spillOversizedToolOutput(
  params: SpillToolOutputParams
): Promise<SpillToolOutputResult> {
  const totalChars = params.output.length;
  const totalLines = countLines(params.output);
  const maxLines = normalizeNonNegativeInt(params.maxLines, DEFAULT_SPILL_MAX_LINES);
  const maxChars = normalizeNonNegativeInt(params.maxChars, DEFAULT_SPILL_MAX_CHARS);
  const previewChars = Math.max(1, normalizeNonNegativeInt(params.previewChars, maxChars));

  if (totalLines <= maxLines && totalChars <= maxChars) {
    return {
      content: params.output,
      spilled: false,
      totalLines,
      totalChars,
    };
  }

  const { head, tail, omittedLines, omittedBytes } = buildHeadTailPreview(
    params.output,
    totalLines,
    maxLines,
    previewChars
  );

  const relativePath = await trySpillToWorkspace(
    params.workspaceDir,
    params.toolName,
    params.output
  );
  if (relativePath) {
    const footer = `[Full output (${totalLines} lines, ${totalChars} chars; ${omittedLines} lines / ${omittedBytes} bytes omitted) saved to "${relativePath}". Use Read/read_file on "${relativePath}" from line ${countLines(head) + 1}, or search_files, to inspect the omitted section.]`;
    return {
      content: formatBoundedPreview(head, tail, omittedLines, omittedBytes, footer),
      spilled: true,
      relativePath,
      totalLines,
      totalChars,
    };
  }

  const fallbackFooter = `[Output truncated (${totalLines} lines, ${totalChars} chars; ${omittedLines} lines / ${omittedBytes} bytes omitted). Workspace spill unavailable.]`;
  return {
    content: formatBoundedPreview(head, tail, omittedLines, omittedBytes, fallbackFooter),
    spilled: false,
    totalLines,
    totalChars,
  };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function formatPrunedReceipt(rawContent: string): string {
  const origChars = rawContent.length;
  const origLines = countLines(rawContent);
  const preview = rawContent
    .slice(0, 120)
    .replace(/[\r\n]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  const spillPathMatch = rawContent.match(/\.sara-tool-outputs\/[a-zA-Z0-9._-]+/);
  const spillNote = spillPathMatch ? `; saved: ${spillPathMatch[0]}` : "";
  return `${PRUNED_MARKER}: ${origChars} chars, ${origLines} lines${spillNote}; preview: ${JSON.stringify(preview)}. Removed to make room; call the tool again if you need it.]`;
}

/**
 * Replaces oversized `tool_result` string contents in older turns, oldest first, with a
 * compact single-line receipt while keeping the latest `keepRecentTurns` assistant turns
 * and all `tool_use`/`tool_result` pairings intact without mutating inputs.
 */
export function pruneStaleToolResults(
  messages: PruneToolResultMessage[],
  options?: PruneStaleToolResultsOptions
): PruneStaleToolResultsResult {
  const keepRecentTurns = normalizeNonNegativeInt(
    options?.keepRecentTurns,
    DEFAULT_KEEP_RECENT_TURNS
  );
  const minPruneChars = normalizeNonNegativeInt(options?.minPruneChars, DEFAULT_MIN_PRUNE_CHARS);

  let cutoffIndex = messages.length;
  if (keepRecentTurns > 0) {
    let assistantTurnsSeen = 0;
    cutoffIndex = 0;
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i]?.role === "assistant") {
        assistantTurnsSeen += 1;
        if (assistantTurnsSeen >= keepRecentTurns) {
          cutoffIndex = i;
          break;
        }
      }
    }
  }

  const charsToFree = options?.charsToFree ?? Infinity;
  let prunedCount = 0;
  let charsSaved = 0;

  const nextMessages: PruneToolResultMessage[] = messages.map((msg, msgIndex) => {
    if (msgIndex >= cutoffIndex || msg.role !== "user" || !Array.isArray(msg.content)) {
      return msg;
    }

    let messageChanged = false;
    const nextBlocks = msg.content.map((block) => {
      if (!isPlainRecord(block)) return block;
      if (block["type"] !== "tool_result") return block;
      const rawContent = block["content"];
      if (typeof rawContent !== "string") return block;
      if (rawContent.length < minPruneChars || rawContent.startsWith(PRUNED_MARKER)) {
        return block;
      }
      if (charsSaved >= charsToFree) return block;

      const receipt = formatPrunedReceipt(rawContent);
      messageChanged = true;
      prunedCount += 1;
      charsSaved += Math.max(0, rawContent.length - receipt.length);
      return { ...block, content: receipt };
    });

    return messageChanged ? { ...msg, content: nextBlocks } : msg;
  });

  return {
    messages: nextMessages,
    prunedCount,
    charsSaved,
  };
}
