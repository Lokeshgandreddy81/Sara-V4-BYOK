import { createHash, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import fsPromises from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { SAFE_RUN_ID_RE } from "./activeRunSteering.js";

export interface BufferedSseEvent {
  id: number;
  event: string;
  data: unknown;
}

export type StreamReplaySubscribeOutcome =
  | {
      status: "ok";
      replayed: BufferedSseEvent[];
      finished: boolean;
      unsubscribe: () => void;
    }
  | { status: "not_found" }
  | { status: "unauthorized" };

export interface ChatStreamReplayHandle {
  readonly runId: string;
  record: (event: string, data: unknown) => number;
  finish: () => void;
  hasActiveSubscribers: () => boolean;
  onSubscriberAttached: (callback: () => void) => void;
}

interface ReplayEntry {
  runId: string;
  ownerId: string;
  steerTokenHash?: string;
  nextSeq: number;
  events: BufferedSseEvent[];
  finished: boolean;
  finishedAt: number | null;
  subscribers: Set<(event: BufferedSseEvent | null) => void>;
  onAttachCallbacks: Set<() => void>;
  logDir?: string;
  logPath?: string;
  pendingDiskLines: string[];
  flushTimer?: ReturnType<typeof setTimeout> | undefined;
  writeChain: Promise<void>;
  /** Async appends queued on `writeChain` that have not settled yet. */
  asyncWritesInFlight: number;
}

const MAX_BUFFERED_EVENTS = 1_500;
const MAX_TRACKED_RUNS = 200;
const COMPLETED_RUN_TTL_MS = 120_000;
const replayEntries = new Map<string, ReplayEntry>();
const SECURE_DIR_MODE = 0o700;
const SECURE_FILE_MODE = 0o600;

function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

function safeTokenHashEquals(expectedHash: string, rawActual: string): boolean {
  const actualHash = hashToken(rawActual);
  const a = Buffer.from(expectedHash, "utf8");
  const b = Buffer.from(actualHash, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function resolvePersistDir(overrideDir?: string): string | null {
  const uidSuffix = typeof process.getuid === "function" ? `-${process.getuid()}` : "";
  const defaultDir = path.join(os.tmpdir(), `openedup-stream-replays${uidSuffix}`);
  const raw = overrideDir ?? process.env["CHAT_STREAM_REPLAY_DIR"] ?? defaultDir;
  const trimmed = raw.trim();
  return trimmed ? trimmed : null;
}

function ensureSecureDir(dirPath: string): void {
  fs.mkdirSync(dirPath, { recursive: true, mode: SECURE_DIR_MODE });
  fs.chmodSync(dirPath, SECURE_DIR_MODE);
}

function removeReplayFile(filePath: string | undefined): void {
  if (!filePath) return;
  try {
    fs.unlinkSync(filePath);
  } catch {
    // Ignore missing or already-removed replay files.
  }
}

function resolveSafeReplayPaths(
  runId: string,
  persistDir?: string
): { dir: string; filePath: string } | null {
  if (!SAFE_RUN_ID_RE.test(runId)) return null;
  const dir = resolvePersistDir(persistDir);
  if (!dir) return null;
  const rootDir = path.resolve(dir);
  const filePath = path.resolve(rootDir, `${runId}.jsonl`);
  if (!filePath.startsWith(rootDir + path.sep)) return null;
  return { dir: rootDir, filePath };
}

const DISK_FLUSH_INTERVAL_MS = 250;
const DISK_FLUSH_BATCH_SIZE = 64;
const DEFAULT_DISK_SWEEP_INTERVAL_MS = 30_000;
let lastDefaultDiskSweepAt = 0;

function flushPendingDiskLines(entry: ReplayEntry, sync = false): void {
  if (entry.flushTimer) {
    clearTimeout(entry.flushTimer);
    entry.flushTimer = undefined;
  }
  if (!entry.logPath || entry.pendingDiskLines.length === 0) return;
  const logPath = entry.logPath;
  const payload = entry.pendingDiskLines.join("");
  entry.pendingDiskLines = [];
  // A sync append may only bypass the chain when nothing is queued on it; otherwise it could
  // land before earlier lines. Then the terminal lines join the chain and stay in order.
  if (sync && entry.asyncWritesInFlight === 0) {
    try {
      fs.appendFileSync(logPath, payload, {
        encoding: "utf8",
        mode: SECURE_FILE_MODE,
      });
    } catch {
      // Best-effort durable log: in-memory replay continues even if disk is unavailable.
    }
    return;
  }
  entry.asyncWritesInFlight += 1;
  entry.writeChain = entry.writeChain
    .then(() =>
      fsPromises.appendFile(logPath, payload, {
        encoding: "utf8",
        mode: SECURE_FILE_MODE,
      })
    )
    .catch(() => {
      // Best-effort durable log: in-memory replay continues even if disk is unavailable.
    })
    .finally(() => {
      entry.asyncWritesInFlight -= 1;
    });
}

function queueJsonlLine(
  entry: ReplayEntry,
  line: unknown,
  flushImmediately = false,
  sync = false
): void {
  if (!entry.logPath) return;
  entry.pendingDiskLines.push(`${JSON.stringify(line)}\n`);
  if (flushImmediately || entry.pendingDiskLines.length >= DISK_FLUSH_BATCH_SIZE) {
    flushPendingDiskLines(entry, sync);
    return;
  }
  if (!entry.flushTimer) {
    entry.flushTimer = setTimeout(() => {
      entry.flushTimer = undefined;
      flushPendingDiskLines(entry, false);
    }, DISK_FLUSH_INTERVAL_MS);
    entry.flushTimer.unref?.();
  }
}

function hydrateReplayFromDisk(runId: string, persistDir?: string): ReplayEntry | null {
  const paths = resolveSafeReplayPaths(runId, persistDir);
  if (!paths || !fs.existsSync(paths.filePath)) return null;
  try {
    const raw = fs.readFileSync(paths.filePath, "utf8");
    const lines = raw.split("\n").filter((line) => line.trim().length > 0);
    if (lines.length === 0) return null;
    const header = JSON.parse(lines[0]!) as {
      kind?: string;
      runId?: string;
      ownerId?: string;
      steerTokenHash?: string;
    };
    if (header.kind !== "meta" || header.runId !== runId || typeof header.ownerId !== "string") {
      return null;
    }
    const events: BufferedSseEvent[] = [];
    let finished = false;
    let finishedAt: number | null = null;
    let nextSeq = 0;
    for (let i = 1; i < lines.length; i += 1) {
      const parsed = JSON.parse(lines[i]!) as
        | { kind: "event"; id: number; event: string; data: unknown }
        | { kind: "finish"; finishedAt: number };
      if (parsed.kind === "event" && typeof parsed.id === "number") {
        nextSeq = Math.max(nextSeq, parsed.id);
        events.push({ id: parsed.id, event: parsed.event, data: parsed.data });
      } else if (parsed.kind === "finish") {
        finished = true;
        finishedAt = typeof parsed.finishedAt === "number" ? parsed.finishedAt : Date.now();
      }
    }
    if (finished && finishedAt !== null && Date.now() - finishedAt >= COMPLETED_RUN_TTL_MS) {
      removeReplayFile(paths.filePath);
      return null;
    }
    return {
      runId,
      ownerId: header.ownerId,
      ...(typeof header.steerTokenHash === "string"
        ? { steerTokenHash: header.steerTokenHash }
        : {}),
      nextSeq,
      events: events.slice(-MAX_BUFFERED_EVENTS),
      finished,
      finishedAt,
      subscribers: new Set(),
      onAttachCallbacks: new Set(),
      logDir: paths.dir,
      logPath: paths.filePath,
      pendingDiskLines: [],
      writeChain: Promise.resolve(),
      asyncWritesInFlight: 0,
    };
  } catch {
    return null;
  }
}

function disposeReplayEntry(entry: ReplayEntry): void {
  if (entry.flushTimer) {
    clearTimeout(entry.flushTimer);
    entry.flushTimer = undefined;
  }
  entry.subscribers.clear();
  entry.onAttachCallbacks.clear();
}

export function pruneExpiredReplays(now = Date.now(), persistDir?: string): void {
  for (const [runId, entry] of replayEntries) {
    if (
      entry.finished &&
      entry.finishedAt !== null &&
      entry.subscribers.size === 0 &&
      now - entry.finishedAt >= COMPLETED_RUN_TTL_MS
    ) {
      disposeReplayEntry(entry);
      replayEntries.delete(runId);
      removeReplayFile(entry.logPath);
    }
  }
  const dir = resolvePersistDir(persistDir);
  const shouldSweepSync = persistDir !== undefined;
  if (dir && shouldSweepSync && fs.existsSync(dir)) {
    try {
      for (const fileName of fs.readdirSync(dir)) {
        if (!fileName.endsWith(".jsonl")) continue;
        const runId = fileName.slice(0, -".jsonl".length);
        const active = replayEntries.get(runId);
        if (active && (!active.finished || active.subscribers.size > 0)) continue;
        const fullPath = path.join(dir, fileName);
        const stat = fs.statSync(fullPath);
        if (stat.isFile() && now - stat.mtimeMs >= COMPLETED_RUN_TTL_MS) {
          removeReplayFile(fullPath);
        }
      }
    } catch {
      // Ignore sweep failures on unavailable/concurrently modified dirs.
    }
  } else if (dir && now - lastDefaultDiskSweepAt >= DEFAULT_DISK_SWEEP_INTERVAL_MS) {
    lastDefaultDiskSweepAt = now;
    void (async () => {
      try {
        const files = await fsPromises.readdir(dir);
        for (const fileName of files) {
          if (!fileName.endsWith(".jsonl")) continue;
          const runId = fileName.slice(0, -".jsonl".length);
          const active = replayEntries.get(runId);
          if (active && (!active.finished || active.subscribers.size > 0)) continue;
          const fullPath = path.join(dir, fileName);
          const stat = await fsPromises.stat(fullPath).catch(() => null);
          if (stat?.isFile() && Date.now() - stat.mtimeMs >= COMPLETED_RUN_TTL_MS) {
            await fsPromises.unlink(fullPath).catch(() => undefined);
          }
        }
      } catch {
        // Ignore sweep failures on unavailable/concurrently modified dirs.
      }
    })();
  }
  while (replayEntries.size > MAX_TRACKED_RUNS) {
    let oldestRunId: string | null = null;
    for (const [runId, entry] of replayEntries) {
      if (entry.finished && entry.subscribers.size === 0) {
        oldestRunId = runId;
        break;
      }
    }
    if (!oldestRunId) {
      oldestRunId = replayEntries.keys().next().value ?? null;
    }
    if (!oldestRunId) break;
    const evicted = replayEntries.get(oldestRunId);
    if (evicted) disposeReplayEntry(evicted);
    replayEntries.delete(oldestRunId);
  }
}

export function clearInMemoryReplaysForTest(): void {
  for (const entry of replayEntries.values()) {
    disposeReplayEntry(entry);
  }
  replayEntries.clear();
}

/** Resolves once every queued disk append has landed, as a process would before restarting. */
export async function settleReplayDiskWritesForTest(): Promise<void> {
  await Promise.all([...replayEntries.values()].map((entry) => entry.writeChain));
}

export function createChatStreamReplay(params: {
  runId: string;
  ownerId: string;
  steerToken?: string | undefined;
  persistDir?: string | undefined;
}): ChatStreamReplayHandle {
  pruneExpiredReplays(Date.now(), params.persistDir);
  const steerTokenHash = params.steerToken ? hashToken(params.steerToken) : undefined;
  const paths = resolveSafeReplayPaths(params.runId, params.persistDir);
  const entry: ReplayEntry = {
    runId: params.runId,
    ownerId: params.ownerId,
    ...(steerTokenHash ? { steerTokenHash } : {}),
    nextSeq: 0,
    events: [],
    finished: false,
    finishedAt: null,
    subscribers: new Set(),
    onAttachCallbacks: new Set(),
    ...(paths ? { logDir: paths.dir, logPath: paths.filePath } : {}),
    pendingDiskLines: [],
    writeChain: Promise.resolve(),
    asyncWritesInFlight: 0,
  };
  replayEntries.set(params.runId, entry);
  if (paths) {
    try {
      ensureSecureDir(paths.dir);
      fs.writeFileSync(
        paths.filePath,
        `${JSON.stringify({
          kind: "meta",
          runId: params.runId,
          ownerId: params.ownerId,
          ...(steerTokenHash ? { steerTokenHash } : {}),
        })}\n`,
        { encoding: "utf8", mode: SECURE_FILE_MODE }
      );
      fs.chmodSync(paths.filePath, SECURE_FILE_MODE);
    } catch {
      // Best-effort durable log
    }
  }

  return {
    runId: params.runId,
    record: (event, data) => {
      entry.nextSeq += 1;
      const item: BufferedSseEvent = { id: entry.nextSeq, event, data };
      if (entry.events.length >= MAX_BUFFERED_EVENTS) {
        // Coalesce runs of adjacent token events starting from the oldest pair so we
        // shrink the buffer without dropping middle text chunks.
        let merged = false;
        const compacted: BufferedSseEvent[] = [];
        let coalesceBudget = 64;
        for (let i = 0; i < entry.events.length; i += 1) {
          const current = entry.events[i]!;
          const prev = compacted[compacted.length - 1];
          if (
            coalesceBudget > 0 &&
            prev &&
            prev.event === "token" &&
            current.event === "token" &&
            typeof (prev.data as { delta?: unknown } | null)?.delta === "string" &&
            typeof (current.data as { delta?: unknown } | null)?.delta === "string"
          ) {
            compacted[compacted.length - 1] = {
              id: current.id,
              event: "token",
              data: {
                delta:
                  (prev.data as { delta: string }).delta +
                  (current.data as { delta: string }).delta,
              },
            };
            coalesceBudget -= 1;
            merged = true;
          } else {
            compacted.push(current);
          }
        }
        if (merged) {
          entry.events = compacted;
        } else {
          entry.events.shift();
        }
      }
      entry.events.push(item);
      queueJsonlLine(
        entry,
        { kind: "event", ...item },
        event !== "token",
        event === "done" || event === "error"
      );
      for (const subscriber of [...entry.subscribers]) {
        try {
          subscriber(item);
        } catch {
          // Isolate faulty/closed subscribers so they never break the primary stream or siblings.
          entry.subscribers.delete(subscriber);
        }
      }
      return item.id;
    },
    finish: () => {
      if (entry.finished) return;
      entry.finished = true;
      entry.finishedAt = Date.now();
      queueJsonlLine(
        entry,
        {
          kind: "finish",
          finishedAt: entry.finishedAt,
        },
        true,
        true
      );
      for (const subscriber of [...entry.subscribers]) {
        try {
          subscriber(null);
        } catch {
          // Ignore subscriber errors during teardown.
        }
      }
      entry.subscribers.clear();
      entry.onAttachCallbacks.clear();
    },
    hasActiveSubscribers: () => entry.subscribers.size > 0,
    onSubscriberAttached: (callback) => {
      entry.onAttachCallbacks.add(callback);
    },
  };
}

export function subscribeChatStreamReplay(params: {
  runId: string;
  ownerId: string;
  steerToken?: string | undefined;
  lastEventId: number;
  /**
   * Also replay retained `progress` events at or before the cursor, so a
   * client that lost its in-memory progress can rebuild it. Tokens before the
   * cursor are never resent.
   */
  rehydrateProgress?: boolean | undefined;
  persistDir?: string | undefined;
  onEvent: (event: BufferedSseEvent | null) => void;
}): StreamReplaySubscribeOutcome {
  pruneExpiredReplays(Date.now(), params.persistDir);
  let entry = replayEntries.get(params.runId);
  if (!entry) {
    const hydrated = hydrateReplayFromDisk(params.runId, params.persistDir);
    if (hydrated) {
      entry = hydrated;
      replayEntries.set(params.runId, hydrated);
    }
  }
  if (!entry) return { status: "not_found" };
  if (entry.ownerId !== params.ownerId) return { status: "unauthorized" };
  if (entry.steerTokenHash) {
    if (!params.steerToken || !safeTokenHashEquals(entry.steerTokenHash, params.steerToken)) {
      return { status: "unauthorized" };
    }
  }

  const replayed = entry.events.filter(
    (item) =>
      item.id > params.lastEventId ||
      (params.rehydrateProgress === true && item.event === "progress")
  );
  if (entry.finished) {
    return {
      status: "ok",
      replayed,
      finished: true,
      unsubscribe: () => undefined,
    };
  }

  entry.subscribers.add(params.onEvent);
  for (const callback of [...entry.onAttachCallbacks]) {
    try {
      callback();
    } catch {
      entry.onAttachCallbacks.delete(callback);
    }
  }
  return {
    status: "ok",
    replayed,
    finished: false,
    unsubscribe: () => {
      entry.subscribers.delete(params.onEvent);
    },
  };
}
