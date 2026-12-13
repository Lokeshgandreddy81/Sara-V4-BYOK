import type { ChatAgentToolEvent, ChatSubagentStatus } from "@charan-interiors/contracts";
import type { Database as BetterSqliteDatabase } from "better-sqlite3";
import {
  asDatabaseClient,
  type DatabaseClient,
} from "../../../platform/database/databaseClient.js";

export const MAX_SUBAGENT_TOOL_EVENTS = 50;
export const MAX_SUBAGENT_TRANSCRIPT_MESSAGES = 50;

const DEFAULT_LIST_LIMIT = 50;
const MAX_LIST_LIMIT = 200;

export interface SubagentRunTranscriptMessage {
  role: "user" | "assistant";
  content: string;
  createdAt: number;
}

export interface SubagentRunTranscriptMessageInput {
  role: "user" | "assistant";
  content: string;
  createdAt?: number | undefined;
}

export interface SubagentRunRecordInput {
  id: string;
  conversationId: string;
  parentRunId?: string | null | undefined;
  parentAgentId?: string | null | undefined;
  role: string;
  typeName?: string | undefined;
  objective?: string | undefined;
  status: ChatSubagentStatus;
  cancelRequested?: boolean | undefined;
  toolEvents?: ChatAgentToolEvent[] | undefined;
  messages?: SubagentRunTranscriptMessageInput[] | undefined;
  summary?: string | null | undefined;
  error?: string | null | undefined;
  startedAt?: number | undefined;
  updatedAt?: number | undefined;
  finishedAt?: number | null | undefined;
  /** Owning worker; recorded with `leaseExpiresAt` on queued/running writes. */
  workerId?: string | undefined;
  leaseExpiresAt?: number | undefined;
}

export interface StoredSubagentRun {
  id: string;
  userId: string;
  conversationId: string;
  parentRunId: string | null;
  parentAgentId: string | null;
  role: string;
  typeName: string;
  objective: string;
  status: ChatSubagentStatus;
  cancelRequested: boolean;
  toolEvents: ChatAgentToolEvent[];
  messages: SubagentRunTranscriptMessage[];
  summary: string | null;
  error: string | null;
  startedAt: number;
  updatedAt: number;
  finishedAt: number | null;
}

/** Error recorded on active rows whose worker disappeared before settling them. */
export const SUBAGENT_INTERRUPTED_ERROR =
  "Interrupted: the worker running this specialist stopped before it finished.";

/** Active rows written before leases existed are stale once idle this long. */
export const LEGACY_UNLEASED_STALE_MS = 10 * 60_000;

interface SubagentRunRow extends Record<string, unknown> {
  id: string;
  user_id: string;
  conversation_id: string;
  parent_run_id: string | null;
  parent_agent_id: string | null;
  role: string;
  type_name: string;
  objective: string;
  status: ChatSubagentStatus;
  cancel_requested: number | string | boolean;
  tool_events_json: string;
  messages_json: string;
  summary: string | null;
  error: string | null;
  started_at: number | string;
  updated_at: number | string;
  finished_at: number | string | null;
}

const SUBAGENT_RUN_COLUMNS = `id, user_id, conversation_id, parent_run_id, parent_agent_id,
  role, type_name, objective, status, cancel_requested, tool_events_json, messages_json,
  summary, error, started_at, updated_at, finished_at`;
// Worker IDs and lease times stay internal: runs are returned to clients as stored.

// Legacy rows without an owned conversation stay quarantined, including on
// transcript, tool and cancellation paths that only receive a run ID.
const HAS_OWNED_PARENT = `EXISTS (
  SELECT 1 FROM conversations c
  WHERE c.id = subagent_runs.conversation_id AND c.user_id = subagent_runs.user_id
)`;

const VALID_TOOL_EVENT_STATUSES = new Set<ChatAgentToolEvent["status"]>([
  "running",
  "completed",
  "failed",
]);

function sanitizeToolEvent(event: ChatAgentToolEvent): ChatAgentToolEvent {
  return {
    id: event.id,
    agentId: event.agentId,
    toolName: event.toolName,
    status: event.status,
    summary: event.summary,
    ...(typeof event.durationMs === "number" && Number.isFinite(event.durationMs)
      ? { durationMs: event.durationMs }
      : {}),
  };
}

