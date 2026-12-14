import { createHash } from "node:crypto";
import fs from "node:fs";
import fsPromises from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { SAFE_RUN_ID_RE, safeSecretEquals } from "./activeRunSteering.js";

export type BackgroundRunStatus = "running" | "completed" | "failed" | "cancelled" | "interrupted";

export interface BackgroundRunCheckpoint {
  runId: string;
  ownerId: string;
  conversationId?: string | undefined;
  model: string;
  steerTokenHash?: string | undefined;
  status: BackgroundRunStatus;
  phase: string;
  lastEventSeq: number;
  processPid: number;
  startedAt: number;
  updatedAt: number;
  finishedAt?: number | undefined;
  error?: string | undefined;
  recoverable?: boolean | undefined;
}

const DEFAULT_BACKGROUND_RUN_TIMEOUT_MS = 600_000; // 10 minutes
const MIN_BACKGROUND_RUN_TIMEOUT_MS = 30_000;
const MAX_BACKGROUND_RUN_TIMEOUT_MS = 1_800_000; // 30 minutes

function hashSteerToken(token?: string): string | undefined {
  if (!token) return undefined;
  return createHash("sha256").update(token).digest("hex");
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    if (code === "EPERM") return true;
    return false;
  }
}

export function resolveBackgroundRunTimeoutMs(
  env: Record<string, string | undefined> = process.env
): number {
  const raw = Number(env["CHAT_BACKGROUND_RUN_TIMEOUT_MS"]);
  if (!Number.isFinite(raw) || raw <= 0) {
    return DEFAULT_BACKGROUND_RUN_TIMEOUT_MS;
  }
  return Math.max(MIN_BACKGROUND_RUN_TIMEOUT_MS, Math.min(MAX_BACKGROUND_RUN_TIMEOUT_MS, raw));
}

export function resolveCheckpointDir(overrideDir?: string): string {
  const explicit = overrideDir?.trim() || process.env["CHAT_RUN_CHECKPOINT_DIR"]?.trim();
  if (explicit) return explicit;
  const xdgStateHome = process.env["XDG_STATE_HOME"]?.trim();
  if (xdgStateHome) {
    return path.join(xdgStateHome, "sara", "chat-runs");
  }
  if (process.env["NODE_ENV"] === "production") {
    return path.join(process.cwd(), ".sara-state", "chat-runs");
  }
  return path.join(os.tmpdir(), "openedup-chat-runs");
}

function resolveSafeCheckpointPaths(
  runId: string,
  dir?: string
): { dir: string; filePath: string } | null {
  if (!SAFE_RUN_ID_RE.test(runId)) return null;
  const rootDir = path.resolve(resolveCheckpointDir(dir));
  const filePath = path.resolve(rootDir, `${runId}.run.json`);
  if (!filePath.startsWith(rootDir + path.sep)) return null;
  return { dir: rootDir, filePath };
}

function checkpointFilePath(runId: string, dir?: string): string | null {
  return resolveSafeCheckpointPaths(runId, dir)?.filePath ?? null;
}

function readCheckpointRaw(filePath: string): BackgroundRunCheckpoint | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const rec = parsed as Record<string, unknown>;
    if (typeof rec["runId"] !== "string" || typeof rec["ownerId"] !== "string") return null;
    return parsed as BackgroundRunCheckpoint;
  } catch {
    return null;
  }
}

