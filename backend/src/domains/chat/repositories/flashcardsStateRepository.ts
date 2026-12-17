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

  constructor(db?: DatabaseClient | BetterSqliteDatabase) {
    this.db = asDatabaseClient(db);
  }

  async get(
    userId: string,
    conversationId: string
  ): Promise<FlashcardsConversationSnapshot | null> {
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

  async save(userId: string, snapshot: FlashcardsConversationSnapshot): Promise<void> {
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
