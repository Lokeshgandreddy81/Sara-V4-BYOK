import type { Database as BetterSqliteDatabase } from "better-sqlite3";
import {
  asDatabaseClient,
  type DatabaseClient,
} from "../../../platform/database/databaseClient.js";

export interface DaemonScheduleLink {
  scheduleId: string;
  conversationId: string;
  taskId: string;
  prompt: string;
  createdAt: number;
}

interface LinkRow extends Record<string, unknown> {
  schedule_id: string;
  conversation_id: string;
  task_id: string;
  prompt: string;
  created_at: number | string;
}

const mapRow = (row: LinkRow): DaemonScheduleLink => ({
  scheduleId: row.schedule_id,
  conversationId: row.conversation_id,
  taskId: row.task_id,
  prompt: row.prompt,
  createdAt: Number(row.created_at),
});

/**
 * Durable mapping from an in-chat daemon schedule to the scheduled task that
 * outlives the chat request, so later turns (or a restarted server) can still
 * cancel it. Every query is scoped by `user_id`.
 */
export class DaemonScheduleLinkRepository {
  private readonly db: DatabaseClient;

  constructor(db?: DatabaseClient | BetterSqliteDatabase) {
    this.db = asDatabaseClient(db);
  }

  async link(userId: string, link: Omit<DaemonScheduleLink, "createdAt">): Promise<void> {
    await this.db.run(
      `INSERT INTO daemon_schedule_links (user_id, schedule_id, conversation_id, task_id, prompt, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        userId,
        link.scheduleId,
        link.conversationId,
        link.taskId,
        link.prompt.slice(0, 4_000),
        Date.now(),
      ]
    );
  }

  async listByConversation(userId: string, conversationId: string): Promise<DaemonScheduleLink[]> {
    const rows = await this.db.all<LinkRow>(
      `SELECT schedule_id, conversation_id, task_id, prompt, created_at
       FROM daemon_schedule_links
       WHERE user_id = ? AND conversation_id = ?
       ORDER BY created_at ASC, schedule_id ASC`,
      [userId, conversationId]
    );
    return rows.map(mapRow);
  }

  async remove(userId: string, conversationId: string, scheduleId: string): Promise<void> {
    await this.db.run(
      `DELETE FROM daemon_schedule_links
       WHERE user_id = ? AND conversation_id = ? AND schedule_id = ?`,
      [userId, conversationId, scheduleId]
    );
  }
}
