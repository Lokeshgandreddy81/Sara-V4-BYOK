import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { SanitizedSqlChallenge, SqlGradeResult } from "@charan-interiors/contracts";
import {
  buildSqlLabCardViewModel,
  canRevealSqlSolution,
  canSubmitSqlQuery,
  formatSqlCell,
} from "./SqlLabCard";

function makeChallenge(overrides: Partial<SanitizedSqlChallenge> = {}): SanitizedSqlChallenge {
  return {
    id: "sql_1",
    title: "Top Customers by Spend",
    prompt: "Return each customer name and total paid spend, ordered highest first.",
    tables: [
      {
        name: "orders",
        columns: [
          { name: "id", type: "INTEGER", primaryKey: true },
          { name: "customer", type: "TEXT" },
          { name: "amount", type: "REAL" },
        ],
        sampleRowCount: 5,
      },
    ],
    starterSql: "SELECT customer, SUM(amount) AS total FROM orders;",
    orderSensitive: true,
    hints: ["Remember to GROUP BY customer."],
    solutionRevealed: false,
    createdAt: 1_700_000_000_000,
    ...overrides,
  };
}

describe("SqlLabCard view-model and solution gating", () => {
  it("disables submission for blank SQL or while submitting", () => {
    assert.equal(canSubmitSqlQuery("   \n\t "), false);
    assert.equal(canSubmitSqlQuery("SELECT 1", true), false);
    assert.equal(canSubmitSqlQuery("SELECT 1", false), true);
  });

  it("hides reference SQL until passed or explicitly revealed", () => {
    const challenge = makeChallenge({
      solutionRevealed: false,
      referenceSql: "SELECT customer, SUM(amount) AS total FROM orders GROUP BY customer;",
    });
    const failedGrade: SqlGradeResult = {
      challengeId: "sql_1",
      passed: false,
      diffSummary: "Row count mismatch",
      actualResult: {
        columns: ["customer", "total"],
        rows: [["Alice", 300]],
        rowCount: 1,
        truncated: false,
        durationMs: 2,
      },
      solutionRevealed: false,
      attemptNumber: 1,
    };

    assert.equal(canRevealSqlSolution(challenge, failedGrade), false);
    const vm = buildSqlLabCardViewModel(challenge, failedGrade);
    assert.equal(vm.solutionUnlocked, false);
    assert.equal(vm.displayedReferenceSql, undefined);
    assert.equal(vm.statusTone, "fail");
    assert.equal(vm.resultSummary, "1 row · 2ms");
  });

  it("unlocks reference SQL on passing grade or explicit reveal", () => {
    const challenge = makeChallenge({ solutionRevealed: false });
    const passGrade: SqlGradeResult = {
      challengeId: "sql_1",
      passed: true,
      actualResult: {
        columns: ["customer", "total"],
        rows: [
          ["Alice", 200],
          ["Bob", 100],
        ],
        rowCount: 2,
        truncated: false,
        durationMs: 3,
      },
      solutionRevealed: true,
      referenceSql: "SELECT customer, SUM(amount) AS total FROM orders GROUP BY customer;",
      attemptNumber: 2,
    };

    const vm = buildSqlLabCardViewModel(challenge, passGrade);
    assert.equal(vm.solutionUnlocked, true);
    assert.equal(
      vm.displayedReferenceSql,
      "SELECT customer, SUM(amount) AS total FROM orders GROUP BY customer;"
    );
    assert.equal(vm.statusTone, "pass");
    assert.equal(vm.resultSummary, "2 rows · 3ms");
  });

  it("marks truncated result sets and formats NULL / boolean cells", () => {
    const challenge = makeChallenge();
    const truncatedGrade: SqlGradeResult = {
      challengeId: "sql_1",
      passed: false,
      error: "Query failed",
      actualResult: {
        columns: ["a"],
        rows: [[1], [2]],
        rowCount: 2,
        truncated: true,
        durationMs: 12,
      },
      solutionRevealed: false,
      attemptNumber: 1,
    };

    const vm = buildSqlLabCardViewModel(challenge, truncatedGrade);
    assert.equal(vm.statusTone, "error");
    assert.equal(vm.resultSummary, "2 rows (capped) · 12ms");
    assert.equal(formatSqlCell(null), "NULL");
    assert.equal(formatSqlCell(true), "true");
    assert.equal(formatSqlCell(42), "42");
  });
});
