import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { CapabilityId } from "@charan-interiors/contracts";
import { getSandboxBaseDir, type SandboxPaths } from "../../skills/application/sandboxManager.js";
import { VercelSandboxExecutor } from "../../skills/application/sandboxExecutor.js";
import type { Sandbox } from "@vercel/sandbox";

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

interface FsEntry {
  name: string;
  isFile(): boolean;
  isDirectory(): boolean;
  isSymbolicLink(): boolean;
}

interface WorkspaceFs {
  root: string;
  readdir: (target: string, signal?: AbortSignal) => Promise<FsEntry[]>;
  stat: (
    target: string,
    signal?: AbortSignal
  ) => Promise<{ size: number; isFile(): boolean; isDirectory(): boolean }>;
  realpath: (target: string, signal?: AbortSignal) => Promise<string>;
  readFile: (target: string, signal: AbortSignal) => Promise<Buffer>;
}

const MAX_READ_BYTES = 2 * 1024 * 1024;
const MAX_SEARCH_FILE_BYTES = 1024 * 1024;
const MAX_FILE_OUTPUT_CHARS = 6_000;
const MAX_SEARCH_MATCHES = 30;
const MAX_SEARCH_TOTAL_BYTES = 5 * 1024 * 1024;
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
  if (error instanceof Error && error.message === "path_outside_sandbox")
    return "path_outside_sandbox";
  if (error instanceof Error && error.message === "not_found") return "not_found";
  if (error instanceof Error && error.message === "binary_file") return "binary_file";
  if (error instanceof Error && error.message === "file_too_large") return "file_too_large";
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

async function assertInside(
  fsApi: WorkspaceFs,
  relative: string,
  signal: AbortSignal
): Promise<string> {
  if (signal.aborted) throw signal.reason ?? new DOMException("Aborted", "AbortError");
  const candidate = path.resolve(fsApi.root, relative);
  const rootReal = await fsApi.realpath(fsApi.root, signal);
  let check = candidate;
  while (true) {
    try {
      const real = await fsApi.realpath(check, signal);
      const rel = path.relative(rootReal, real);
      if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
        throw new Error("path_outside_sandbox");
      }
      return candidate;
    } catch (error) {
      if (signal.aborted) throw signal.reason ?? new DOMException("Aborted", "AbortError");
      if (error instanceof Error && error.message === "path_outside_sandbox") throw error;
      if (getFsErrorCode(error) !== "ENOENT") throw error;
      const parent = path.dirname(check);
      if (parent === check) throw new Error("not_found");
      check = parent;
    }
  }
}

function createFsApi(root: string): WorkspaceFs {
  return {
    root,
    readdir: async (target) =>
      (await fs.readdir(target, { withFileTypes: true })) as unknown as FsEntry[],
    stat: async (target, signal) => {
      if (signal?.aborted) throw signal.reason ?? new DOMException("Aborted", "AbortError");
      const value = await fs.stat(target);
      if (signal?.aborted) throw signal.reason ?? new DOMException("Aborted", "AbortError");
      return value;
    },
    realpath: async (target) => fs.realpath(target),
    readFile: async (target, signal) => fs.readFile(target, { signal }),
  };
}

function createRemoteFsApi(sandbox: Sandbox): WorkspaceFs {
  return {
    root: "/vercel/sandbox/workspace",
    readdir: async (target, signal) =>
      (await sandbox.fs.readdir(
        target,
        signal ? { withFileTypes: true, signal } : { withFileTypes: true }
      )) as unknown as FsEntry[],
    stat: async (target, signal) => {
      if (signal?.aborted) throw signal.reason ?? new DOMException("Aborted", "AbortError");
      const value = await sandbox.fs.stat(target, signal ? { signal } : undefined);
      if (signal?.aborted) throw signal.reason ?? new DOMException("Aborted", "AbortError");
      return value;
    },
    realpath: async (target, signal) =>
      sandbox.fs.realpath(target, signal ? { signal } : undefined),
    readFile: async (target, signal) => sandbox.fs.readFile(target, { signal }),
  };
}

