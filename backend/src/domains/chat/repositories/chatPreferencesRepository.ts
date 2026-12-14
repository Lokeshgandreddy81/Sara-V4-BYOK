import {
  MAX_CUSTOM_INSTRUCTIONS_LENGTH,
  PromptGeniePreferencesSchema,
  type ChatPreferences,
  type PromptGeniePreferences,
} from "@charan-interiors/contracts";
import type { Database as BetterSqliteDatabase } from "better-sqlite3";
import {
  asDatabaseClient,
  type DatabaseClient,
} from "../../../platform/database/databaseClient.js";

interface ChatPreferencesRow {
  custom_instructions: string;
  prompt_genie_json?: string | null;
  updated_at: number;
}

function parseStoredPromptGenie(
  raw: string | null | undefined
): PromptGeniePreferences | undefined {
  if (!raw) return undefined;
  try {
    const parsed = PromptGeniePreferencesSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

function isMissingPromptGenieColumnError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /prompt_genie_json/i.test(message) && /(no such column|does not exist)/i.test(message);
}

/**
 * Owner-scoped storage for per-account chat preferences. Every query binds the
 * caller's `userId`, so one account can never read or overwrite another
 * account's instructions.
 */
export class ChatPreferencesRepository {
  private readonly db: DatabaseClient;

  constructor(db?: DatabaseClient | BetterSqliteDatabase) {
    this.db = asDatabaseClient(db);
  }

  async get(userId: string): Promise<ChatPreferences> {
    let row: ChatPreferencesRow | undefined;
    try {
      row = await this.db.get<ChatPreferencesRow>(
        `SELECT custom_instructions, prompt_genie_json, updated_at
         FROM user_chat_preferences
         WHERE user_id = ?`,
        [userId]
      );
    } catch (error) {
      if (!isMissingPromptGenieColumnError(error)) throw error;
      row = await this.db.get<ChatPreferencesRow>(
        `SELECT custom_instructions, updated_at
         FROM user_chat_preferences
         WHERE user_id = ?`,
        [userId]
      );
    }
    const promptGenie = parseStoredPromptGenie(row?.prompt_genie_json);
    return {
      customInstructions: row?.custom_instructions ?? "",
      updatedAt: row?.updated_at ?? null,
      ...(promptGenie ? { promptGenie } : {}),
    };
  }

  async save(
    userId: string,
    customInstructions: string,
    promptGenie?: PromptGeniePreferences
  ): Promise<ChatPreferences> {
    const existing = await this.get(userId);
    const content = customInstructions.slice(0, MAX_CUSTOM_INSTRUCTIONS_LENGTH);
    const nextPromptGenie =
      promptGenie !== undefined
        ? PromptGeniePreferencesSchema.parse(promptGenie)
        : existing.promptGenie;
    const promptGenieJson = nextPromptGenie ? JSON.stringify(nextPromptGenie) : null;
    const updatedAt = Date.now();
    try {
      await this.db.run(
        `INSERT INTO user_chat_preferences (user_id, custom_instructions, prompt_genie_json, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           custom_instructions = excluded.custom_instructions,
           prompt_genie_json = excluded.prompt_genie_json,
           updated_at = excluded.updated_at`,
        [userId, content, promptGenieJson, updatedAt]
      );
    } catch (error) {
      if (!isMissingPromptGenieColumnError(error)) throw error;
      await this.db.run(
        `INSERT INTO user_chat_preferences (user_id, custom_instructions, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           custom_instructions = excluded.custom_instructions,
           updated_at = excluded.updated_at`,
        [userId, content, updatedAt]
      );
    }
    return {
      customInstructions: content,
      updatedAt,
      ...(nextPromptGenie ? { promptGenie: nextPromptGenie } : {}),
    };
  }

  async savePatch(
    userId: string,
    patch: {
      customInstructions?: string | undefined;
      promptGenie?: PromptGeniePreferences | undefined;
    }
  ): Promise<ChatPreferences> {
    const existing = await this.get(userId);
    const nextInstructions =
      patch.customInstructions !== undefined
        ? patch.customInstructions
        : existing.customInstructions;
    return this.save(userId, nextInstructions, patch.promptGenie);
  }
}
