import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { CapabilityId } from "@charan-interiors/contracts";
import {
  SandboxSecurityError,
  getSandboxBaseDir,
  type SandboxPaths,
} from "../../../platform/sandbox/sandboxManager.js";
import { formatMatches, readPdfLines } from "../../../platform/sandbox/fileTools.js";
import { canShowImage, type ToolImage } from "../../../platform/sandbox/toolImage.js";
import {
  localWorkspace,
  workspaceAt,
  type Workspace,
} from "../../../platform/sandbox/workspace.js";
import {
  inspect,
  searchText,
  type InspectProblem,
} from "../../../platform/sandbox/workspaceInspector.js";

export type SwarmToolStatus = "ok" | "empty" | "failed" | "aborted";
export type SafeToolErrorCode =
  | "path_outside_sandbox"
  | "binary_file"
  | "file_too_large"
  | "invalid_arguments"
  | "not_found"
  | "capability_denied"
  | "tool_timeout"
  | "tool_aborted"
  | "io_error"
  | "remote_error";

export interface SwarmToolContext {
  signal: AbortSignal;
  runId: string;
  slotIndex: number;
  maxOutputChars: number;
  /** Shows the model a picture along with the result. Absent where nothing can. */
  showImage?: ((image: ToolImage) => void) | undefined;
}

export interface SwarmToolExecutionResult {
  status: SwarmToolStatus;
  sourceLabel: string;
  excerpt: string;
  errorCode?: SafeToolErrorCode;
  truncated?: boolean;
}

export interface SwarmToolDefinition {
  name: string;
  capabilityId: CapabilityId;
  /**
   * Read-only tools may share one execution and a cached result across specialists. Others (a
   * connector that can change data) run once per approved call.
   */
  readOnly: boolean;
  /** Overrides the session's per-tool timeout (remote connectors are slower than local reads). */
  timeoutMs?: number;
  /** Overrides how much of a result the caller reads, for tools that return whole texts. */
  maxOutputChars?: number;
  /** Not in the model's tool list, which has no room for it. The model finds it by searching. */
  isUnlisted?: boolean;
  /** Activity line shown while the tool runs. */
  activityLabel?: (input: Record<string, unknown>) => string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute: (
    input: Record<string, unknown>,
    ctx: SwarmToolContext
  ) => Promise<SwarmToolExecutionResult>;
}

export interface WorkspaceManifestEntry {
  path: string;
  type: "file" | "dir";
  bytes: number;
}

export interface WorkspacePreflight {
  availableCapabilities: CapabilityId[];
  manifest: WorkspaceManifestEntry[];
  fileCountBucket: "0" | "1-5" | "6-30" | "31+";
  truncated: boolean;
}

export function isWorkspaceToolsFeatureEnabled(
  setting = process.env["SWARM_WORKSPACE_TOOLS_ENABLED"]
): boolean {
  return setting?.trim().toLowerCase() === "true";
}

const MAX_READ_BYTES = 5 * 1024 * 1024;
/** How much of the files one call returns. A longer text is read in parts. */
export const MAX_FILE_OUTPUT_CHARS = 24_000;
const MAX_READ_LINES = 1_000;
const DEFAULT_READ_LINES = 400;
const MAX_LIST_DEPTH = 8;
const MAX_LIST_ENTRIES = 500;
const MAX_SEARCH_MATCHES = 200;
const DEFAULT_SEARCH_MATCHES = 50;
const MAX_CONTEXT_LINES = 5;
const IGNORED_NAMES = new Set([".git", "node_modules", ".next", "dist"]);

function isAbortError(error: unknown): boolean {
  return error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError");
}

function getFsErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) return undefined;
  return typeof error.code === "string" ? error.code : undefined;
}

function errorCode(error: unknown): SafeToolErrorCode {
  if (isAbortError(error)) return "tool_aborted";
  if (getFsErrorCode(error) === "ENOENT" || getFsErrorCode(error) === "ENOTDIR") return "not_found";
  if (error instanceof SandboxSecurityError) return "path_outside_sandbox";
  if (error instanceof Error && error.message === "path_outside_sandbox")
    return "path_outside_sandbox";
  if (error instanceof Error && error.message === "not_found") return "not_found";
  return "io_error";
}

