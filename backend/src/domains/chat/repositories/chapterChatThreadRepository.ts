import {
  getDatabaseClient,
  getDatabaseDriverName,
  type DatabaseClient,
} from "../../../platform/database/databaseClient.js";

export const MAX_CHAPTER_THREADS_JSON_BYTES = 1_000_000;
const SAFE_DOCUMENT_ID_RE = /^[a-zA-Z0-9._:-]{1,200}$/;

export interface StoredChapterChatThreads {
  documentId: string;
  threads: Record<string, unknown>;
  updatedAt: number;
}

export function isValidChapterThreadDocumentId(raw: string | undefined): raw is string {
  return Boolean(raw && SAFE_DOCUMENT_ID_RE.test(raw));
}

export class ChapterChatThreadRepository {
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
      CREATE TABLE IF NOT EXISTS chapter_chat_threads (
        user_id TEXT NOT NULL,
        document_id TEXT NOT NULL,
        threads_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, document_id)
      )
    `);
    this.sqliteInitialized = true;
  }

  async get(userId: string, documentId: string): Promise<StoredChapterChatThreads | null> {
    if (!userId || !isValidChapterThreadDocumentId(documentId)) return null;
    const client = this.getClient();
    await this.ensureSchema(client);
    const row = await client.get<{
      threads_json: string;
      updated_at: number | string;
    }>(
      `SELECT threads_json, updated_at
       FROM chapter_chat_threads
       WHERE user_id = ? AND document_id = ?`,
      [userId, documentId]
    );
    if (!row) return null;
    try {
      const parsed = JSON.parse(row.threads_json) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
      return {
        documentId,
        threads: parsed as Record<string, unknown>,
        updatedAt: Number(row.updated_at) || 0,
      };
    } catch {
      return null;
    }
  }

  async upsert(
    userId: string,
    documentId: string,
    threads: Record<string, unknown>,
    nowMs: number = Date.now()
  ): Promise<{ documentId: string; updatedAt: number }> {
    if (!userId) throw new Error("userId is required.");
    if (!isValidChapterThreadDocumentId(documentId)) {
      throw new Error("A valid documentId is required.");
    }
    const serialized = JSON.stringify(threads);
    if (Buffer.byteLength(serialized, "utf8") > MAX_CHAPTER_THREADS_JSON_BYTES) {
      throw new Error("Chapter chat history exceeds the 1 MB sync limit.");
    }
    const client = this.getClient();
    await this.ensureSchema(client);
    const updatedAt = Math.max(0, Math.floor(nowMs));
    await client.run(
      `INSERT INTO chapter_chat_threads (user_id, document_id, threads_json, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, document_id)
       DO UPDATE SET threads_json = excluded.threads_json, updated_at = excluded.updated_at`,
      [userId, documentId, serialized, updatedAt]
    );
    return { documentId, updatedAt };
  }
}
