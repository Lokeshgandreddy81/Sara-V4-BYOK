import { createHash, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type {
  SubagentPatchRevisionRequest,
  SubagentPatchVersion,
} from "@charan-interiors/contracts";
import {
  copyWorkspaceSnapshot,
  describeSubagentWorkspace,
  listSubagentWorkspaceChanges,
  subagentWorkspaceExportDir,
  type SubagentWorkspaceHandle,
  type SubagentWorkspaceProvenance,
} from "./subagentPrimitives.js";

const execFileAsync = promisify(execFile);

const MAX_DIFF_FILE_BYTES = 256 * 1024;
const MAX_DIFF_CHARS = 12_000;
const MAX_LCS_CELLS = 400_000;
const MAX_VERIFY_OUTPUT_CHARS = 1_200;
const PREVIEW_FILE = "preview.json";
const PROVENANCE_FILE = "workspace.json";
const BASE_DIR_NAME = "base";
const FILES_DIR_NAME = "files";
const DELETED_FILE_NAME = "deleted.txt";
const VERIFY_DIR_NAME = ".verify";
const ROLLBACK_DIR_NAME = "rollback";
const ROLLBACK_MANIFEST_FILE = "manifest.json";
const SAFE_SEGMENT_RE = /^[a-zA-Z0-9._-]+$/;
const MAX_PATCH_HISTORY = 20;
const VERIFICATION_COMMAND_RE =
  /(?:^|[;&|\s])(?:npm\s+(?:test|run\s+(?:test|check|lint|typecheck|build)\b)|pnpm\s+(?:test|run\s+(?:test|check|lint|typecheck|build)\b)|yarn\s+(?:test|check|lint|typecheck|build)\b|bun\s+test\b|node\s+--test\b|tsx\s+--test\b|pytest\b|python3?\s+-m\s+(?:unittest|pytest)\b|vitest\b|jest\b|mocha\b|cargo\s+test\b|go\s+test\b|ruff\b|tsc\b)/i;

export interface SubagentCommandRun {
  command: string;
  exitCode: number | null;
  timedOut?: boolean;
  outputSnippet?: string;
  ranAt: number;
}

export interface SubagentPatchFile {
  path: string;
  status: "added" | "modified" | "deleted";
  diff: string;
  baseBytes?: number;
  newBytes?: number;
  baseSha256?: string;
  newSha256?: string;
  binary?: boolean;
  diffTruncated?: boolean;
}

export interface SubagentPatchPreview {
  subagentId: string;
  role: string;
  typeName: string;
  /** Export path relative to `sandboxBaseDir` (never a server absolute path). */
  exportPath: string;
  provenance: Omit<SubagentWorkspaceProvenance, "basePath">;
  changedFiles: SubagentPatchFile[];
  commandRuns: SubagentCommandRun[];
  digest: string;
  exportedAt: number;
  /** Latest independent verification run against a fresh copy of parent + patch. */
  verification?: SubagentPatchVerification;
  /** Persistent review comments recorded against the patch or specific changed files. */
  comments?: SubagentPatchComment[];
  /** True once every changed file has been applied; `appliedFiles` tracks partial applies. */
  applied: boolean;
  appliedAt?: number;
  appliedFiles?: string[];
  /** Paths among `appliedFiles` that have saved pre-apply backups under `rollback/`. */
  rollbackFiles?: string[];
  /** Set when applied files were restored via rollback and none remain applied. */
  rolledBack?: boolean;
  rolledBackAt?: number;
  /** The user rejected this patch; it can no longer be applied. */
  rejected?: boolean;
  rejectedAt?: number;
  /** 1 for the first export; increases each time the child exports a different patch. */
  version?: number;
  /** Superseded versions, oldest first (summaries only, at most 20). */
  history?: SubagentPatchVersion[];
  /** Set when the reviewer sent this version back to the child for changes. */
  revisionRequest?: SubagentPatchRevisionRequest;
}

/** Summary kept for a version once the child exports a different patch. */
export function summarizePatchVersion(preview: SubagentPatchPreview): SubagentPatchVersion {
  const outcome: SubagentPatchVersion["outcome"] = preview.applied
    ? "applied"
    : preview.rolledBack
      ? "rolled_back"
      : preview.rejected
        ? "rejected"
        : preview.revisionRequest
          ? "revision_requested"
          : "superseded";
  return {
    version: preview.version ?? 1,
    digest: preview.digest,
    exportedAt: preview.exportedAt,
    ...(preview.provenance.baseRevision ? { baseRevision: preview.provenance.baseRevision } : {}),
    files: preview.changedFiles.map((file) => ({
      path: file.path,
      status: file.status,
      ...(file.newSha256 ? { newSha256: file.newSha256 } : {}),
    })),
    ...(preview.verification
      ? {
          verification: {
            command: preview.verification.command,
            exitCode: preview.verification.exitCode,
            passed: preview.verification.passed,
            verifiedAt: preview.verification.verifiedAt,
          },
        }
      : {}),
    commentsCount: preview.comments?.length ?? 0,
    outcome,
    ...(preview.revisionRequest ? { revisionRequest: preview.revisionRequest } : {}),
  };
}

export interface SubagentPatchComment {
  id: string;
  body: string;
  filePath?: string;
  createdAt: number;
}

export interface SubagentPatchVerification {
  command: string;
  exitCode: number | null;
  passed: boolean;
  timedOut?: boolean;
  outputSnippet?: string;
  verifiedAt: number;
  /** Digest of the preview verified (matches `preview.digest` while current). */
  patchDigest: string;
  /** Workspace basis copied into the scratch directory before applying the patch. */
  basis: "parent";
}

export type VerifyCommandRunner = (
  command: string,
  workspaceDir: string,
  signal?: AbortSignal
) => Promise<{
  exitCode: number | null;
  timedOut?: boolean;
  output?: string;
}>;

export interface VerifySubagentPatchResult {
  verified: boolean;
  verification?: SubagentPatchVerification;
  preview?: SubagentPatchPreview;
  conflicts?: string[];
  error?: string;
}

export interface ApplySubagentPatchResult {
  applied: boolean;
  appliedFiles?: string[];
  deletedFiles?: string[];
  exportPath?: string;
  preview?: SubagentPatchPreview;
  conflicts?: string[];
  error?: string;
}

export interface RollbackSubagentPatchResult {
  rolledBack: boolean;
  restoredFiles?: string[];
  removedFiles?: string[];
  preview?: SubagentPatchPreview;
  conflicts?: string[];
  error?: string;
}

interface RollbackManifestEntry {
  path: string;
  hadOriginal: boolean;
  originalSha256?: string;
  appliedSha256: string | null;
  savedAt: number;
}

interface RollbackManifest {
  digest: string;
  entries: Record<string, RollbackManifestEntry>;
}

function sha256(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function isInsideRoot(root: string, target: string): boolean {
  const rel = path.relative(path.resolve(root), path.resolve(target));
  return rel === "" || (!rel.startsWith(`..${path.sep}`) && rel !== ".." && !path.isAbsolute(rel));
}

function isSafeRelativePatchPath(relative: string): boolean {
  if (!relative || relative.includes("\0") || path.isAbsolute(relative)) return false;
  const normalized = path.posix.normalize(relative.replaceAll("\\", "/"));
  if (normalized === "." || normalized === ".." || normalized.startsWith("../")) return false;
  return !normalized.split("/").some((segment) => segment === ".git" || segment === "..");
}

function assertSafeSubagentId(raw: string): string {
  const trimmed = raw.trim();
  if (
    !trimmed ||
    trimmed === "." ||
    trimmed === ".." ||
    trimmed.includes("..") ||
    !SAFE_SEGMENT_RE.test(trimmed)
  ) {
    throw new Error("Invalid subagentConversationId for patch preview.");
  }
  return trimmed;
}

async function assertRealPathInsideRoot(rootDir: string, targetPath: string): Promise<boolean> {
  const realRoot = await fs.realpath(rootDir).catch(() => null);
  if (!realRoot) return false;
  let probe = path.resolve(targetPath);
  while (true) {
    const lstat = await fs.lstat(probe).catch(() => null);
    if (lstat) {
      if (lstat.isSymbolicLink() && probe === path.resolve(targetPath)) return false;
      const realProbe = await fs.realpath(probe).catch(() => null);
      return Boolean(realProbe && isInsideRoot(realRoot, realProbe));
    }
    const parent = path.dirname(probe);
    if (parent === probe) return false;
    probe = parent;
  }
}

async function readFileBytesIfRegular(filePath: string): Promise<Buffer | null> {
  const lstat = await fs.lstat(filePath).catch(() => null);
  if (!lstat || lstat.isSymbolicLink() || !lstat.isFile()) return null;
  return fs.readFile(filePath).catch(() => null);
}

async function readGitBaseBytes(
  workspaceDir: string,
  baseRevision: string,
  relative: string
): Promise<Buffer | null> {
  try {
    const { stdout } = await execFileAsync(
      "git",
      ["-C", workspaceDir, "show", `${baseRevision}:${relative}`],
      { encoding: "buffer", timeout: 10_000, maxBuffer: 16 * 1024 * 1024 }
    );
    return Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout);
  } catch {
    return null;
  }
}

function splitTextLines(content: string): string[] {
  if (!content) return [];
  const normalized = content.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  if (normalized.endsWith("\n")) lines.pop();
  return lines;
}

type DiffOp = { kind: " " | "-" | "+"; line: string };

function computeLineOps(oldLines: readonly string[], newLines: readonly string[]): DiffOp[] {
  let prefix = 0;
  const minLen = Math.min(oldLines.length, newLines.length);
  while (prefix < minLen && oldLines[prefix] === newLines[prefix]) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < oldLines.length - prefix &&
    suffix < newLines.length - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const midOld = oldLines.slice(prefix, oldLines.length - suffix);
  const midNew = newLines.slice(prefix, newLines.length - suffix);
  const ops: DiffOp[] = [];
  for (let i = 0; i < prefix; i += 1) ops.push({ kind: " ", line: oldLines[i]! });

  if (midOld.length * midNew.length > MAX_LCS_CELLS) {
    for (const line of midOld) ops.push({ kind: "-", line });
    for (const line of midNew) ops.push({ kind: "+", line });
  } else {
    const m = midOld.length;
    const n = midNew.length;
    const dp: Int32Array[] = Array.from({ length: m + 1 }, () => new Int32Array(n + 1));
    for (let i = m - 1; i >= 0; i -= 1) {
      for (let j = n - 1; j >= 0; j -= 1) {
        dp[i]![j] =
          midOld[i] === midNew[j]
            ? dp[i + 1]![j + 1]! + 1
            : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
      }
    }
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (midOld[i] === midNew[j]) {
        ops.push({ kind: " ", line: midOld[i]! });
        i += 1;
        j += 1;
      } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
        ops.push({ kind: "-", line: midOld[i]! });
        i += 1;
      } else {
        ops.push({ kind: "+", line: midNew[j]! });
        j += 1;
      }
    }
    while (i < m) ops.push({ kind: "-", line: midOld[i++]! });
    while (j < n) ops.push({ kind: "+", line: midNew[j++]! });
  }

  for (let i = oldLines.length - suffix; i < oldLines.length; i += 1) {
    ops.push({ kind: " ", line: oldLines[i]! });
  }
  return ops;
}

