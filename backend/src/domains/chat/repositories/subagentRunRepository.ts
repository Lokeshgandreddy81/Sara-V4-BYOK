import {
  SubagentRunMetadataSchema,
  type ChatAgentToolEvent,
  type ChatSubagentStatus,
  type SubagentContextManifest,
  type SubagentRunMetadata,
  type SubagentSteeringReceipt,
} from "@charan-interiors/contracts";
import type { Database as BetterSqliteDatabase } from "better-sqlite3";
import {
  asDatabaseClient,
  type DatabaseClient,
} from "../../../platform/database/databaseClient.js";
import { redactSecretsString } from "../../../platform/observability/logger.js";

export const MAX_SUBAGENT_TOOL_EVENTS = 50;
export const MAX_SUBAGENT_TRANSCRIPT_MESSAGES = 50;
export const MAX_SUBAGENT_STEERING_RECEIPTS = 50;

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
  metadata?: SubagentRunMetadata | undefined;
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
  metadata: SubagentRunMetadata;
  summary: string | null;
  error: string | null;
  startedAt: number;
  updatedAt: number;
  finishedAt: number | null;
}

/** An agent's conversation with its tool calls and what they returned. */
export interface SavedAgentThread {
  messages: Array<{ role: "user" | "assistant"; content: unknown }>;
  savedAt: number;
}

export interface WorkspaceSubagentRunEntry {
  run: StoredSubagentRun;
  conversationTitle: string;
  projectId: string | null;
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
  metadata_json: string | null;
  summary: string | null;
  error: string | null;
  started_at: number | string;
  updated_at: number | string;
  finished_at: number | string | null;
}

const SUBAGENT_RUN_COLUMNS = `id, user_id, conversation_id, parent_run_id, parent_agent_id,
  role, type_name, objective, status, cancel_requested, tool_events_json, messages_json,
  COALESCE(metadata_json, '{}') AS metadata_json, summary, error, started_at, updated_at, finished_at`;
const SUBAGENT_JOINED_COLUMNS = `s.id, s.user_id, s.conversation_id, s.parent_run_id, s.parent_agent_id,
  s.role, s.type_name, s.objective, s.status, s.cancel_requested, s.tool_events_json, s.messages_json,
  COALESCE(s.metadata_json, '{}') AS metadata_json, s.summary, s.error, s.started_at, s.updated_at, s.finished_at`;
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

const MAX_TOOL_TARGET_CHARS = 120;
const MAX_TOOL_INPUT_CHARS = 400;
const MAX_TOOL_OUTPUT_CHARS = 800;

function sanitizeToolEvent(event: ChatAgentToolEvent): ChatAgentToolEvent {
  const target =
    typeof event.target === "string"
      ? redactSecretsString(event.target).trim().slice(0, MAX_TOOL_TARGET_CHARS)
      : "";
  const input =
    typeof event.input === "string"
      ? redactSecretsString(event.input).trim().slice(0, MAX_TOOL_INPUT_CHARS)
      : "";
  const output =
    typeof event.output === "string"
      ? redactSecretsString(event.output).trim().slice(0, MAX_TOOL_OUTPUT_CHARS)
      : "";
  return {
    id: event.id.trim().slice(0, 120),
    agentId: event.agentId.slice(0, 120),
    toolName: event.toolName.slice(0, 80),
    status: event.status,
    summary: redactSecretsString(event.summary).slice(0, 240),
    ...(typeof event.durationMs === "number" &&
    Number.isFinite(event.durationMs) &&
    event.durationMs >= 0
      ? { durationMs: event.durationMs }
      : {}),
    ...(target ? { target } : {}),
    ...(input ? { input } : {}),
    ...(output ? { output } : {}),
  };
}

