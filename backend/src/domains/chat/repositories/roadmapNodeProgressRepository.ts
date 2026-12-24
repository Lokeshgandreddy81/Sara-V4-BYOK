import type { RoadmapNodeProgress, RoadmapNodeStatus } from "@charan-interiors/contracts";
import {
  getDatabaseClient,
  getDatabaseDriverName,
  type DatabaseClient,
} from "../../../platform/database/databaseClient.js";

/**
 * One row per (user, roadmap, node) — specs/roadmaps-fsrs-sync, C2.
 *
 * - Status writes are per node and guarded: a write lands only if its server-clock `updated_at` is
 *   not older than the stored one, so a stale device cannot overwrite a newer change (I3).
 * - Resets are stored as `todo` rows, never deletes, so a stale device cannot resurrect a
 *   completion.
 * - Diagnosis columns are written only by `recordDiagnosis`, which never touches `status` (I6).
 * - Callers validate ids against the catalog first (I1); this layer stores what it is given.
 */

const DIAGNOSIS_TEXT_MAX = 500;
/**
 * Rows per multi-row import INSERT: 150 rows × 6 parameters = 900 placeholders, under SQLite's
 * historical 999-variable limit and far under Postgres's 65,535. A full 5,000-entry import is 34
 * statements instead of 5,000 round trips.
 */
export const IMPORT_ROWS_PER_STATEMENT = 150;

interface ProgressRow {
  node_id: string;
  status: RoadmapNodeStatus;
  updated_at: number | string;
  diagnosed_at: number | string | null;
  diagnosis_gap: string | null;
  diagnosis_next_step: string | null;
}

export interface RoadmapProgressImportEntry {
  roadmapId: string;
  nodeId: string;
  status: RoadmapNodeStatus;
  clientUpdatedAt?: number | undefined;
}

export interface RoadmapNodeDiagnosis {
  gap?: string;
  nextStep?: string;
}

function toProgress(row: ProgressRow): RoadmapNodeProgress {
  const diagnosedAt = row.diagnosed_at == null ? undefined : Number(row.diagnosed_at);
  return {
    nodeId: row.node_id,
    status: row.status,
    updatedAt: Number(row.updated_at) || 0,
    ...(diagnosedAt !== undefined ? { diagnosedAt } : {}),
    ...(row.diagnosis_gap ? { diagnosisGap: row.diagnosis_gap } : {}),
    ...(row.diagnosis_next_step ? { diagnosisNextStep: row.diagnosis_next_step } : {}),
  };
}

function clipDiagnosisText(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed.slice(0, DIAGNOSIS_TEXT_MAX) : null;
}

function serverNow(nowMs: number): number {
  return Math.max(0, Math.floor(nowMs));
}

export class RoadmapNodeProgressRepository {
  private sqliteInitialized = false;

  constructor(
    private readonly db?: DatabaseClient,
    private readonly driverOverride?: "postgres" | "sqlite"
  ) {}

  private getClient(): DatabaseClient {
    return this.db ?? getDatabaseClient();
  }

  private getDriver(): "postgres" | "sqlite" {
    return this.driverOverride ?? getDatabaseDriverName();
  }

  private async ensureSchema(client: DatabaseClient): Promise<void> {
    if (this.getDriver() !== "sqlite" || this.sqliteInitialized) return;
    await client.run(`
      CREATE TABLE IF NOT EXISTS roadmap_node_progress (
        user_id TEXT NOT NULL,
        roadmap_id TEXT NOT NULL,
        node_id TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('todo', 'in_progress', 'completed', 'skipped')),
        updated_at INTEGER NOT NULL,
        client_updated_at INTEGER NULL,
        diagnosed_at INTEGER NULL,
        diagnosis_gap TEXT NULL,
        diagnosis_next_step TEXT NULL,
        PRIMARY KEY (user_id, roadmap_id, node_id)
      )
    `);
    this.sqliteInitialized = true;
  }

  private async getOne(
    client: DatabaseClient,
    userId: string,
    roadmapId: string,
    nodeId: string
  ): Promise<RoadmapNodeProgress | null> {
    const row = await client.get<ProgressRow>(
      `SELECT node_id, status, updated_at, diagnosed_at, diagnosis_gap, diagnosis_next_step
       FROM roadmap_node_progress
       WHERE user_id = ? AND roadmap_id = ? AND node_id = ?`,
      [userId, roadmapId, nodeId]
    );
    return row ? toProgress(row) : null;
  }

  async get(
    userId: string,
    roadmapId: string,
    nodeId: string
  ): Promise<RoadmapNodeProgress | null> {
    if (!userId) return null;
    const client = this.getClient();
    await this.ensureSchema(client);
    return this.getOne(client, userId, roadmapId, nodeId);
  }

  async list(userId: string, roadmapId: string): Promise<RoadmapNodeProgress[]> {
    if (!userId) return [];
    const client = this.getClient();
    await this.ensureSchema(client);
    const rows = await client.all<ProgressRow>(
      `SELECT node_id, status, updated_at, diagnosed_at, diagnosis_gap, diagnosis_next_step
       FROM roadmap_node_progress
       WHERE user_id = ? AND roadmap_id = ?
       ORDER BY node_id`,
      [userId, roadmapId]
    );
    return rows.map(toProgress);
  }

