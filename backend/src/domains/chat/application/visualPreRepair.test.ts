import assert from "node:assert/strict";
import test from "node:test";
import { preRepairVisualContent, repairJsonText } from "./visualPreRepair.js";

const CHART = {
  type: "chart",
  chartType: "bar",
  title: "Latency",
  xAxisLabels: ["P50", "P99"],
  series: [{ label: "ms", values: [12, 84] }],
};

const fence = (body: string, lang = "sara-ui:chart") => `\`\`\`${lang}\n${body}\n\`\`\``;

function bodyOf(content: string): unknown {
  const match = /```[^\n]*\n([\s\S]*?)\n```/.exec(content);
  assert.ok(match, "expected a closed fence");
  return JSON.parse(match[1] ?? "");
}

test("fixes JSON syntax slips without changing any value", () => {
  const broken = `{
  "type": "chart", // bar chart
  "chartType": "bar",
  "title": "Latency",
  "xAxisLabels": ["P50", "P99",],
  "series": [{"label": "ms" "values": [12, 84]}],
}`;
  const result = preRepairVisualContent(`Here it is.\n\n${fence(broken)}\n\nDone.`);
  assert.deepEqual(result.fixes, ["json_syntax"]);
  assert.deepEqual(bodyOf(result.content), CHART);
  assert.ok(result.content.startsWith("Here it is.\n\n```sara-ui:chart\n"));
  assert.ok(result.content.endsWith("```\n\nDone."));
});

test("escapes raw newlines in strings and converts Python literals and typographic quotes", () => {
  assert.deepEqual(
    JSON.parse(
      repairJsonText('{"body": "line one\nline two", "ok": True, "x": None}', {
        allowClosers: false,
      })?.text ?? ""
    ),
    { body: "line one\nline two", ok: true, x: null }
  );
  assert.deepEqual(
    JSON.parse(repairJsonText("{“title”: “Queues”}", { allowClosers: false })?.text ?? ""),
    { title: "Queues" }
  );
});

test("leaves string contents alone: URLs, typographic quotes, and comment-like text", () => {
  const repaired = repairJsonText(
    '{"url": "https://example.com/a", "quote": "He said “hi”", "note": "/* keep */",}',
    { allowClosers: false }
  );
  assert.deepEqual(JSON.parse(repaired?.text ?? ""), {
    url: "https://example.com/a",
    quote: "He said “hi”",
    note: "/* keep */",
  });
});

test("appends missing closers only inside a fence the model closed", () => {
  const body = JSON.stringify(CHART).slice(0, -2); // drops the final "]}"
  const closedFence = preRepairVisualContent(fence(body));
  assert.ok(closedFence.fixes.includes("missing_json_closers"));
  assert.deepEqual(bodyOf(closedFence.content), CHART);
});

test("closes a fence the model forgot to close and keeps the prose after it", () => {
  const content = `Intro.\n\n\`\`\`sara-ui:chart\n${JSON.stringify(CHART)}\nP99 is seven times P50.`;
  const result = preRepairVisualContent(content);
  assert.deepEqual(result.fixes, ["missing_closing_fence"]);
  assert.deepEqual(bodyOf(result.content), CHART);
  assert.match(result.content, /```\n\nP99 is seven times P50\.\n$/);
});

test("does nothing when the provider stopped on a length limit or the stream broke", () => {
  const broken = fence('{"type": "chart", "title": "Latency",}');
  for (const finishReason of ["MAX_TOKENS", "length", "max_tokens", "STREAM_INTERRUPTED"]) {
    const result = preRepairVisualContent(broken, { finishReason });
    assert.deepEqual(result, { content: broken, fixes: [] }, finishReason);
  }
  const unclosed = `\`\`\`sara-ui:chart\n${JSON.stringify(CHART)}`;
  assert.deepEqual(preRepairVisualContent(unclosed, { finishReason: "LENGTH" }).fixes, []);
});

test("gives up rather than guessing", () => {
  // Unterminated string: the rest of the value is unknown.
  assert.equal(repairJsonText('{"title": "Laten', { allowClosers: true }), null);
  // Unclosed fence whose JSON never completes.
  const unclosed = '```sara-ui:chart\n{"type": "chart", "series": [{"values": [12';
  assert.deepEqual(preRepairVisualContent(unclosed).fixes, []);
  // Closers are never appended in an unclosed fence.
  assert.equal(repairJsonText('{"a": [1, 2', { allowClosers: false }), null);
});

test("leaves valid, schema-invalid, Mermaid, DSL, and ordinary code fences untouched", () => {
  const content = [
    fence(JSON.stringify(CHART)),
    fence('{"type": "chart", "title": "No series"}'),
    "```mermaid\nflowchart LR\n  A --> B\n```",
    '```openui\nroot = Presentation("T", null, [])\n```',
    "```python\nprint({'a': True,})\n```",
  ].join("\n\n");
  assert.deepEqual(preRepairVisualContent(content), { content, fixes: [] });
});
