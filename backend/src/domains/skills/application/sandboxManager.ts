import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  getSandboxExecutor,
  type SandboxExecutor,
  DEFAULT_COMMAND_TIMEOUT_MS,
} from "./sandboxExecutor.js";
import { checkBashRateLimit, recordBashCpuUsage } from "./rateLimits.js";

export const COMMAND_TIMEOUT_MS = DEFAULT_COMMAND_TIMEOUT_MS; // 60s
export const MAX_OUTPUT_BYTES = 1024 * 1024; // 1MB
export const MAX_READ_BYTES = 5 * 1024 * 1024; // 5MB

export interface SandboxPaths {
  baseDir: string;
  workspaceDir: string;
  skillsMountDir: string;
  attachmentsDir: string;
}

export interface SkillMount {
  name: string;
  scope: "builtin" | "org" | "user" | "directory";
  storagePath: string;
}

export interface BashResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export class SandboxSecurityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SandboxSecurityError";
  }
}

function isPathInside(root: string, candidate: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return (
    relative === "" ||
    (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative))
  );
}

/**
 * Returns base sandbox storage directory.
 */
export function getSandboxBaseDir(conversationId: string): string {
  const trimmed = conversationId.trim();
  if (
    !trimmed ||
    trimmed === "." ||
    trimmed === ".." ||
    trimmed.includes("..") ||
    !/^[a-zA-Z0-9._-]+$/.test(trimmed)
  ) {
    throw new Error("Invalid conversationId for sandbox directory.");
  }
  const custom = process.env["SANDBOX_BASE_DIR"]?.trim();
  const dbPath = process.env["CHAT_DB_PATH"]?.trim();
  const root = path.resolve(
    custom ||
      (dbPath && dbPath !== ":memory:"
        ? path.join(path.dirname(dbPath), "sandboxes")
        : path.join(os.homedir(), ".local", "share", "openedup", "sandboxes"))
  );
  const resolved = path.resolve(root, trimmed);
  if (resolved === root || !isPathInside(root, resolved)) {
    throw new Error("Sandbox directory escapes sandbox root.");
  }
  return resolved;
}

function clearSkillMount(skillsMountDir: string): void {
  if (!fs.existsSync(skillsMountDir)) return;
  const makeDirectoriesWritable = (directory: string) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (entry.isDirectory()) makeDirectoriesWritable(path.join(directory, entry.name));
    }
    fs.chmodSync(directory, 0o755);
  };
  makeDirectoriesWritable(skillsMountDir);
  fs.rmSync(skillsMountDir, { recursive: true, force: true });
}

/**
 * Initializes and ensures the isolated sandbox directories exist for a conversation.
 */
export function initSandbox(
  conversationId: string,
  enabledSkills: SkillMount[] = []
): SandboxPaths {
  const baseDir = getSandboxBaseDir(conversationId);
  const workspaceDir = path.join(baseDir, "workspace");
  const skillsMountDir = path.join(baseDir, "mnt", "skills");
  const attachmentsDir = path.join(baseDir, "attachments");

  clearSkillMount(skillsMountDir);
  fs.mkdirSync(workspaceDir, { recursive: true });
  fs.mkdirSync(skillsMountDir, { recursive: true });
  fs.mkdirSync(attachmentsDir, { recursive: true });

  // Mount enabled skill directories read-only at /mnt/skills/{scope}/{name}/
  for (const skill of enabledSkills) {
    const targetMount = path.join(skillsMountDir, skill.scope, skill.name);
    fs.mkdirSync(targetMount, { recursive: true });

    if (skill.storagePath && fs.existsSync(skill.storagePath)) {
      copyDirRecursiveReadOnly(skill.storagePath, targetMount);
    }
  }

  try {
    fs.chmodSync(skillsMountDir, 0o555); // Read-only mount root
  } catch {
    // ignore
  }

  return {
    baseDir,
    workspaceDir,
    skillsMountDir,
    attachmentsDir,
  };
}

function copyDirRecursiveReadOnly(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });
  const entries = fs.readdirSync(src, { withFileTypes: true });

  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);

    if (entry.isDirectory()) {
      copyDirRecursiveReadOnly(srcPath, destPath);
      try {
        fs.chmodSync(destPath, 0o555); // Read & execute only
      } catch {
        // ignore chmod issues on non-posix
      }
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
      try {
        fs.chmodSync(destPath, 0o444); // Read-only
      } catch {
        // ignore chmod issues
      }
    }
  }
}

