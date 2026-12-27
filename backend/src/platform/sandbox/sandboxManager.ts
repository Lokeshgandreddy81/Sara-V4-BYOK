import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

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
  /** What belongs to the skill. If one of them has changed since, none of it is mounted. */
  files: ReadonlyArray<{ relativePath: string; sha256: string }>;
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

/** The folder that holds a folder for each chat, named by its ID. */
function sandboxesRoot(): string {
  const custom = process.env["SANDBOX_BASE_DIR"]?.trim();
  const dbPath = process.env["CHAT_DB_PATH"]?.trim();
  return path.resolve(
    custom ||
      (dbPath && dbPath !== ":memory:"
        ? path.join(path.dirname(dbPath), "sandboxes")
        : path.join(os.homedir(), ".local", "share", "openedup", "sandboxes"))
  );
}

/** Which chat a folder belongs to, also that of an agent's copy. */
export function chatOfFolder(folder: string): string | undefined {
  const root = sandboxesRoot();
  return isPathInside(root, folder)
    ? path.relative(root, path.resolve(folder)).split(path.sep)[0] || undefined
    : undefined;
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
  const root = sandboxesRoot();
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
      mountReadOnly(skill, targetMount);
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

function mountReadOnly({ name, storagePath, files }: SkillMount, target: string): void {
  const contents = files.map(({ relativePath, sha256 }) => {
    const content = fs.readFileSync(path.join(storagePath, relativePath));
    const isUnchanged = createHash("sha256").update(content).digest("hex") === sha256;
    return { relativePath, content, isUnchanged };
  });
  const changed = contents.find(({ isUnchanged }) => !isUnchanged);
  if (changed) {
    console.warn(
      `[sandbox] Left out the skill '${name}': ${changed.relativePath} has changed since it was saved.`
    );
    return;
  }

  const folders = new Set<string>();
  for (const { relativePath, content } of contents) {
    const file = path.join(target, relativePath);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content, { mode: 0o444 });
    for (let folder = path.dirname(file); folder !== target; folder = path.dirname(folder)) {
      folders.add(folder);
    }
  }
  for (const folder of folders) {
    try {
      fs.chmodSync(folder, 0o555); // Read & execute only
    } catch {
      // ignore chmod issues on non-posix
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

export type CompiledGlobMatcher = (relPosixPath: string) => boolean;

const DEFAULT_GLOB_MAX_RESULTS = 100;
const MAX_GLOB_PATTERN_LENGTH = 1_000;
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
  const more = matched.length - maxResults;
  return [
    ...matched.slice(0, maxResults),
    ...(more > 0
      ? [`[${more} more files match. Use a narrower pattern or a higher maxResults.]`]
      : []),
  ].join("\n");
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
