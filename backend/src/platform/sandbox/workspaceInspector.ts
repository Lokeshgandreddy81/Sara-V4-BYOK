import type { Workspace } from "./workspace.js";

/** What went wrong with a path. `outside` also covers a link that leads out of the folder. */
export type InspectProblem = "missing" | "outside" | "not_a_file" | "too_large";

export interface WorkspaceEntry {
  path: string;
  type: "file" | "folder";
  bytes: number;
}

interface Target {
  /** Relative to the folder. */
  path: string;
  /** Leaves out hidden files and folders, and what a build made. */
  skipHidden?: boolean;
}

export interface ReadRequest extends Target {
  op: "read";
  /** The first line, counted from 1. */
  offset: number;
  limit: number;
  maxChars: number;
  maxBytes: number;
}
export type ReadResult =
  | { problem: InspectProblem }
  | { kind: "folder"; entries: WorkspaceEntry[]; isCut: boolean }
  /** For a picture or a PDF, whose bytes the caller fetches. */
  | { kind: "media"; type: string; bytes: number }
  | { kind: "binary"; bytes: number }
  /** `isCut` when a line or the whole text was too long. */
  | { kind: "text"; lines: string[]; totalLines: number; isCut: boolean };

export interface ListRequest extends Target {
  op: "list";
  depth: number;
  limit: number;
}
export type ListResult =
  { problem: InspectProblem } | { entries: WorkspaceEntry[]; isCut: boolean };

export interface GrepRequest extends Target {
  op: "grep";
  pattern: string;
  /** Takes the pattern as plain text. */
  isLiteral?: boolean;
  ignoreCase?: boolean;
  /** Only files that match this glob, such as `*.ts` or `src/**`. */
  include?: string | undefined;
  /** Lines to show before and after each match. */
  context?: number;
  limit: number;
}
export type GrepResult =
  | { problem: InspectProblem | "bad_pattern" }
  | {
      /** `isMatch` is false for a line that is shown for context. */
      lines: Array<{ path: string; line: number; text: string; isMatch: boolean }>;
      matches: number;
      isCut: boolean;
    };

/**
 * Runs next to the files, as `node -e <script> <request>`: on this server, or in the chat's sandbox
 * at Vercel. On its own process, a pattern that never ends can be stopped, and the server goes on
 * working meanwhile. Follows no link out of the folder.
 */