async function withWorkspaceFs<T>(
  conversationId: string,
  localPaths: SandboxPaths,
  signal: AbortSignal,
  callback: (fsApi: WorkspaceFs) => Promise<T>
): Promise<T> {
  if (process.env["VERCEL"] === "1") {
    const executor = new VercelSandboxExecutor();
    return executor.withConversation(conversationId, (sandbox) =>
      callback(createRemoteFsApi(sandbox))
    );
  }
  await fs.mkdir(localPaths.workspaceDir, { recursive: true });
  return callback(createFsApi(localPaths.workspaceDir));
}

function boundedText(text: string, cap: number): string {
  const safeCap = Number.isFinite(cap) ? Math.max(0, Math.floor(cap)) : 0;
  if (text.length <= safeCap) return text;
  if (safeCap === 0) return "";
  return `${text.slice(0, safeCap - 1)}…`;
}

async function listFiles(
  fsApi: WorkspaceFs,
  input: Record<string, unknown>,
  ctx: SwarmToolContext
): Promise<SwarmToolExecutionResult> {
  const relative = cleanRelative(input.path);
  const target = await assertInside(fsApi, relative, ctx.signal);
  const depthCap = Math.min(
    3,
    Math.max(0, Number.isFinite(input.maxDepth) ? Number(input.maxDepth) : 2)
  );
  const limit = Math.min(
    100,
    Math.max(1, Number.isFinite(input.limit) ? Number(input.limit) : 100)
  );
  const entries: WorkspaceManifestEntry[] = [];
  let truncated = false;
  const outputCap = Math.min(ctx.maxOutputChars, MAX_FILE_OUTPUT_CHARS);

  const walk = async (dir: string, prefix: string, depth: number): Promise<void> => {
    if (ctx.signal.aborted) throw ctx.signal.reason ?? new DOMException("Aborted", "AbortError");
    const children = await fsApi.readdir(dir, ctx.signal);
    for (const child of children) {
      if (ctx.signal.aborted) throw ctx.signal.reason ?? new DOMException("Aborted", "AbortError");
      if (isIgnoredName(child.name) || child.isSymbolicLink()) continue;
      const childPath = path.join(dir, child.name);
      const rel = prefix ? `${prefix}/${child.name}` : child.name;
      await assertInside(fsApi, rel, ctx.signal);
      const stat = await fsApi.stat(childPath, ctx.signal);
      if (entries.length >= limit) {
        truncated = true;
        return;
      }
      if (child.isFile()) entries.push({ path: rel, type: "file", bytes: stat.size });
      else if (child.isDirectory()) {
        entries.push({ path: rel, type: "dir", bytes: 0 });
        if (depth < depthCap) await walk(childPath, rel, depth + 1);
        else truncated = true;
      }
    }
  };

  await walk(target, relative === "." ? "" : relative, 0);
  const body = `${entries.map((entry) => `${entry.type}\t${entry.bytes}\t${entry.path}`).join("\n")}${truncated ? "\n[truncated]" : ""}`;
  const outputTruncated = body.length > outputCap;
  return {
    status: entries.length ? "ok" : "empty",
    sourceLabel: relative,
    excerpt: boundedText(body, outputCap),
    truncated: truncated || outputTruncated,
  };
}

async function readFileTool(
  fsApi: WorkspaceFs,
  input: Record<string, unknown>,
  ctx: SwarmToolContext
): Promise<SwarmToolExecutionResult> {
  const relative = cleanRelative(input.path);
  const target = await assertInside(fsApi, relative, ctx.signal);
  const stat = await fsApi.stat(target, ctx.signal);
  if (!stat.isFile()) throw new Error("not_found");
  if (stat.size > MAX_READ_BYTES) throw new Error("file_too_large");
  const bytes = await fsApi.readFile(target, ctx.signal);
  if (bytes.subarray(0, 4096).includes(0)) throw new Error("binary_file");
  const text = bytes.toString("utf8");
  const lines = text.split(/\r?\n/);
  const startLine = Math.max(1, Math.floor(Number(input.startLine) || 1));
  const maxLines = Math.min(200, Math.max(1, Math.floor(Number(input.maxLines) || 200)));
  const excerpt = lines
    .slice(startLine - 1, startLine - 1 + maxLines)
    .map((line, index) => `L${startLine + index}: ${line}`)
    .join("\n");
  const outputCap = Math.min(ctx.maxOutputChars, MAX_FILE_OUTPUT_CHARS);
  return {
    status: excerpt ? "ok" : "empty",
    sourceLabel: relative,
    excerpt: boundedText(excerpt, outputCap),
    truncated: excerpt.length > outputCap,
  };
}