export function writeBackgroundRunCheckpoint(
  checkpoint: BackgroundRunCheckpoint,
  checkpointDir?: string
): void {
  const resolved = resolveSafeCheckpointPaths(checkpoint.runId, checkpointDir);
  if (!resolved) return;
  const tmpFileName = `${checkpoint.runId}.run.json.${process.pid}.${Date.now()}.tmp`;
  const tmpPath = path.resolve(resolved.dir, tmpFileName);
  if (!tmpPath.startsWith(resolved.dir + path.sep)) return;
  try {
    fs.mkdirSync(resolved.dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(tmpPath, JSON.stringify(checkpoint, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
    fs.renameSync(tmpPath, resolved.filePath);
  } catch {
    // Best-effort persistence: never crash an active run on read-only FS.
  }
}

async function writeBackgroundRunCheckpointAsync(
  checkpoint: BackgroundRunCheckpoint,
  checkpointDir?: string
): Promise<void> {
  const resolved = resolveSafeCheckpointPaths(checkpoint.runId, checkpointDir);
  if (!resolved) return;
  const tmpFileName = `${checkpoint.runId}.run.json.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
  const tmpPath = path.resolve(resolved.dir, tmpFileName);
  if (!tmpPath.startsWith(resolved.dir + path.sep)) return;
  try {
    await fsPromises.mkdir(resolved.dir, { recursive: true, mode: 0o700 });
    await fsPromises.writeFile(tmpPath, JSON.stringify(checkpoint, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
    await fsPromises.rename(tmpPath, resolved.filePath);
  } catch {
    await fsPromises.unlink(tmpPath).catch(() => undefined);
  }
}

export function getBackgroundRunCheckpoint(params: {
  runId: string;
  ownerId: string;
  steerToken?: string | undefined;
  checkpointDir?: string | undefined;
}):
  { status: "ok"; checkpoint: BackgroundRunCheckpoint } | { status: "not_found" | "unauthorized" } {
  const filePath = checkpointFilePath(params.runId, params.checkpointDir);
  if (!filePath) return { status: "not_found" };
  const checkpoint = readCheckpointRaw(filePath);
  if (!checkpoint) return { status: "not_found" };
  if (checkpoint.ownerId !== params.ownerId) return { status: "unauthorized" };
  if (checkpoint.steerTokenHash) {
    const incomingHash = hashSteerToken(params.steerToken);
    if (!safeSecretEquals(checkpoint.steerTokenHash, incomingHash)) {
      return { status: "unauthorized" };
    }
  }
  return { status: "ok", checkpoint };
}

/**
 * Transitions any stale "running" checkpoints left behind by a prior server PID into
 * "interrupted" with `recoverable: true`, preserving completed artifacts and replay logs.
 */
export function recoverInterruptedBackgroundRuns(params?: {
  checkpointDir?: string | undefined;
  currentPid?: number | undefined;
}): BackgroundRunCheckpoint[] {
  const dir = resolveCheckpointDir(params?.checkpointDir);
  const currentPid = params?.currentPid ?? process.pid;
  const recovered: BackgroundRunCheckpoint[] = [];
  if (!fs.existsSync(dir)) return recovered;
  let files: string[];
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith(".run.json"));
  } catch {
    return recovered;
  }
  const now = Date.now();
  for (const file of files) {
    const fullPath = path.join(dir, file);
    const cp = readCheckpointRaw(fullPath);
    if (!cp || cp.status !== "running") continue;
    if (cp.processPid === currentPid) continue;
    // Only recover checkpoints owned by a process that is actually gone. A running
    // checkpoint owned by a live process (e.g. another replica on a shared host) must
    // not be marked interrupted by this process starting up.
    if (isProcessAlive(cp.processPid)) continue;
    const updated: BackgroundRunCheckpoint = {
      ...cp,
      status: "interrupted",
      phase: "interrupted",
      updatedAt: now,
      finishedAt: now,
      recoverable: true,
      error:
        "Server restarted while this run was in progress; completed specialist findings and shared artifacts are preserved.",
    };
    writeBackgroundRunCheckpoint(updated, dir);
    recovered.push(updated);
  }
  return recovered;
}

export interface DecoupledRunHandle {
  runId: string;
  abortController: AbortController;
  timeoutSignal: AbortSignal;
  signal: AbortSignal;
  budgetMs: number;
  updateProgress: (patch: { phase?: string; lastEventSeq?: number }) => void;
  markTerminal: (
    status: Exclude<BackgroundRunStatus, "running">,
    details?: { error?: string | undefined; lastEventSeq?: number | undefined }
  ) => void;
}

/**
 * Creates a request-independent background run lifecycle with a durable checkpoint and
 * configurable long-run timeout (default 10 minutes) decoupled from HTTP response close.
 */
export function createDecoupledChatRun(params: {
  runId: string;
  ownerId: string;
  conversationId?: string | undefined;
  model: string;
  steerToken?: string | undefined;
  budgetMs?: number | undefined;
  checkpointDir?: string | undefined;
}): DecoupledRunHandle {
  const budgetMs = params.budgetMs ?? resolveBackgroundRunTimeoutMs();
  const abortController = new AbortController();
  const timeoutSignal = AbortSignal.timeout(budgetMs);
  const signal = AbortSignal.any([abortController.signal, timeoutSignal]);
  const startedAt = Date.now();

  let checkpoint: BackgroundRunCheckpoint = {
    runId: params.runId,
    ownerId: params.ownerId,
    ...(params.conversationId ? { conversationId: params.conversationId } : {}),
    model: params.model,
    ...(params.steerToken ? { steerTokenHash: hashSteerToken(params.steerToken) } : {}),
    status: "running",
    phase: "starting",
    lastEventSeq: 0,
    processPid: process.pid,
    startedAt,
    updatedAt: startedAt,
  };
  writeBackgroundRunCheckpoint(checkpoint, params.checkpointDir);

  let lastCheckpointFlushAt = startedAt;
  let asyncWriteInFlight = false;
  let pendingAsyncSnapshot: BackgroundRunCheckpoint | null = null;
  let terminalWritten = false;

  const drainAsyncCheckpoints = () => {
    if (asyncWriteInFlight || terminalWritten || !pendingAsyncSnapshot) return;
    const snapshot = pendingAsyncSnapshot;
    pendingAsyncSnapshot = null;
    asyncWriteInFlight = true;
    void writeBackgroundRunCheckpointAsync(snapshot, params.checkpointDir).finally(() => {
      asyncWriteInFlight = false;
      if (terminalWritten) {
        // Re-assert terminal state in case an in-flight async rename landed right before markTerminal.
        writeBackgroundRunCheckpoint(checkpoint, params.checkpointDir);
        return;
      }
      drainAsyncCheckpoints();
    });
  };

  const flushAsync = (force = false) => {
    if (terminalWritten) return;
    const now = Date.now();
    if (!force && now - lastCheckpointFlushAt < 1_000) return;
    lastCheckpointFlushAt = now;
    pendingAsyncSnapshot = checkpoint;
    drainAsyncCheckpoints();
  };

  return {
    runId: params.runId,
    abortController,
    timeoutSignal,
    signal,
    budgetMs,
    updateProgress(patch) {
      if (checkpoint.status !== "running") return;
      const phaseChanged = Boolean(patch.phase && patch.phase !== checkpoint.phase);
      checkpoint = {
        ...checkpoint,
        ...(patch.phase ? { phase: patch.phase } : {}),
        ...(typeof patch.lastEventSeq === "number" ? { lastEventSeq: patch.lastEventSeq } : {}),
        updatedAt: Date.now(),
      };
      flushAsync(phaseChanged);
    },
    markTerminal(status, details) {
      const now = Date.now();
      terminalWritten = true;
      pendingAsyncSnapshot = null;
      checkpoint = {
        ...checkpoint,
        status,
        phase: status,
        ...(typeof details?.lastEventSeq === "number"
          ? { lastEventSeq: details.lastEventSeq }
          : {}),
        ...(details?.error ? { error: details.error } : {}),
        updatedAt: now,
        finishedAt: now,
      };
      writeBackgroundRunCheckpoint(checkpoint, params.checkpointDir);
    },
  };
}

/**
 * Builds a structured continuation prompt for resuming an interrupted background run
 * without re-executing specialists that already settled before the restart.
 */
export function buildInterruptedRunResumePrompt(params: {
  checkpoint: BackgroundRunCheckpoint;
  settledSubagents: ReadonlyArray<{
    role: string;
    status: string;
    summary?: string | null | undefined;
  }>;
}): string {
  const completed = params.settledSubagents.filter(
    (s) => s.status === "completed" && s.summary?.trim()
  );
  const incomplete = params.settledSubagents.filter((s) => s.status !== "completed");
  const completedLines = completed
    .slice(0, 12)
    .map((s) => `- ${s.role}: ${s.summary!.replace(/\s+/g, " ").trim().slice(0, 420)}`);
  const incompleteLines = incomplete.slice(0, 8).map((s) => `- ${s.role} (${s.status})`);

  return [
    `Resume interrupted background run '${params.checkpoint.runId}' (interrupted during phase='${params.checkpoint.phase}').`,
    completedLines.length > 0
      ? `Already-settled specialist findings (do NOT re-run these specialists):\n${completedLines.join("\n")}`
      : "No specialist findings settled before interruption.",
    ...(incompleteLines.length > 0
      ? [`Remaining or incomplete specialists to finish if needed:\n${incompleteLines.join("\n")}`]
      : []),
    "Continue from this checkpoint, check read_artifact for any persisted shared artifacts, and synthesize the complete final answer.",
  ].join("\n\n");
}
