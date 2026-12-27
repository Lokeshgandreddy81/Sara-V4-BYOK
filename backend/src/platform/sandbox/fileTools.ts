import fs from "node:fs/promises";
import path from "node:path";
import { readPdfText } from "../pdf/pdfText.js";
import { storeGeneratedFile } from "../storage/supabaseStorage.js";
import { applyHunks, parsePatch } from "./patchFormat.js";
import {
  MAX_READ_BYTES,
  SandboxSecurityError,
  compileGlobMatcher,
  filterAndFormatGlobMatches,
  normalizeGlobMaxResults,
  type SandboxPaths,
} from "./sandboxManager.js";
import { applyEdits, numberLines, showChanges, type TextEdit } from "./textEdits.js";
import { MAX_IMAGE_BYTES, type ToolImage } from "./toolImage.js";
import type { Workspace } from "./workspace.js";
import { inspect, searchText, type GrepResult, type InspectProblem } from "./workspaceInspector.js";

export interface FileToolResult {
  content: string;
  isError?: boolean;
  images?: ToolImage[];
}

export interface FileToolContext {
  workspace: Workspace;
  conversationId: string;
  userId?: string | null | undefined;
  signal?: AbortSignal | undefined;
  /** Where files for the user go when they are kept on this server. */
  attachmentsDir?: SandboxPaths["attachmentsDir"] | undefined;
}

type FileTool = (
  input: Record<string, unknown>,
  context: FileToolContext
) => Promise<FileToolResult>;

/** A longer text is given in parts, so that it is never cut in the middle or saved a second time. */
const MAX_READ_LINES = 2_000;
const MAX_READ_CHARS = 48_000;
const MAX_PDF_CHARS = 1_000_000;
const DEFAULT_GREP_RESULTS = 100;
const MAX_GREP_RESULTS = 500;
const MAX_CONTEXT_LINES = 10;

const failed = (reason: string): FileToolResult => ({ content: `Error: ${reason}`, isError: true });

const PROBLEMS: Record<InspectProblem, (filePath: string) => string> = {
  missing: (filePath) => `File not found: ${filePath}`,
  outside: () => "Symlink escape from workspace detected.",
  not_a_file: (filePath) => `Path is not a file: ${filePath}`,
  too_large: (filePath) =>
    `File exceeds maximum readable size of 5MB: ${filePath}. Look at a part of it with Grep or Bash.`,
};

function textOf(input: Record<string, unknown>, ...names: string[]): string | undefined {
  for (const name of names) if (typeof input[name] === "string") return input[name];
  return undefined;
}

/** A whole number from the input, or the fallback without one. Throws on anything else. */
function countOf(
  input: Record<string, unknown>,
  name: string,
  fallback: number,
  max = Number.MAX_SAFE_INTEGER
): number {
  const value = input[name];
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error(`${name} must be a non-negative number.`);
  }
  return Math.min(max, Math.floor(value));
}

const formatSize = (bytes: number) =>
  bytes < 1_000 ? `${bytes} bytes` : `${(bytes / 1_000).toFixed(bytes < 10_000 ? 1 : 0)} KB`;

function describeLines(lines: string[], from: number, total: number, isCut: boolean): string {
  if (total === 0) return "[This file is empty.]";
  if (lines.length === 0) {
    return from > total
      ? `[This file has only ${total} lines.]`
      : `[Line ${from} is too long to show. Use Bash to look at a part of it.]`;
  }
  const to = from + lines.length - 1;
  const notes = [
    from > 1 || to < total ? `Lines ${from}–${to} of ${total}.` : "",
    to < total ? `Read on with offset ${to + 1}.` : "",
    isCut && to === total ? "Very long lines are cut." : "",
  ].filter(Boolean);
  return numberLines(lines, from) + (notes.length > 0 ? `\n[${notes.join(" ")}]` : "");
}

/** The text of a PDF, page by page. None when its pages hold no text, as in a scan. */
export async function readPdfLines(bytes: Buffer, signal?: AbortSignal): Promise<string[]> {
  const { pages, pageCount } = await readPdfText(bytes, {
    maxChars: MAX_PDF_CHARS,
    signal: signal ?? new AbortController().signal,
  });
  if (!pages.some((page) => page.trim())) return [];
  return pages.flatMap((page, index) => [
    `--- Page ${index + 1} of ${pageCount} ---`,
    ...page.split(/\r?\n/),
  ]);
}

