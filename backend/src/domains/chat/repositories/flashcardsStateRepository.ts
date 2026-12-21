import {
  FlashcardsConversationSnapshotSchema,
  type FlashcardsConversationSnapshot,
} from "@charan-interiors/contracts";
import type { Database as BetterSqliteDatabase } from "better-sqlite3";
import {
  asDatabaseClient,
  type DatabaseClient,
} from "../../../platform/database/databaseClient.js";

interface StateRow {
  state_json: string;
}

/**
 * Owner-scoped storage for a conversation's /flashcards decks, cards (including backs),
 * FSRS schedules, and review logs. Never returned to the client without learner-safe projection.
 */
export class FlashcardsStateRepository {
  private readonly db: DatabaseClient;
  private tableReady: Promise<void> | null = null;

  constructor(db?: DatabaseClient | BetterSqliteDatabase) {
    this.db = asDatabaseClient(db);
  }

  private ensureTable(): Promise<void> {
    if (!this.tableReady) {
      const pending = this.db
        .run(
          `CREATE TABLE IF NOT EXISTS flashcards_sessions (
            user_id TEXT NOT NULL,
            conversation_id TEXT NOT NULL,
            state_json TEXT NOT NULL,
            updated_at BIGINT NOT NULL,
            PRIMARY KEY (user_id, conversation_id)
          )`
        )
        .then(() => undefined)
        .catch((err: unknown) => {
          this.tableReady = null;
          throw err;
        });
      this.tableReady = pending;
      return pending;
    }
    return this.tableReady;
  }

  async get(
    userId: string,
    conversationId: string
  ): Promise<FlashcardsConversationSnapshot | null> {
    await this.ensureTable();
    const row = await this.db.get<StateRow>(
      `SELECT state_json FROM flashcards_sessions WHERE user_id = ? AND conversation_id = ?`,
      [userId, conversationId]
    );
    if (!row) return null;
    try {
      const parsed = FlashcardsConversationSnapshotSchema.safeParse(JSON.parse(row.state_json));
      return parsed.success &&
        parsed.data.conversationId === conversationId &&
        parsed.data.ownerId === userId
        ? (parsed.data as FlashcardsConversationSnapshot)
        : null;
    } catch {
      return null;
    }
  }

  async listByUser(userId: string): Promise<FlashcardsConversationSnapshot[]> {
    await this.ensureTable();
    const rows = await this.db.all<StateRow>(
      `SELECT state_json FROM flashcards_sessions WHERE user_id = ? ORDER BY updated_at DESC`,
      [userId]
    );
    const snapshots: FlashcardsConversationSnapshot[] = [];
    for (const row of rows) {
      try {
        const parsed = FlashcardsConversationSnapshotSchema.safeParse(JSON.parse(row.state_json));
        if (parsed.success && parsed.data.ownerId === userId) {
          snapshots.push(parsed.data as FlashcardsConversationSnapshot);
        }
      } catch {
        // Skip corrupted snapshots rather than poisoning the user's entire due queue.
      }
    }
    return snapshots;
  }

  async save(userId: string, snapshot: FlashcardsConversationSnapshot): Promise<void> {
    await this.ensureTable();
    await this.db.run(
      `INSERT INTO flashcards_sessions(user_id, conversation_id, state_json, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, conversation_id) DO UPDATE SET
         state_json = excluded.state_json,
         updated_at = excluded.updated_at`,
      [userId, snapshot.conversationId, JSON.stringify(snapshot), snapshot.updatedAt]
    );
  }
}
