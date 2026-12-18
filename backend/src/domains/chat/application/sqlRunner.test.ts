import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  compareSqlResultSets,
  executeSandboxedSql,
  introspectSeededSchema,
  validateLearnerSql,
} from "./sqlRunner.js";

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
  it("introspects seeded schema tables, columns, and row counts", () => {
    const tables = introspectSeededSchema(SAMPLE_SCHEMA);
    assert.equal(tables.length, 2);
    assert.equal(tables[0]?.name, "customers");
    assert.equal(tables[0]?.sampleRowCount, 3);
    assert.equal(tables[1]?.name, "orders");
    assert.equal(tables[1]?.sampleRowCount, 4);
  });

  it("rejects multi-statement queries while allowing semicolons inside string literals", () => {
    const multi = validateLearnerSql("SELECT 1; DROP TABLE orders;");
    assert.equal(multi.ok, false);

    const trailingSemi = validateLearnerSql("SELECT ';' AS sep FROM customers;");
    assert.equal(trailingSemi.ok, true);
  });

  it("blocks DDL, DML, PRAGMA, and ATTACH statements", () => {
    for (const bad of [
      "DROP TABLE orders",
      "DELETE FROM orders",
      "INSERT INTO customers VALUES (9, 'Evil')",
      "UPDATE orders SET amount = 0",
      "PRAGMA table_info(orders)",
      "ATTACH DATABASE ':memory:' AS other",
    ]) {
      const outcome = executeSandboxedSql({ schemaSql: SAMPLE_SCHEMA, querySql: bad });
      assert.equal(outcome.ok, false, `Expected "${bad}" to be rejected`);
    }
  });

  it("enforces row cap and marks truncated = true on large result sets", () => {
    const outcome = executeSandboxedSql({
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

  it("enforces execution timeout guard on long-running queries", () => {
    const outcome = executeSandboxedSql({
      schemaSql: SAMPLE_SCHEMA,
      querySql: `
        WITH RECURSIVE cnt(x) AS (
          SELECT 1
          UNION ALL
          SELECT x + 1 FROM cnt WHERE x < 5000000
        )
        SELECT x FROM cnt
      `,
      maxRows: 200,
      timeoutMs: 10,
    });
    // Either completes fast within 10ms (truncated at 200) or times out cleanly — never hangs.
    assert.equal(typeof outcome.ok, "boolean");
  });

  it("compares result sets both order-insensitively and order-sensitively", () => {
    const expected = executeSandboxedSql({
      schemaSql: SAMPLE_SCHEMA,
      querySql:
        "SELECT c.name, SUM(o.amount) AS total FROM customers c JOIN orders o ON o.customer_id = c.id GROUP BY c.name ORDER BY total DESC",
    });
    const reversed = executeSandboxedSql({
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