const read: FileTool = async (input, { workspace, signal }) => {
  const rawPath = textOf(input, "path") ?? "";
  const { area, path: filePath } = workspace.locate(rawPath);
  const offset = Math.max(1, countOf(input, "offset", 1));
  const limit = Math.max(1, countOf(input, "limit", MAX_READ_LINES, MAX_READ_LINES));
  const found = await inspect(
    workspace,
    {
      op: "read",
      path: filePath,
      offset,
      limit,
      maxChars: MAX_READ_CHARS,
      maxBytes: MAX_READ_BYTES,
    },
    { area, signal }
  );
  if ("problem" in found) {
    // A chat without files has no folder yet.
    if (filePath === "." && found.problem === "missing") return { content: "(Empty folder)" };
    return failed(PROBLEMS[found.problem](rawPath));
  }
  if (found.kind === "text") {
    return { content: describeLines(found.lines, offset, found.totalLines, found.isCut) };
  }
  if (found.kind === "folder") {
    const rows = found.entries.map(({ path: entry, type, bytes }) =>
      type === "folder"
        ? `${path.posix.basename(entry)}/`
        : `${path.posix.basename(entry)} (${formatSize(bytes)})`
    );
    const more = found.isCut ? "\n[There is more. Use Glob to find the rest.]" : "";
    return { content: rows.length > 0 ? rows.join("\n") + more : "(Empty folder)" };
  }
  if (found.kind === "binary") {
    return failed(
      `${rawPath} is not a text file (${formatSize(found.bytes)}). Use Bash with a program that reads this kind of file.`
    );
  }
  const bytes = await workspace.read(filePath, area);
  if (!bytes) return failed(PROBLEMS.missing(rawPath));
  if (found.type === "application/pdf") {
    const lines = await readPdfLines(bytes, signal);
    if (lines.length === 0) {
      return failed(`${rawPath} has no text on its pages, so it is probably a scan.`);
    }
    const shown: string[] = [];
    let room = MAX_READ_CHARS;
    for (const line of lines.slice(offset - 1, offset - 1 + limit)) {
      room -= line.length + 1;
      if (room < 0) break;
      shown.push(line);
    }
    return { content: describeLines(shown, offset, lines.length, false) };
  }
  if (found.bytes > MAX_IMAGE_BYTES) {
    return failed(
      `${rawPath} is too large to look at (${formatSize(found.bytes)}). Make a smaller copy with Bash first.`
    );
  }
  return {
    content: `[Picture ${rawPath}, ${formatSize(found.bytes)}]`,
    images: [{ mimeType: found.type, base64Data: bytes.toString("base64") }],
  };
};

/** Where a file that may be changed is. Throws for the skills, which are read-only. */
function writable(rawPath: string | undefined, workspace: Workspace): string {
  if (!rawPath) throw new SandboxSecurityError("Invalid empty file path.");
  const { area, path: filePath } = workspace.locate(rawPath);
  if (area === "skills") {
    throw new SandboxSecurityError("/mnt/skills is mounted read-only and cannot be modified.");
  }
  if (filePath === ".") throw new SandboxSecurityError(`Path is not a file: ${rawPath}`);
  return filePath;
}

const write: FileTool = async (input, { workspace }) => {
  const rawPath = textOf(input, "path");
  const filePath = writable(rawPath, workspace);
  const content = textOf(input, "content") ?? "";
  await workspace.write(filePath, content);
  return {
    content: `Successfully wrote ${Buffer.byteLength(content, "utf8")} bytes to ${rawPath}`,
  };
};

/** The text of a file that is about to be changed. Throws with a reason for the model. */
async function editableText(
  rawPath: string,
  { workspace, signal }: FileToolContext
): Promise<string> {
  const filePath = writable(rawPath, workspace);
  const found = await inspect(
    workspace,
    { op: "read", path: filePath, offset: 1, limit: 0, maxChars: 0, maxBytes: MAX_READ_BYTES },
    { signal }
  );
  if ("problem" in found) throw new Error(PROBLEMS[found.problem](rawPath));
  if (found.kind !== "text") throw new Error(PROBLEMS.not_a_file(rawPath));
  const bytes = await workspace.read(filePath);
  if (!bytes) throw new Error(PROBLEMS.missing(rawPath));
  return bytes.toString("utf8");
}

