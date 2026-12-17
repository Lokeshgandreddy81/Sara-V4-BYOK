import { createHash } from "node:crypto";
import { appendNoteParagraph, type ConversationNote } from "@charan-interiors/contracts";
import type { Database as BetterSqliteDatabase } from "better-sqlite3";
import {
  asDatabaseClient,
  type DatabaseClient,
} from "../../../platform/database/databaseClient.js";

interface NoteRow {
  content: string;
  revision: string;
  updated_at: number | string;
}

export type SaveNoteOutcome =
  { status: "saved"; note: ConversationNote } | { status: "conflict"; note: ConversationNote };

const EMPTY_NOTE: ConversationNote = { content: "", revision: null, updatedAt: null };

/** SHA-256 of the UTF-8 note text, as LearnHarness session notes use for revisions. */
export function noteRevision(content: string): string {
  return createHash("sha256").update(Buffer.from(content, "utf8")).digest("hex");
}

/**
 * One editable Markdown note per conversation (LearnHarness Session Notes), owner-scoped.
 * Saves are compare-and-swap on the revision the draft was based on, so a stale draft
 * never overwrites a newer note.
 */
export class ConversationNotesRepository {
  private readonly db: DatabaseClient;

  constructor(db?: DatabaseClient | BetterSqliteDatabase) {
    this.db = asDatabaseClient(db);
  }

  async get(userId: string, conversationId: string): Promise<ConversationNote> {
    const row = await this.db.get<NoteRow>(
      `SELECT content, revision, updated_at FROM conversation_notes
       WHERE user_id = ? AND conversation_id = ?`,
      [userId, conversationId]
    );
    if (!row) return { ...EMPTY_NOTE };
    return { content: row.content, revision: row.revision, updatedAt: Number(row.updated_at) };
  }

  async save(
    userId: string,
    conversationId: string,
    content: string,
    expectedRevision: string | null,
    now = Date.now()
  ): Promise<SaveNoteOutcome> {
    return this.db.transaction(async (tx) => {
      const current = await new ConversationNotesRepository(tx).get(userId, conversationId);
      const revision = noteRevision(content);
      // An identical retry (a lost reply) needs no second write.
      if (current.revision === revision) return { status: "saved" as const, note: current };
      if (current.revision !== expectedRevision) {
        return { status: "conflict" as const, note: current };
      }
      if (current.revision === null && content === "") {
        return { status: "saved" as const, note: current };
      }
      await tx.run(
        `INSERT INTO conversation_notes(user_id, conversation_id, content, revision, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(user_id, conversation_id) DO UPDATE SET
           content = excluded.content,
           revision = excluded.revision,
           updated_at = excluded.updated_at`,
        [userId, conversationId, content, revision, now]
      );
      return { status: "saved" as const, note: { content, revision, updatedAt: now } };
    })();
  }

  /** "Add to Notes": appends text as a paragraph to whatever is saved now. */
  async append(
    userId: string,
    conversationId: string,
    text: string,
    now = Date.now()
  ): Promise<ConversationNote> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const current = await this.get(userId, conversationId);
      const outcome = await this.save(
        userId,
        conversationId,
        appendNoteParagraph(current.content, text),
        current.revision,
        now
      );
      if (outcome.status === "saved") return outcome.note;
    }
    throw new Error("The note changed while adding to it. Try again.");
  }
}
