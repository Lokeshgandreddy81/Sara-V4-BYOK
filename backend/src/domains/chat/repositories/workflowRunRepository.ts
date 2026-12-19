import { randomUUID } from "node:crypto";
import type { Database as BetterSqliteDatabase } from "better-sqlite3";
import {
  asDatabaseClient,
  type DatabaseClient,
} from "../../../platform/database/databaseClient.js";

export type WorkflowRunKind = "plugin" | "custom";
export type WorkflowRunTrigger = "manual" | "chat" | "scheduled";
export type WorkflowRunStatus = "completed" | "partial" | "error";

export interface StoredWorkflowRunStep {
  stepId: string;
  title: string;
  kind: string;
  status: string;
  durationMs: number;
  summary: string;
}

export interface WorkflowRunStats {
  totalRuns: number;
  successCount: number;
  errorCount: number;
  successRate: number;
  avgDurationMs: number;
  lastStatus: WorkflowRunStatus;
  lastRunAt: number;
}

export interface WorkflowRunRecord {
  id: string;
  userId: string;
  kind: WorkflowRunKind;
  pluginId: string | null;
  workflowId: string;
  workflowName: string;
  trigger: WorkflowRunTrigger;
  target: string;
  focus: string;
  status: WorkflowRunStatus;
  stepsCompleted: number;
  stepsTotal: number;
  durationMs: number;
  steps: StoredWorkflowRunStep[];
  error: string | null;
  createdAt: number;
}

export interface RecordWorkflowRunInput {
  kind: WorkflowRunKind;
  pluginId?: string | null | undefined;
  workflowId: string;
  workflowName: string;
  trigger?: WorkflowRunTrigger | undefined;
  target: string;
  focus?: string | undefined;
  status: WorkflowRunStatus;
  stepsCompleted: number;
  stepsTotal: number;
  durationMs: number;
  steps: readonly StoredWorkflowRunStep[];
  error?: string | null | undefined;
  createdAt?: number | undefined;
}

interface RawWorkflowRunRow {
  id: string;
  user_id: string;
  kind: string;
  plugin_id: string | null;
  workflow_id: string;
  workflow_name: string;
  trigger: string;
  target: string;
  focus: string;
  status: string;
  steps_completed: number | string;
  steps_total: number | string;
  duration_ms: number | string;
  steps_json: string;
  error: string | null;
  created_at: number | string;
}

const MAX_RUNS_PER_USER = 200;

function parseSteps(raw: string): StoredWorkflowRunStep[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredWorkflowRunStep[]) : [];
  } catch {
    return [];
  }
}

function toRecord(row: RawWorkflowRunRow): WorkflowRunRecord {
  return {
    id: row.id,
    userId: row.user_id,
    kind: row.kind === "custom" ? "custom" : "plugin",
    pluginId: row.plugin_id,
    workflowId: row.workflow_id,
    workflowName: row.workflow_name,
    trigger: row.trigger === "chat" || row.trigger === "scheduled" ? row.trigger : "manual",
    target: row.target,
    focus: row.focus,
    status: row.status === "error" || row.status === "partial" ? row.status : "completed",
    stepsCompleted: Number(row.steps_completed),
    stepsTotal: Number(row.steps_total),
    durationMs: Number(row.duration_ms),
    steps: parseSteps(row.steps_json),
    error: row.error,
    createdAt: Number(row.created_at),
  };
}

export class WorkflowRunRepository {
  private readonly db: DatabaseClient;
  private tableReady: Promise<void> | null = null;

  constructor(db?: DatabaseClient | BetterSqliteDatabase) {
    this.db = asDatabaseClient(db);
  }

