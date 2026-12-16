import test from "node:test";
import assert from "node:assert/strict";
import { tableNeedsBreakout } from "./tableWidth";

test("five short columns stay in the reading column", () => {
  const rows = [
    ["Area", "Owner", "Risk", "Effort", "Status"],
    ["Streaming", "Streaming Auditor", "High", "M", "In review"],
    ["BYOK isolation", "Security Auditor", "Critical", "L", "Open"],
  ];
  assert.equal(tableNeedsBreakout(rows), false);
});

test("columns of sentences break out even with few columns", () => {
  const sentence = "A long explanatory sentence that describes the trade-off in detail";
  const rows = [
    ["Option", "Pros", "Cons"],
    ["SSE", sentence, sentence],
  ];
  assert.equal(tableNeedsBreakout(rows), true);
});

test("many medium columns break out", () => {
  const row = Array.from({ length: 8 }, (_, i) => `Column value ${i}`);
  assert.equal(tableNeedsBreakout([row]), true);
});

test("markdown syntax does not count toward width", () => {
  assert.equal(
    tableNeedsBreakout([["**A**", "[link](https://example.com/very/long/url/path)"]]),
    false
  );
});