function resultForError(error: unknown, label: string): SwarmToolExecutionResult {
  const code = errorCode(error);
  return {
    status: code === "tool_aborted" || code === "tool_timeout" ? "aborted" : "failed",
    sourceLabel: label,
    excerpt: "",
    errorCode: code,
  };
}

function cleanRelative(raw: unknown): string {
  if (raw === undefined || raw === "") return ".";
  // eslint-disable-next-line no-control-regex -- Reject ASCII control bytes in untrusted paths.
  if (typeof raw !== "string" || raw.includes("\0") || /[\x01-\x1f]/.test(raw)) {
    throw new Error("path_outside_sandbox");
  }
  const normalized = path.posix.normalize(raw.replace(/\\/g, "/"));
  if (normalized.startsWith("/") || normalized === ".." || normalized.startsWith("../")) {
    throw new Error("path_outside_sandbox");
  }
  if (normalized.split("/").some((part) => part && isIgnoredName(part)))
    throw new Error("not_found");
  return normalized;
}

export function workspaceToolActivityLabel(
  toolName: string,
  input: Record<string, unknown>
): string {
  if (toolName === "list_files") return "Listing workspace files";
  if (toolName === "search_files") return "Searching workspace";
  if (toolName === "read_file") {
    try {
      const relativePath = cleanRelative(input.path);
      if (relativePath === ".") return "Reading workspace files";
      const safePath = relativePath.length > 72 ? `${relativePath.slice(0, 69)}…` : relativePath;
      return `Reading ${safePath}`;
    } catch {
      return "Reading workspace files";
    }
  }
  return "Checking workspace files";
}

function isIgnoredName(name: string): boolean {
  return (
    (name !== "." && name.startsWith(".")) ||
    IGNORED_NAMES.has(name) ||
    name.toLowerCase().startsWith(".env")
  );
}

function boundedText(text: string, cap: number): string {
  const safeCap = Number.isFinite(cap) ? Math.max(0, Math.floor(cap)) : 0;
  if (text.length <= safeCap) return text;
  if (safeCap === 0) return "";
  return `${text.slice(0, safeCap - 1)}…`;
}

/** A path from a model. The inspector finds out whether it leads out of the workspace. */
function requestedPath(raw: unknown): string {
  if (raw === undefined || raw === "") return ".";
  // eslint-disable-next-line no-control-regex -- Reject ASCII control bytes in untrusted paths.
  if (typeof raw !== "string" || /[\x00-\x1f]/.test(raw)) throw new Error("path_outside_sandbox");
  return path.posix.normalize(raw.replace(/\\/g, "/"));
}

function countIn(raw: unknown, fallback: number, max: number, min = 1): number {
  const value = typeof raw === "number" && Number.isFinite(raw) ? Math.floor(raw) : fallback;
  return Math.min(max, Math.max(min, value));
}

const PROBLEM_CODES: Record<InspectProblem | "bad_pattern", SafeToolErrorCode> = {
  missing: "not_found",
  outside: "path_outside_sandbox",
  not_a_file: "not_found",
  too_large: "file_too_large",
  bad_pattern: "invalid_arguments",
};

type WorkspaceReader = (
  workspace: Workspace,
  input: Record<string, unknown>,
  ctx: SwarmToolContext
) => Promise<SwarmToolExecutionResult>;

const failure = (sourceLabel: string, errorCode: SafeToolErrorCode): SwarmToolExecutionResult => ({
  status: "failed",
  sourceLabel,
  excerpt: "",
  errorCode,
});

const outputCapOf = (ctx: SwarmToolContext) => Math.min(ctx.maxOutputChars, MAX_FILE_OUTPUT_CHARS);