function mergeToolEvents(
  existing: readonly ChatAgentToolEvent[],
  incoming: readonly ChatAgentToolEvent[]
): ChatAgentToolEvent[] {
  const next = existing.map(sanitizeToolEvent);
  for (const event of incoming) {
    const sanitized = sanitizeToolEvent(event);
    const existingIndex = next.findIndex((item) => item.id === sanitized.id);
    if (existingIndex >= 0) {
      next[existingIndex] = sanitized;
    } else {
      next.push(sanitized);
    }
  }
  return next.length > MAX_SUBAGENT_TOOL_EVENTS ? next.slice(-MAX_SUBAGENT_TOOL_EVENTS) : next;
}

function parseToolEvents(raw: string): ChatAgentToolEvent[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: ChatAgentToolEvent[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const candidate = item as Record<string, unknown>;
      if (
        typeof candidate["id"] !== "string" ||
        typeof candidate["agentId"] !== "string" ||
        typeof candidate["toolName"] !== "string" ||
        typeof candidate["summary"] !== "string" ||
        typeof candidate["status"] !== "string" ||
        !VALID_TOOL_EVENT_STATUSES.has(candidate["status"] as ChatAgentToolEvent["status"])
      ) {
        continue;
      }
      const durationMs = candidate["durationMs"];
      valid.push({
        id: candidate["id"],
        agentId: candidate["agentId"],
        toolName: candidate["toolName"],
        status: candidate["status"] as ChatAgentToolEvent["status"],
        summary: candidate["summary"],
        ...(typeof durationMs === "number" && Number.isFinite(durationMs) ? { durationMs } : {}),
      });
    }
    return mergeToolEvents([], valid);
  } catch {
    return [];
  }
}

function sanitizeTranscriptMessage(
  message: SubagentRunTranscriptMessageInput,
  fallbackTimestamp: number
): SubagentRunTranscriptMessage {
  return {
    role: message.role,
    content: message.content,
    createdAt:
      typeof message.createdAt === "number" && Number.isFinite(message.createdAt)
        ? message.createdAt
        : fallbackTimestamp,
  };
}

function appendBoundedMessages(
  existing: readonly SubagentRunTranscriptMessage[],
  incoming: readonly SubagentRunTranscriptMessageInput[],
  fallbackTimestamp: number
): SubagentRunTranscriptMessage[] {
  const next = [
    ...existing,
    ...incoming.map((message) => sanitizeTranscriptMessage(message, fallbackTimestamp)),
  ];
  return next.length > MAX_SUBAGENT_TRANSCRIPT_MESSAGES
    ? next.slice(-MAX_SUBAGENT_TRANSCRIPT_MESSAGES)
    : next;
}

function parseTranscriptMessages(raw: string): SubagentRunTranscriptMessage[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: SubagentRunTranscriptMessage[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const candidate = item as Record<string, unknown>;
      const role = candidate["role"];
      const content = candidate["content"];
      const createdAt = candidate["createdAt"];
      if (
        (role !== "user" && role !== "assistant") ||
        typeof content !== "string" ||
        typeof createdAt !== "number" ||
        !Number.isFinite(createdAt)
      ) {
        continue;
      }
      valid.push({ role, content, createdAt });
    }
    return valid.length > MAX_SUBAGENT_TRANSCRIPT_MESSAGES
      ? valid.slice(-MAX_SUBAGENT_TRANSCRIPT_MESSAGES)
      : valid;
  } catch {
    return [];
  }
}

function normalizeLimit(limit: number | undefined, fallback: number): number {
  const raw = typeof limit === "number" && Number.isFinite(limit) ? Math.trunc(limit) : fallback;
  return Math.min(MAX_LIST_LIMIT, Math.max(1, raw));
}

function mapSubagentRunRow(row: SubagentRunRow): StoredSubagentRun {
  return {
    id: row.id,
    userId: row.user_id,
    conversationId: row.conversation_id,
    parentRunId: row.parent_run_id,
    parentAgentId: row.parent_agent_id,
    role: row.role,
    typeName: row.type_name,
    objective: row.objective,
    status: row.status,
    cancelRequested: Number(row.cancel_requested) !== 0,
    toolEvents: parseToolEvents(row.tool_events_json),
    messages: parseTranscriptMessages(row.messages_json),
    summary: row.summary,
    error: row.error,
    startedAt: Number(row.started_at),
    updatedAt: Number(row.updated_at),
    finishedAt: row.finished_at === null ? null : Number(row.finished_at),
  };
}

