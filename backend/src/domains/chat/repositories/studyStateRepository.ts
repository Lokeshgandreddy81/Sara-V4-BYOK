import type { Database as BetterSqliteDatabase } from "better-sqlite3";
import {
  asDatabaseClient,
  type DatabaseClient,
} from "../../../platform/database/databaseClient.js";

export interface StudyStateOwner {
  userId: string;
  conversationId: string;
}

export interface StudyStateKind<State> {
  table: "flashcards_sessions" | "coding_challenge_sessions" | "teaching_practice_sessions";
  /** Keeps the kinds that share a table apart. */
  keyPrefix?: string;
  /** Returns null for anything but the owner's state of this kind. */
  parse: (stored: unknown, owner: StudyStateOwner) => State | null;
  /** Something stored that can't be read counts as nothing, and may be replaced. */
  isReplaceable?: boolean;
}

/** What a change leaves behind. Without a `next`, the stored state stays as it is. */
export interface StudyStateChange<State, Result> {
  next: State | null;
  result: Result;
}

interface StateRow {
  state_json: string;
}

const MAX_CHANGE_ATTEMPTS = 6;

/** Tables this process has made sure of, for installations that haven't run the migrations. */
const createdTables = new WeakMap<DatabaseClient, Map<string, Promise<void>>>();

/**
 * What a conversation keeps for a study mode: one JSON document per user and conversation. It
 * holds answers and solutions, so it only reaches the app through a learner-safe projection.
 */
export class StudyStateRepository<State extends { updatedAt: number }> {
  private readonly kind: StudyStateKind<State>;
  private readonly db: DatabaseClient;

  constructor(kind: StudyStateKind<State>, db?: DatabaseClient | BetterSqliteDatabase) {
    this.kind = kind;
    this.db = asDatabaseClient(db);
  }

  /** Throws if something is stored that can't be read, unless this kind is replaceable. */
  async get(userId: string, conversationId: string): Promise<State | null> {
    const owner = { userId, conversationId };
    return this.read(owner, await this.stored(owner));
  }

  async listByUser(userId: string): Promise<State[]> {
    await this.ensureTable();
    const rows = await this.db.all<StateRow & { conversation_id: string }>(
      `SELECT conversation_id, state_json FROM ${this.kind.table}
       WHERE user_id = ? ORDER BY updated_at DESC`,
      [userId]
    );
    const prefix = this.key("");
    return rows.flatMap((row) => {
      if (!row.conversation_id.startsWith(prefix)) return [];
      const conversationId = row.conversation_id.slice(prefix.length);
      try {
        const state = this.read({ userId, conversationId }, row.state_json);
        return state ? [state] : [];
      } catch {
        // One damaged document must not hide the others.
        return [];
      }
    });
  }

  /** Stores the state, whatever was there before. */
  async save(userId: string, conversationId: string, state: State): Promise<void> {
    await this.ensureTable();
    await this.db.run(
      `INSERT INTO ${this.kind.table}(user_id, conversation_id, state_json, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, conversation_id) DO UPDATE SET
         state_json = excluded.state_json,
         updated_at = excluded.updated_at`,
      [userId, this.key(conversationId), JSON.stringify(state), state.updatedAt]
    );
  }

  /**
   * Changes the stored state. If somebody else changed it in the meantime, `change` runs again on
   * the new state, so that neither change is lost.
   */
  async change<Result>(
    userId: string,
    conversationId: string,
    change: (
      state: State | null
    ) => StudyStateChange<State, Result> | Promise<StudyStateChange<State, Result>>
  ): Promise<Result> {
    const owner = { userId, conversationId };
    for (let attempt = 1; attempt <= MAX_CHANGE_ATTEMPTS; attempt += 1) {
      const stored = await this.stored(owner);
      const { next, result } = await change(this.read(owner, stored));
      if (!next || (await this.replace(owner, stored, next))) return result;
    }
    throw new Error(`The ${this.kind.table} of a conversation changed too often to be saved.`);
  }

  async delete(userId: string, conversationId: string): Promise<void> {
    await this.ensureTable();
    await this.db.run(`DELETE FROM ${this.kind.table} WHERE user_id = ? AND conversation_id = ?`, [
      userId,
      this.key(conversationId),
    ]);
  }

  private key(conversationId: string): string {
    return `${this.kind.keyPrefix ?? ""}${conversationId}`;
  }

  private read(owner: StudyStateOwner, stored: string | undefined): State | null {
    if (stored === undefined) return null;
    try {
      const state = this.kind.parse(JSON.parse(stored), owner);
      if (state) return state;
    } catch {
      // Reported below, like any other state that can't be read.
    }
    if (this.kind.isReplaceable) return null;
    throw new Error(`Stored ${this.kind.table} can't be read.`);
  }

  private async stored(owner: StudyStateOwner): Promise<string | undefined> {
    await this.ensureTable();
    const row = await this.db.get<StateRow>(
      `SELECT state_json FROM ${this.kind.table} WHERE user_id = ? AND conversation_id = ?`,
      [owner.userId, this.key(owner.conversationId)]
    );
    return row?.state_json;
  }

  /** Stores `next` unless the state isn't `previous` anymore. */
  private async replace(
    { userId, conversationId }: StudyStateOwner,
    previous: string | undefined,
    next: State
  ): Promise<boolean> {
    const state = [JSON.stringify(next), next.updatedAt];
    const owner = [userId, this.key(conversationId)];
    const { changes } =
      previous === undefined
        ? await this.db.run(
            `INSERT INTO ${this.kind.table}(state_json, updated_at, user_id, conversation_id)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(user_id, conversation_id) DO NOTHING`,
            [...state, ...owner]
          )
        : await this.db.run(
            `UPDATE ${this.kind.table} SET state_json = ?, updated_at = ?
             WHERE user_id = ? AND conversation_id = ? AND state_json = ?`,
            [...state, ...owner, previous]
          );
    return changes > 0;
  }

  private ensureTable(): Promise<void> {
    const tables = createdTables.get(this.db) ?? new Map<string, Promise<void>>();
    createdTables.set(this.db, tables);
    const { table } = this.kind;
    const created =
      tables.get(table) ??
      this.db
        .run(
          `CREATE TABLE IF NOT EXISTS ${table} (
            user_id TEXT NOT NULL,
            conversation_id TEXT NOT NULL,
            state_json TEXT NOT NULL,
            updated_at BIGINT NOT NULL,
            PRIMARY KEY (user_id, conversation_id)
          )`
        )
        .then(() => undefined)
        // The statement that needs the table reports what is wrong.
        .catch(() => void tables.delete(table));
    tables.set(table, created);
    return created;
  }
}