const listFiles: WorkspaceReader = async (workspace, input, ctx) => {
  const target = requestedPath(input.path);
  const depth = countIn(input.maxDepth, 2, MAX_LIST_DEPTH, 0);
  const limit = countIn(input.limit, 100, MAX_LIST_ENTRIES);
  const found = await inspect(
    workspace,
    { op: "list", path: target, depth, limit, skipHidden: true },
    { signal: ctx.signal }
  );
  if ("problem" in found) return failure(target, PROBLEM_CODES[found.problem]);
  const isDeeper = found.entries.some(
    ({ path: entry, type }) =>
      type === "folder" && path.posix.relative(target, entry).split("/").length > depth
  );
  const rows = found.entries.map(({ path: entry, type, bytes }) =>
    type === "folder" ? `dir\t0\t${entry}` : `file\t${bytes}\t${entry}`
  );
  const isTruncated = found.isCut || isDeeper;
  const body = rows.join("\n") + (isTruncated ? "\n[truncated]" : "");
  const cap = outputCapOf(ctx);
  return {
    status: rows.length ? "ok" : "empty",
    sourceLabel: target,
    excerpt: boundedText(body, cap),
    truncated: isTruncated || body.length > cap,
  };
};

const readFileLines: WorkspaceReader = async (workspace, input, ctx) => {
  const target = requestedPath(input.path);
  const startLine = countIn(input.startLine, 1, Number.MAX_SAFE_INTEGER);
  const limit = countIn(input.maxLines, DEFAULT_READ_LINES, MAX_READ_LINES);
  const cap = outputCapOf(ctx);
  const found = await inspect(
    workspace,
    {
      op: "read",
      path: target,
      offset: startLine,
      limit,
      // Leaves room for the numbers.
      maxChars: Math.max(2_000, Math.floor(cap * 0.8)),
      maxBytes: MAX_READ_BYTES,
      skipHidden: true,
    },
    { signal: ctx.signal }
  );
  if ("problem" in found) return failure(target, PROBLEM_CODES[found.problem]);
  if (found.kind === "folder") return failure(target, "not_found");
  if (found.kind === "binary") return failure(target, "binary_file");
  let text = found.kind === "text" ? found : undefined;
  if (found.kind === "media") {
    const bytes = await workspace.read(target);
    if (!bytes) return failure(target, "not_found");
    if (found.type !== "application/pdf") {
      const image = { mimeType: found.type, base64Data: bytes.toString("base64") };
      if (!ctx.showImage) return failure(target, "binary_file");
      if (!canShowImage(image)) return failure(target, "file_too_large");
      ctx.showImage(image);
      return { status: "ok", sourceLabel: target, excerpt: "[Picture]" };
    }
    const pdf = await readPdfLines(bytes, ctx.signal);
    // A scan has no text to read.
    if (pdf.length === 0) return failure(target, "binary_file");
    const lines = pdf.slice(startLine - 1, startLine - 1 + limit);
    text = { kind: "text", lines, totalLines: pdf.length, isCut: false };
  }
  const { lines, totalLines, isCut } = text!;
  const numbered: string[] = [];
  // Leaves room for the note that there is more.
  let room = cap - 100;
  for (const [index, line] of lines.entries()) {
    const row = `L${startLine + index}: ${line}`;
    room -= row.length + 1;
    if (room < 0 && index > 0) break;
    numbered.push(row);
  }
  const nextLine = startLine + numbered.length;
  const isMore = numbered.length > 0 && nextLine <= totalLines;
  const body = [
    ...numbered,
    ...(isMore ? [`[${totalLines} lines in all. Read on with startLine ${nextLine}.]`] : []),
  ].join("\n");
  return {
    status: body ? "ok" : "empty",
    sourceLabel: target,
    excerpt: boundedText(body, cap),
    truncated: isMore || isCut || body.length > cap,
  };
};

const searchFiles: WorkspaceReader = async (workspace, input, ctx) => {
  const target = requestedPath(input.path);
  const query = typeof input.query === "string" ? input.query : "";
  if (!query.trim()) return failure(target, "invalid_arguments");
  const limit = countIn(input.maxMatches, DEFAULT_SEARCH_MATCHES, MAX_SEARCH_MATCHES);
  const context = countIn(input.context, 0, MAX_CONTEXT_LINES, 0);
  const found = await searchText(
    workspace,
    {
      op: "grep",
      path: target,
      pattern: query,
      ignoreCase: input.caseSensitive !== true,
      include: typeof input.include === "string" && input.include ? input.include : undefined,
      context,
      limit,
      skipHidden: true,
    },
    { signal: ctx.signal }
  );
  if ("problem" in found) return failure(target, PROBLEM_CODES[found.problem]);
  const body = formatMatches(found, context > 0);
  const cap = outputCapOf(ctx);
  return {
    status: found.matches ? "ok" : "empty",
    sourceLabel: target,
    excerpt: boundedText(body, cap),
    truncated: found.isCut || body.length > cap,
  };
};

