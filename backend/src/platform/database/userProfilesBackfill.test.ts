import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import Database from "better-sqlite3";
import { openChatDatabase } from "./chatDatabase.js";

test("existing accounts are marked onboarded when user_profiles is first created", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "profiles-backfill-"));
  const file = path.join(dir, "chat.db");
  try {
    // An existing database from before onboarding shipped: one known user, no profiles table.
    const legacy = new Database(file);
    legacy.exec(
      "CREATE TABLE user_chat_preferences (user_id TEXT PRIMARY KEY, custom_instructions TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL)"
    );
    legacy.prepare("INSERT INTO user_chat_preferences VALUES (?, '', 1)").run("existing-user");
    legacy.close();

    const db = openChatDatabase(file);
    const row = db
      .prepare(
        "SELECT onboarding_completed_at, onboarding_skipped FROM user_profiles WHERE user_id = ?"
      )
      .get("existing-user") as { onboarding_completed_at: number; onboarding_skipped: number };
    assert.equal(typeof row.onboarding_completed_at, "number");
    assert.equal(row.onboarding_skipped, 1);
    const count = db.prepare("SELECT COUNT(*) AS n FROM user_profiles").get() as { n: number };
    assert.equal(count.n, 1);
    db.close();

    // Reopening must not backfill again: a user created later stays un-onboarded.
    const again = openChatDatabase(file);
    again
      .prepare("INSERT INTO user_chat_preferences (user_id, updated_at) VALUES (?, 2)")
      .run("new-user");
    again.close();
    const reopened = openChatDatabase(file);
    const fresh = reopened.prepare("SELECT 1 FROM user_profiles WHERE user_id = ?").get("new-user");
    assert.equal(fresh, undefined);
    reopened.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
