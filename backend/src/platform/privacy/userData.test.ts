import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test, { beforeEach } from "node:test";
import type { Database } from "better-sqlite3";
import { adaptSqliteDatabase } from "../database/databaseClient.js";
import { openChatDatabase } from "../database/chatDatabase.js";
import { eraseUserData, KEPT_TABLES, PERSONAL_TABLES, readUserData } from "./userData.js";

const ME = { userId: "me", email: "me@example.test" };
const OTHER = { userId: "someone-else", email: "other@example.test" };

/** The columns of every production table, from the migrations. */
const MIGRATIONS = path.resolve(import.meta.dirname, "../../../../supabase/migrations");
const PRODUCTION = new Map(
  fs
    .readdirSync(MIGRATIONS)
    .map((file) => fs.readFileSync(path.join(MIGRATIONS, file), "utf8"))
    .flatMap((sql) => [
      ...sql.matchAll(/create table (?:if not exists )?(?:public\.)?(\w+) *\(([\s\S]*?)\n\);/gi),
    ])
    .map(([, name, definition]) => [
      name!,
      [...definition!.matchAll(/^ {2}([a-z_]+) [A-Za-z]/gm)].map(([, column]) => column!),
    ])
);

let sqlite: Database;

const columnsOf = (table: string) =>
  sqlite.pragma(`table_info(${table})`) as Array<{ name: string; type: string; notnull: number }>;

/** A row of a person in any table, with something in every column that needs it. */
function addRow(table: string, owner: string, ownerId: string): void {
  const values = columnsOf(table).map(({ name, type }) => {
    if (name === owner) return ownerId;
    if (/INT|REAL/i.test(type)) return 1;
    return name.endsWith("_json") ? '{"text":"private"}' : `${table} of ${ownerId}`;
  });
  sqlite
    .prepare(`INSERT INTO ${table} VALUES (${values.map(() => "?").join(", ")})`)
    .run(...values);
}

beforeEach(() => {
  sqlite = openChatDatabase(":memory:");
  // The rows here don't belong to real chats, and only their owner matters.
  sqlite.exec("PRAGMA foreign_keys = OFF; PRAGMA ignore_check_constraints = ON;");
  const triggers = sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger'").all();
  for (const { name } of triggers as { name: string }[]) sqlite.exec(`DROP TRIGGER ${name}`);
  for (const { name, owner = "user_id" } of PERSONAL_TABLES) {
    // Some tables are only made when they are first used.
    if (columnsOf(name).length === 0) {
      sqlite.exec(`CREATE TABLE ${name} (${PRODUCTION.get(name)!.join(", ")})`);
    }
    addRow(name, owner, owner === "author_email" ? ME.email : ME.userId);
    addRow(name, owner, owner === "author_email" ? OTHER.email : OTHER.userId);
  }
});

const rowsOf = (table: string) =>
  (sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;

test("every table with someone's data in it can be downloaded and erased", () => {
  assert.ok(PRODUCTION.size > 40, `found only ${PRODUCTION.size} tables`);
  const known = new Set([...PERSONAL_TABLES.map(({ name }) => name), ...KEPT_TABLES]);
  const forgotten = [...PRODUCTION]
    .filter(([, columns]) => columns.some((name) => /^(user|owner)_id$|_email$/.test(name)))
    .map(([name]) => name)
    .filter((name) => !known.has(name));
  assert.deepEqual(forgotten, []);
});

test("an erasure takes everything of one person, and nothing of anyone else", async () => {
  const erased = await eraseUserData(ME, adaptSqliteDatabase(sqlite));
  for (const { name } of PERSONAL_TABLES) {
    assert.equal(erased[name], 1, name);
    assert.equal(rowsOf(name), 1, `${name} still has the other person's row`);
  }
});

test("an erasure that fails erases nothing, and says so", async () => {
  sqlite.exec(
    "CREATE TRIGGER broken BEFORE DELETE ON user_profiles BEGIN SELECT RAISE(ABORT, 'disk is full'); END"
  );
  await assert.rejects(eraseUserData(ME, adaptSqliteDatabase(sqlite)), /disk is full/);
  assert.equal(rowsOf("conversations"), 2);
});

test("a download holds the person's own data, but no keys", async () => {
  const data: Record<string, Record<string, unknown>[]> = {};
  for await (const { name, rows } of readUserData(ME, adaptSqliteDatabase(sqlite)))
    data[name] = rows;

  assert.deepEqual(Object.keys(data).sort(), PERSONAL_TABLES.map(({ name }) => name).sort());
  assert.deepEqual(data["chat_messages"]?.[0]?.["metadata_json"], { text: "private" });
  assert.deepEqual(Object.keys(data["provider_credentials"]![0]!), ["provider_id", "updated_at"]);
  const file = JSON.stringify(data);
  assert.ok(!file.includes(OTHER.userId) && !file.includes(OTHER.email));
});