const INSPECTOR_SCRIPT = String.raw`
const fs = require("node:fs");
const path = require("node:path");
const q = JSON.parse(process.argv[1]);
const MAX_ENTRIES = 50000;
const MAX_GREP_BYTES = 5 * 1024 * 1024;
const MAX_LINE = 2000;
const MAX_GREP_LINE = 400;
const SKIPPED = new Set([".git", "node_modules", ".sara-tool-outputs"]);
const BUILT = new Set([".next", "dist"]);
const MEDIA = [
  ["image/png", [0x89, 0x50, 0x4e, 0x47]],
  ["image/jpeg", [0xff, 0xd8, 0xff]],
  ["image/gif", [0x47, 0x49, 0x46, 0x38]],
  ["application/pdf", [0x25, 0x50, 0x44, 0x46]],
];

const answer = (value) => process.stdout.write(JSON.stringify(value));
const isSkipped = (name) =>
  SKIPPED.has(name) || (q.skipHidden && (name.startsWith(".") || BUILT.has(name)));
const cutLine = (line, max) => (line.length > max ? line.slice(0, max) + " […]" : line);
const typeOf = (bytes) => {
  const known = MEDIA.find(([, signature]) => signature.every((byte, i) => bytes[i] === byte));
  if (known) return known[0];
  const isWebp = bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP";
  return isWebp ? "image/webp" : undefined;
};
const isBinary = (bytes) => bytes.subarray(0, 8000).includes(0);
const linesOf = (bytes) => {
  const lines = bytes.toString("utf8").replace(/^\uFEFF/, "").split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  return lines;
};

let visited = 0;
let isCut = false;
/** Calls visit(entry) for everything below a folder, by name. Ends when it returns false. */
function walk(dir, prefix, depth, visit) {
  const children = fs.readdirSync(dir, { withFileTypes: true });
  children.sort((a, b) => (a.name < b.name ? -1 : 1));
  for (const child of children) {
    if (isSkipped(child.name) || (!child.isFile() && !child.isDirectory())) continue;
    if (++visited > MAX_ENTRIES) {
      isCut = true;
      return false;
    }
    const full = path.join(dir, child.name);
    const isFolder = child.isDirectory();
    const relative = prefix ? prefix + "/" + child.name : child.name;
    let bytes = 0;
    try {
      if (!isFolder) bytes = fs.statSync(full).size;
    } catch {
      continue;
    }
    if (visit({ path: relative, type: isFolder ? "folder" : "file", bytes }, full) === false) {
      return false;
    }
    if (!isFolder || depth <= 0) continue;
    try {
      if (walk(full, relative, depth - 1, visit) === false) return false;
    } catch {
      isCut = true;
    }
  }
}

function list(full, prefix, depth, limit) {
  const entries = [];
  walk(full, prefix, depth, (entry) => {
    if (entries.length >= limit) {
      isCut = true;
      return false;
    }
    entries.push(entry);
  });
  return entries;
}

function read(full, stat, prefix) {
  if (stat.isDirectory()) {
    const entries = list(full, prefix, 0, 500);
    return { kind: "folder", entries, isCut };
  }
  if (!stat.isFile()) return { problem: "not_a_file" };
  if (stat.size > q.maxBytes) return { problem: "too_large" };
  const bytes = fs.readFileSync(full);
  const type = typeOf(bytes);
  if (type) return { kind: "media", type, bytes: stat.size };
  if (isBinary(bytes)) return { kind: "binary", bytes: stat.size };
  const all = linesOf(bytes);
  const lines = [];
  let room = q.maxChars;
  let cutShort = false;
  for (const line of all.slice(q.offset - 1, q.offset - 1 + q.limit)) {
    const text = cutLine(line, MAX_LINE);
    if (text.length > room) {
      cutShort = true;
      break;
    }
    if (text !== line) cutShort = true;
    room -= text.length + 1;
    lines.push(text);
  }
  return { kind: "text", lines, totalLines: all.length, isCut: cutShort };
}

/** A glob as a regular expression. Without a slash it is about the name, in any folder. */
function globToRegExp(glob) {
  const wildcards = { "**/": "(?:.*/)?", "**": ".*", "*": "[^/]*", "?": "[^/]" };
  let open = 0;
  const source = glob
    .replace(/^\.?\//, "")
    .replace(/\*\*\/|\*\*|[*?{},]|[.+^$()|[\]\\]/g, (token) => {
      if (token === "{") return open++, "(?:";
      if (token === "}" && open > 0) return open--, ")";
      if (token === ",") return open > 0 ? "|" : ",";
      return wildcards[token] || "\\" + token;
    });
  return new RegExp("^" + (glob.includes("/") ? "" : "(?:.*/)?") + source + "$");
}

function grep(full, stat, prefix) {
  let pattern;
  let include;
  try {
    const source = q.isLiteral ? q.pattern.replace(/[.*+?^{}$()|[\]\\]/g, "\\$&") : q.pattern;
    pattern = new RegExp(source, q.ignoreCase ? "iu" : "u");
  } catch {
    try {
      pattern = new RegExp(q.pattern, q.ignoreCase ? "i" : "");
    } catch {
      return { problem: "bad_pattern" };
    }
  }
  try {
    include = q.include ? globToRegExp(q.include) : undefined;
  } catch {
    return { problem: "bad_pattern" };
  }
  const found = [];
  const context = q.context || 0;
  let matches = 0;
  const search = (file, relative, size) => {
    if (include && !include.test(relative)) return;
    if (size > MAX_GREP_BYTES) {
      isCut = true;
      return;
    }
    let bytes;
    try {
      bytes = fs.readFileSync(file);
    } catch {
      return;
    }
    if (isBinary(bytes)) return;
    const lines = linesOf(bytes);
    let shown = -1;
    for (let i = 0; i < lines.length; i += 1) {
      if (!pattern.test(lines[i])) continue;
      if (matches >= q.limit) {
        isCut = true;
        return false;
      }
      matches += 1;
      for (let n = Math.max(shown + 1, i - context); n <= Math.min(lines.length - 1, i + context); n += 1) {
        const text = cutLine(lines[n], MAX_GREP_LINE);
        found.push({ path: relative, line: n + 1, text, isMatch: n === i || pattern.test(lines[n]) });
        shown = n;
      }
    }
  };
  if (stat.isFile()) search(full, prefix, stat.size);
  else {
    walk(full, prefix, 64, (entry, file) =>
      entry.type === "file" ? search(file, entry.path, entry.bytes) : undefined
    );
  }
  return { lines: found, matches, isCut };
}

function inspect() {
  if (!fs.existsSync(q.root)) return { problem: "missing" };
  const root = fs.realpathSync(q.root);
  const isInside = (target) => {
    const relative = path.relative(root, target);
    return relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative);
  };
  let full = path.resolve(root, q.path);
  if (!isInside(full)) return { problem: "outside" };
  const relative = path.relative(root, full).split(path.sep).join("/");
  try {
    full = fs.realpathSync(full);
  } catch {
    return { problem: "missing" };
  }
  if (!isInside(full)) return { problem: "outside" };
  // Also a link with another name does not show what is left out.
  const parts = path.relative(root, full).split(path.sep).filter(Boolean);
  if (q.skipHidden && parts[0] !== ".sara-tool-outputs" && parts.some(isSkipped)) {
    return { problem: "missing" };
  }
  const stat = fs.statSync(full);
  if (q.op === "read") return read(full, stat, relative);
  if (q.op === "grep") return grep(full, stat, relative);
  if (!stat.isDirectory()) return { problem: "not_a_file" };
  const entries = list(full, relative, q.depth, q.limit);
  return { entries, isCut };
}
answer(inspect());
`;