function editsOf(input: Record<string, unknown>): TextEdit[] {
  const list =
    Array.isArray(input["edits"]) && input["edits"].length > 0 ? input["edits"] : [input];
  return list.map((raw: unknown) => {
    const edit = (raw ?? {}) as Record<string, unknown>;
    const oldString = textOf(edit, "oldString", "old_string");
    const newString = textOf(edit, "newString", "new_string");
    if (!oldString) throw new Error("oldString must be a non-empty string.");
    if (newString === undefined) throw new Error("newString is required.");
    const replaceAll = edit["replaceAll"] === true || edit["replace_all"] === true;
    return { oldString, newString, replaceAll };
  });
}

const edit: FileTool = async (input, context) => {
  const rawPath = textOf(input, "path") ?? "";
  const filePath = writable(rawPath, context.workspace);
  const edits = editsOf(input);
  const original = await editableText(rawPath, context);
  const result = applyEdits(rawPath, original, edits);
  if ("error" in result) return { content: result.error, isError: true };
  await context.workspace.write(filePath, result.text);
  const delta = Buffer.byteLength(result.text, "utf8") - Buffer.byteLength(original, "utf8");
  const summary = `Successfully updated ${rawPath} (${result.count} ${result.count === 1 ? "replacement" : "replacements"}, ${delta > 0 ? "+" : ""}${delta} bytes)`;
  return { content: `${summary}\n${showChanges(result.text, result.changes)}` };
};

const applyPatch: FileTool = async (input, context) => {
  const { workspace } = context;
  const steps = parsePatch(textOf(input, "patch", "input") ?? "");
  // Everything is worked out before the first file is touched, so a patch is made whole or not.
  const texts = new Map<string, string | null>();
  const report: string[] = [];
  const current = async (rawPath: string) => {
    const known = texts.get(writable(rawPath, workspace));
    if (known === null) throw new Error(PROBLEMS.missing(rawPath));
    return known ?? editableText(rawPath, context);
  };
  const exists = async (rawPath: string) => {
    const known = texts.get(writable(rawPath, workspace));
    return known === undefined
      ? Boolean(await workspace.read(writable(rawPath, workspace)))
      : known !== null;
  };
  for (const step of steps) {
    const filePath = writable(step.path, workspace);
    if (step.kind === "add") {
      if (await exists(step.path)) {
        throw new Error(`${step.path} exists already. Change it with '*** Update File:'.`);
      }
      texts.set(filePath, step.content);
      report.push(`A ${step.path}`);
    } else if (step.kind === "delete") {
      if (!(await exists(step.path))) throw new Error(PROBLEMS.missing(step.path));
      texts.set(filePath, null);
      report.push(`D ${step.path}`);
    } else {
      const { text, changes } = applyHunks(step.path, await current(step.path), step.hunks);
      if (step.moveTo) texts.set(filePath, null);
      texts.set(writable(step.moveTo ?? step.path, workspace), text);
      const name = step.moveTo ? `${step.path} → ${step.moveTo}` : step.path;
      report.push([`M ${name}`, showChanges(text, changes)].filter(Boolean).join("\n"));
    }
  }
  for (const [filePath, text] of texts) {
    if (text !== null) await workspace.write(filePath, text);
    else if (await workspace.read(filePath)) await workspace.remove(filePath);
  }
  return { content: `Patch applied.\n${report.join("\n")}` };
};

const glob: FileTool = async (input, { workspace, signal }) => {
  const cap = normalizeGlobMaxResults((input["maxResults"] as number | null) ?? undefined);
  if ("error" in cap) return { content: cap.error, isError: true };
  const compiled = compileGlobMatcher(textOf(input, "pattern") ?? "");
  if ("error" in compiled) return { content: compiled.error, isError: true };
  const found = await inspect(
    workspace,
    { op: "list", path: ".", depth: 64, limit: 50_000 },
    { signal }
  );
  const files = "problem" in found ? [] : found.entries.filter(({ type }) => type === "file");
  return {
    content: filterAndFormatGlobMatches(
      files.map((file) => file.path),
      compiled.matcher,
      cap.maxResults
    ),
  };
};

