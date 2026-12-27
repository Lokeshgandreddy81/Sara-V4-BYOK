import assert from "node:assert/strict";
import { describe, it } from "node:test";
import React from "react";
Object.assign(globalThis, { React });
import { renderToStaticMarkup } from "react-dom/server";
import type {
  SanitizedCodingChallenge,
  SanitizedDebugLabChallenge,
  SanitizedSqlChallenge,
} from "@charan-interiors/contracts";
import { createDrawingState } from "../drawing-pad/drawingState.ts";
import { DockedLabPanel } from "./DockedLabPanel.tsx";

const noopAsync = async () => {
  throw new Error("not invoked during static render");
};

const sampleCodingChallenge: SanitizedCodingChallenge = {
  id: "code-1",
  title: "Two Sum Index Pair",
  prompt: "Return indices of two numbers that add up to target.",
  language: "JavaScript",
  starterCode: "function twoSum(nums, target) {\n  return [];\n}",
  testCases: [
    { id: "tc-1", name: "basic", input: "[2,7], 9", expectedOutput: "[0,1]", hidden: false },
  ],
  hiddenTestCount: 2,
  hints: ["Use a map for O(n) lookup."],
  solutionRevealed: false,
  createdAt: 1_700_000_000_000,
};

const sampleDebugChallenge: SanitizedDebugLabChallenge = {
  id: "dbg-1",
  title: "Fix Off-By-One Pagination",
  symptom: "Last item is dropped on page 2.",
  language: "JavaScript",
  buggyCode: "function paginate(items, page, size) { return items.slice(page * size); }",
  testCases: [
    {
      id: "tc-dbg-1",
      name: "page 1",
      input: "[1,2,3], 1, 2",
      expectedOutput: "[1,2]",
      hidden: false,
    },
  ],
  hiddenTestCount: 1,
  hints: ["Convert 1-based page index to 0-based offset."],
  solutionRevealed: false,
  createdAt: 1_700_000_000_000,
};

const sampleSqlChallenge: SanitizedSqlChallenge = {
  id: "sql-1",
  title: "Top 3 Customers by Spend",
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
  starterSql: "SELECT customer_id, SUM(amount) AS total_spend FROM orders GROUP BY customer_id;",
  orderSensitive: true,
  hints: ["Order descending and apply LIMIT 3."],
  solutionRevealed: false,
  createdAt: 1_700_000_000_000,
};

describe("DockedLabPanel", () => {
  it("renders docked Coding, Debug, SQL, and Draw lab sessions", () => {
    const codingHtml = renderToStaticMarkup(
      React.createElement(DockedLabPanel, {
        payload: { kind: "lab_dock", mode: "coding", targetId: "code-1" },
        coding: {
          challenge: sampleCodingChallenge,
          onSubmit: noopAsync,
          onReveal: noopAsync,
          onGraded: () => undefined,
        },
        onToggleDock: () => undefined,
      })
    );
    assert.match(codingHtml, /Coding IDE/);
    assert.match(codingHtml, /Two Sum Index Pair/);
    assert.match(codingHtml, /Pop out/);
    assert.match(codingHtml, /data-testid="coding-workspace-sections"/);
    assert.match(codingHtml, /aria-label="Problem"/);
    assert.match(codingHtml, /aria-label="Code"/);
    assert.equal(codingHtml.split('data-testid="coding-editor-textarea"').length - 1, 1);

    const debugHtml = renderToStaticMarkup(
      React.createElement(DockedLabPanel, {
        payload: { kind: "lab_dock", mode: "debug", targetId: "dbg-1" },
        isDocked: false,
        debug: {
          challenge: sampleDebugChallenge,
          onSubmit: noopAsync,
          onReveal: noopAsync,
          onGraded: () => undefined,
        },
        onToggleDock: () => undefined,
      })
    );
    assert.match(debugHtml, /Debug Lab/);
    assert.match(debugHtml, /Fix Off-By-One Pagination/);
    assert.match(debugHtml, /Dock right/);

    const sqlHtml = renderToStaticMarkup(
      React.createElement(DockedLabPanel, {
        payload: { kind: "lab_dock", mode: "sql", targetId: "sql-1" },
        sql: {
          challenge: sampleSqlChallenge,
          onSubmit: noopAsync,
          onReveal: noopAsync,
          onGraded: () => undefined,
        },
      })
    );
    assert.match(sqlHtml, /SQL Lab/);
    assert.match(sqlHtml, /Top 3 Customers by Spend/);

    const drawHtml = renderToStaticMarkup(
      React.createElement(DockedLabPanel, {
        payload: { kind: "lab_dock", mode: "draw", targetId: "draw-1", title: "System Sketch" },
        draw: {
          state: createDrawingState(),
          onStateChange: () => undefined,
          reference: null,
        },
      })
    );
    assert.match(drawHtml, /Drawing Pad/);
    assert.match(drawHtml, /System Sketch/);
  });

  it("renders a graceful empty state when the target lab session is unavailable", () => {
    const html = renderToStaticMarkup(
      React.createElement(DockedLabPanel, {
        payload: { kind: "lab_dock", mode: "sql", targetId: "sql-missing" },
      })
    );
    assert.match(html, /docked-lab-empty/);
    assert.match(html, /sql-missing/);
  });
});