export function formatUnifiedDiff(
  relative: string,
  beforeBuf: Buffer | null,
  afterBuf: Buffer | null
): { diff: string; binary: boolean; truncated: boolean } {
  const status = !beforeBuf ? "added" : !afterBuf ? "deleted" : "modified";
  const isBinary =
    Boolean(beforeBuf?.subarray(0, 4096).includes(0)) ||
    Boolean(afterBuf?.subarray(0, 4096).includes(0));
  if (isBinary) {
    return {
      diff: `Binary file ${relative} (${status}: ${beforeBuf?.byteLength ?? 0} -> ${afterBuf?.byteLength ?? 0} bytes)`,
      binary: true,
      truncated: false,
    };
  }
  if (
    (beforeBuf?.byteLength ?? 0) > MAX_DIFF_FILE_BYTES ||
    (afterBuf?.byteLength ?? 0) > MAX_DIFF_FILE_BYTES
  ) {
    return {
      diff: `Large file ${relative} (${status}: ${beforeBuf?.byteLength ?? 0} -> ${afterBuf?.byteLength ?? 0} bytes; diff omitted)`,
      binary: false,
      truncated: true,
    };
  }

  const oldLines = beforeBuf ? splitTextLines(beforeBuf.toString("utf8")) : [];
  const newLines = afterBuf ? splitTextLines(afterBuf.toString("utf8")) : [];
  const ops = computeLineOps(oldLines, newLines);

  const changeIndices: number[] = [];
  for (let i = 0; i < ops.length; i += 1) {
    if (ops[i]!.kind !== " ") changeIndices.push(i);
  }
  if (changeIndices.length === 0) {
    return { diff: "", binary: false, truncated: false };
  }

  const headerOld = beforeBuf ? `a/${relative}` : "/dev/null";
  const headerNew = afterBuf ? `b/${relative}` : "/dev/null";
  const linesOut: string[] = [`--- ${headerOld}`, `+++ ${headerNew}`];

  const context = 3;
  let hunkIdx = 0;
  while (hunkIdx < changeIndices.length) {
    const startIdx = Math.max(0, changeIndices[hunkIdx]! - context);
    let endIdx = Math.min(ops.length - 1, changeIndices[hunkIdx]! + context);
    while (
      hunkIdx + 1 < changeIndices.length &&
      changeIndices[hunkIdx + 1]! - context <= endIdx + 1
    ) {
      hunkIdx += 1;
      endIdx = Math.min(ops.length - 1, changeIndices[hunkIdx]! + context);
    }

    let oldStart = 1;
    let newStart = 1;
    for (let k = 0; k < startIdx; k += 1) {
      if (ops[k]!.kind !== "+") oldStart += 1;
      if (ops[k]!.kind !== "-") newStart += 1;
    }
    let oldCount = 0;
    let newCount = 0;
    const hunkBody: string[] = [];
    for (let k = startIdx; k <= endIdx; k += 1) {
      const op = ops[k]!;
      if (op.kind !== "+") oldCount += 1;
      if (op.kind !== "-") newCount += 1;
      hunkBody.push(`${op.kind}${op.line}`);
    }
    if (!beforeBuf) oldStart = 0;
    if (!afterBuf) newStart = 0;
    linesOut.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`);
    linesOut.push(...hunkBody);
    hunkIdx += 1;
  }

  const joined = linesOut.join("\n");
  if (joined.length <= MAX_DIFF_CHARS) {
    return { diff: joined, binary: false, truncated: false };
  }
  return {
    diff: `${joined.slice(0, MAX_DIFF_CHARS)}\n... [diff truncated]`,
    binary: false,
    truncated: true,
  };
}

function computePreviewDigest(
  baseRevision: string | undefined,
  changedFiles: readonly SubagentPatchFile[]
): string {
  const payload = {
    baseRevision: baseRevision ?? null,
    files: changedFiles.map((file) => ({
      path: file.path,
      status: file.status,
      baseSha256: file.baseSha256 ?? null,
      newSha256: file.newSha256 ?? null,
    })),
  };
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

async function readBaseBytesForWorkspace(
  handle: Pick<
    SubagentWorkspaceHandle,
    "workspaceDir" | "isolatedRootDir" | "isGitWorktree" | "provenance"
  >,
  relative: string
): Promise<Buffer | null> {
  if (handle.isGitWorktree && handle.provenance.baseRevision) {
    return readGitBaseBytes(handle.workspaceDir, handle.provenance.baseRevision, relative);
  }
  if (!handle.isolatedRootDir) return null;
  const baseRoot = path.join(handle.isolatedRootDir, BASE_DIR_NAME);
  const candidate = path.resolve(baseRoot, relative);
  if (!isInsideRoot(baseRoot, candidate)) return null;
  return readFileBytesIfRegular(candidate);
}

/**
 * Exports an isolated workspace's edits and command runs into `subagent-exports/<id>`
 * along with `preview.json` and `base/` snapshots. Leaves the isolated workspace intact.
 */
export async function exportSubagentWorkspacePreview(params: {
  handle: Pick<
    SubagentWorkspaceHandle,
    "mode" | "workspaceDir" | "isolatedRootDir" | "isGitWorktree" | "provenance"
  >;
  sandboxBaseDir: string;
  subagentId: string;
  role: string;
  typeName: string;
  commandRuns?: readonly SubagentCommandRun[];
  previousPreview?: SubagentPatchPreview | null;
}): Promise<SubagentPatchPreview | null> {
  const { handle } = params;
  if (handle.mode === "inherit" || !handle.isolatedRootDir) {
    return null;
  }
  const safeId = assertSafeSubagentId(params.subagentId);
  const changes = await listSubagentWorkspaceChanges(handle);
  const commandRuns = [...(params.commandRuns ?? [])];

  const changedFiles: SubagentPatchFile[] = [];
  const exportDir = subagentWorkspaceExportDir(handle.isolatedRootDir);
  const filesDir = path.join(exportDir, FILES_DIR_NAME);
  const baseExportDir = path.join(exportDir, BASE_DIR_NAME);

  const filePayloads: Array<{
    meta: SubagentPatchFile;
    afterBuf: Buffer | null;
    beforeBuf: Buffer | null;
  }> = [];

  for (const relative of changes.changed) {
    if (!isSafeRelativePatchPath(relative)) continue;
    const target = path.resolve(handle.workspaceDir, relative);
    if (!isInsideRoot(handle.workspaceDir, target)) continue;
    if (!(await assertRealPathInsideRoot(handle.workspaceDir, target))) continue;
    const afterBuf = await readFileBytesIfRegular(target);
    if (!afterBuf) continue;
    const beforeBuf = await readBaseBytesForWorkspace(handle, relative);
    const status: "added" | "modified" = beforeBuf ? "modified" : "added";
    const diffInfo = formatUnifiedDiff(relative, beforeBuf, afterBuf);
    const meta: SubagentPatchFile = {
      path: relative,
      status,
      diff: diffInfo.diff,
      ...(beforeBuf ? { baseBytes: beforeBuf.byteLength, baseSha256: sha256(beforeBuf) } : {}),
      newBytes: afterBuf.byteLength,
      newSha256: sha256(afterBuf),
      ...(diffInfo.binary ? { binary: true } : {}),
      ...(diffInfo.truncated ? { diffTruncated: true } : {}),
    };
    changedFiles.push(meta);
    filePayloads.push({ meta, afterBuf, beforeBuf });
  }

  for (const relative of changes.deleted) {
    if (!isSafeRelativePatchPath(relative)) continue;
    const beforeBuf = await readBaseBytesForWorkspace(handle, relative);
    const diffInfo = formatUnifiedDiff(relative, beforeBuf, null);
    const meta: SubagentPatchFile = {
      path: relative,
      status: "deleted",
      diff: diffInfo.diff,
      ...(beforeBuf ? { baseBytes: beforeBuf.byteLength, baseSha256: sha256(beforeBuf) } : {}),
      ...(diffInfo.binary ? { binary: true } : {}),
      ...(diffInfo.truncated ? { diffTruncated: true } : {}),
    };
    changedFiles.push(meta);
    filePayloads.push({ meta, afterBuf: null, beforeBuf });
  }

  if (changedFiles.length === 0 && commandRuns.length === 0) {
    return null;
  }

  return withPatchLock(path.resolve(exportDir), async () => {
    await fs.rm(filesDir, { recursive: true, force: true });
    await fs.rm(baseExportDir, { recursive: true, force: true });
    await fs.rm(path.join(exportDir, DELETED_FILE_NAME), { force: true });
    await fs.mkdir(exportDir, { recursive: true });

    for (const item of filePayloads) {
      if (item.afterBuf) {
        const dest = path.resolve(filesDir, item.meta.path);
        if (!isInsideRoot(filesDir, dest)) throw new Error("Changed path escapes export root.");
        await fs.mkdir(path.dirname(dest), { recursive: true });
        await fs.writeFile(dest, item.afterBuf);
      }
      if (item.beforeBuf) {
        const baseDest = path.resolve(baseExportDir, item.meta.path);
        if (!isInsideRoot(baseExportDir, baseDest))
          throw new Error("Base path escapes export root.");
        await fs.mkdir(path.dirname(baseDest), { recursive: true });
        await fs.writeFile(baseDest, item.beforeBuf);
      }
    }

    const deletedPaths = changedFiles
      .filter((file) => file.status === "deleted")
      .map((file) => file.path);
    if (deletedPaths.length > 0) {
      await fs.writeFile(path.join(exportDir, DELETED_FILE_NAME), `${deletedPaths.join("\n")}\n`);
    }

    await fs.writeFile(
      path.join(exportDir, PROVENANCE_FILE),
      JSON.stringify(handle.provenance, null, 2)
    );

    const digest = computePreviewDigest(handle.provenance.baseRevision, changedFiles);
    // Review decisions live on disk (the HTTP review API writes them there), so a
    // re-export never forgets an apply or a rejection of the same patch.
    const previous =
      (await readPreviewFile(path.join(exportDir, PREVIEW_FILE))) ?? params.previousPreview ?? null;
    const sameReview = previous?.digest === digest ? previous : null;
    // A different digest is a new version; the previous one is kept as a summary.
    const history =
      previous && !sameReview
        ? [...(previous.history ?? []), summarizePatchVersion(previous)].slice(-MAX_PATCH_HISTORY)
        : (previous?.history ?? []);
    const version = previous
      ? sameReview
        ? (previous.version ?? 1)
        : (previous.version ?? 1) + 1
      : 1;
    const preview: SubagentPatchPreview = {
      subagentId: safeId,
      role: params.role,
      typeName: params.typeName,
      exportPath: path.relative(params.sandboxBaseDir, exportDir).split(path.sep).join("/"),
      provenance: describeSubagentWorkspace(handle.provenance),
      changedFiles,
      commandRuns,
      digest,
      exportedAt: Date.now(),
      ...(sameReview?.verification && sameReview.verification.patchDigest === digest
        ? { verification: sameReview.verification }
        : {}),
      ...(sameReview?.comments?.length ? { comments: sameReview.comments } : {}),
      applied: sameReview?.applied === true,
      ...(sameReview?.appliedAt !== undefined ? { appliedAt: sameReview.appliedAt } : {}),
      ...(sameReview?.appliedFiles?.length ? { appliedFiles: sameReview.appliedFiles } : {}),
      ...(sameReview?.rollbackFiles?.length ? { rollbackFiles: sameReview.rollbackFiles } : {}),
      ...(sameReview?.rolledBack ? { rolledBack: true } : {}),
      ...(sameReview?.rolledBackAt !== undefined ? { rolledBackAt: sameReview.rolledBackAt } : {}),
      ...(sameReview?.rejected ? { rejected: true } : {}),
      ...(sameReview?.rejectedAt !== undefined ? { rejectedAt: sameReview.rejectedAt } : {}),
      ...(sameReview?.revisionRequest ? { revisionRequest: sameReview.revisionRequest } : {}),
      version,
      ...(history.length > 0 ? { history } : {}),
    };

    await fs.writeFile(path.join(exportDir, PREVIEW_FILE), JSON.stringify(preview, null, 2));
    return preview;
  });
}

async function readPreviewFile(previewPath: string): Promise<SubagentPatchPreview | null> {
  try {
    return JSON.parse(await fs.readFile(previewPath, "utf8")) as SubagentPatchPreview;
  } catch {
    return null;
  }
}

export async function readSubagentPatchPreview(
  sandboxBaseDir: string,
  subagentConversationId: string
): Promise<SubagentPatchPreview | null> {
  const safeId = assertSafeSubagentId(subagentConversationId);
  return readPreviewFile(path.join(sandboxBaseDir, "subagent-exports", safeId, PREVIEW_FILE));
}

/** Every exported patch preview in a conversation's sandbox, newest first. */
export async function listSubagentPatchPreviews(
  sandboxBaseDir: string
): Promise<SubagentPatchPreview[]> {
  const exportsRoot = path.join(sandboxBaseDir, "subagent-exports");
  const entries = await fs.readdir(exportsRoot, { withFileTypes: true }).catch(() => []);
  const previews: SubagentPatchPreview[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !SAFE_SEGMENT_RE.test(entry.name)) continue;
    const preview = await readPreviewFile(path.join(exportsRoot, entry.name, PREVIEW_FILE));
    if (preview && preview.subagentId === entry.name) previews.push(preview);
  }
  return previews.sort((a, b) => b.exportedAt - a.exportedAt);
}

// One review decision at a time per patch, so two applies cannot interleave.
const patchLocks = new Map<string, Promise<unknown>>();
async function withPatchLock<T>(key: string, run: () => Promise<T>): Promise<T> {
  const previous = patchLocks.get(key) ?? Promise.resolve();
  const current = previous.catch(() => undefined).then(run);
  patchLocks.set(key, current);
  try {
    return await current;
  } finally {
    if (patchLocks.get(key) === current) patchLocks.delete(key);
  }
}

/** Rejects a reviewed patch so it can never be applied. Files already applied stay applied. */
export async function rejectSubagentPatch(params: {
  sandboxBaseDir: string;
  subagentConversationId: string;
  expectedDigest: string;
}): Promise<{ rejected: boolean; preview?: SubagentPatchPreview; error?: string }> {
  let safeId: string;
  try {
    safeId = assertSafeSubagentId(params.subagentConversationId);
  } catch (err) {
    return { rejected: false, error: err instanceof Error ? err.message : "Invalid subagent ID." };
  }
  const exportDir = path.join(path.resolve(params.sandboxBaseDir), "subagent-exports", safeId);
  return withPatchLock(exportDir, async () => {
    const preview = await readPreviewFile(path.join(exportDir, PREVIEW_FILE));
    if (!preview)
      return { rejected: false, error: `No exported patch preview found for '${safeId}'.` };
    if (preview.digest !== params.expectedDigest) {
      return {
        rejected: false,
        error: "The patch changed after it was reviewed. Review the new preview first.",
      };
    }
    if (preview.applied) return { rejected: false, error: "This patch has already been applied." };
    if (preview.rejected) return { rejected: true, preview };
    const updated: SubagentPatchPreview = { ...preview, rejected: true, rejectedAt: Date.now() };
    await fs.writeFile(path.join(exportDir, PREVIEW_FILE), JSON.stringify(updated, null, 2));
    return { rejected: true, preview: updated };
  });
}

/**
 * Sends this version back to the child: records the note as a review comment and marks the
 * version so it no longer counts as awaiting approval. The next export becomes a new version.
 */
export async function requestSubagentPatchRevision(params: {
  sandboxBaseDir: string;
  subagentConversationId: string;
  expectedDigest: string;
  note: string;
}): Promise<{ requested: boolean; preview?: SubagentPatchPreview; error?: string }> {
  let safeId: string;
  try {
    safeId = assertSafeSubagentId(params.subagentConversationId);
  } catch (err) {
    return { requested: false, error: err instanceof Error ? err.message : "Invalid subagent ID." };
  }
  const note = params.note.trim();
  if (!note || note.length > 2_000) {
    return { requested: false, error: "Revision notes must be between 1 and 2000 characters." };
  }
  const exportDir = path.join(path.resolve(params.sandboxBaseDir), "subagent-exports", safeId);
  return withPatchLock(exportDir, async () => {
    const preview = await readPreviewFile(path.join(exportDir, PREVIEW_FILE));
    if (!preview) {
      return { requested: false, error: `No exported patch preview found for '${safeId}'.` };
    }
    if (preview.digest !== params.expectedDigest) {
      return {
        requested: false,
        error: "The patch changed after it was reviewed. Review the new preview first.",
      };
    }
    if (preview.applied || (preview.appliedFiles?.length ?? 0) > 0) {
      return { requested: false, error: "Applied changes cannot be sent back for revision." };
    }
    if (preview.rejected) return { requested: false, error: "This patch has been rejected." };
    const requestedAt = Date.now();
    const updated: SubagentPatchPreview = {
      ...preview,
      revisionRequest: { note, requestedAt },
      comments: [
        ...(preview.comments ?? []),
        { id: randomUUID(), body: `Revision requested: ${note}`, createdAt: requestedAt },
      ].slice(-200),
    };
    await fs.writeFile(path.join(exportDir, PREVIEW_FILE), JSON.stringify(updated, null, 2));
    return { requested: true, preview: updated };
  });
}

/** Appends a persistent review comment to a patch overall or to one changed file. */
export async function commentSubagentPatch(params: {
  sandboxBaseDir: string;
  subagentConversationId: string;
  expectedDigest: string;
  body: string;
  filePath?: string | undefined;
}): Promise<{
  commented: boolean;
  comment?: SubagentPatchComment;
  preview?: SubagentPatchPreview;
  error?: string;
}> {
  let safeId: string;
  try {
    safeId = assertSafeSubagentId(params.subagentConversationId);
  } catch (err) {
    return {
      commented: false,
      error: err instanceof Error ? err.message : "Invalid subagent ID.",
    };
  }
  const body = params.body.trim();
  if (!body || body.length > 2_000) {
    return {
      commented: false,
      error: "Comment text must be between 1 and 2000 characters.",
    };
  }
  const filePath = params.filePath?.trim() || undefined;
  const exportDir = path.join(path.resolve(params.sandboxBaseDir), "subagent-exports", safeId);
  return withPatchLock(exportDir, async () => {
    const preview = await readPreviewFile(path.join(exportDir, PREVIEW_FILE));
    if (!preview) {
      return { commented: false, error: `No exported patch preview found for '${safeId}'.` };
    }
    if (preview.digest !== params.expectedDigest) {
      return {
        commented: false,
        error: "The patch changed after it was reviewed. Review the new preview first.",
      };
    }
    if (filePath && !preview.changedFiles.some((file) => file.path === filePath)) {
      return {
        commented: false,
        error: `File '${filePath}' is not part of this patch preview.`,
      };
    }
    const comment: SubagentPatchComment = {
      id: randomUUID(),
      body,
      ...(filePath ? { filePath } : {}),
      createdAt: Date.now(),
    };
    const nextComments = [...(preview.comments ?? []), comment].slice(-200);
    const updated: SubagentPatchPreview = {
      ...preview,
      comments: nextComments,
    };
    await fs.writeFile(path.join(exportDir, PREVIEW_FILE), JSON.stringify(updated, null, 2));
    return { commented: true, comment, preview: updated };
  });
}

/**
 * Applies an exported patch from `subagent-exports/<id>` to `parentWorkspaceDir`.
 * Refuses unless `approvedByUser` is true and every selected path passes conflict
 * and workspace-containment checks before any parent file is mutated.
 */
export async function applySubagentWorkspaceExport(
  params: ApplySubagentWorkspaceExportParams
): Promise<ApplySubagentPatchResult> {
  let exportKey: string;
  try {
    exportKey = path.join(
      path.resolve(params.sandboxBaseDir),
      "subagent-exports",
      assertSafeSubagentId(params.subagentConversationId)
    );
  } catch (err) {
    return { applied: false, error: err instanceof Error ? err.message : "Invalid subagent ID." };
  }
  return withPatchLock(exportKey, () => applyUnlocked(params));
}

interface ApplySubagentWorkspaceExportParams {
  sandboxBaseDir: string;
  parentWorkspaceDir: string;
  subagentConversationId: string;
  approvedByUser: boolean;
  files?: readonly string[] | undefined;
  /**
   * The digest of the preview the user approved. The export may be rewritten
   * while an approval is pending (for example the implementer resumes), so a
   * different digest is refused rather than applied.
   */
  expectedDigest?: string | undefined;
}

async function applyUnlocked(
  params: ApplySubagentWorkspaceExportParams
): Promise<ApplySubagentPatchResult> {
  if (!params.approvedByUser) {
    return {
      applied: false,
      error:
        "Applying implementer changes to the parent workspace requires explicit user review and approval.",
    };
  }

  let safeId: string;
  try {
    safeId = assertSafeSubagentId(params.subagentConversationId);
  } catch (err) {
    return { applied: false, error: err instanceof Error ? err.message : "Invalid subagent ID." };
  }

  const exportDir = path.join(path.resolve(params.sandboxBaseDir), "subagent-exports", safeId);
  const preview = await readSubagentPatchPreview(params.sandboxBaseDir, safeId);
  if (!preview) {
    return { applied: false, error: `No exported patch preview found for '${safeId}'.` };
  }
  if (preview.changedFiles.length === 0) {
    return { applied: false, error: "This implementer produced no file changes to apply." };
  }
  if (preview.applied) {
    return { applied: false, error: "This patch preview has already been applied." };
  }
  if (preview.rejected) {
    return { applied: false, error: "This patch was rejected and cannot be applied." };
  }
  if (params.expectedDigest !== undefined && params.expectedDigest !== preview.digest) {
    return {
      applied: false,
      error:
        "The patch changed after it was reviewed. Review the new preview and approve it again.",
    };
  }

  // A partial apply leaves the other files reviewable and applicable later.
  const alreadyApplied = new Set(preview.appliedFiles ?? []);
  let selected = preview.changedFiles.filter((file) => !alreadyApplied.has(file.path));
  if (params.files !== undefined) {
    if (params.files.length === 0) {
      return { applied: false, error: "Select at least one file to apply." };
    }
    const wanted = new Set(params.files);
    if ([...wanted].some((file) => alreadyApplied.has(file))) {
      return { applied: false, error: "One or more selected files have already been applied." };
    }
    selected = preview.changedFiles.filter((file) => wanted.has(file.path));
    if (selected.length !== wanted.size) {
      return {
        applied: false,
        error: "One or more selected file paths are not in the patch preview.",
      };
    }
  }

  const parentRoot = path.resolve(params.parentWorkspaceDir);
  await fs.mkdir(parentRoot, { recursive: true });
  const staged = await validateAndLoadPatchFiles({
    parentRoot,
    exportDir,
    files: selected,
  });
  if (!staged.ok) {
    return {
      applied: false,
      ...(staged.conflicts ? { conflicts: staged.conflicts } : {}),
      error: staged.error,
    };
  }

  const rollbackFiles = await saveRollbackBackups(
    exportDir,
    preview.digest,
    selected,
    staged.originalBytes,
    staged.verifiedBytes
  );

  const { appliedFiles, deletedFiles } = await writeStagedPatchFiles(
    parentRoot,
    selected,
    staged.verifiedBytes
  );

  const allApplied = [...alreadyApplied, ...appliedFiles, ...deletedFiles];
  const { rolledBack: _rb, rolledBackAt: _rba, ...basePreview } = preview;
  const updatedPreview: SubagentPatchPreview = {
    ...basePreview,
    applied: allApplied.length >= preview.changedFiles.length,
    appliedAt: Date.now(),
    appliedFiles: allApplied,
    ...(rollbackFiles.length > 0 ? { rollbackFiles } : {}),
  };
  await fs.writeFile(path.join(exportDir, PREVIEW_FILE), JSON.stringify(updatedPreview, null, 2));

  return {
    applied: true,
    appliedFiles,
    deletedFiles,
    exportPath: preview.exportPath,
    preview: updatedPreview,
  };
}

/**
 * Picks an explicit override command or the implementer's latest test/check command
 * (falling back to the last recorded command) without involving any model.
 */
export function selectVerificationCommand(
  preview: Pick<SubagentPatchPreview, "commandRuns">,
  requestedCommand?: string
): string | null {
  const override = requestedCommand?.trim();
  if (override) return override.slice(0, 1_000);
  for (let i = preview.commandRuns.length - 1; i >= 0; i -= 1) {
    const cmd = preview.commandRuns[i]?.command.trim();
    if (cmd && VERIFICATION_COMMAND_RE.test(cmd)) return cmd;
  }
  for (let i = preview.commandRuns.length - 1; i >= 0; i -= 1) {
    const cmd = preview.commandRuns[i]?.command.trim();
    if (cmd) return cmd;
  }
  return null;
}

function sanitizeVerificationOutput(
  raw: string | undefined,
  pathsToRedact: readonly string[]
): string | undefined {
  if (!raw) return undefined;
  let cleaned = raw;
  const replacements = new Map<string, string>();
  for (const candidate of pathsToRedact) {
    if (!candidate) continue;
    const resolved = path.resolve(candidate);
    replacements.set(candidate, "[workspace]");
    replacements.set(resolved, "[workspace]");
    replacements.set(resolved.split(path.sep).join("/"), "[workspace]");
  }
  const sorted = [...replacements.keys()].sort((a, b) => b.length - a.length);
  for (const needle of sorted) {
    if (needle.length > 1) {
      cleaned = cleaned.replaceAll(needle, replacements.get(needle)!);
    }
  }
  const trimmed = cleaned.trim();
  if (!trimmed) return undefined;
  return trimmed.length > MAX_VERIFY_OUTPUT_CHARS
    ? trimmed.slice(0, MAX_VERIFY_OUTPUT_CHARS)
    : trimmed;
}

async function validateAndLoadPatchFiles(params: {
  parentRoot: string;
  exportDir: string;
  files: readonly SubagentPatchFile[];
  conflictFreePaths?: ReadonlySet<string>;
}): Promise<
  | {
      ok: true;
      verifiedBytes: Map<string, Buffer>;
      originalBytes: Map<string, Buffer | null>;
    }
  | { ok: false; conflicts?: string[]; error: string }
> {
  const { parentRoot, exportDir, files, conflictFreePaths } = params;
  const filesDir = path.join(exportDir, FILES_DIR_NAME);
  const conflicts: string[] = [];
  // The exact bytes whose hashes were checked; these, not a re-read, are written.
  const verifiedBytes = new Map<string, Buffer>();
  const originalBytes = new Map<string, Buffer | null>();

  for (const file of files) {
    if (!isSafeRelativePatchPath(file.path)) {
      return { ok: false, error: `Unsafe patch target path '${file.path}'.` };
    }
    const target = path.resolve(parentRoot, file.path);
    if (
      !isInsideRoot(parentRoot, target) ||
      !(await assertRealPathInsideRoot(parentRoot, target))
    ) {
      return { ok: false, error: `Target path '${file.path}' escapes the parent workspace.` };
    }

    const checkConflict = !conflictFreePaths?.has(file.path);
    const currentLstat = checkConflict ? await fs.lstat(target).catch(() => null) : null;
    if (currentLstat && (currentLstat.isSymbolicLink() || currentLstat.isDirectory())) {
      conflicts.push(file.path);
      continue;
    }
    const currentBytes = currentLstat ? await fs.readFile(target).catch(() => null) : null;
    const currentHash = currentBytes ? sha256(currentBytes) : null;
    if (checkConflict) {
      originalBytes.set(file.path, currentBytes);
    }

    if (file.status === "added") {
      if (checkConflict && currentHash !== null && currentHash !== file.newSha256) {
        conflicts.push(file.path);
      }
      const source = path.resolve(filesDir, file.path);
      const sourceBytes = isInsideRoot(filesDir, source)
        ? await readFileBytesIfRegular(source)
        : null;
      if (!sourceBytes) {
        return { ok: false, error: `Exported file '${file.path}' is missing.` };
      }
      if (sha256(sourceBytes) !== file.newSha256) {
        return {
          ok: false,
          error: `Exported file '${file.path}' no longer matches the reviewed preview.`,
        };
      }
      verifiedBytes.set(file.path, sourceBytes);
    } else if (file.status === "modified") {
      if (
        checkConflict &&
        (currentHash === null ||
          (file.baseSha256 && currentHash !== file.baseSha256 && currentHash !== file.newSha256))
      ) {
        conflicts.push(file.path);
      }
      const source = path.resolve(filesDir, file.path);
      const sourceBytes = isInsideRoot(filesDir, source)
        ? await readFileBytesIfRegular(source)
        : null;
      if (!sourceBytes) {
        return { ok: false, error: `Exported file '${file.path}' is missing.` };
      }
      if (sha256(sourceBytes) !== file.newSha256) {
        return {
          ok: false,
          error: `Exported file '${file.path}' no longer matches the reviewed preview.`,
        };
      }
      verifiedBytes.set(file.path, sourceBytes);
    } else if (file.status === "deleted") {
      // Without a recorded base, the parent's copy may hold edits the implementer never saw.
      if (checkConflict && currentHash !== null && currentHash !== file.baseSha256) {
        conflicts.push(file.path);
      }
    }
  }

  if (conflicts.length > 0) {
    return {
      ok: false,
      conflicts,
      error: `Parent workspace changed since the isolated snapshot/base: ${conflicts.join(", ")}.`,
    };
  }

  return { ok: true, verifiedBytes, originalBytes };
}

async function readRollbackManifest(rollbackDir: string): Promise<RollbackManifest | null> {
  try {
    const raw = JSON.parse(
      await fs.readFile(path.join(rollbackDir, ROLLBACK_MANIFEST_FILE), "utf8")
    ) as RollbackManifest;
    if (!raw || typeof raw.digest !== "string" || !raw.entries || typeof raw.entries !== "object") {
      return null;
    }
    return raw;
  } catch {
    return null;
  }
}

async function saveRollbackBackups(
  exportDir: string,
  digest: string,
  files: readonly SubagentPatchFile[],
  originalBytes: ReadonlyMap<string, Buffer | null>,
  verifiedBytes: ReadonlyMap<string, Buffer>
): Promise<string[]> {
  const rollbackDir = path.join(exportDir, ROLLBACK_DIR_NAME);
  const rollbackFilesDir = path.join(rollbackDir, FILES_DIR_NAME);
  const existing = await readRollbackManifest(rollbackDir);
  const entries: Record<string, RollbackManifestEntry> =
    existing && existing.digest === digest ? { ...existing.entries } : {};
  if (!existing || existing.digest !== digest) {
    await fs.rm(rollbackFilesDir, { recursive: true, force: true });
  }
  await fs.mkdir(rollbackDir, { recursive: true });

  for (const file of files) {
    if (entries[file.path]) continue;
    const origBuf = originalBytes.get(file.path) ?? null;
    const appliedBytes = file.status === "deleted" ? null : verifiedBytes.get(file.path);
    const appliedSha256 =
      file.status === "deleted"
        ? null
        : (file.newSha256 ?? (appliedBytes ? sha256(appliedBytes) : null));
    if (origBuf !== null) {
      const dest = path.resolve(rollbackFilesDir, file.path);
      if (!isInsideRoot(rollbackFilesDir, dest)) {
        throw new Error(`Rollback backup path '${file.path}' escapes export root.`);
      }
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.writeFile(dest, origBuf);
      entries[file.path] = {
        path: file.path,
        hadOriginal: true,
        originalSha256: sha256(origBuf),
        appliedSha256,
        savedAt: Date.now(),
      };
    } else {
      entries[file.path] = {
        path: file.path,
        hadOriginal: false,
        appliedSha256,
        savedAt: Date.now(),
      };
    }
  }

  const manifest: RollbackManifest = { digest, entries };
  await fs.writeFile(
    path.join(rollbackDir, ROLLBACK_MANIFEST_FILE),
    JSON.stringify(manifest, null, 2)
  );
  return Object.keys(entries);
}

/**
 * Restores pre-apply parent files saved in `subagent-exports/<id>/rollback/`.
 * Checks parent workspace conflicts and backup SHA-256 integrity before mutating
 * any file, supporting full or selective rollback across partial applies.
 */
export async function rollbackSubagentWorkspaceExport(params: {
  sandboxBaseDir: string;
  parentWorkspaceDir: string;
  subagentConversationId: string;
  approvedByUser: boolean;
  files?: readonly string[] | undefined;
  expectedDigest?: string | undefined;
}): Promise<RollbackSubagentPatchResult> {
  if (!params.approvedByUser) {
    return {
      rolledBack: false,
      error: "Rolling back applied changes requires explicit user confirmation.",
    };
  }

  let safeId: string;
  try {
    safeId = assertSafeSubagentId(params.subagentConversationId);
  } catch (err) {
    return {
      rolledBack: false,
      error: err instanceof Error ? err.message : "Invalid subagent ID.",
    };
  }

  const exportDir = path.join(path.resolve(params.sandboxBaseDir), "subagent-exports", safeId);
  return withPatchLock(exportDir, async (): Promise<RollbackSubagentPatchResult> => {
    const preview = await readPreviewFile(path.join(exportDir, PREVIEW_FILE));
    if (!preview) {
      return { rolledBack: false, error: `No exported patch preview found for '${safeId}'.` };
    }
    if (params.expectedDigest !== undefined && params.expectedDigest !== preview.digest) {
      return {
        rolledBack: false,
        error: "The patch changed after it was reviewed. Review the current preview first.",
      };
    }

    const appliedSet = new Set(preview.appliedFiles ?? []);
    if (appliedSet.size === 0) {
      return { rolledBack: false, error: "No applied changes remain to roll back." };
    }

    let targets: string[] = [...appliedSet];
    if (params.files !== undefined) {
      if (params.files.length === 0) {
        return { rolledBack: false, error: "Select at least one file to roll back." };
      }
      const wanted = [...new Set(params.files)];
      if (wanted.some((file) => !appliedSet.has(file))) {
        return {
          rolledBack: false,
          error: "One or more selected files are not currently applied.",
        };
      }
      targets = wanted;
    }

    const rollbackDir = path.join(exportDir, ROLLBACK_DIR_NAME);
    const rollbackFilesDir = path.join(rollbackDir, FILES_DIR_NAME);
    const manifest = await readRollbackManifest(rollbackDir);
    if (!manifest || manifest.digest !== preview.digest) {
      return {
        rolledBack: false,
        error: "No saved rollback backup exists for this applied patch.",
      };
    }

    const targetEntries: RollbackManifestEntry[] = [];
    for (const filePath of targets) {
      const entry = manifest.entries[filePath];
      if (!entry) {
        return {
          rolledBack: false,
          error: `No pre-apply rollback backup was recorded for '${filePath}'.`,
        };
      }
      targetEntries.push(entry);
    }

    const parentRoot = path.resolve(params.parentWorkspaceDir);
    await fs.mkdir(parentRoot, { recursive: true });
    const conflicts: string[] = [];
    const restoreBytes = new Map<string, Buffer>();

    for (const entry of targetEntries) {
      if (!isSafeRelativePatchPath(entry.path)) {
        return { rolledBack: false, error: `Unsafe rollback target path '${entry.path}'.` };
      }
      const target = path.resolve(parentRoot, entry.path);
      if (
        !isInsideRoot(parentRoot, target) ||
        !(await assertRealPathInsideRoot(parentRoot, target))
      ) {
        return {
          rolledBack: false,
          error: `Target path '${entry.path}' escapes the parent workspace.`,
        };
      }

      const currentLstat = await fs.lstat(target).catch(() => null);
      if (currentLstat && (currentLstat.isSymbolicLink() || currentLstat.isDirectory())) {
        conflicts.push(entry.path);
        continue;
      }
      const currentBytes = currentLstat ? await fs.readFile(target).catch(() => null) : null;
      const currentHash = currentBytes ? sha256(currentBytes) : null;

      if (entry.appliedSha256 === null) {
        if (currentLstat !== null) {
          conflicts.push(entry.path);
        }
      } else if (currentHash === null || currentHash !== entry.appliedSha256) {
        conflicts.push(entry.path);
      }

      if (entry.hadOriginal) {
        const backupPath = path.resolve(rollbackFilesDir, entry.path);
        const backupBytes = isInsideRoot(rollbackFilesDir, backupPath)
          ? await readFileBytesIfRegular(backupPath)
          : null;
        if (!backupBytes || sha256(backupBytes) !== entry.originalSha256) {
          return {
            rolledBack: false,
            error: `Rollback backup for '${entry.path}' is missing or corrupted.`,
          };
        }
        restoreBytes.set(entry.path, backupBytes);
      }
    }

    if (conflicts.length > 0) {
      return {
        rolledBack: false,
        conflicts,
        error: `Parent workspace changed after patch apply: ${conflicts.join(", ")}.`,
      };
    }

    const restoredFiles: string[] = [];
    const removedFiles: string[] = [];
    for (const entry of targetEntries) {
      const target = path.resolve(parentRoot, entry.path);
      if (entry.hadOriginal) {
        await fs.mkdir(path.dirname(target), { recursive: true });
        await fs.writeFile(target, restoreBytes.get(entry.path)!);
        restoredFiles.push(entry.path);
        await fs
          .rm(path.resolve(rollbackFilesDir, entry.path), { force: true })
          .catch(() => undefined);
      } else {
        await fs.rm(target, { force: true });
        removedFiles.push(entry.path);
      }
      delete manifest.entries[entry.path];
    }

    const remainingRollbackFiles = Object.keys(manifest.entries);
    if (remainingRollbackFiles.length === 0) {
      await fs.rm(rollbackDir, { recursive: true, force: true }).catch(() => undefined);
    } else {
      await fs.writeFile(
        path.join(rollbackDir, ROLLBACK_MANIFEST_FILE),
        JSON.stringify(manifest, null, 2)
      );
    }

    const rolledSet = new Set([...restoredFiles, ...removedFiles]);
    const remainingApplied = (preview.appliedFiles ?? []).filter((file) => !rolledSet.has(file));
    const {
      appliedAt: _oldAppliedAt,
      appliedFiles: _oldAppliedFiles,
      rollbackFiles: _oldRollbackFiles,
      rolledBack: _oldRolledBack,
      rolledBackAt: _oldRolledBackAt,
      ...basePreview
    } = preview;
    const updatedPreview: SubagentPatchPreview = {
      ...basePreview,
      applied: false,
      ...(remainingApplied.length > 0
        ? {
            appliedFiles: remainingApplied,
            ...(_oldAppliedAt !== undefined ? { appliedAt: _oldAppliedAt } : {}),
          }
        : {
            rolledBack: true,
            rolledBackAt: Date.now(),
          }),
      ...(remainingRollbackFiles.length > 0 ? { rollbackFiles: remainingRollbackFiles } : {}),
    };
    await fs.writeFile(path.join(exportDir, PREVIEW_FILE), JSON.stringify(updatedPreview, null, 2));

    return {
      rolledBack: true,
      restoredFiles,
      removedFiles,
      preview: updatedPreview,
    };
  });
}

async function writeStagedPatchFiles(
  targetRootDir: string,
  files: readonly SubagentPatchFile[],
  verifiedBytes: ReadonlyMap<string, Buffer>
): Promise<{ appliedFiles: string[]; deletedFiles: string[] }> {
  const appliedFiles: string[] = [];
  const deletedFiles: string[] = [];
  for (const file of files) {
    const target = path.resolve(targetRootDir, file.path);
    if (!isInsideRoot(targetRootDir, target)) {
      throw new Error(`Target path '${file.path}' escapes workspace root.`);
    }
    if (file.status === "deleted") {
      await fs.rm(target, { force: true });
      deletedFiles.push(file.path);
    } else {
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, verifiedBytes.get(file.path)!);
      appliedFiles.push(file.path);
    }
  }
  return { appliedFiles, deletedFiles };
}

/**
 * Re-runs the implementer's verification/test command (or an explicit override)
 * in a fresh copy of `parentWorkspaceDir` with the exported patch applied, and
 * records the exit status and redacted output onto `preview.json`. No model is used.
 */
export async function verifySubagentPatchExport(params: {
  sandboxBaseDir: string;
  parentWorkspaceDir: string;
  subagentConversationId: string;
  expectedDigest?: string | undefined;
  command?: string | undefined;
  signal?: AbortSignal | undefined;
  runCommand: VerifyCommandRunner;
}): Promise<VerifySubagentPatchResult> {
  if (process.env["VERCEL"] === "1") {
    return {
      verified: false,
      error:
        "Independent verification requires a local or Docker sandbox and is unavailable on Vercel.",
    };
  }

  let safeId: string;
  try {
    safeId = assertSafeSubagentId(params.subagentConversationId);
  } catch (err) {
    return { verified: false, error: err instanceof Error ? err.message : "Invalid subagent ID." };
  }

  const resolvedSandboxBase = path.resolve(params.sandboxBaseDir);
  const exportDir = path.join(resolvedSandboxBase, "subagent-exports", safeId);
  const parentRoot = path.resolve(params.parentWorkspaceDir);

  const stage = await withPatchLock(
    exportDir,
    async (): Promise<
      | {
          ok: true;
          preview: SubagentPatchPreview;
          command: string;
          verifyDir: string;
          verifyRoot: string;
        }
      | { ok: false; result: VerifySubagentPatchResult }
    > => {
      const preview = await readPreviewFile(path.join(exportDir, PREVIEW_FILE));
      if (!preview) {
        return {
          ok: false,
          result: { verified: false, error: `No exported patch preview found for '${safeId}'.` },
        };
      }
      if (preview.rejected) {
        return {
          ok: false,
          result: { verified: false, error: "This patch was rejected and cannot be verified." },
        };
      }
      if (params.expectedDigest !== undefined && params.expectedDigest !== preview.digest) {
        return {
          ok: false,
          result: {
            verified: false,
            error: "The patch changed after it was reviewed. Review the new preview first.",
          },
        };
      }

      const command = selectVerificationCommand(preview, params.command);
      if (!command) {
        return {
          ok: false,
          result: {
            verified: false,
            error:
              "No test or verification command was recorded for this patch. Provide a command to verify.",
          },
        };
      }

      await fs.mkdir(parentRoot, { recursive: true });
      const staged = await validateAndLoadPatchFiles({
        parentRoot,
        exportDir,
        files: preview.changedFiles,
        conflictFreePaths: new Set(preview.appliedFiles ?? []),
      });
      if (!staged.ok) {
        return {
          ok: false,
          result: {
            verified: false,
            ...(staged.conflicts ? { conflicts: staged.conflicts } : {}),
            error: staged.error,
          },
        };
      }

      const verifyRoot = path.join(resolvedSandboxBase, VERIFY_DIR_NAME);
      const verifyDir = path.join(verifyRoot, `${safeId}-${randomUUID()}`);
      await fs.mkdir(verifyDir, { recursive: true });
      try {
        await copyWorkspaceSnapshot(parentRoot, verifyDir);
        await writeStagedPatchFiles(verifyDir, preview.changedFiles, staged.verifiedBytes);
      } catch (err) {
        await fs.rm(verifyDir, { recursive: true, force: true }).catch(() => undefined);
        return {
          ok: false,
          result: {
            verified: false,
            error: err instanceof Error ? err.message : "Failed to prepare verification workspace.",
          },
        };
      }

      return { ok: true, preview, command, verifyDir, verifyRoot };
    }
  );

  if (!stage.ok) return stage.result;

  let runResult: { exitCode: number | null; timedOut?: boolean; output?: string };
  try {
    runResult = await params.runCommand(stage.command, stage.verifyDir, params.signal);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Verification command failed to execute.";
    runResult = { exitCode: 1, output: message };
  } finally {
    await fs.rm(stage.verifyDir, { recursive: true, force: true }).catch(() => undefined);
    await fs.rmdir(stage.verifyRoot).catch(() => undefined);
  }

  const exitCode = typeof runResult.exitCode === "number" ? runResult.exitCode : null;
  const outputSnippet = sanitizeVerificationOutput(runResult.output, [
    stage.verifyDir,
    parentRoot,
    resolvedSandboxBase,
  ]);
  const verification: SubagentPatchVerification = {
    command: stage.command,
    exitCode,
    passed: !runResult.timedOut && exitCode === 0,
    ...(runResult.timedOut ? { timedOut: true } : {}),
    ...(outputSnippet ? { outputSnippet } : {}),
    verifiedAt: Date.now(),
    patchDigest: stage.preview.digest,
    basis: "parent",
  };

  return withPatchLock(exportDir, async (): Promise<VerifySubagentPatchResult> => {
    const latest = await readPreviewFile(path.join(exportDir, PREVIEW_FILE));
    if (!latest) {
      return { verified: false, error: `No exported patch preview found for '${safeId}'.` };
    }
    if (latest.rejected) {
      return { verified: false, error: "This patch was rejected while verification ran." };
    }
    if (latest.digest !== stage.preview.digest) {
      return {
        verified: false,
        error: "The patch changed while verification ran. Verify the updated preview first.",
      };
    }
    const updatedPreview: SubagentPatchPreview = {
      ...latest,
      verification,
    };
    await fs.writeFile(path.join(exportDir, PREVIEW_FILE), JSON.stringify(updatedPreview, null, 2));
    return {
      verified: true,
      verification,
      preview: updatedPreview,
    };
  });
}