/** Whether a workspace has any file that a specialist may read. */
export async function hasReadableFile(workspaceDir: string): Promise<boolean> {
  const workspace = await workspaceAt(workspaceDir);
  if (!workspace) return false;
  const found = await inspect(workspace, {
    op: "list",
    path: ".",
    depth: MAX_LIST_DEPTH,
    limit: 2_000,
    skipHidden: true,
  }).catch(() => undefined);
  return Boolean(
    found && !("problem" in found) && found.entries.some(({ type }) => type === "file")
  );
}

export function createWorkspaceFileTools(
  conversationId: string,
  overridePaths?: Partial<SandboxPaths>
): {
  paths: SandboxPaths;
  tools: SwarmToolDefinition[];
  preflight: (signal?: AbortSignal) => Promise<WorkspacePreflight>;
} {
  const baseDir = overridePaths?.baseDir ?? getSandboxBaseDir(conversationId);
  const paths: SandboxPaths = {
    baseDir,
    workspaceDir: overridePaths?.workspaceDir ?? path.join(baseDir, "workspace"),
    skillsMountDir: overridePaths?.skillsMountDir ?? path.join(baseDir, "mnt", "skills"),
    attachmentsDir: overridePaths?.attachmentsDir ?? path.join(baseDir, "attachments"),
  };
  const using =
    (reader: WorkspaceReader): SwarmToolDefinition["execute"] =>
    async (input, ctx) => {
      const label = typeof input.path === "string" && input.path ? input.path : ".";
      try {
        ctx.signal.throwIfAborted();
        const workspace = await workspaceAt(paths.workspaceDir);
        return workspace ? await reader(workspace, input, ctx) : failure(label, "not_found");
      } catch (error) {
        return resultForError(ctx.signal.aborted ? ctx.signal.reason : error, label);
      }
    };

  const tools: SwarmToolDefinition[] = [
    {
      name: "list_files",
      capabilityId: "workspace_files",
      readOnly: true,
      description:
        "List readable workspace files and directories. Hidden files and secret/build directories are excluded.",
      inputSchema: {
        type: "object",
        properties: {
          path: { type: "string" },
          maxDepth: { type: "integer", minimum: 0, maximum: MAX_LIST_DEPTH },
          limit: { type: "integer", minimum: 1, maximum: MAX_LIST_ENTRIES },
        },
      },
      execute: using(listFiles),
    },
    {
      name: "read_file",
      capabilityId: "workspace_files",
      readOnly: true,
      description: `Read a workspace file with line numbers, up to ${MAX_READ_LINES} lines at a time. Go on with startLine. Also reads the text of PDFs and shows pictures.`,
      inputSchema: {
        type: "object",
        properties: {
          path: { type: "string" },
          startLine: { type: "integer", minimum: 1 },
          maxLines: { type: "integer", minimum: 1, maximum: MAX_READ_LINES },
        },
        required: ["path"],
      },
      execute: using(readFileLines),
    },
    {
      name: "search_files",
      capabilityId: "workspace_files",
      readOnly: true,
      description:
        "Search the text of workspace files line by line with a JavaScript regular expression, or for the text as it is.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string" },
          path: { type: "string" },
          caseSensitive: { type: "boolean" },
          include: {
            type: "string",
            description: "Glob for the files to search, such as '*.ts' or 'src/**'.",
          },
          context: { type: "integer", minimum: 0, maximum: MAX_CONTEXT_LINES },
          maxMatches: { type: "integer", minimum: 1, maximum: MAX_SEARCH_MATCHES },
        },
        required: ["query"],
      },
      execute: using(searchFiles),
    },
  ];

  return {
    paths,
    tools,
    preflight: async (signal = new AbortController().signal) => {
      const workspace = await workspaceAt(paths.workspaceDir);
      const found = workspace
        ? await inspect(
            workspace,
            { op: "list", path: ".", depth: 1, limit: 200, skipHidden: true },
            { signal }
          )
        : { problem: "missing" as const };
      const entries = "problem" in found ? [] : found.entries;
      const manifest = entries.slice(0, 30).map(({ path: entry, type, bytes }) => ({
        path: entry,
        type: type === "file" ? ("file" as const) : ("dir" as const),
        bytes,
      }));
      const fileCount = entries.filter(({ type }) => type === "file").length;
      const truncated = entries.length > manifest.length || (!("problem" in found) && found.isCut);
      return {
        availableCapabilities: fileCount > 0 ? ["workspace_files"] : [],
        manifest,
        fileCountBucket:
          fileCount === 0 ? "0" : fileCount <= 5 ? "1-5" : fileCount <= 30 ? "6-30" : "31+",
        truncated,
      };
    },
  };
}

