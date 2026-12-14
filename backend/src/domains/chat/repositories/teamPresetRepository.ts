import { randomUUID } from "node:crypto";
import {
  TeamPresetMemberSchema,
  type CreateTeamPresetRequest,
  type TeamPreset,
  type TeamPresetMember,
  type UpdateTeamPresetRequest,
} from "@charan-interiors/contracts";
import type { Database as BetterSqliteDatabase } from "better-sqlite3";
import {
  asDatabaseClient,
  type DatabaseClient,
} from "../../../platform/database/databaseClient.js";

interface TeamPresetRow {
  id: string;
  user_id: string;
  name: string;
  description: string;
  project_id: string | null;
  members_json: string;
  created_at: number | string;
  updated_at: number | string;
}

function parseMembersJson(raw: string): TeamPresetMember[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    const result = TeamPresetMemberSchema.array().safeParse(parsed);
    return result.success ? result.data : [];
  } catch {
    return [];
  }
}

function toTeamPreset(row: TeamPresetRow): TeamPreset {
  return {
    id: row.id,
    ownerId: row.user_id,
    name: row.name,
    description: row.description,
    projectId: row.project_id ?? null,
    members: parseMembersJson(row.members_json),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

/**
 * Owner-scoped storage for reusable swarm team presets. Every query filters by
 * `user_id` so one user can never read, modify, or delete another user's teams.
 */
export class TeamPresetRepository {
  private readonly db: DatabaseClient;

  constructor(db?: DatabaseClient | BetterSqliteDatabase) {
    this.db = asDatabaseClient(db);
  }

  async list(
    userId: string,
    options?: { projectId?: string | null | undefined; limit?: number | undefined }
  ): Promise<TeamPreset[]> {
    const limit = Math.min(200, Math.max(1, Math.floor(options?.limit ?? 50)));
    const conditions = ["user_id = ?"];
    const params: unknown[] = [userId];

    if (options?.projectId === null) {
      conditions.push("project_id IS NULL");
    } else if (typeof options?.projectId === "string" && options.projectId.trim() !== "") {
      conditions.push("project_id = ?");
      params.push(options.projectId.trim());
    }

    params.push(limit);
    const rows = await this.db.all<TeamPresetRow>(
      `SELECT id, user_id, name, description, project_id, members_json, created_at, updated_at
       FROM team_presets
       WHERE ${conditions.join(" AND ")}
       ORDER BY updated_at DESC, created_at DESC
       LIMIT ?`,
      params
    );
    return rows.map(toTeamPreset);
  }

  async get(userId: string, teamId: string): Promise<TeamPreset | null> {
    const row = await this.db.get<TeamPresetRow>(
      `SELECT id, user_id, name, description, project_id, members_json, created_at, updated_at
       FROM team_presets
       WHERE id = ? AND user_id = ?`,
      [teamId, userId]
    );
    return row ? toTeamPreset(row) : null;
  }

  async create(userId: string, input: CreateTeamPresetRequest): Promise<TeamPreset> {
    const id = randomUUID();
    const now = Date.now();
    const description = input.description ?? "";
    const projectId = input.projectId ?? null;
    await this.db.run(
      `INSERT INTO team_presets (
         id, user_id, name, description, project_id, members_json, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, userId, input.name, description, projectId, JSON.stringify(input.members), now, now]
    );
    return {
      id,
      ownerId: userId,
      name: input.name,
      description,
      projectId,
      members: input.members,
      createdAt: now,
      updatedAt: now,
    };
  }

  async update(
    userId: string,
    teamId: string,
    input: UpdateTeamPresetRequest
  ): Promise<TeamPreset | null> {
    const existing = await this.get(userId, teamId);
    if (!existing) return null;

    const name = input.name ?? existing.name;
    const description = input.description ?? existing.description;
    const projectId = input.projectId !== undefined ? input.projectId : existing.projectId;
    const members = input.members ?? existing.members;
    const updatedAt = Math.max(Date.now(), existing.updatedAt + 1);

    const result = await this.db.run(
      `UPDATE team_presets
       SET name = ?, description = ?, project_id = ?, members_json = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
      [name, description, projectId, JSON.stringify(members), updatedAt, teamId, userId]
    );
    if (result.changes === 0) return null;

    return {
      ...existing,
      name,
      description,
      projectId,
      members,
      updatedAt,
    };
  }

  /** True when the user owns the project; a preset may only be bound to the owner's projects. */
  async ownsProject(userId: string, projectId: string): Promise<boolean> {
    const row = await this.db.get<{ owned: number }>(
      "SELECT 1 AS owned FROM project_snapshots WHERE project_id = ? AND user_id = ?",
      [projectId, userId]
    );
    return Boolean(row);
  }

  async delete(userId: string, teamId: string): Promise<boolean> {
    const result = await this.db.run(`DELETE FROM team_presets WHERE id = ? AND user_id = ?`, [
      teamId,
      userId,
    ]);
    return result.changes > 0;
  }
}