  private ensureTables(): Promise<void> {
    if (!this.tableReady) {
      this.tableReady = (async () => {
        await this.db.run(
          `CREATE TABLE IF NOT EXISTS workflow_runs (
             id TEXT PRIMARY KEY,
             user_id TEXT NOT NULL,
             kind TEXT NOT NULL CHECK(kind IN ('plugin', 'custom')),
             plugin_id TEXT,
             workflow_id TEXT NOT NULL,
             workflow_name TEXT NOT NULL,
             trigger TEXT NOT NULL DEFAULT 'manual' CHECK(trigger IN ('manual', 'chat', 'scheduled')),
             target TEXT NOT NULL,
             focus TEXT NOT NULL DEFAULT '',
             status TEXT NOT NULL CHECK(status IN ('completed', 'partial', 'error')),
             steps_completed INTEGER NOT NULL DEFAULT 0,
             steps_total INTEGER NOT NULL DEFAULT 0,
             duration_ms INTEGER NOT NULL DEFAULT 0,
             steps_json TEXT NOT NULL DEFAULT '[]',
             error TEXT,
             created_at BIGINT NOT NULL
           )`
        );
        await this.db.run(
          `CREATE INDEX IF NOT EXISTS idx_workflow_runs_user_created
             ON workflow_runs (user_id, created_at DESC)`
        );
      })().catch((err) => {
        this.tableReady = null;
        throw err;
      });
    }
    return this.tableReady;
  }