/**
 * Owner-scoped persistence for subagent runs, tool telemetry, bounded child
 * transcripts, and durable cancel flags. Every query filters by `user_id`.
 */
export class SubagentRunRepository {
  private readonly db: DatabaseClient;

  constructor(db?: DatabaseClient | BetterSqliteDatabase) {
    this.db = asDatabaseClient(db);
  }

  async upsertRun(userId: string, record: SubagentRunRecordInput): Promise<StoredSubagentRun> {
    const now = Date.now();
    const updatedAt = record.updatedAt ?? now;
    const startedAt = record.startedAt ?? updatedAt;

    const updateAssignments = [
      "role = excluded.role",
      "status = excluded.status",
      "updated_at = excluded.updated_at",
    ];
    if (record.parentRunId !== undefined) {
      updateAssignments.push("parent_run_id = excluded.parent_run_id");
    }
    if (record.parentAgentId !== undefined) {
      updateAssignments.push("parent_agent_id = excluded.parent_agent_id");
    }
    if (record.typeName !== undefined) {
      updateAssignments.push("type_name = excluded.type_name");
    }
    if (record.objective !== undefined) {
      updateAssignments.push("objective = excluded.objective");
    }
    if (record.cancelRequested !== undefined) {
      updateAssignments.push("cancel_requested = excluded.cancel_requested");
    } else if (
      record.status !== "running" &&
      record.status !== "queued" &&
      record.status !== "cancelled"
    ) {
      // A worker may finish before the stop reaches it. Do not carry that
      // unconsumed request into a later follow-up.
      updateAssignments.push("cancel_requested = 0");
    }
    if (record.toolEvents !== undefined) {
      updateAssignments.push("tool_events_json = excluded.tool_events_json");
    }
    if (record.messages !== undefined) {
      updateAssignments.push("messages_json = excluded.messages_json");
    }
    if (record.summary !== undefined) {
      updateAssignments.push("summary = excluded.summary");
    }
    if (record.error !== undefined) {
      updateAssignments.push("error = excluded.error");
    }
    if (record.startedAt !== undefined) {
      updateAssignments.push("started_at = excluded.started_at");
    }
    if (record.finishedAt !== undefined) {
      updateAssignments.push("finished_at = excluded.finished_at");
    }
    const isActive = record.status === "running" || record.status === "queued";
    const leased = isActive && record.workerId !== undefined && record.leaseExpiresAt !== undefined;
    if (leased) {
      updateAssignments.push(
        "worker_id = excluded.worker_id",
        "heartbeat_at = excluded.heartbeat_at",
        "lease_expires_at = excluded.lease_expires_at"
      );
    } else if (!isActive) {
      updateAssignments.push("lease_expires_at = NULL");
    }

    const toolEventsJson = JSON.stringify(
      record.toolEvents ? mergeToolEvents([], record.toolEvents) : []
    );
    const messagesJson = JSON.stringify(
      record.messages ? appendBoundedMessages([], record.messages, updatedAt) : []
    );

    return this.db.transaction(async (tx) => {
      const result = await tx.run(
        `INSERT INTO subagent_runs (
          id, user_id, conversation_id, parent_run_id, parent_agent_id,
          role, type_name, objective, status, cancel_requested,
          tool_events_json, messages_json, summary, error,
          started_at, updated_at, finished_at, worker_id, heartbeat_at, lease_expires_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          ${updateAssignments.join(",\n          ")}
        WHERE subagent_runs.user_id = excluded.user_id
          AND subagent_runs.conversation_id = excluded.conversation_id
          AND (subagent_runs.status <> 'cancelled' OR excluded.status = 'cancelled')`,
        [
          record.id,
          userId,
          record.conversationId,
          record.parentRunId ?? null,
          record.parentAgentId ?? null,
          record.role,
          record.typeName ?? "specialist",
          record.objective ?? "",
          record.status,
          record.cancelRequested ? 1 : 0,
          toolEventsJson,
          messagesJson,
          record.summary ?? null,
          record.error ?? null,
          startedAt,
          updatedAt,
          record.finishedAt ?? null,
          leased ? record.workerId : null,
          leased ? updatedAt : null,
          leased ? record.leaseExpiresAt : null,
        ]
      );

      const row = await tx.get<SubagentRunRow>(
        `SELECT ${SUBAGENT_RUN_COLUMNS}
         FROM subagent_runs
         WHERE user_id = ? AND id = ? AND ${HAS_OWNED_PARENT}`,
        [userId, record.id]
      );
      // A late completion cannot overwrite a confirmed stop.
      if (result.changes === 0 && (!row || row.conversation_id !== record.conversationId)) {
        throw new Error(`Subagent run "${record.id}" is owned by another user or conversation.`);
      }
      if (!row) {
        throw new Error(`Subagent run "${record.id}" could not be loaded after upsert.`);
      }
      return mapSubagentRunRow(row);
    })();
  }