function mergeToolEvents(
  existing: readonly ChatAgentToolEvent[],
  incoming: readonly ChatAgentToolEvent[]
): ChatAgentToolEvent[] {
  const next = existing.map(sanitizeToolEvent).filter((item) => item.id.length > 0);
  for (const event of incoming) {
    const sanitized = sanitizeToolEvent(event);
    if (!sanitized.id) continue;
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
      valid.push(
        sanitizeToolEvent({
          id: candidate["id"],
          agentId: candidate["agentId"],
          toolName: candidate["toolName"],
          status: candidate["status"] as ChatAgentToolEvent["status"],
          summary: candidate["summary"],
          ...(typeof durationMs === "number" && Number.isFinite(durationMs) ? { durationMs } : {}),
          ...(typeof candidate["target"] === "string" ? { target: candidate["target"] } : {}),
          ...(typeof candidate["input"] === "string" ? { input: candidate["input"] } : {}),
          ...(typeof candidate["output"] === "string" ? { output: candidate["output"] } : {}),
        })
      );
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

function escapeLikePattern(input: string): string {
  return input.replace(/[!%_]/g, (char) => `!${char}`);
}

function mergeDistinctStrings(
  existing: readonly string[] | undefined,
  incoming: readonly string[] | undefined,
  maxItems: number
): string[] | undefined {
  const merged = Array.from(new Set([...(existing ?? []), ...(incoming ?? [])])).slice(0, maxItems);
  return merged.length > 0 ? merged : undefined;
}

function mergeContextManifest(
  existing: SubagentContextManifest | undefined,
  incoming: SubagentContextManifest | undefined
): SubagentContextManifest | undefined {
  if (!existing && !incoming) return undefined;
  const handoffFrom = mergeDistinctStrings(existing?.handoffFrom, incoming?.handoffFrom, 20);
  const attachedDocuments = mergeDistinctStrings(
    existing?.attachedDocuments,
    incoming?.attachedDocuments,
    50
  );
  const scratchFiles = mergeDistinctStrings(existing?.scratchFiles, incoming?.scratchFiles, 50);
  const merged: SubagentContextManifest = {
    ...(existing ?? {}),
    ...(incoming ?? {}),
    ...(handoffFrom ? { handoffFrom } : {}),
    ...(attachedDocuments ? { attachedDocuments } : {}),
    ...(scratchFiles ? { scratchFiles } : {}),
  };
  return Object.keys(merged).length > 0 ? merged : undefined;
}

function mergeSteeringReceipts(
  existing: readonly SubagentSteeringReceipt[] | undefined,
  incoming: readonly SubagentSteeringReceipt[] | undefined
): SubagentSteeringReceipt[] | undefined {
  const combined = [...(existing ?? []), ...(incoming ?? [])];
  if (combined.length === 0) return undefined;
  const byId = new Map<string, SubagentSteeringReceipt>();
  for (const receipt of combined) {
    const prev = byId.get(receipt.id);
    if (!prev) {
      byId.set(receipt.id, receipt);
      continue;
    }
    byId.set(receipt.id, {
      ...prev,
      ...receipt,
      createdAt: Math.min(prev.createdAt, receipt.createdAt),
    });
  }
  const merged = Array.from(byId.values()).sort((a, b) => a.createdAt - b.createdAt);
  return merged.length > MAX_SUBAGENT_STEERING_RECEIPTS
    ? merged.slice(-MAX_SUBAGENT_STEERING_RECEIPTS)
    : merged;
}

export function mergeSubagentMetadata(
  existing: SubagentRunMetadata,
  incoming: SubagentRunMetadata
): SubagentRunMetadata {
  const contextManifest = mergeContextManifest(existing.contextManifest, incoming.contextManifest);
  const steeringReceipts = mergeSteeringReceipts(
    existing.steeringReceipts,
    incoming.steeringReceipts
  );
  const effectiveAccess = incoming.effectiveAccess ?? existing.effectiveAccess;
  const customType = incoming.customType ?? existing.customType;
  const merged: SubagentRunMetadata = {
    ...(existing.modelId !== undefined ? { modelId: existing.modelId } : {}),
    ...(incoming.modelId !== undefined ? { modelId: incoming.modelId } : {}),
    ...(existing.catalogModelId !== undefined ? { catalogModelId: existing.catalogModelId } : {}),
    ...(incoming.catalogModelId !== undefined ? { catalogModelId: incoming.catalogModelId } : {}),
    ...(existing.providerId !== undefined ? { providerId: existing.providerId } : {}),
    ...(incoming.providerId !== undefined ? { providerId: incoming.providerId } : {}),
    ...(existing.modelTier !== undefined ? { modelTier: existing.modelTier } : {}),
    ...(incoming.modelTier !== undefined ? { modelTier: incoming.modelTier } : {}),
    ...(existing.teamPresetId !== undefined ? { teamPresetId: existing.teamPresetId } : {}),
    ...(incoming.teamPresetId !== undefined ? { teamPresetId: incoming.teamPresetId } : {}),
    ...(existing.teamMemberId !== undefined ? { teamMemberId: existing.teamMemberId } : {}),
    ...(incoming.teamMemberId !== undefined ? { teamMemberId: incoming.teamMemberId } : {}),
    ...(existing.usage !== undefined ? { usage: existing.usage } : {}),
    ...(incoming.usage !== undefined ? { usage: incoming.usage } : {}),
    ...(existing.pricingStatus !== undefined ? { pricingStatus: existing.pricingStatus } : {}),
    ...(incoming.pricingStatus !== undefined ? { pricingStatus: incoming.pricingStatus } : {}),
    ...(existing.pricingVersion !== undefined ? { pricingVersion: existing.pricingVersion } : {}),
    ...(incoming.pricingVersion !== undefined ? { pricingVersion: incoming.pricingVersion } : {}),
    ...(existing.estimatedCostUsd !== undefined
      ? { estimatedCostUsd: existing.estimatedCostUsd }
      : {}),
    ...(incoming.estimatedCostUsd !== undefined
      ? { estimatedCostUsd: incoming.estimatedCostUsd }
      : {}),
    ...(existing.unpricedTokens !== undefined ? { unpricedTokens: existing.unpricedTokens } : {}),
    ...(incoming.unpricedTokens !== undefined ? { unpricedTokens: incoming.unpricedTokens } : {}),
    ...(existing.billedCostUsd !== undefined ? { billedCostUsd: existing.billedCostUsd } : {}),
    ...(incoming.billedCostUsd !== undefined ? { billedCostUsd: incoming.billedCostUsd } : {}),
    ...(contextManifest ? { contextManifest } : {}),
    ...(effectiveAccess ? { effectiveAccess } : {}),
    ...(customType ? { customType } : {}),
    ...(steeringReceipts ? { steeringReceipts } : {}),
  };
  const parsed = SubagentRunMetadataSchema.safeParse(merged);
  return parsed.success ? parsed.data : {};
}

function parseSubagentMetadata(raw: string | null | undefined): SubagentRunMetadata {
  if (!raw || raw.trim() === "" || raw.trim() === "{}") return {};
  try {
    const parsedJson: unknown = JSON.parse(raw);
    const validated = SubagentRunMetadataSchema.safeParse(parsedJson);
    return validated.success ? validated.data : {};
  } catch {
    return {};
  }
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
    metadata: parseSubagentMetadata(row.metadata_json),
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

  async upsertRun(userId: string, input: SubagentRunRecordInput): Promise<StoredSubagentRun> {
    // `waiting_approval` is a live-only sub-state of `running`: the worker still owns the row and
    // its lease, and the pending permission itself drives the "awaiting approval" bucket.
    const record: SubagentRunRecordInput =
      input.status === "waiting_approval" ? { ...input, status: "running" } : input;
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
    if (record.metadata !== undefined) {
      updateAssignments.push("metadata_json = excluded.metadata_json");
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
      let metadataJson = "{}";
      if (record.metadata !== undefined) {
        const existingMetaRow = await tx.get<{ metadata_json: string | null }>(
          `SELECT metadata_json FROM subagent_runs
           WHERE id = ? AND user_id = ? AND conversation_id = ?`,
          [record.id, userId, record.conversationId]
        );
        const existingMeta = parseSubagentMetadata(existingMetaRow?.metadata_json);
        metadataJson = JSON.stringify(mergeSubagentMetadata(existingMeta, record.metadata));
      }

      const result = await tx.run(
        `INSERT INTO subagent_runs (
          id, user_id, conversation_id, parent_run_id, parent_agent_id,
          role, type_name, objective, status, cancel_requested,
          tool_events_json, messages_json, metadata_json, summary, error,
          started_at, updated_at, finished_at, worker_id, heartbeat_at, lease_expires_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
          metadataJson,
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

  /**
   * Saves what an agent knows, so that a later answer can continue it. A chat keeps this for the
   * agents that worked last.
   */
  async saveThread(
    userId: string,
    { conversationId, runId, keep }: { conversationId: string; runId: string; keep: number },
    { messages, savedAt }: SavedAgentThread
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      const run = await tx.get(
        `SELECT 1 AS found FROM subagent_runs
         WHERE id = ? AND user_id = ? AND conversation_id = ? AND ${HAS_OWNED_PARENT}`,
        [runId, userId, conversationId]
      );
      if (!run) return;
      await tx.run(
        `INSERT INTO subagent_threads (run_id, user_id, conversation_id, thread_json, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(run_id) DO UPDATE SET
           thread_json = excluded.thread_json, updated_at = excluded.updated_at`,
        [runId, userId, conversationId, JSON.stringify(messages), savedAt]
      );
      await tx.run(
        `DELETE FROM subagent_threads
         WHERE user_id = ? AND conversation_id = ? AND run_id NOT IN (
           SELECT run_id FROM subagent_threads
           WHERE user_id = ? AND conversation_id = ?
           ORDER BY updated_at DESC, run_id LIMIT ?
         )`,
        [userId, conversationId, userId, conversationId, keep]
      );
    })();
  }

  async loadThread(
    userId: string,
    conversationId: string,
    runId: string
  ): Promise<SavedAgentThread | null> {
    const row = await this.db.get<{ thread_json: string; updated_at: number | string }>(
      `SELECT thread_json, updated_at FROM subagent_threads
       WHERE run_id = ? AND user_id = ? AND conversation_id = ?`,
      [runId, userId, conversationId]
    );
    if (!row) return null;
    const messages = JSON.parse(row.thread_json) as SavedAgentThread["messages"];
    return { messages, savedAt: Number(row.updated_at) };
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

  /** Appends or updates a durable steering delivery receipt without altering status or transcript. */
  async appendSteeringReceipt(
    userId: string,
    runId: string,
    receipt: SubagentSteeringReceipt
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      const row = await tx.get<{ metadata_json: string | null }>(
        `SELECT metadata_json
         FROM subagent_runs
         WHERE user_id = ? AND id = ? AND ${HAS_OWNED_PARENT}`,
        [userId, runId]
      );
      if (!row) return;
      const merged = mergeSubagentMetadata(parseSubagentMetadata(row.metadata_json), {
        steeringReceipts: [receipt],
      });
      await tx.run(
        `UPDATE subagent_runs
         SET metadata_json = ?, updated_at = ?
         WHERE user_id = ? AND id = ? AND ${HAS_OWNED_PARENT}`,
        [JSON.stringify(merged), Date.now(), userId, runId]
      );
    })();
  }

  /** An agent's run, its follow-ups and its reruns, oldest first. Agents it started are left out. */
  async listAttempts(
    userId: string,
    conversationId: string,
    subagentId: string
  ): Promise<StoredSubagentRun[]> {
    const rows = await this.db.all<SubagentRunRow>(
      `SELECT ${SUBAGENT_RUN_COLUMNS}
       FROM subagent_runs
       WHERE user_id = ? AND conversation_id = ? AND (id = ?
         OR (parent_agent_id = ? AND (id LIKE 'followup-%' OR id LIKE 'rerun-%')))
         AND ${HAS_OWNED_PARENT}
       ORDER BY started_at ASC, updated_at ASC, id ASC
       LIMIT ?`,
      [userId, conversationId, subagentId, subagentId, MAX_LIST_LIMIT]
    );
    return rows.map(mapSubagentRunRow);
  }

  /**
   * Lists persisted subagent runs across owned conversations, optionally scoped by
   * project (`null` = unassigned conversations) or free-text query.
   */
  async listWorkspaceRuns(
    userId: string,
    options?: {
      projectId?: string | null | undefined;
      query?: string | undefined;
      limit?: number | undefined;
    }
  ): Promise<WorkspaceSubagentRunEntry[]> {
    const boundedLimit = normalizeLimit(options?.limit, DEFAULT_LIST_LIMIT);
    const clauses = ["s.user_id = ?", "c.user_id = ?"];
    const args: Array<string | number> = [userId, userId];

    if (options?.projectId === null) {
      clauses.push("c.project_id IS NULL");
    } else if (typeof options?.projectId === "string" && options.projectId.trim()) {
      clauses.push("c.project_id = ?");
      args.push(options.projectId.trim());
    }

    const queryText = options?.query?.trim().toLowerCase();
    if (queryText) {
      const pattern = `%${escapeLikePattern(queryText)}%`;
      clauses.push(
        "(LOWER(s.role) LIKE ? ESCAPE '!' OR LOWER(s.objective) LIKE ? ESCAPE '!' OR LOWER(c.title) LIKE ? ESCAPE '!')"
      );
      args.push(pattern, pattern, pattern);
    }

    const rows = await this.db.all<
      SubagentRunRow & { conversation_title: string; project_id: string | null }
    >(
      `SELECT ${SUBAGENT_JOINED_COLUMNS},
              c.title AS conversation_title,
              c.project_id AS project_id
       FROM subagent_runs s
       INNER JOIN conversations c ON c.id = s.conversation_id AND c.user_id = s.user_id
       WHERE ${clauses.join(" AND ")}
       ORDER BY s.updated_at DESC, s.started_at DESC, s.id ASC
       LIMIT ?`,
      [...args, boundedLimit]
    );

    return rows.map((row) => ({
      run: mapSubagentRunRow(row),
      conversationTitle: String(row.conversation_title),
      projectId:
        typeof row.project_id === "string" && row.project_id.trim() ? row.project_id : null,
    }));
  }
}
