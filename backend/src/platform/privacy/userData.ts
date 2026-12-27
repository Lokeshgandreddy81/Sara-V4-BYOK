import {
  getDatabaseClient,
  getDatabaseDriverName,
  type DatabaseClient,
} from "../database/databaseClient.js";

export interface Person {
  userId: string;
  email?: string | undefined;
}

interface PersonalTable {
  name: string;
  /** The column that says whose row it is, if it isn't `user_id`. */
  owner?: "owner_id" | "author_email";
  /** What a download contains, for a table with secrets or numbers that mean nothing to a person. */
  columns?: string;
}

/**
 * Every table with rows about one person. A table comes before the one that its rows belong to.
 * A test compares this list with the database schema.
 */
export const PERSONAL_TABLES: readonly PersonalTable[] = [
  { name: "chat_messages" },
  { name: "conversation_checkpoints" },
  { name: "conversation_notes" },
  { name: "subagent_threads" },
  { name: "subagent_runs" },
  { name: "flashcards_sessions" },
  { name: "teaching_practice_sessions" },
  { name: "coding_challenge_sessions" },
  { name: "skill_usage" },
  { name: "daemon_schedule_links" },
  { name: "scheduled_task_runs" },
  { name: "scheduled_tasks" },
  { name: "workflow_runs" },
  { name: "user_custom_workflows" },
  { name: "conversations" },
  { name: "chat_artifact_versions" },
  { name: "chat_artifacts" },
  { name: "project_skills" },
  { name: "project_snapshots" },
  { name: "team_presets" },
  { name: "skills", owner: "owner_id" },
  {
    name: "document_chunks",
    columns:
      "document_id, document_title, project_id, chunk_index, page_number, heading_path, content, created_at",
  },
  { name: "chapter_chat_threads" },
  { name: "chapter_corrections" },
  { name: "chapter_extraction_runs" },
  { name: "roadmap_node_progress" },
  { name: "user_memories" },
  { name: "user_memory_settings" },
  { name: "user_memory_trash" },
  { name: "feedback_comments", owner: "author_email" },
  { name: "user_feedbacks" },
  { name: "usage_events" },
  { name: "user_spend_budgets" },
  { name: "user_spend_limits" },
  { name: "user_chat_preferences" },
  { name: "user_profiles" },
  { name: "dpdp_nominees" },
  { name: "provider_credentials", columns: "provider_id, updated_at" },
];

/** The law asks Sara for proof of consents, requests and complaints, so an erasure leaves these. */
export const KEPT_TABLES: readonly string[] = [
  "user_consent_records",
  "privacy_audit_logs",
  "dpdp_grievances",
];

/** The tables that exist in this database, each with the condition that finds the person's rows. */
async function tablesOf(person: Person, db: DatabaseClient) {
  const existing = await db.all<{ name: string }>(
    getDatabaseDriverName() === "postgres"
      ? "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public'"
      : "SELECT name FROM sqlite_master WHERE type = 'table'"
  );
  const names = new Set(existing.map(({ name }) => name));
  return PERSONAL_TABLES.flatMap(({ name, owner = "user_id", columns = "*" }) => {
    const id = owner === "author_email" ? person.email : person.userId;
    return id && names.has(name) ? [{ name, columns, where: `${owner} = ?`, id }] : [];
  });
}

function readable(row: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(row).map(([column, value]) => {
      if (!column.endsWith("_json") || typeof value !== "string") return [column, value];
      try {
        return [column, JSON.parse(value)];
      } catch {
        return [column, value];
      }
    })
  );
}

/** What Sara holds about someone, table by table, because all of it at once could be very large. */
export async function* readUserData(
  person: Person,
  db: DatabaseClient = getDatabaseClient()
): AsyncGenerator<{ name: string; rows: Record<string, unknown>[] }> {
  for (const { name, columns, where, id } of await tablesOf(person, db)) {
    const rows = await db.all(`SELECT ${columns} FROM ${name} WHERE ${where}`, [id]);
    yield { name, rows: rows.map(readable) };
  }
}

/** Erases all of it, or nothing if any part fails. Returns the number of rows per table. */
export async function eraseUserData(
  person: Person,
  db: DatabaseClient = getDatabaseClient()
): Promise<Record<string, number>> {
  const tables = await tablesOf(person, db);
  return db.transaction(async (transaction) => {
    const erased: Record<string, number> = {};
    for (const { name, where, id } of tables) {
      erased[name] = (await transaction.run(`DELETE FROM ${name} WHERE ${where}`, [id])).changes;
    }
    return erased;
  })();
}