  async appendToolEvent(userId: string, runId: string, event: ChatAgentToolEvent): Promise<void> {
    await this.db.transaction(async (tx) => {
      const row = await tx.get<{ tool_events_json: string }>(
        `SELECT tool_events_json
         FROM subagent_runs
         WHERE user_id = ? AND id = ? AND ${HAS_OWNED_PARENT}`,
        [userId, runId]
      );
      if (!row) return;

      const updatedEvents = mergeToolEvents(parseToolEvents(row.tool_events_json), [event]);
      await tx.run(
        `UPDATE subagent_runs
         SET tool_events_json = ?, updated_at = ?
         WHERE user_id = ? AND id = ? AND ${HAS_OWNED_PARENT}`,
        [JSON.stringify(updatedEvents), Date.now(), userId, runId]
      );
    })();
  }

  async appendTranscriptMessage(
    userId: string,
    runId: string,
    message: SubagentRunTranscriptMessageInput
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      const row = await tx.get<{ messages_json: string }>(
        `SELECT messages_json
         FROM subagent_runs
         WHERE user_id = ? AND id = ? AND ${HAS_OWNED_PARENT}`,
        [userId, runId]
      );
      if (!row) return;

      const now = Date.now();
      const updatedMessages = appendBoundedMessages(
        parseTranscriptMessages(row.messages_json),
        [message],
        now
      );
      await tx.run(
        `UPDATE subagent_runs
         SET messages_json = ?, updated_at = ?
         WHERE user_id = ? AND id = ? AND ${HAS_OWNED_PARENT}`,
        [JSON.stringify(updatedMessages), now, userId, runId]
      );
    })();
  }

  async requestCancel(
    userId: string,
    parentRunId: string,
    runId: string
  ): Promise<"pending" | "cancelled" | "already_settled" | "not_found"> {
    const result = await this.db.run(
      `UPDATE subagent_runs
       SET cancel_requested = 1, updated_at = ?
       WHERE user_id = ? AND parent_run_id = ? AND id = ? AND ${HAS_OWNED_PARENT}
         AND status IN ('queued', 'running') AND cancel_requested = 0`,
      [Date.now(), userId, parentRunId, runId]
    );
    if (result.changes > 0) return "pending";
    const row = await this.db.get<{ status: string; cancel_requested: number }>(
      `SELECT status, cancel_requested FROM subagent_runs
       WHERE user_id = ? AND parent_run_id = ? AND id = ? AND ${HAS_OWNED_PARENT}`,
      [userId, parentRunId, runId]
    );
    if (!row) return "not_found";
    if (row.status === "cancelled") return "cancelled";
    if (row.status === "queued" || row.status === "running") {
      return Number(row.cancel_requested) ? "pending" : "not_found";
    }
    return "already_settled";
  }

  async pendingCancellations(
    userId: string,
    parentRunId: string,
    conversationId: string
  ): Promise<string[]> {
    const rows = await this.db.all<{ id: string }>(
      `SELECT id FROM subagent_runs
       WHERE user_id = ? AND parent_run_id = ? AND conversation_id = ?
         AND status IN ('queued', 'running') AND cancel_requested = 1 AND ${HAS_OWNED_PARENT}`,
      [userId, parentRunId, conversationId]
    );
    return rows.map((row) => row.id);
  }

  async isCancelRequested(userId: string, runId: string): Promise<boolean> {
    const row = await this.db.get<{ cancel_requested: number | string | boolean }>(
      `SELECT cancel_requested
       FROM subagent_runs
       WHERE user_id = ? AND id = ? AND ${HAS_OWNED_PARENT}`,
      [userId, runId]
    );
    return row ? Number(row.cancel_requested) !== 0 : false;
  }

  async getRun(userId: string, runId: string): Promise<StoredSubagentRun | null> {
    const row = await this.db.get<SubagentRunRow>(
      `SELECT ${SUBAGENT_RUN_COLUMNS}
       FROM subagent_runs
       WHERE user_id = ? AND id = ? AND ${HAS_OWNED_PARENT}`,
      [userId, runId]
    );
    return row ? mapSubagentRunRow(row) : null;
  }

  /** Follow-up attempts keep the original agent ID as their thread key. */
  async latestFollowUp(
    userId: string,
    conversationId: string,
    agentId: string
  ): Promise<StoredSubagentRun | null> {
    const row = await this.db.get<SubagentRunRow>(
      `SELECT ${SUBAGENT_RUN_COLUMNS}
       FROM subagent_runs
       WHERE user_id = ? AND conversation_id = ? AND parent_agent_id = ?
         AND id LIKE 'followup-%' AND status = 'completed' AND ${HAS_OWNED_PARENT}
       ORDER BY updated_at DESC, started_at DESC, id DESC LIMIT 1`,
      [userId, conversationId, agentId]
    );
    return row ? mapSubagentRunRow(row) : null;
  }

  /** Heartbeat: extend the lease on this worker's active rows for one parent run. */
  async renewLeases(
    userId: string,
    parentRunId: string,
    conversationId: string,
    workerId: string,
    leaseExpiresAt: number
  ): Promise<number> {
    const result = await this.db.run(
      `UPDATE subagent_runs
       SET heartbeat_at = ?, lease_expires_at = ?
       WHERE user_id = ? AND parent_run_id = ? AND conversation_id = ? AND worker_id = ?
         AND status IN ('queued', 'running') AND ${HAS_OWNED_PARENT}`,
      [Date.now(), leaseExpiresAt, userId, parentRunId, conversationId, workerId]
    );
    return result.changes;
  }

  /**
   * Settle active rows whose owner is gone. Without `parentRunId` this sweeps
   * rows whose lease expired (or unleased legacy rows idle past
   * `LEGACY_UNLEASED_STALE_MS`). With `userId` + `parentRunId` it settles every
   * active child of a parent run already known to be interrupted. Settled rows
   * are never modified.
   */
  async reconcileStaleActiveRuns(
    params: { now?: number; userId?: string; parentRunId?: string } = {}
  ): Promise<number> {
    const now = params.now ?? Date.now();
    const scoped = params.userId !== undefined && params.parentRunId !== undefined;
    const result = await this.db.run(
      `UPDATE subagent_runs
       SET status = 'aborted', error = ?, finished_at = ?, updated_at = ?,
           lease_expires_at = NULL, cancel_requested = 0
       WHERE status IN ('queued', 'running') AND ${HAS_OWNED_PARENT}
         AND ${
           scoped
             ? "user_id = ? AND parent_run_id = ?"
             : `((lease_expires_at IS NOT NULL AND lease_expires_at < ?)
                OR (lease_expires_at IS NULL AND updated_at < ?))`
         }`,
      [
        SUBAGENT_INTERRUPTED_ERROR,
        now,
        now,
        ...(scoped ? [params.userId, params.parentRunId] : [now, now - LEGACY_UNLEASED_STALE_MS]),
      ]
    );
    return result.changes;
  }

  async listByConversation(
    userId: string,
    conversationId: string,
    limit?: number
  ): Promise<StoredSubagentRun[]> {
    const boundedLimit = normalizeLimit(limit, DEFAULT_LIST_LIMIT);
    const rows = await this.db.all<SubagentRunRow>(
      `SELECT ${SUBAGENT_RUN_COLUMNS}
       FROM subagent_runs
       WHERE user_id = ? AND conversation_id = ? AND ${HAS_OWNED_PARENT}
       ORDER BY updated_at DESC, started_at DESC, id ASC
       LIMIT ?`,
      [userId, conversationId, boundedLimit]
    );
    return rows.map(mapSubagentRunRow);
  }

  async listByParentRun(userId: string, parentRunId: string): Promise<StoredSubagentRun[]> {
    const rows = await this.db.all<SubagentRunRow>(
      `SELECT ${SUBAGENT_RUN_COLUMNS}
       FROM subagent_runs
       WHERE user_id = ? AND parent_run_id = ? AND ${HAS_OWNED_PARENT}
       ORDER BY updated_at DESC, started_at DESC, id ASC
       LIMIT ?`,
      [userId, parentRunId, MAX_LIST_LIMIT]
    );
    return rows.map(mapSubagentRunRow);
  }
}