const INSPECTION_TIME_MS = 15_000;

/** Looks at files of a chat without changing any. `area` is where the path begins. */
export function inspect(
  workspace: Workspace,
  request: ReadRequest,
  options?: InspectOptions
): Promise<ReadResult>;
export function inspect(
  workspace: Workspace,
  request: ListRequest,
  options?: InspectOptions
): Promise<ListResult>;
export function inspect(
  workspace: Workspace,
  request: GrepRequest,
  options?: InspectOptions
): Promise<GrepResult>;
export async function inspect(
  workspace: Workspace,
  request: ReadRequest | ListRequest | GrepRequest,
  { area = "workspace", signal }: InspectOptions = {}
): Promise<unknown> {
  const argument = JSON.stringify({ ...request, root: workspace.roots[area] });
  return JSON.parse(
    await workspace.runScript(INSPECTOR_SCRIPT, argument, { timeoutMs: INSPECTION_TIME_MS, signal })
  );
}

/** Characters that mean something in a pattern, so that the same text may not be found with it. */
const HAS_PATTERN_SYNTAX = /[\\^$.|?*+()[\]{}]/;

/**
 * Searches for a pattern, and for the same text as it is when the pattern is not valid or finds
 * nothing: models often search for code such as `items[0]` without escaping it.
 */
export async function searchText(
  workspace: Workspace,
  request: GrepRequest,
  options?: InspectOptions
): Promise<GrepResult & { wasLiteral: boolean }> {
  if (!request.isLiteral) {
    const found = await inspect(workspace, request, options);
    const isBad = "problem" in found && found.problem === "bad_pattern";
    const isEmpty = !("problem" in found) && found.matches === 0;
    if (!isBad && !(isEmpty && HAS_PATTERN_SYNTAX.test(request.pattern))) {
      return { ...found, wasLiteral: false };
    }
  }
  return {
    ...(await inspect(workspace, { ...request, isLiteral: true }, options)),
    wasLiteral: true,
  };
}

interface InspectOptions {
  area?: "workspace" | "skills";
  signal?: AbortSignal | undefined;
}
