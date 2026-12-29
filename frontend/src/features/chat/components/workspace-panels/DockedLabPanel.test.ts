import assert from "node:assert/strict";
import { describe, it } from "node:test";
import React from "react";
Object.assign(globalThis, { React });
import { renderToStaticMarkup } from "react-dom/server";
import type { SanitizedCodingChallenge } from "@charan-interiors/contracts";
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
        onToggleDock: () => undefined,
      })
    );
    assert.match(debugHtml, /Debug Lab/);
    assert.match(debugHtml, /has been retired/);

    const sqlHtml = renderToStaticMarkup(
      React.createElement(DockedLabPanel, {
        payload: { kind: "lab_dock", mode: "sql", targetId: "sql-1" },
      })
    );
    assert.match(sqlHtml, /SQL Lab/);
    assert.match(sqlHtml, /has been retired/);

    const drawHtml = renderToStaticMarkup(
      React.createElement(DockedLabPanel, {
        payload: { kind: "lab_dock", mode: "draw", targetId: "draw-1", title: "System Sketch" },
      })
    );
    assert.match(drawHtml, /Drawing Pad/);
    assert.match(drawHtml, /has been retired/);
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