  /** Guarded per-node status write. "stale" means a newer write already landed; nothing changed. */
  async setStatus(
    userId: string,
    roadmapId: string,
    nodeId: string,
    status: RoadmapNodeStatus,
    options: { clientUpdatedAt?: number; nowMs?: number } = {}
  ): Promise<{ result: "applied" | "stale"; node: RoadmapNodeProgress }> {
    if (!userId) throw new Error("userId is required.");
    const client = this.getClient();
    await this.ensureSchema(client);
    const updatedAt = serverNow(options.nowMs ?? Date.now());
    const outcome = await client.run(
      `INSERT INTO roadmap_node_progress
         (user_id, roadmap_id, node_id, status, updated_at, client_updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id, roadmap_id, node_id)
       DO UPDATE SET status = excluded.status,
                     updated_at = excluded.updated_at,
                     client_updated_at = excluded.client_updated_at
       WHERE roadmap_node_progress.updated_at <= excluded.updated_at`,
      [userId, roadmapId, nodeId, status, updatedAt, options.clientUpdatedAt ?? null]
    );
    const node = await this.getOne(client, userId, roadmapId, nodeId);
    if (!node) throw new Error("Roadmap progress row vanished after write.");
    return { result: outcome.changes > 0 ? "applied" : "stale", node };
  }

  /**
   * One-time import of a browser's saved statuses. The server always wins: an existing row (even a
   * `todo` reset) is kept. Duplicates in the batch are collapsed first, keeping the newest. Rows go
   * in as multi-row INSERTs inside one transaction, so a failure leaves nothing half-imported and
   * the client simply retries.
   */
  async importStatuses(
    userId: string,
    entries: readonly RoadmapProgressImportEntry[],
    nowMs: number = Date.now()
  ): Promise<{ imported: number; skipped: number }> {
    if (!userId) throw new Error("userId is required.");
    const newest = new Map<string, RoadmapProgressImportEntry>();
    for (const entry of entries) {
      const key = `${entry.roadmapId}\u0000${entry.nodeId}`;
      const seen = newest.get(key);
      if (!seen || (entry.clientUpdatedAt ?? 0) >= (seen.clientUpdatedAt ?? 0)) {
        newest.set(key, entry);
      }
    }
    const client = this.getClient();
    await this.ensureSchema(client);
    const updatedAt = serverNow(nowMs);
    const rows = [...newest.values()];
    let imported = 0;
    await client.transaction(async (tx) => {
      for (let start = 0; start < rows.length; start += IMPORT_ROWS_PER_STATEMENT) {
        const chunk = rows.slice(start, start + IMPORT_ROWS_PER_STATEMENT);
        const outcome = await tx.run(
          `INSERT INTO roadmap_node_progress
             (user_id, roadmap_id, node_id, status, updated_at, client_updated_at)
           VALUES ${chunk.map(() => "(?, ?, ?, ?, ?, ?)").join(", ")}
           ON CONFLICT (user_id, roadmap_id, node_id) DO NOTHING`,
          chunk.flatMap((entry) => [
            userId,
            entry.roadmapId,
            entry.nodeId,
            entry.status,
            updatedAt,
            entry.clientUpdatedAt ?? null,
          ])
        );
        // With DO NOTHING, both drivers count only the rows actually inserted.
        imported += outcome.changes;
      }
    })();
    return { imported, skipped: entries.length - imported };
  }

  /**
   * Server-only provisional /diagnose record on one node. Creates a `todo` row when none exists and
   * never changes an existing status or its write guard.
   */
  async recordDiagnosis(
    userId: string,
    roadmapId: string,
    nodeId: string,
    diagnosis: RoadmapNodeDiagnosis,
    nowMs: number = Date.now()
  ): Promise<RoadmapNodeProgress> {
    if (!userId) throw new Error("userId is required.");
    const client = this.getClient();
    await this.ensureSchema(client);
    const at = serverNow(nowMs);
    await client.run(
      `INSERT INTO roadmap_node_progress
         (user_id, roadmap_id, node_id, status, updated_at,
          diagnosed_at, diagnosis_gap, diagnosis_next_step)
       VALUES (?, ?, ?, 'todo', ?, ?, ?, ?)
       ON CONFLICT (user_id, roadmap_id, node_id)
       DO UPDATE SET diagnosed_at = excluded.diagnosed_at,
                     diagnosis_gap = excluded.diagnosis_gap,
                     diagnosis_next_step = excluded.diagnosis_next_step`,
      [
        userId,
        roadmapId,
        nodeId,
        at,
        at,
        clipDiagnosisText(diagnosis.gap),
        clipDiagnosisText(diagnosis.nextStep),
      ]
    );
    const node = await this.getOne(client, userId, roadmapId, nodeId);
    if (!node) throw new Error("Roadmap progress row vanished after diagnosis write.");
    return node;
  }
}
