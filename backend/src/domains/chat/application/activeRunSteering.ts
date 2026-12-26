import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import type { ChatProgressEvent } from "@charan-interiors/contracts";

/** More than this are refused, so that they stay in the user's queue. */
const MAX_WAITING_NOTES = 10;
/** As long as a chat message may be. */
const MAX_STEERING_NOTE_CHARS = 40_000;
const CANCEL_TOMBSTONE_TTL_MS = 120_000;
const MAX_CANCEL_TOMBSTONES = 500;

interface ActiveRunEntry {
  runId: string;
  ownerId: string;
  steerToken?: string | undefined;
  pendingNotes: string[];
  /** Aborted while notes are waiting, and replaced once they are read. */
  noteWaiting: AbortController;
  onCancel?: (() => void) | undefined;
}

interface CancelTombstone {
  ownerId: string;
  steerToken?: string | undefined;
  expiresAt: number;
}

/**
 * The messages a user sends to a run while it works. A run reads them between its steps. The app
 * keeps each one until it sees that Sara read it, and sends the rest once the run is over.
 */
export interface ChatRunSteering {
  /** Takes every message that came in since the last call. */
  consumeSteeringNotes: () => string[];
  /** Aborted while a message is waiting, so a run can break off waiting for something else. */
  steeringArrived: () => AbortSignal;
}

export interface RegisteredActiveChatRun {
  steering: ChatRunSteering;
  unregister: () => void;
}

export type InjectSteeringResult = "injected" | "too_many_waiting" | "not_found" | "unauthorized";

const activeRuns = new Map<string, ActiveRunEntry>();
const cancelledTombstones = new Map<string, CancelTombstone>();

function pruneCancelTombstones(now = Date.now()): void {
  for (const [id, entry] of cancelledTombstones) {
    if (entry.expiresAt <= now) {
      cancelledTombstones.delete(id);
    }
  }
  while (cancelledTombstones.size > MAX_CANCEL_TOMBSTONES) {
    const oldest = cancelledTombstones.keys().next().value;
    if (!oldest) break;
    cancelledTombstones.delete(oldest);
  }
}

export const SAFE_RUN_ID_RE = /^[A-Za-z0-9_-]{8,128}$/;

/** Constant-time secret/digest comparison via fixed-length SHA-256 digests. */
export function safeSecretEquals(expected: string, actual: string | undefined): boolean {
  if (!actual) return false;
  const expectedDigest = createHash("sha256").update(expected, "utf8").digest();
  const actualDigest = createHash("sha256").update(actual, "utf8").digest();
  return timingSafeEqual(expectedDigest, actualDigest);
}

export function normalizeActiveRunId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return SAFE_RUN_ID_RE.test(trimmed) ? trimmed : null;
}

export function sanitizeSteeringNote(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw
    .replace(/(?:(?![\t\n\r])\p{Cc})/gu, " ")
    .replace(/\r\n/g, "\n")
    .trim()
    .slice(0, MAX_STEERING_NOTE_CHARS);
  return cleaned.length > 0 ? cleaned : null;
}

/** Puts messages that came in during a run to the model. */
export function formatSteeringNotes(notes: readonly string[]): string {
  return `[Mid-turn steering from user]:\n${notes.join("\n\n")}`;
}

/** Shows a message in the answer, at the point where Sara read it. */
export function steeringNoteActivity(note: string): ChatProgressEvent {
  return {
    type: "activity",
    id: `note-${randomUUID()}`,
    kind: "note",
    summary: "Read your message",
    status: "completed",
    delta: note,
  };
}

/** Registers a streaming chat run, so its user can send it messages or cancel it. */
export function registerActiveChatRun(params: {
  runId: string;
  ownerId: string;
  steerToken?: string | undefined;
  onCancel?: (() => void) | undefined;
}): RegisteredActiveChatRun {
  const entry: ActiveRunEntry = {
    runId: params.runId,
    ownerId: params.ownerId,
    ...(params.steerToken ? { steerToken: params.steerToken } : {}),
    ...(params.onCancel ? { onCancel: params.onCancel } : {}),
    pendingNotes: [],
    noteWaiting: new AbortController(),
  };
  activeRuns.set(params.runId, entry);

  const tombstone = cancelledTombstones.get(params.runId);
  if (
    tombstone &&
    tombstone.expiresAt > Date.now() &&
    tombstone.ownerId === params.ownerId &&
    (!tombstone.steerToken ||
      !params.steerToken ||
      safeSecretEquals(params.steerToken, tombstone.steerToken))
  ) {
    cancelledTombstones.delete(params.runId);
    entry.onCancel?.();
  }

  return {
    steering: {
      consumeSteeringNotes() {
        if (entry.pendingNotes.length === 0) return [];
        entry.noteWaiting = new AbortController();
        return entry.pendingNotes.splice(0);
      },
      steeringArrived: () => entry.noteWaiting.signal,
    },
    unregister() {
      if (activeRuns.get(params.runId) === entry) {
        activeRuns.delete(params.runId);
      }
    },
  };
}

/** Passes a message from the user on to a running chat, after checking that the run is theirs. */
export function injectActiveRunSteering(params: {
  runId: string;
  ownerId: string;
  steerToken?: string | undefined;
  note: string;
}): InjectSteeringResult {
  const entry = activeRuns.get(params.runId);
  if (!entry) return "not_found";
  if (entry.ownerId !== params.ownerId) return "unauthorized";
  if (entry.steerToken && !safeSecretEquals(entry.steerToken, params.steerToken)) {
    return "unauthorized";
  }
  const cleanNote = sanitizeSteeringNote(params.note);
  if (!cleanNote) return "not_found";
  if (entry.pendingNotes.length >= MAX_WAITING_NOTES) return "too_many_waiting";
  entry.pendingNotes.push(cleanNote);
  entry.noteWaiting.abort();
  return "injected";
}

export type CancelActiveRunResult = "cancelled" | "not_found" | "unauthorized";

/** Explicitly cancels an active background chat run after verifying ownership and token. */
export function cancelActiveChatRun(params: {
  runId: string;
  ownerId: string;
  steerToken?: string | undefined;
}): CancelActiveRunResult {
  pruneCancelTombstones();
  const entry = activeRuns.get(params.runId);
  if (!entry) {
    if (params.steerToken) {
      cancelledTombstones.set(params.runId, {
        ownerId: params.ownerId,
        steerToken: params.steerToken,
        expiresAt: Date.now() + CANCEL_TOMBSTONE_TTL_MS,
      });
      return "cancelled";
    }
    return "not_found";
  }
  if (entry.ownerId !== params.ownerId) return "unauthorized";
  if (entry.steerToken && !safeSecretEquals(entry.steerToken, params.steerToken)) {
    return "unauthorized";
  }
  entry.onCancel?.();
  return "cancelled";
}