export interface CoalescedToolCallResult {
  result: SwarmToolExecutionResult;
  coalescedHit: boolean;
  elapsedMs: number;
}

function stableCanonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableCanonicalJson).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableCanonicalJson(record[key])}`)
    .join(",")}}`;
}

export class SwarmToolCoalescer {
  private readonly inflight = new Map<
    string,
    { controller: AbortController; waiters: number; promise: Promise<SwarmToolExecutionResult> }
  >();
  private readonly completed = new Map<string, SwarmToolExecutionResult>();
  constructor(private readonly now: () => number = Date.now) {}

  async execute(params: {
    tool: SwarmToolDefinition;
    input: Record<string, unknown>;
    specialistSignal: AbortSignal;
    perToolTimeoutMs: number;
    runId: string;
    slotIndex: number;
    maxOutputChars: number;
  }): Promise<CoalescedToolCallResult> {
    const startedAt = this.now();
    const key = params.tool.readOnly
      ? `${params.tool.name}:${stableCanonicalJson(params.input)}`
      : `${params.tool.name}:${randomUUID()}`;
    if (params.specialistSignal.aborted) {
      return {
        result: {
          status: "aborted",
          sourceLabel: params.tool.name,
          excerpt: "",
          errorCode: "tool_aborted",
        },
        coalescedHit: false,
        elapsedMs: 0,
      };
    }
    const cached = this.completed.get(key);
    if (cached) return { result: cached, coalescedHit: true, elapsedMs: 0 };
    let entry = this.inflight.get(key);
    const coalescedHit = Boolean(entry);
    if (!entry) {
      const controller = new AbortController();
      const timeout = setTimeout(
        () => controller.abort("tool_timeout"),
        Math.max(0, params.tool.timeoutMs ?? params.perToolTimeoutMs)
      );
      const promise = Promise.resolve()
        .then(() =>
          params.tool.execute(params.input, {
            signal: controller.signal,
            runId: params.runId,
            slotIndex: params.slotIndex,
            maxOutputChars: params.maxOutputChars,
          })
        )
        .catch((error: unknown) =>
          controller.signal.reason === "tool_timeout"
            ? {
                status: "aborted" as const,
                sourceLabel: params.tool.name,
                excerpt: "",
                errorCode: "tool_timeout" as const,
              }
            : resultForError(error, params.tool.name)
        )
        .then((result) => {
          if (params.tool.readOnly && (result.status === "ok" || result.status === "empty")) {
            this.completed.set(key, result);
          }
          return result;
        })
        .finally(() => {
          clearTimeout(timeout);
          if (this.inflight.get(key) === entry) this.inflight.delete(key);
        });
      entry = { controller, waiters: 0, promise };
      this.inflight.set(key, entry);
    }
    entry.waiters += 1;
    return new Promise((resolve) => {
      let settled = false;
      const finish = (result: SwarmToolExecutionResult) => {
        if (settled) return;
        settled = true;
        params.specialistSignal.removeEventListener("abort", onAbort);
        entry!.controller.signal.removeEventListener("abort", onSharedAbort);
        entry!.waiters -= 1;
        if (
          entry!.waiters === 0 &&
          !entry!.controller.signal.aborted &&
          this.inflight.get(key) === entry
        ) {
          entry!.controller.abort("all_waiters_settled");
        }
        resolve({ result, coalescedHit, elapsedMs: Math.max(0, this.now() - startedAt) });
      };
      const onAbort = () =>
        finish({
          status: "aborted",
          sourceLabel: params.tool.name,
          excerpt: "",
          errorCode: "tool_aborted",
        });
      const onSharedAbort = () =>
        finish({
          status: "aborted",
          sourceLabel: params.tool.name,
          excerpt: "",
          errorCode:
            entry!.controller.signal.reason === "tool_timeout" ? "tool_timeout" : "tool_aborted",
        });
      params.specialistSignal.addEventListener("abort", onAbort, { once: true });
      entry!.controller.signal.addEventListener("abort", onSharedAbort, { once: true });
      if (params.specialistSignal.aborted) onAbort();
      if (entry!.controller.signal.aborted) onSharedAbort();
      entry!.promise.then(finish);
    });
  }
}