/** What a search found, as `path:line: text`. Lines around a match have dashes instead. */
export function formatMatches(
  found: Extract<GrepResult, { matches: number }>,
  hasContext: boolean
) {
  const rows: string[] = [];
  let last: { path: string; line: number } | undefined;
  for (const { path: file, line, text, isMatch } of found.lines) {
    const follows = last?.path === file && last.line === line - 1;
    if (hasContext && last && !follows) rows.push("--");
    rows.push(isMatch ? `${file}:${line}: ${text}` : `${file}-${line}- ${text}`);
    last = { path: file, line };
  }
  return rows.join("\n");
}

const grep: FileTool = async (input, { workspace, signal }) => {
  const pattern = textOf(input, "pattern") ?? "";
  if (!pattern) return failed("pattern must be a non-empty string.");
  const { area, path: target } = workspace.locate(textOf(input, "path") || ".");
  const limit = Math.max(1, countOf(input, "maxResults", DEFAULT_GREP_RESULTS, MAX_GREP_RESULTS));
  const context = countOf(input, "context", 0, MAX_CONTEXT_LINES);
  const isLiteral = input["literal"] === true;
  const found = await searchText(
    workspace,
    {
      op: "grep",
      path: target,
      pattern,
      isLiteral,
      ignoreCase: input["ignoreCase"] === true,
      include: textOf(input, "include"),
      context,
      limit,
    },
    { area, signal }
  );
  if ("problem" in found) {
    if (target === "." && found.problem === "missing") return { content: "(No matches)" };
    return failed(
      found.problem === "bad_pattern"
        ? "include is not a valid glob."
        : PROBLEMS[found.problem](textOf(input, "path") ?? ".")
    );
  }
  const notes = [
    found.wasLiteral && !isLiteral && found.matches > 0
      ? "Found as plain text, not as a regular expression."
      : "",
    found.isCut
      ? `There ${found.matches >= limit ? "are more matches" : "may be more matches in very large files"}. Narrow the search with path or include.`
      : "",
  ].filter(Boolean);
  const note = notes.length > 0 ? `\n[${notes.join(" ")}]` : "";
  return { content: (formatMatches(found, context > 0) || "(No matches)") + note };
};

const sendUserFile: FileTool = async (
  input,
  { workspace, conversationId, userId, attachmentsDir }
) => {
  const rawPath = textOf(input, "path") ?? "";
  const filePath = writable(rawPath, workspace);
  const bytes = await workspace.read(filePath);
  if (!bytes) return failed(`File not found in workspace: ${rawPath}`);
  const fileName = path.posix.basename(filePath);
  let key = fileName;
  if (attachmentsDir) {
    await fs.mkdir(attachmentsDir, { recursive: true });
    await fs.writeFile(path.join(attachmentsDir, fileName), bytes);
  } else {
    if (!userId) return failed("Cannot attach a file without an authenticated user.");
    key = (await storeGeneratedFile({ userId, conversationId, fileName, bytes })).objectKey;
  }
  const title = textOf(input, "title")?.trim().slice(0, 120) || fileName;
  const url = `/api/conversations/${encodeURIComponent(conversationId)}/files/${encodeURIComponent(key)}`;
  // A bracket in the title would end the link early.
  const link = `[${title.replace(/[[\]\n]/g, " ")}](${url.replace(/[()]/g, (mark) => (mark === "(" ? "%28" : "%29"))})`;
  const isPicture = /\.(png|jpe?g|gif|webp|svg)$/i.test(fileName);
  return {
    content: `The user can open ${fileName} (${formatSize(bytes.byteLength)}) where you write this line in your answer:\n${isPicture ? "!" : ""}${link}`,
  };
};

const FILE_TOOLS: Record<string, FileTool> = {
  Read: read,
  Write: write,
  Edit: edit,
  ApplyPatch: applyPatch,
  Glob: glob,
  Grep: grep,
  SendUserFile: sendUserFile,
};

/** Runs one of the tools for files. Undefined for any other tool. */
export async function runFileTool(
  toolName: string,
  input: Record<string, unknown>,
  context: FileToolContext
): Promise<FileToolResult | undefined> {
  const tool = Object.hasOwn(FILE_TOOLS, toolName) ? FILE_TOOLS[toolName] : undefined;
  if (!tool) return undefined;
  try {
    return await tool(input, context);
  } catch (error) {
    if (context.signal?.aborted) return failed("Tool execution was cancelled.");
    return failed(error instanceof Error ? error.message : String(error));
  }
}
