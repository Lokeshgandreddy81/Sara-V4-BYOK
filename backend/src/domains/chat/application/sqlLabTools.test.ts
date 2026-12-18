import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  SqlLabStore,
  executeSqlLabTool,
  getSqlLabToolDefinitions,
  isSqlLabToolName,
} from "./sqlLabTools.js";

const SCHEMA_SQL = `
CREATE TABLE sales (
  id INTEGER PRIMARY KEY,
  region TEXT NOT NULL,
  revenue INTEGER NOT NULL
);
INSERT INTO sales (id, region, revenue) VALUES
  (1, 'North', 100),
  (2, 'North', 150),
  (3, 'South', 300);
`;

describe("sqlLabTools", () => {
  it("registers pose, grade, reveal, and lookup_roadmap_node tools", () => {
    const names = getSqlLabToolDefinitions().map((t) => t.name);
    assert.deepEqual(names, [
      "pose_sql_challenge",
      "grade_sql_query",
      "reveal_sql_solution",
      "lookup_roadmap_node",
    ]);
    assert.equal(isSqlLabToolName("pose_sql_challenge"), true);
    assert.equal(isSqlLabToolName("grade_sql_query"), true);
    assert.equal(isSqlLabToolName("reveal_sql_solution"), true);
    assert.equal(isSqlLabToolName("drop_table"), false);
  });

  it("hides referenceSql and expectedResult until pass or explicit Reveal", () => {
    const store = new SqlLabStore();
    const posed = executeSqlLabTool(
      "pose_sql_challenge",
      {
        id: "sql-rev-1",
        title: "Revenue by region",
        prompt: "Return region and total_revenue ordered by total_revenue DESC.",
        schemaSql: SCHEMA_SQL,
        referenceSql:
          "SELECT region, SUM(revenue) AS total_revenue FROM sales GROUP BY region ORDER BY total_revenue DESC",
        orderSensitive: true,
        hints: ["Use GROUP BY region."],
      },
      { conversationId: "conv-sql-1", ownerId: "user-1", store }
    );

    assert.equal(posed.isError, undefined);
    assert.ok(posed.challenge);
    assert.equal(posed.challenge.solutionRevealed, false);
    assert.equal(posed.challenge.referenceSql, undefined);
    assert.equal(posed.content.includes("SUM(revenue)"), false);
    assert.equal(posed.challenge.tables[0]?.name, "sales");
    assert.equal(posed.challenge.tables[0]?.sampleRowCount, 3);

    // Wrong query fails without leaking referenceSql
    const wrong = executeSqlLabTool(
      "grade_sql_query",
      {
        challengeId: "sql-rev-1",
        sql: "SELECT region, revenue AS total_revenue FROM sales",
      },
      { conversationId: "conv-sql-1", ownerId: "user-1", store }
    );
    assert.equal(wrong.isError, undefined);
    assert.equal(wrong.grade?.passed, false);
    assert.equal(wrong.grade?.solutionRevealed, false);
    assert.equal(wrong.grade?.referenceSql, undefined);

    // Passing query unlocks referenceSql
    const right = executeSqlLabTool(
      "grade_sql_query",
      {
        challengeId: "sql-rev-1",
        sql: "SELECT region, SUM(revenue) AS total_revenue FROM sales GROUP BY region ORDER BY total_revenue DESC",
      },
      { conversationId: "conv-sql-1", ownerId: "user-1", store }
    );
    assert.equal(right.isError, undefined);
    assert.equal(right.grade?.passed, true);
    assert.equal(right.grade?.solutionRevealed, true);
    assert.ok(right.grade?.referenceSql?.includes("SUM(revenue)"));
  });

  it("reveals referenceSql when reveal_sql_solution is invoked", () => {
    const store = new SqlLabStore();
    executeSqlLabTool(
      "pose_sql_challenge",
      {
        id: "sql-rev-2",
        title: "Count rows",
        prompt: "Count all sales rows.",
        schemaSql: SCHEMA_SQL,
        referenceSql: "SELECT COUNT(*) AS n FROM sales",
        orderSensitive: false,
      },
      { conversationId: "conv-sql-2", store }
    );

    const revealed = executeSqlLabTool(
      "reveal_sql_solution",
      { challengeId: "sql-rev-2" },
      { conversationId: "conv-sql-2", store }
    );
    assert.equal(revealed.isError, undefined);
    assert.equal(revealed.challenge?.solutionRevealed, true);
    assert.equal(revealed.challenge?.referenceSql, "SELECT COUNT(*) AS n FROM sales");
  });
});