/**
 * Resolves and validates a file path inside the sandbox.
 * Rejects path traversals escaping the sandbox boundaries.
 */
export function resolveSandboxPath(
  rawPath: string,
  paths: SandboxPaths,
  allowSkillsMount = true
): { fullPath: string; isSkillMount: boolean } {
  if (!rawPath || typeof rawPath !== "string") {
    throw new SandboxSecurityError("Invalid empty file path.");
  }

  // eslint-disable-next-line no-control-regex
  if (/[\0\x00-\x1F]/.test(rawPath)) {
    throw new SandboxSecurityError("Path contains null or control characters.");
  }

  const normalized = path.posix.normalize(rawPath.replace(/\\/g, "/"));

  // Check if referencing /mnt/skills/ or mnt/skills/
  if (normalized.startsWith("/mnt/skills/") || normalized.startsWith("mnt/skills/")) {
    if (!allowSkillsMount) {
      throw new SandboxSecurityError("Access to /mnt/skills is not permitted for this operation.");
    }
    const subPath = normalized.replace(/^\/?mnt\/skills\//, "");
    const fullPath = path.resolve(paths.skillsMountDir, subPath);

    if (!isPathInside(paths.skillsMountDir, fullPath)) {
      throw new SandboxSecurityError("Path traversal escape from /mnt/skills detected.");
    }
    // Check symlink escape on fullPath or lowest existing ancestor directory
    let checkMountDir = fullPath;
    while (!fs.existsSync(checkMountDir) && checkMountDir !== path.dirname(checkMountDir)) {
      checkMountDir = path.dirname(checkMountDir);
    }
    if (fs.existsSync(checkMountDir)) {
      const realTarget = fs.realpathSync(checkMountDir);
      const realMount = fs.realpathSync(paths.skillsMountDir);
      if (!isPathInside(realMount, realTarget)) {
        throw new SandboxSecurityError("Symlink escape from /mnt/skills detected.");
      }
    }
    return { fullPath, isSkillMount: true };
  }

  // Otherwise, path resolves inside workspace
  const cleanRel = normalized.replace(/^\//, "");
  const fullPath = path.resolve(paths.workspaceDir, cleanRel);

  if (!isPathInside(paths.workspaceDir, fullPath)) {
    throw new SandboxSecurityError("Path traversal escape from workspace detected.");
  }

  // Check symlink escape on fullPath or lowest existing ancestor directory
  let checkWorkspaceDir = fullPath;
  while (
    !fs.existsSync(checkWorkspaceDir) &&
    checkWorkspaceDir !== path.dirname(checkWorkspaceDir)
  ) {
    checkWorkspaceDir = path.dirname(checkWorkspaceDir);
  }
  if (fs.existsSync(checkWorkspaceDir)) {
    const realTarget = fs.realpathSync(checkWorkspaceDir);
    const realWorkspace = fs.realpathSync(paths.workspaceDir);
    if (!isPathInside(realWorkspace, realTarget)) {
      throw new SandboxSecurityError("Symlink escape from workspace detected.");
    }
  }

  return { fullPath, isSkillMount: false };
}

export interface ReadSliceOptions {
  offset?: number | undefined;
  limit?: number | undefined;
}

export interface ExactEditOptions {
  replaceAll?: boolean | undefined;
}

export type ExactEditResult =
  | { updatedContent: string; summary: string; replacements: number; deltaBytes: number }
  | { error: string };

export interface GlobOptions {
  maxResults?: number | undefined;
}

export type CompiledGlobMatcher = (relPosixPath: string) => boolean;

const DEFAULT_GLOB_MAX_RESULTS = 100;
const MAX_GLOB_WALK_ENTRIES = 50_000;
const MAX_GLOB_PATTERN_LENGTH = 1_000;
const GLOB_SKIP_DIRS = new Set([".git", "node_modules", ".sara-tool-outputs"]);

/**
 * Resolves a path strictly within the writable sandbox workspace, blocking /mnt/skills.
 */
export function resolveWritableSandboxPath(
  filePath: string,
  paths: SandboxPaths
): { fullPath: string } | { error: string } {
  if (typeof filePath === "string") {
    const normalized = path.posix.normalize(filePath.replace(/\\/g, "/"));
    if (normalized.startsWith("/mnt/skills") || normalized.startsWith("mnt/skills")) {
      return { error: "Error: /mnt/skills is mounted read-only and cannot be modified." };
    }
  }

  const { fullPath, isSkillMount } = resolveSandboxPath(filePath, paths, false);
  if (isSkillMount) {
    return { error: "Error: /mnt/skills is mounted read-only and cannot be modified." };
  }

  return { fullPath };
}

/**
 * Slices UTF-8 file text by 1-indexed line offset and line count.
 * Preserves the original content verbatim when both offset and limit are omitted.
 */
export function sliceReadContent(
  content: string,
  options?: ReadSliceOptions
): { content: string; isError?: boolean } {
  const hasOffset = options?.offset !== undefined;
  const hasLimit = options?.limit !== undefined;
  if (!hasOffset && !hasLimit) {
    return { content };
  }

  let startLine = 1;
  if (hasOffset) {
    if (
      typeof options.offset !== "number" ||
      !Number.isFinite(options.offset) ||
      options.offset < 0
    ) {
      return { content: "Error: offset must be a non-negative finite number.", isError: true };
    }
    startLine = Math.max(1, Math.floor(options.offset));
  }

  let limitCount: number | undefined;
  if (hasLimit) {
    if (typeof options.limit !== "number" || !Number.isFinite(options.limit) || options.limit < 0) {
      return { content: "Error: limit must be a non-negative finite number.", isError: true };
    }
    limitCount = Math.floor(options.limit);
  }

  if (content.length === 0 || limitCount === 0) {
    return { content: "" };
  }

  const lines = content.split(/\r?\n/);
  if (content.endsWith("\n")) {
    lines.pop();
  }

  const startIdx = startLine - 1;
  if (startIdx >= lines.length) {
    return { content: "" };
  }

  const endIdx = limitCount !== undefined ? startIdx + limitCount : undefined;
  return { content: lines.slice(startIdx, endIdx).join("\n") };
}

/**
 * Validates exact-edit string inputs before touching disk or remote files.
 */
export function validateEditInputs(oldString: string, newString: string): string | null {
  if (typeof oldString !== "string" || oldString.length === 0) {
    return "Error: oldString must be a non-empty string.";
  }
  if (typeof newString !== "string") {
    return "Error: newString must be a string.";
  }
  if (oldString === newString) {
    return "Error: oldString and newString are identical; no changes to apply.";
  }
  return null;
}

/**
 * Applies a literal exact string replacement without regex or `$`-pattern side effects.
 * Shared between local `executeEdit` and Vercel Sandbox `Edit`.
 */
export function applyExactTextEdit(
  filePath: string,
  originalContent: string,
  oldString: string,
  newString: string,
  options?: ExactEditOptions
): ExactEditResult {
  const inputError = validateEditInputs(oldString, newString);
  if (inputError) {
    return { error: inputError };
  }

  const firstIdx = originalContent.indexOf(oldString);
  if (firstIdx === -1) {
    return { error: `Error: oldString not found in ${filePath}.` };
  }

  const replaceAll = options?.replaceAll === true;
  let updatedContent: string;
  let replacements: number;

  if (!replaceAll) {
    const secondIdx = originalContent.indexOf(oldString, firstIdx + oldString.length);
    if (secondIdx !== -1) {
      let count = 2;
      let searchFrom = secondIdx + oldString.length;
      while (true) {
        const nextIdx = originalContent.indexOf(oldString, searchFrom);
        if (nextIdx === -1) break;
        count++;
        searchFrom = nextIdx + oldString.length;
      }
      return {
        error:
          `Error: oldString matched ${count} times in ${filePath}. ` +
          `Provide more surrounding context to uniquely identify the match, or pass replaceAll: true.`,
      };
    }

    updatedContent =
      originalContent.slice(0, firstIdx) +
      newString +
      originalContent.slice(firstIdx + oldString.length);
    replacements = 1;
  } else {
    let count = 0;
    let cursor = 0;
    let rebuilt = "";
    while (true) {
      const idx = originalContent.indexOf(oldString, cursor);
      if (idx === -1) {
        rebuilt += originalContent.slice(cursor);
        break;
      }
      rebuilt += originalContent.slice(cursor, idx) + newString;
      count++;
      cursor = idx + oldString.length;
    }
    updatedContent = rebuilt;
    replacements = count;
  }

  const deltaBytes =
    Buffer.byteLength(updatedContent, "utf8") - Buffer.byteLength(originalContent, "utf8");
  const signedDelta = deltaBytes > 0 ? `+${deltaBytes}` : `${deltaBytes}`;
  const replacementLabel = replacements === 1 ? "replacement" : "replacements";
  const summary = `Successfully updated ${filePath} (${replacements} ${replacementLabel}, ${signedDelta} bytes)`;

  return { updatedContent, summary, replacements, deltaBytes };
}

function matchWildcardLinear(pattern: string, text: string): boolean {
  let pi = 0;
  let ti = 0;
  let starIdx = -1;
  let matchIdx = 0;

  while (ti < text.length) {
    const pChar = pattern[pi];
    if (pChar === text[ti] || pChar === "?") {
      pi++;
      ti++;
    } else if (pChar === "*") {
      starIdx = pi;
      matchIdx = ti;
      pi++;
    } else if (starIdx !== -1) {
      pi = starIdx + 1;
      matchIdx++;
      ti = matchIdx;
    } else {
      return false;
    }
  }

  while (pi < pattern.length && pattern[pi] === "*") {
    pi++;
  }
  return pi === pattern.length;
}

function compileSegmentMatcher(segment: string): (value: string) => boolean {
  const collapsed = segment.replace(/\*+/g, "*");
  let starCount = 0;
  for (const ch of collapsed) {
    if (ch === "*") starCount++;
  }
  // Guard against multi-star catastrophic backtracking inside a single segment.
  if (starCount > 3) {
    return (value: string) => matchWildcardLinear(collapsed, value);
  }
  let regexSource = "^";
  for (const ch of collapsed) {
    if (ch === "*") {
      regexSource += "[^/]*";
    } else if (ch === "?") {
      regexSource += "[^/]";
    } else {
      regexSource += ch.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
  }
  regexSource += "$";
  const regex = new RegExp(regexSource);
  return (value: string) => regex.test(value);
}

/**
 * Compiles a relative POSIX glob (`**`, `*`, `?`) into a ReDoS-safe matcher.
 */
export function compileGlobMatcher(
  pattern: string
): { matcher: CompiledGlobMatcher } | { error: string } {
  if (typeof pattern !== "string") {
    return { error: "Error: Invalid empty glob pattern." };
  }
  // eslint-disable-next-line no-control-regex
  if (/[\0\x00-\x1F]/.test(pattern)) {
    return { error: "Error: Glob pattern contains null or control characters." };
  }
  if (pattern.length > MAX_GLOB_PATTERN_LENGTH) {
    return { error: `Error: Glob pattern exceeds ${MAX_GLOB_PATTERN_LENGTH} characters.` };
  }

  const slashNormalized = pattern.replace(/\\/g, "/").replace(/\/+/g, "/").trim();
  if (/^[a-zA-Z]:/.test(slashNormalized) || slashNormalized.startsWith("/")) {
    return { error: "Error: Glob pattern must be relative to the workspace." };
  }

  const stripped = slashNormalized.replace(/^(\.\/)+/, "");
  if (!stripped || stripped === ".") {
    return { error: "Error: Invalid empty glob pattern." };
  }

  const rawSegments = stripped.split("/");
  if (rawSegments.includes("..")) {
    return { error: "Error: Path traversal ('..') is not allowed in glob patterns." };
  }

  const collapsedTokens: Array<"**" | ((value: string) => boolean)> = [];
  for (const seg of rawSegments) {
    if (seg === ".") continue;
    if (seg === "**") {
      if (collapsedTokens[collapsedTokens.length - 1] !== "**") {
        collapsedTokens.push("**");
      }
    } else {
      collapsedTokens.push(compileSegmentMatcher(seg));
    }
  }

  if (collapsedTokens.length === 0) {
    return { error: "Error: Invalid empty glob pattern." };
  }

  const matcher: CompiledGlobMatcher = (relPosixPath: string): boolean => {
    const pathSegments = relPosixPath.split("/");
    let prev = new Array<boolean>(pathSegments.length + 1).fill(false);
    prev[0] = true;

    for (const token of collapsedTokens) {
      const next = new Array<boolean>(pathSegments.length + 1).fill(false);
      if (token === "**") {
        let seenTrue = false;
        for (let j = 0; j <= pathSegments.length; j++) {
          if (prev[j]) seenTrue = true;
          next[j] = seenTrue;
        }
      } else {
        for (let j = 1; j <= pathSegments.length; j++) {
          const segment = pathSegments[j - 1];
          if (prev[j - 1] && segment !== undefined && token(segment)) {
            next[j] = true;
          }
        }
      }
      prev = next;
    }

    return prev[pathSegments.length] === true;
  };

  return { matcher };
}

/**
 * Validates and resolves the Glob result cap, defaulting to 100.
 */
export function normalizeGlobMaxResults(
  maxResults?: number
): { maxResults: number } | { error: string } {
  if (maxResults === undefined) {
    return { maxResults: DEFAULT_GLOB_MAX_RESULTS };
  }
  if (typeof maxResults !== "number" || !Number.isFinite(maxResults) || maxResults < 1) {
    return { error: "Error: maxResults must be a positive integer." };
  }
  return { maxResults: Math.floor(maxResults) };
}

/**
 * Filters, lexicographically sorts, and caps relative paths matched by a compiled glob.
 */
export function filterAndFormatGlobMatches(
  relativePaths: readonly string[],
  matcher: CompiledGlobMatcher,
  maxResults = DEFAULT_GLOB_MAX_RESULTS
): string {
  const matched: string[] = [];
  for (const relPath of relativePaths) {
    if (matcher(relPath)) {
      matched.push(relPath);
    }
  }
  if (matched.length === 0) {
    return "(No matching files)";
  }
  matched.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return matched.slice(0, maxResults).join("\n");
}

/**
 * Tool handler: Read
 */
export function executeRead(
  filePath: string,
  paths: SandboxPaths,
  options?: ReadSliceOptions
): { content: string; isError?: boolean } {
  try {
    const { fullPath } = resolveSandboxPath(filePath, paths, true);

    if (!fs.existsSync(fullPath)) {
      return { content: `Error: File not found: ${filePath}`, isError: true };
    }

    const stat = fs.statSync(fullPath);
    if (!stat.isFile()) {
      return { content: `Error: Path is not a file: ${filePath}`, isError: true };
    }

    if (stat.size > MAX_READ_BYTES) {
      return {
        content: `Error: File exceeds maximum readable size of 5MB: ${filePath}`,
        isError: true,
      };
    }

    const content = fs.readFileSync(fullPath, "utf8");
    return sliceReadContent(content, options);
  } catch (err: unknown) {
    return {
      content: `Error reading file: ${err instanceof Error ? err.message : String(err)}`,
      isError: true,
    };
  }
}

/**
 * Tool handler: Write
 */
export function executeWrite(
  filePath: string,
  content: string,
  paths: SandboxPaths
): { content: string; isError?: boolean } {
  try {
    const resolved = resolveWritableSandboxPath(filePath, paths);
    if ("error" in resolved) {
      return { content: resolved.error, isError: true };
    }

    const { fullPath } = resolved;
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, content, "utf8");

    const size = Buffer.byteLength(content, "utf8");
    return { content: `Successfully wrote ${size} bytes to ${filePath}` };
  } catch (err: unknown) {
    return {
      content: `Error writing file: ${err instanceof Error ? err.message : String(err)}`,
      isError: true,
    };
  }
}

/**
 * Tool handler: Edit
 */
export function executeEdit(
  filePath: string,
  oldString: string,
  newString: string,
  paths: SandboxPaths,
  options?: ExactEditOptions
): { content: string; isError?: boolean } {
  try {
    const resolved = resolveWritableSandboxPath(filePath, paths);
    if ("error" in resolved) {
      return { content: resolved.error, isError: true };
    }

    const precheck = validateEditInputs(oldString, newString);
    if (precheck) {
      return { content: precheck, isError: true };
    }

    const { fullPath } = resolved;
    if (!fs.existsSync(fullPath)) {
      return { content: `Error: File not found: ${filePath}`, isError: true };
    }

    const stat = fs.statSync(fullPath);
    if (!stat.isFile()) {
      return { content: `Error: Path is not a file: ${filePath}`, isError: true };
    }

    if (stat.size > MAX_READ_BYTES) {
      return {
        content: `Error: File exceeds maximum readable size of 5MB: ${filePath}`,
        isError: true,
      };
    }

    const originalContent = fs.readFileSync(fullPath, "utf8");
    const editResult = applyExactTextEdit(filePath, originalContent, oldString, newString, options);
    if ("error" in editResult) {
      return { content: editResult.error, isError: true };
    }

    fs.writeFileSync(fullPath, editResult.updatedContent, "utf8");
    return { content: editResult.summary };
  } catch (err: unknown) {
    return {
      content: `Error editing file: ${err instanceof Error ? err.message : String(err)}`,
      isError: true,
    };
  }
}

/**
 * Tool handler: Glob
 */
export function executeGlob(
  pattern: string,
  paths: SandboxPaths,
  options?: GlobOptions
): { content: string; isError?: boolean } {
  try {
    const capResult = normalizeGlobMaxResults(options?.maxResults);
    if ("error" in capResult) {
      return { content: capResult.error, isError: true };
    }
    const maxResults = capResult.maxResults;

    const compiled = compileGlobMatcher(pattern);
    if ("error" in compiled) {
      return { content: compiled.error, isError: true };
    }

    if (!fs.existsSync(paths.workspaceDir)) {
      return { content: "(No matching files)" };
    }

    const realWorkspace = fs.realpathSync(paths.workspaceDir);
    const collectedFiles: string[] = [];
    let visitedEntries = 0;

    const walk = (dir: string, relPrefix: string): void => {
      if (visitedEntries >= MAX_GLOB_WALK_ENTRIES) return;
      const entries = fs
        .readdirSync(dir, { withFileTypes: true })
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

      for (const entry of entries) {
        if (visitedEntries >= MAX_GLOB_WALK_ENTRIES) return;
        if (entry.isSymbolicLink()) continue;
        if (entry.isDirectory() && GLOB_SKIP_DIRS.has(entry.name)) continue;

        visitedEntries++;
        const fullEntryPath = path.join(dir, entry.name);
        let realEntry: string;
        try {
          realEntry = fs.realpathSync(fullEntryPath);
        } catch {
          continue;
        }
        if (!isPathInside(realWorkspace, realEntry)) {
          continue;
        }

        const relPosix = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          walk(fullEntryPath, relPosix);
        } else if (entry.isFile()) {
          collectedFiles.push(relPosix);
        }
      }
    };

    walk(paths.workspaceDir, "");
    return {
      content: filterAndFormatGlobMatches(collectedFiles, compiled.matcher, maxResults),
    };
  } catch (err: unknown) {
    return {
      content: `Error running Glob: ${err instanceof Error ? err.message : String(err)}`,
      isError: true,
    };
  }
}

/**
 * Tool handler: Bash
 * Runs in the sandbox workspace directory via SandboxExecutor with timeout,
 * process tree termination, and strict environment stripping.
 */
export async function executeBash(
  command: string,
  paths: SandboxPaths,
  options?: {
    timeoutMs?: number;
    executor?: SandboxExecutor;
    conversationId?: string;
    userId?: string | null;
    signal?: AbortSignal | undefined;
  }
): Promise<{ content: string; isError?: boolean; exitCode?: number; timedOut?: boolean }> {
  if (options?.conversationId) {
    const rateCheck = checkBashRateLimit(options.conversationId, options.userId);
    if (!rateCheck.allowed) {
      return {
        content: rateCheck.message || "Rate limit exceeded for Bash tool calls.",
        isError: true,
        exitCode: 1,
      };
    }
  }

  if (!command || !command.trim()) {
    return { content: "Error: Empty command.", isError: true, exitCode: 1 };
  }
  if (options?.signal?.aborted) {
    return {
      content: "Error: Command aborted. Process tree killed.",
      isError: true,
      exitCode: 130,
    };
  }

  const executor = options?.executor ?? getSandboxExecutor();
  const timeoutMs = options?.timeoutMs ?? COMMAND_TIMEOUT_MS;
  const start = Date.now();

  const result = await executor.execute(command, paths, {
    timeoutMs,
    ...(options?.signal ? { signal: options.signal } : {}),
  });
  const durationMs = Date.now() - start;

  if (options?.userId) {
    recordBashCpuUsage(options.userId, durationMs);
  }

  const output = [
    result.stdout ? result.stdout.trim() : "",
    result.stderr ? `STDERR:\n${result.stderr.trim()}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  if (result.exitCode !== 0 || result.timedOut) {
    return {
      content: output || `Command exited with code ${result.exitCode}`,
      isError: true,
      exitCode: result.exitCode,
      ...(result.timedOut ? { timedOut: true } : {}),
    };
  }

  return { content: output || "(Command produced no output)", exitCode: result.exitCode };
}

function makeWritableRecursive(targetPath: string): void {
  try {
    const stat = fs.lstatSync(targetPath);
    if (stat.isSymbolicLink()) {
      try {
        fs.unlinkSync(targetPath);
      } catch {
        /* ignore */
      }
      return;
    }
    if (stat.isDirectory()) {
      try {
        fs.chmodSync(targetPath, 0o777);
      } catch {
        /* ignore */
      }
      const entries = fs.readdirSync(targetPath);
      for (const entry of entries) {
        makeWritableRecursive(path.join(targetPath, entry));
      }
    } else {
      try {
        fs.chmodSync(targetPath, 0o666);
      } catch {
        /* ignore */
      }
    }
  } catch {
    /* ignore */
  }
}

/**
 * Deletes the sandbox workspace and mounts for a conversation.
 */
export function cleanupSandbox(conversationId: string): void {
  const baseDir = getSandboxBaseDir(conversationId);
  if (fs.existsSync(baseDir)) {
    makeWritableRecursive(baseDir);
    fs.rmSync(baseDir, { recursive: true, force: true });
  }
}

/**
 * Scans sandboxes and cleans up any that are older than ttlMs.
 */
export function cleanupOldSandboxes(ttlMs = 24 * 60 * 60 * 1000): number {
  const custom = process.env["SANDBOX_BASE_DIR"]?.trim();
  const dbPath = process.env["CHAT_DB_PATH"]?.trim();
  const root =
    custom ||
    (dbPath && dbPath !== ":memory:"
      ? path.join(path.dirname(dbPath), "sandboxes")
      : path.join(os.homedir(), ".local", "share", "openedup", "sandboxes"));
  if (!fs.existsSync(root)) return 0;

  const now = Date.now();
  let cleanedCount = 0;
  const entries = fs.readdirSync(root, { withFileTypes: true });

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const dirPath = path.join(root, entry.name);
    try {
      const stat = fs.statSync(dirPath);
      if (now - stat.mtimeMs > ttlMs) {
        makeWritableRecursive(dirPath);
        fs.rmSync(dirPath, { recursive: true, force: true });
        cleanedCount++;
      }
    } catch {
      // ignore
    }
  }

  return cleanedCount;
}

let janitorInterval: NodeJS.Timeout | null = null;

export function startSandboxJanitor(options?: { ttlMs?: number; intervalMs?: number }): void {
  if (janitorInterval) return;
  const ttlMs = options?.ttlMs ?? 24 * 60 * 60 * 1000;
  const intervalMs = options?.intervalMs ?? 60 * 60 * 1000;

  janitorInterval = setInterval(() => {
    cleanupOldSandboxes(ttlMs);
  }, intervalMs);
  janitorInterval.unref();
}

export function stopSandboxJanitor(): void {
  if (janitorInterval) {
    clearInterval(janitorInterval);
    janitorInterval = null;
  }
}

/**
 * Tool handler: SendUserFile
 * Makes a generated file available to the user as a downloadable chat attachment.
 */
export function executeSendUserFile(
  filePath: string,
  conversationId: string,
  paths: SandboxPaths,
  title?: string
): {
  content: string;
  isError?: boolean;
  attachment?: { downloadUrl: string; fileName: string; sizeBytes: number };
} {
  try {
    const { fullPath } = resolveSandboxPath(filePath, paths, false);

    if (!fs.existsSync(fullPath)) {
      return { content: `Error: File not found in workspace: ${filePath}`, isError: true };
    }

    const stat = fs.statSync(fullPath);
    if (!stat.isFile()) {
      return { content: `Error: Path is not a file: ${filePath}`, isError: true };
    }

    const fileName = path.basename(fullPath);
    const displayTitle = title?.trim().slice(0, 120) || fileName;
    const destPath = path.join(paths.attachmentsDir, fileName);
    fs.copyFileSync(fullPath, destPath);

    const downloadUrl = `/api/conversations/${encodeURIComponent(conversationId)}/files/${encodeURIComponent(fileName)}`;

    return {
      content: `File prepared for user: ${displayTitle} (${fileName}, ${stat.size} bytes). Download URL: ${downloadUrl}`,
      attachment: {
        downloadUrl,
        fileName,
        sizeBytes: stat.size,
      },
    };
  } catch (err: unknown) {
    return {
      content: `Error sending file: ${err instanceof Error ? err.message : String(err)}`,
      isError: true,
    };
  }
}