async function searchFiles(
  fsApi: WorkspaceFs,
  input: Record<string, unknown>,
  ctx: SwarmToolContext
): Promise<SwarmToolExecutionResult> {
  const query = typeof input.query === "string" ? input.query : "";
  if (!query.trim()) throw new Error("not_found");
  const relative = cleanRelative(input.path);
  const target = await assertInside(fsApi, relative, ctx.signal);
  const caseSensitive = input.caseSensitive === true;
  const needle = caseSensitive ? query : query.toLocaleLowerCase();
  const maxMatches = Math.min(
    MAX_SEARCH_MATCHES,
    Math.max(1, Number(input.maxMatches) || MAX_SEARCH_MATCHES)
  );
  const matches: string[] = [];

  let filesVisited = 0;
  let bytesScanned = 0;
  let scanTruncated = false;
  const walk = async (dir: string, prefix: string, depth: number): Promise<void> => {
    if (ctx.signal.aborted) throw ctx.signal.reason ?? new DOMException("Aborted", "AbortError");
    if (depth > 3) {
      scanTruncated = true;
      return;
    }
    if (matches.length >= maxMatches) return;
    if (filesVisited >= 500) {
      scanTruncated = true;
      return;
    }
    for (const child of await fsApi.readdir(dir, ctx.signal)) {
      if (ctx.signal.aborted) throw ctx.signal.reason ?? new DOMException("Aborted", "AbortError");
      if (matches.length >= maxMatches) return;
      if (filesVisited >= 500) {
        scanTruncated = true;
        return;
      }
      if (isIgnoredName(child.name) || child.isSymbolicLink()) continue;
      const childPath = path.join(dir, child.name);
      const rel = prefix ? `${prefix}/${child.name}` : child.name;
      await assertInside(fsApi, rel, ctx.signal);
      const stat = await fsApi.stat(childPath, ctx.signal);
      if (child.isDirectory()) {
        await walk(childPath, rel, depth + 1);
      } else if (child.isFile()) {
        filesVisited += 1;
        if (stat.size > MAX_SEARCH_FILE_BYTES) {
          scanTruncated = true;
          continue;
        }
        if (bytesScanned + stat.size > MAX_SEARCH_TOTAL_BYTES) {
          scanTruncated = true;
          return;
        }
        bytesScanned += stat.size;
        const bytes = await fsApi.readFile(childPath, ctx.signal);
        if (bytes.subarray(0, 4096).includes(0)) continue;
        const lines = bytes.toString("utf8").split(/\r?\n/);
        lines.forEach((line, index) => {
          if (matches.length >= maxMatches) return;
          const haystack = caseSensitive ? line : line.toLocaleLowerCase();
          if (haystack.includes(needle)) {
            const snippet = line.trim().slice(0, 180);
            matches.push(`${rel}:${index + 1}: ${snippet}`);
          }
        });
      }
    }
  };

  await walk(target, relative === "." ? "" : relative, 0);
  const body = matches.join("\n");
  const outputCap = Math.min(ctx.maxOutputChars, MAX_FILE_OUTPUT_CHARS);
  return {
    status: matches.length ? "ok" : "empty",
    sourceLabel: relative,
    excerpt: boundedText(body, outputCap),
    truncated: scanTruncated || matches.length >= maxMatches || body.length > outputCap,
  };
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
  const execute = (
    name: "list_files" | "read_file" | "search_files",
    input: Record<string, unknown>,
    ctx: SwarmToolContext
  ) =>
    withWorkspaceFs(conversationId, paths, ctx.signal, (fsApi) => {
      const ops = { list_files: listFiles, read_file: readFileTool, search_files: searchFiles };
      return ops[name](fsApi, input, ctx).catch((error: unknown) =>
        resultForError(error, String(input.path ?? name))
      );
    });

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
          maxDepth: { type: "integer", maximum: 3 },
          limit: { type: "integer", maximum: 100 },
        },
      },
      execute: (input, ctx) => execute("list_files", input, ctx),
    },
    {
      name: "read_file",
      capabilityId: "workspace_files",
      readOnly: true,
      description: "Read a bounded line range from a readable workspace file.",
      inputSchema: {
        type: "object",
        properties: {
          path: { type: "string" },
          startLine: { type: "integer", minimum: 1 },
          maxLines: { type: "integer", maximum: 200 },
        },
        required: ["path"],
      },
      execute: (input, ctx) => execute("read_file", input, ctx),
    },
    {
      name: "search_files",
      capabilityId: "workspace_files",
      readOnly: true,
      description: "Search workspace files for a literal text substring.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string" },
          path: { type: "string" },
          caseSensitive: { type: "boolean" },
          maxMatches: { type: "integer", maximum: 30 },
        },
        required: ["query"],
      },
      execute: (input, ctx) => execute("search_files", input, ctx),
    },
  ];

  return {
    paths,
    tools,
    preflight: async (signal = new AbortController().signal) => {
      const manifest: WorkspaceManifestEntry[] = [];
      let fileCount = 0;
      let truncated = false;
      await withWorkspaceFs(conversationId, paths, signal, async (fsApi) => {
        const visit = async (dir: string, prefix: string, depth: number): Promise<void> => {
          if (signal.aborted) throw signal.reason ?? new DOMException("Aborted", "AbortError");
          for (const entry of await fsApi.readdir(dir, signal)) {
            if (signal.aborted) throw signal.reason ?? new DOMException("Aborted", "AbortError");
            if (fileCount >= 31) {
              truncated = true;
              return;
            }
            if (isIgnoredName(entry.name) || entry.isSymbolicLink()) continue;
            const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
            const full = path.join(dir, entry.name);
            await assertInside(fsApi, rel, signal);
            const stat = await fsApi.stat(full, signal);
            if (entry.isDirectory()) {
              if (manifest.length < 30) manifest.push({ path: rel, type: "dir", bytes: 0 });
              else truncated = true;
              if (depth < 1) await visit(full, rel, depth + 1);
            } else if (entry.isFile()) {
              fileCount += 1;
              if (manifest.length < 30)
                manifest.push({ path: rel, type: "file", bytes: stat.size });
              else truncated = true;
            }
          }
        };
        await visit(fsApi.root, "", 0);
      });
      return {
        availableCapabilities: manifest.some((entry) => entry.type === "file")
          ? ["workspace_files"]
          : [],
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
            const fsApi = createFsApi(ownerRoot);
            const target = await assertInside(fsApi, relative, ctx.signal);
            let exists = false;
            try {
              const existing = await fs.lstat(target);
              if (existing.isSymbolicLink())
                return { status: "failed", errorCode: "path_outside_sandbox" };
              exists = existing.isFile();
            } catch (err) {
              if (getFsErrorCode(err) !== "ENOENT") throw err;
            }
            if (!exists) {
              const totalFiles = await countFiles(ownerRoot, ctx.signal);
              if (totalFiles >= MAX_SCRATCH_FILES_PER_AGENT) {
                return { status: "failed", errorCode: "file_limit_reached" };
              }
            }
            await fs.mkdir(path.dirname(target), { recursive: true });
            await assertInside(fsApi, relative, ctx.signal);
            await fs.writeFile(target, input.content, { encoding: "utf8", signal: ctx.signal });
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
          maxLines: { type: "integer", maximum: 200 },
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
          await fs.stat(targetRoot);
          const fsApi = createFsApi(targetRoot);
          return (await readFileTool(fsApi, input, {
            ...ctx,
            maxOutputChars: MAX_FILE_OUTPUT_CHARS,
          })) as unknown as Record<string, unknown>;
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
          try {
            await fs.stat(targetRoot);
          } catch (err) {
            if (getFsErrorCode(err) === "ENOENT") {
              return { status: "empty", sourceLabel: ".", excerpt: "" };
            }
            throw err;
          }
          const fsApi = createFsApi(targetRoot);
          return (await listFiles(fsApi, input, {
            ...ctx,
            maxOutputChars: MAX_FILE_OUTPUT_CHARS,
          })) as unknown as Record<string, unknown>;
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