const MAX_SCRATCH_FILE_BYTES = 64 * 1024;
const MAX_SCRATCH_FILES_PER_AGENT = 8;

function safeAgentSegment(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "." || trimmed === ".." || !/^[a-zA-Z0-9._-]+$/.test(trimmed)) {
    throw new Error("path_outside_sandbox");
  }
  return trimmed;
}

export interface AgentScratchToolDefinition {
  name: "write_scratch" | "read_scratch" | "list_scratch";
  description: string;
  inputSchema: Record<string, unknown>;
  execute: (
    input: Record<string, unknown>,
    ctx: { signal: AbortSignal; runId: string; slotIndex: number }
  ) => Promise<Record<string, unknown>>;
}

/** An agent's own notes, which are always on this server. */
const scratchFolder = (root: string): Workspace =>
  localWorkspace({
    baseDir: root,
    workspaceDir: root,
    skillsMountDir: path.join(root, "mnt", "skills"),
    attachmentsDir: root,
  });

export function createAgentScratchTools(params: {
  conversationId: string;
  agentId: string;
  readableHandoffAgentIds?: string[] | (() => string[]);
}): AgentScratchToolDefinition[] {
  const baseDir = getSandboxBaseDir(params.conversationId);
  const swarmAgentsRoot = path.join(baseDir, "swarm-agents");
  const ownerSeg = safeAgentSegment(params.agentId);
  const allowedReadIds = () => {
    const extraIds =
      typeof params.readableHandoffAgentIds === "function"
        ? params.readableHandoffAgentIds()
        : (params.readableHandoffAgentIds ?? []);
    return new Set<string>([
      ownerSeg,
      ...extraIds.flatMap((id) => {
        try {
          return [safeAgentSegment(id)];
        } catch {
          return [];
        }
      }),
    ]);
  };

  const scratchRootFor = (requestedFrom: unknown): string | null => {
    const targetSeg =
      typeof requestedFrom === "string" && requestedFrom.trim()
        ? (() => {
            try {
              return safeAgentSegment(requestedFrom);
            } catch {
              return null;
            }
          })()
        : ownerSeg;
    if (!targetSeg || !allowedReadIds().has(targetSeg)) return null;
    return path.join(swarmAgentsRoot, targetSeg);
  };

  const countFiles = async (dir: string, signal: AbortSignal): Promise<number> => {
    let count = 0;
    const walk = async (current: string): Promise<void> => {
      if (signal.aborted) throw abortErrorOrDom(signal);
      let entries;
      try {
        entries = await fs.readdir(current, { withFileTypes: true });
      } catch (err) {
        if (getFsErrorCode(err) === "ENOENT") return;
        throw err;
      }
      for (const entry of entries) {
        if (entry.isSymbolicLink() || isIgnoredName(entry.name)) continue;
        if (entry.isDirectory()) await walk(path.join(current, entry.name));
        else if (entry.isFile()) count += 1;
      }
    };
    await walk(dir);
    return count;
  };
  let writeQueue: Promise<void> = Promise.resolve();

  return [
    {
      name: "write_scratch",
      description:
        "Write or update a text note or structured draft inside this agent's isolated scratch workspace without modifying shared workspace files.",
      inputSchema: {
        type: "object",
        properties: {
          path: { type: "string" },
          content: { type: "string" },
        },
        required: ["path", "content"],
      },
      execute: (input, ctx) => {
        const run = async (): Promise<Record<string, unknown>> => {
          if (ctx.signal.aborted) return { status: "aborted", errorCode: "tool_aborted" };
          if (typeof input.content !== "string") {
            return { status: "failed", errorCode: "invalid_arguments" };
          }
          const bytes = Buffer.byteLength(input.content, "utf8");
          if (bytes > MAX_SCRATCH_FILE_BYTES) {
            return { status: "failed", errorCode: "file_too_large" };
          }
          try {
            const relative = cleanRelative(input.path);
            if (!relative || relative === "." || relative.endsWith("/")) {
              return { status: "failed", errorCode: "invalid_arguments" };
            }
            const ownerRoot = path.join(swarmAgentsRoot, ownerSeg);
            await fs.mkdir(ownerRoot, { recursive: true });
            const scratch = scratchFolder(ownerRoot);
            if ((await scratch.read(relative)) === null) {
              const totalFiles = await countFiles(ownerRoot, ctx.signal);
              if (totalFiles >= MAX_SCRATCH_FILES_PER_AGENT) {
                return { status: "failed", errorCode: "file_limit_reached" };
              }
            }
            await scratch.write(relative, input.content);
            return { status: "ok", agentId: ownerSeg, path: relative, bytes };
          } catch (error) {
            return { ...resultForError(error, String(input.path ?? "write_scratch")) };
          }
        };
        const next = writeQueue.then(run, run);
        writeQueue = next.then(
          () => undefined,
          () => undefined
        );
        return next;
      },
    },
    {
      name: "read_scratch",
      description:
        "Read a text artifact from this agent's scratch workspace, or pass fromAgentId for an authorized handoffFrom upstream specialist.",
      inputSchema: {
        type: "object",
        properties: {
          path: { type: "string" },
          fromAgentId: { type: "string" },
          startLine: { type: "integer", minimum: 1 },
          maxLines: { type: "integer", minimum: 1, maximum: MAX_READ_LINES },
        },
        required: ["path"],
      },
      execute: async (input, ctx) => {
        if (ctx.signal.aborted) return { status: "aborted", errorCode: "tool_aborted" };
        const requestedFrom =
          typeof input.fromAgentId === "string" ? input.fromAgentId : input.agentId;
        const targetRoot = scratchRootFor(requestedFrom);
        if (!targetRoot) {
          return { status: "rejected", reason: "handoff_access_denied" };
        }
        try {
          return {
            ...(await readFileLines(scratchFolder(targetRoot), input, {
              ...ctx,
              maxOutputChars: MAX_FILE_OUTPUT_CHARS,
            })),
          };
        } catch (error) {
          return { ...resultForError(error, String(input.path ?? "read_scratch")) };
        }
      },
    },
    {
      name: "list_scratch",
      description:
        "List files in this agent's isolated scratch workspace, or pass fromAgentId for an authorized handoffFrom upstream specialist.",
      inputSchema: {
        type: "object",
        properties: {
          fromAgentId: { type: "string" },
        },
      },
      execute: async (input, ctx) => {
        if (ctx.signal.aborted) return { status: "aborted", errorCode: "tool_aborted" };
        const requestedFrom =
          typeof input.fromAgentId === "string" ? input.fromAgentId : input.agentId;
        const targetRoot = scratchRootFor(requestedFrom);
        if (!targetRoot) {
          return { status: "rejected", reason: "handoff_access_denied" };
        }
        try {
          const found = await listFiles(
            scratchFolder(targetRoot),
            {},
            {
              ...ctx,
              maxOutputChars: MAX_FILE_OUTPUT_CHARS,
            }
          );
          // An agent without files has no folder yet.
          return found.errorCode === "not_found"
            ? { status: "empty", sourceLabel: ".", excerpt: "" }
            : { ...found };
        } catch (error) {
          return { ...resultForError(error, "list_scratch") };
        }
      },
    },
  ];
}

function abortErrorOrDom(signal: AbortSignal): Error {
  if (signal.reason instanceof Error) return signal.reason;
  const err = new Error(typeof signal.reason === "string" ? signal.reason : "Aborted");
  err.name = "AbortError";
  return err;
}
