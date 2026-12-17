import type { CodingChallengeConversationSnapshot } from "@charan-interiors/contracts";
import type { Database as BetterSqliteDatabase } from "better-sqlite3";
import {
  asDatabaseClient,
  type DatabaseClient,
} from "../../../platform/database/databaseClient.js";

interface StateRow {
  state_json: string;
}

/**
 * Owner-scoped storage for a conversation's /coding state (including server-only
 * `referenceSolution` and hidden tests). Mirrors `FlashcardsStateRepository`.
 */
export class CodingChallengeStateRepository {
  private readonly db: DatabaseClient;

  constructor(db?: DatabaseClient | BetterSqliteDatabase) {
    this.db = asDatabaseClient(db);
  }

  async get(
    userId: string,
    conversationId: string
  ): Promise<CodingChallengeConversationSnapshot | null> {
    const row = await this.db.get<StateRow>(
      `SELECT state_json FROM coding_challenge_sessions WHERE user_id = ? AND conversation_id = ?`,
      [userId, conversationId]
    );
    if (!row) return null;
    try {
      const parsed = JSON.parse(row.state_json) as CodingChallengeConversationSnapshot;
      if (
        !parsed ||
        parsed.version !== 1 ||
        parsed.conversationId !== conversationId ||
        parsed.ownerId !== userId ||
        !Array.isArray(parsed.records)
      ) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  async save(userId: string, snapshot: CodingChallengeConversationSnapshot): Promise<void> {
    await this.db.run(
      `INSERT INTO coding_challenge_sessions(user_id, conversation_id, state_json, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, conversation_id) DO UPDATE SET
         state_json = excluded.state_json,
         updated_at = excluded.updated_at`,
      [userId, snapshot.conversationId, JSON.stringify(snapshot), snapshot.updatedAt]
    );
  }
}