  async recordRun(userId: string, input: RecordWorkflowRunInput): Promise<WorkflowRunRecord> {
    await this.ensureTables();
    const id = `wfr_${randomUUID().slice(0, 12)}`;
    const createdAt = input.createdAt ?? Date.now();
    const trigger: WorkflowRunTrigger = input.trigger ?? "manual";
    const sanitizedSteps: StoredWorkflowRunStep[] = input.steps.slice(0, 20).map((s) => ({
      stepId: s.stepId,
      title: s.title.slice(0, 160),
      kind: s.kind,
      status: s.status,
      durationMs: Math.max(0, Math.round(s.durationMs)),
      summary: s.summary.slice(0, 500),
    }));

    await this.db.run(
      `INSERT INTO workflow_runs (
         id, user_id, kind, plugin_id, workflow_id, workflow_name, trigger,
         target, focus, status, steps_completed, steps_total, duration_ms,
         steps_json, error, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        userId,
        input.kind,
        input.pluginId ?? null,
        input.workflowId,
        input.workflowName.slice(0, 160),
        trigger,
        input.target.slice(0, 400),
        (input.focus ?? "").slice(0, 400),
        input.status,
        Math.max(0, Math.floor(input.stepsCompleted)),
        Math.max(0, Math.floor(input.stepsTotal)),
        Math.max(0, Math.round(input.durationMs)),
        JSON.stringify(sanitizedSteps),
        input.error ? input.error.slice(0, 500) : null,
        createdAt,
      ]
    );

    // Keep bounded per-user audit history
    await this.db.run(
      `DELETE FROM workflow_runs
       WHERE user_id = ? AND id NOT IN (
         SELECT id FROM workflow_runs WHERE user_id = ? ORDER BY created_at DESC LIMIT ?
       )`,
      [userId, userId, MAX_RUNS_PER_USER]
    );

    return {
      id,
      userId,
      kind: input.kind,
      pluginId: input.pluginId ?? null,
      workflowId: input.workflowId,
      workflowName: input.workflowName.slice(0, 160),
      trigger,
      target: input.target.slice(0, 400),
      focus: (input.focus ?? "").slice(0, 400),
      status: input.status,
      stepsCompleted: Math.max(0, Math.floor(input.stepsCompleted)),
      stepsTotal: Math.max(0, Math.floor(input.stepsTotal)),
      durationMs: Math.max(0, Math.round(input.durationMs)),
      steps: sanitizedSteps,
      error: input.error ? input.error.slice(0, 500) : null,
      createdAt,
    };
  }

  async listRuns(
    userId: string,
    limitOrFilter:
      | number
      | {
          limit?: number;
          status?: WorkflowRunStatus;
          trigger?: WorkflowRunTrigger;
          kind?: WorkflowRunKind;
          q?: string;
        } = 30
  ): Promise<WorkflowRunRecord[]> {
    await this.ensureTables();
    const filter = typeof limitOrFilter === "number" ? { limit: limitOrFilter } : limitOrFilter;
    const safeLimit = Math.max(1, Math.min(200, Math.floor(filter.limit ?? 30)));
    const clauses: string[] = ["user_id = ?"];
    const params: unknown[] = [userId];
    if (filter.status) {
      clauses.push("status = ?");
      params.push(filter.status);
    }
    if (filter.trigger) {
      clauses.push("trigger = ?");
      params.push(filter.trigger);
    }
    if (filter.kind) {
      clauses.push("kind = ?");
      params.push(filter.kind);
    }
    if (filter.q && filter.q.trim()) {
      const pattern = `%${filter.q.trim().toLowerCase()}%`;
      clauses.push("(LOWER(workflow_name) LIKE ? OR LOWER(target) LIKE ?)");
      params.push(pattern, pattern);
    }
    params.push(safeLimit);
    const rows = await this.db.all<RawWorkflowRunRow>(
      `SELECT * FROM workflow_runs
       WHERE ${clauses.join(" AND ")}
       ORDER BY created_at DESC
       LIMIT ?`,
      params
    );
    return rows.map(toRecord);
  }

  async getRun(userId: string, runId: string): Promise<WorkflowRunRecord | null> {
    await this.ensureTables();
    const row = await this.db.get<RawWorkflowRunRow>(
      "SELECT * FROM workflow_runs WHERE id = ? AND user_id = ?",
      [runId, userId]
    );
    return row ? toRecord(row) : null;
  }

  async deleteRun(userId: string, runId: string): Promise<boolean> {
    await this.ensureTables();
    const result = await this.db.run("DELETE FROM workflow_runs WHERE id = ? AND user_id = ?", [
      runId,
      userId,
    ]);
    return result.changes > 0;
  }

  async pruneRuns(
    userId: string,
    options: { olderThanDays?: number; status?: WorkflowRunStatus; now?: number } = {}
  ): Promise<{ deletedCount: number }> {
    const clauses: string[] = ["user_id = ?"];
    const params: unknown[] = [userId];
    if (options.status) {
      clauses.push("status = ?");
      params.push(options.status);
    }
    if (
      typeof options.olderThanDays === "number" &&
      Number.isFinite(options.olderThanDays) &&
      options.olderThanDays > 0
    ) {
      const cutoffTs =
        (options.now ?? Date.now()) - Math.floor(options.olderThanDays) * 24 * 60 * 60 * 1000;
      clauses.push("created_at < ?");
      params.push(cutoffTs);
    }
    const res = await this.db.run(
      `DELETE FROM workflow_runs WHERE ${clauses.join(" AND ")}`,
      params
    );
    return { deletedCount: Number(res.changes ?? 0) };
  }

  async getWorkflowRunStats(userId: string): Promise<Record<string, WorkflowRunStats>> {
    await this.ensureTables();
    const rows = await this.db.all<{
      workflow_id: string;
      status: string;
      duration_ms: number | string;
      created_at: number | string;
    }>(
      `SELECT workflow_id, status, duration_ms, created_at
       FROM workflow_runs
       WHERE user_id = ?
       ORDER BY created_at DESC`,
      [userId]
    );

    const acc = new Map<
      string,
      {
        totalRuns: number;
        successCount: number;
        errorCount: number;
        totalDurationMs: number;
        lastStatus: WorkflowRunStatus;
        lastRunAt: number;
      }
    >();
    for (const row of rows) {
      const status: WorkflowRunStatus =
        row.status === "error" || row.status === "partial" ? row.status : "completed";
      const durationMs = Math.max(0, Number(row.duration_ms) || 0);
      const createdAt = Number(row.created_at);
      const existing = acc.get(row.workflow_id);
      if (!existing) {
        acc.set(row.workflow_id, {
          totalRuns: 1,
          successCount: status === "completed" ? 1 : 0,
          errorCount: status === "error" ? 1 : 0,
          totalDurationMs: durationMs,
          lastStatus: status,
          lastRunAt: createdAt,
        });
      } else {
        existing.totalRuns += 1;
        if (status === "completed") existing.successCount += 1;
        if (status === "error") existing.errorCount += 1;
        existing.totalDurationMs += durationMs;
      }
    }

    const out: Record<string, WorkflowRunStats> = {};
    for (const [workflowId, item] of acc.entries()) {
      out[workflowId] = {
        totalRuns: item.totalRuns,
        successCount: item.successCount,
        errorCount: item.errorCount,
        successRate: Math.round((item.successCount / item.totalRuns) * 100),
        avgDurationMs: Math.round(item.totalDurationMs / item.totalRuns),
        lastStatus: item.lastStatus,
        lastRunAt: item.lastRunAt,
      };
    }
    return out;
  }
}
