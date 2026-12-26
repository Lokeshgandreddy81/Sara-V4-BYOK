import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import Database from "better-sqlite3";
import { compareSqlResultSets, executeSandboxedSql, validateLearnerSql } from "./sqlRunner.js";

const SAMPLE_SCHEMA = `
CREATE TABLE customers (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL
);
CREATE TABLE orders (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL,
  amount REAL NOT NULL
);
INSERT INTO customers (id, name) VALUES (1, 'Asha'), (2, 'Bala'), (3, 'Chitra');
INSERT INTO orders (id, customer_id, amount) VALUES
  (1, 1, 120.0),
  (2, 1, 80.0),
  (3, 2, 50.0),
  (4, 3, 300.0);
`;

describe("sqlRunner sandbox isolation & grading", () => {
  it("introspects seeded schema tables, columns, and row counts", async () => {
    const outcome = await executeSandboxedSql({ schemaSql: SAMPLE_SCHEMA, querySql: "SELECT 1" });
    assert.ok(outcome.ok);
    assert.deepEqual(
      outcome.tables.map(({ name, sampleRowCount }) => [name, sampleRowCount]),
      [
        ["customers", 3],
        ["orders", 4],
      ]
    );
    assert.deepEqual(outcome.tables[0]!.columns[0], {
      name: "id",
      type: "INTEGER",
      nullable: true,
      primaryKey: true,
    });
  });

  it("rejects multi-statement queries while allowing semicolons inside string literals", () => {
    const multi = validateLearnerSql("SELECT 1; DROP TABLE orders;");
    assert.equal(multi.ok, false);

    const trailingSemi = validateLearnerSql("SELECT ';' AS sep FROM customers;");
    assert.equal(trailingSemi.ok, true);
  });

  it("blocks DDL, DML, PRAGMA, and ATTACH statements", async () => {
    for (const bad of [
      "DROP TABLE orders",
      "DELETE FROM orders",
      "INSERT INTO customers VALUES (9, 'Evil')",
      "UPDATE orders SET amount = 0",
      "PRAGMA table_info(orders)",
      "ATTACH DATABASE ':memory:' AS other",
    ]) {
      const outcome = await executeSandboxedSql({ schemaSql: SAMPLE_SCHEMA, querySql: bad });
      assert.equal(outcome.ok, false, `Expected "${bad}" to be rejected`);
    }
  });

  it("enforces row cap and marks truncated = true on large result sets", async () => {
    const outcome = await executeSandboxedSql({
      schemaSql: SAMPLE_SCHEMA,
      querySql: `
        WITH RECURSIVE cnt(x) AS (
          SELECT 1
          UNION ALL
          SELECT x + 1 FROM cnt WHERE x < 500
        )
        SELECT x FROM cnt
      `,
      maxRows: 50,
    });
    assert.equal(outcome.ok, true);
    if (outcome.ok) {
      assert.equal(outcome.result.rowCount, 50);
      assert.equal(outcome.result.truncated, true);
    }
  });

  it("ends a query that never finishes, while the server goes on working", async () => {
    let ticks = 0;
    const clock = setInterval(() => (ticks += 1), 20);
    const outcome = await executeSandboxedSql({
      schemaSql: SAMPLE_SCHEMA,
      querySql:
        "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c) SELECT count(*) FROM c",
      timeoutMs: 300,
    });
    clearInterval(clock);
    assert.ok(!outcome.ok);
    assert.equal(outcome.timedOut, true);
    assert.match(outcome.error, /longer than 0.3 seconds/);
    assert.ok(ticks > 10, `only ${ticks} ticks`);
  });

  it("ends an exercise that takes too much memory", async () => {
    const outcome = await executeSandboxedSql({
      schemaSql: `CREATE TABLE t AS
        WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c WHERE x < 40)
        SELECT randomblob(10000000) AS filler FROM c;`,
      querySql: "SELECT count(*) FROM t",
      timeoutMs: 10_000,
    });
    assert.ok(!outcome.ok);
    assert.match(outcome.error, /too much memory/);
  });

  it("opens no file of the server, however the statement is dressed up", async (t) => {
    const folder = mkdtempSync(path.join(tmpdir(), "sara-sql-"));
    t.after(() => rmSync(folder, { recursive: true }));
    const secrets = path.join(folder, "secrets.db");
    const other = new Database(secrets);
    other.exec("CREATE TABLE users (name TEXT); INSERT INTO users VALUES ('Asha')");
    other.close();
    const attach = `ATTACH DATABASE '${secrets}' AS o; CREATE TABLE t AS SELECT name FROM o.users;`;
    for (const schemaSql of [
      attach,
      `CREATE TABLE [it's] (a); ${attach} SELECT 'x';`,
      `CREATE TABLE \`it's\` (a); ${attach} SELECT 'x';`,
      `CREATE TABLE a (b); INSERT INTO a VALUES ($c(')); ${attach} SELECT 'x';`,
      `/* ' */ ${attach}`,
      `-- '\n${attach}`,
      `PRAGMA foreign_keys = ON; ${attach}`,
      `CREATE TABLE a (b); VACUUM INTO '${path.join(folder, "copy.db")}'; CREATE TABLE t (name);`,
    ]) {
      const outcome = await executeSandboxedSql({ schemaSql, querySql: "SELECT name FROM t" });
      assert.ok(!outcome.ok, schemaSql);
      assert.equal(outcome.stage, "schema", schemaSql);
    }
    assert.deepEqual(readdirSync(folder), ["secrets.db"]);
  });

  it("accepts the setup scripts that models write", async () => {
    const outcome = await executeSandboxedSql({
      schemaSql: `
        PRAGMA foreign_keys = ON;
        BEGIN TRANSACTION; -- one; two
        CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT /* a ; here */);
        CREATE TABLE log (note_id INTEGER);
        CREATE TRIGGER t AFTER INSERT ON notes BEGIN
          INSERT INTO log VALUES (new.id);
          UPDATE notes SET body = body || ';' WHERE id = new.id;
        END;
        INSERT INTO notes (body) VALUES ('a;b'), ('it''s; fine');
        COMMIT
      `,
      querySql: "SELECT body, (SELECT count(*) FROM log) AS logged FROM notes ORDER BY id;",
    });
    assert.ok(outcome.ok, JSON.stringify(outcome));
    assert.deepEqual(outcome.result.rows, [
      ["a;b;", 2],
      ["it's; fine;", 2],
    ]);
  });

  it("says what is wrong with a setup script", async () => {
    const outcome = await executeSandboxedSql({
      schemaSql: "CREATE TABLE a (b TEXT); INSERT INTO a VALUES ('x;y'); CREATE TABEL c (d);",
      querySql: "SELECT 1",
    });
    assert.deepEqual(outcome, {
      ok: false,
      stage: "schema",
      error: 'near "TABEL": syntax error',
    });
  });

  it("compares result sets both order-insensitively and order-sensitively", async () => {
    const expected = await executeSandboxedSql({
      schemaSql: SAMPLE_SCHEMA,
      querySql:
        "SELECT c.name, SUM(o.amount) AS total FROM customers c JOIN orders o ON o.customer_id = c.id GROUP BY c.name ORDER BY total DESC",
    });
    const reversed = await executeSandboxedSql({
      schemaSql: SAMPLE_SCHEMA,
      querySql:
        "SELECT c.name, SUM(o.amount) AS total FROM customers c JOIN orders o ON o.customer_id = c.id GROUP BY c.name ORDER BY total ASC",
    });
    assert.equal(expected.ok, true);
    assert.equal(reversed.ok, true);
    if (expected.ok && reversed.ok) {
      assert.equal(
        compareSqlResultSets(reversed.result, expected.result, { orderSensitive: false }).passed,
        true
      );
      assert.equal(
        compareSqlResultSets(reversed.result, expected.result, { orderSensitive: true }).passed,
        false
      );
    }
  });
});
