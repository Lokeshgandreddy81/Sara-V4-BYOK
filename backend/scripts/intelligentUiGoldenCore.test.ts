import assert from "node:assert/strict";
import test from "node:test";
import {
  GOLDEN_CASES,
  deliveredGoldenFormats,
  scoreGoldenCase,
  summarizeGolden,
  type GoldenCase,
} from "./intelligentUiGoldenCore.js";

const composite = (kinds: string[]) =>
  "```sara-ui:composite\n" +
  JSON.stringify({
    type: "composite",
    title: "T",
    blocks: kinds.map((kind) => ({ kind, body: "x" })),
  }) +
  "\n```";

test("golden cases have unique ids and visual cases list accepted formats", () => {
  const ids = GOLDEN_CASES.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const c of GOLDEN_CASES) {
    if (c.expect === "visual") assert.ok(c.accept?.length, `${c.id} needs accept formats`);
    else assert.equal(c.accept, undefined, `${c.id} is prose and must not list formats`);
  }
  assert.ok(GOLDEN_CASES.filter((c) => c.expect === "prose").length >= 8);
});

test("detects delivered formats including composite block kinds and aliases", () => {
  assert.deepEqual(deliveredGoldenFormats("Plain answer with `code`."), []);
  assert.deepEqual(
    deliveredGoldenFormats("```python\nprint(1)\n```"),
    [],
    "ordinary code is not a visual"
  );
  assert.deepEqual(deliveredGoldenFormats("Flow:\n\n```mermaid\nflowchart LR\n  A --> B\n```"), [
    "mermaid",
  ]);
  const formats = deliveredGoldenFormats(composite(["text", "diagram"]));
  assert.ok(formats.includes("composite"));
  assert.ok(formats.includes("composite:diagram"));
  assert.ok(formats.includes("composite:text"));
});

test("scores prose and visual expectations", () => {
  const prose: GoldenCase = { id: "p", category: "prose", prompt: "hi", expect: "prose" };
  const diagram: GoldenCase = {
    id: "d",
    category: "diagram",
    prompt: "draw",
    expect: "visual",
    accept: ["mermaid", "composite:diagram"],
  };
  const mermaid = "```mermaid\nflowchart LR\n  A --> B\n```";

  assert.equal(
    scoreGoldenCase({ goldenCase: prose, finalContent: "Hello!", latencyMs: 1 }).passed,
    true
  );
  assert.equal(
    scoreGoldenCase({ goldenCase: prose, finalContent: mermaid, latencyMs: 1 }).passed,
    false
  );
  assert.equal(
    scoreGoldenCase({ goldenCase: diagram, finalContent: mermaid, latencyMs: 1 }).passed,
    true
  );
  assert.equal(
    scoreGoldenCase({ goldenCase: diagram, finalContent: composite(["diagram"]), latencyMs: 1 })
      .passed,
    true
  );
  assert.equal(
    scoreGoldenCase({ goldenCase: diagram, finalContent: composite(["text"]), latencyMs: 1 })
      .passed,
    false,
    "a text-only card does not satisfy a diagram request"
  );
});

test("summarizes accuracy, first-pass validity, and repair rescue rate", () => {
  const base = { category: "diagram" as const, delivered: [], latencyMs: 100 };
  const summary = summarizeGolden([
    { ...base, caseId: "a", expect: "prose", passed: true, outcome: "prose", repairAttempts: 0 },
    {
      ...base,
      caseId: "b",
      expect: "visual",
      passed: true,
      outcome: "valid_first_pass",
      repairAttempts: 0,
    },
    {
      ...base,
      caseId: "c",
      expect: "visual",
      passed: true,
      outcome: "repaired",
      repairAttempts: 1,
    },
    {
      ...base,
      caseId: "d",
      expect: "visual",
      passed: false,
      outcome: "honest_fallback",
      repairAttempts: 2,
    },
  ]);
  assert.equal(summary.accuracy, 0.75);
  assert.equal(summary.proseAccuracy, 1);
  assert.equal(summary.visualAccuracy, 0.667);
  assert.equal(summary.firstPassValidity, 0.333);
  assert.equal(summary.repairRescueRate, 0.5);
  assert.equal(summary.preRepaired, 0);
  assert.equal(summary.avgLatencyMs, 100);
  assert.deepEqual(summary.byCategory["diagram"], { cases: 4, passed: 3 });
});
