import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ChatRequestSchema,
  ConversationMessageMetadataSchema,
  SanitizedSqlChallengeSchema,
  SqlGradeResultSchema,
  SqlLabMetadataSchema,
} from "./index.js";

describe("sqlLab contract schemas", () => {
  const baseSanitized = {
    id: "sql-1",
    title: "Top 3 customers by spend",
    prompt: "Return customer_id and total_spend for the top 3 customers.",
    tables: [
      {
        name: "orders",
        columns: [
          { name: "id", type: "INTEGER", primaryKey: true },
          { name: "customer_id", type: "INTEGER" },
          { name: "amount", type: "REAL" },
        ],
        sampleRowCount: 12,
      },
    ],
    starterSql: "SELECT customer_id, SUM(amount) AS total_spend FROM orders",
    orderSensitive: true,
    hints: ["Group by customer_id and limit to 3."],
    solutionRevealed: false,
    createdAt: 1_700_000_000_000,
  };

  it("accepts a learner-safe SQL challenge without referenceSql or expectedResult", () => {
    assert.equal(SanitizedSqlChallengeSchema.safeParse(baseSanitized).success, true);
  });

  it("rejects referenceSql when solutionRevealed is false and rejects expectedResult always", () => {
    assert.equal(
      SanitizedSqlChallengeSchema.safeParse({
        ...baseSanitized,
        referenceSql: "SELECT 1",
      }).success,
      false
    );
    assert.equal(
      SanitizedSqlChallengeSchema.safeParse({
        ...baseSanitized,
        expectedResult: {
          columns: ["a"],
          rows: [[1]],
          rowCount: 1,
          truncated: false,
          durationMs: 1,
        },
      }).success,
      false
    );
  });

  it("allows referenceSql once solutionRevealed is true", () => {
    assert.equal(
      SanitizedSqlChallengeSchema.safeParse({
        ...baseSanitized,
        solutionRevealed: true,
        referenceSql:
          "SELECT customer_id, SUM(amount) AS total_spend FROM orders GROUP BY customer_id ORDER BY total_spend DESC LIMIT 3",
      }).success,
      true
    );
  });

  it("rejects referenceSql in SqlGradeResult when solutionRevealed is false", () => {
    assert.equal(
      SqlGradeResultSchema.safeParse({
        challengeId: "sql-1",
        passed: false,
        solutionRevealed: false,
        referenceSql: "SELECT 1",
        attemptNumber: 1,
      }).success,
      false
    );
  });

  it("accepts sql chatMode and metadata in ChatRequest and ConversationMessageMetadata", () => {
    assert.equal(
      ChatRequestSchema.safeParse({
        messages: [{ role: "user", content: "/sql window functions" }],
        model: "gemini-2.5-flash",
        chatMode: "sql",
        sqlSubmission: { challengeId: "sql-1" },
      }).success,
      true
    );
    assert.equal(
      ConversationMessageMetadataSchema.safeParse({
        sql: SqlLabMetadataSchema.parse({
          mode: "sql",
          activeChallengeId: "sql-1",
          challenge: baseSanitized,
        }),
      }).success,
      true
    );
  });
});
