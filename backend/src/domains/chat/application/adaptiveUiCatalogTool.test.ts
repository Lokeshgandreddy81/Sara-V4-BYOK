import test from "node:test";
import assert from "node:assert/strict";
import {
  COMPACT_ADAPTIVE_UI_INDEX,
  LOAD_UI_SCHEMA_TOOL_DEFINITION,
  UI_FORMAT_CATALOG,
  UI_FORMAT_CATEGORIES,
  UI_FORMAT_KEYS,
  executeLoadUiSchema,
} from "./adaptiveUiCatalogTool.js";

const LIVE_FORMAT_KEYS = [
  "comparison_table",
  "diagrams",
  "charts",
  "pipeline",
  "widget",
] as const;

test("COMPACT_ADAPTIVE_UI_INDEX is under 350 words and guides prose vs progressive schema loading", () => {
  assert.ok(COMPACT_ADAPTIVE_UI_INDEX.startsWith("<adaptive_intelligent_ui>"));
  assert.ok(COMPACT_ADAPTIVE_UI_INDEX.endsWith("</adaptive_intelligent_ui>"));

  const words = COMPACT_ADAPTIVE_UI_INDEX.trim().split(/\s+/);
  assert.ok(words.length < 350, `Expected < 350 words, got ${words.length}`);
  assert.match(COMPACT_ADAPTIVE_UI_INDEX, /load_ui_schema/);
  assert.match(COMPACT_ADAPTIVE_UI_INDEX, /prose/i);

  for (const key of LIVE_FORMAT_KEYS) {
    assert.ok(
      COMPACT_ADAPTIVE_UI_INDEX.includes(key),
      `COMPACT_ADAPTIVE_UI_INDEX missing live format key '${key}'`
    );
  }
});

test("LOAD_UI_SCHEMA_TOOL_DEFINITION exposes only live format keys", () => {
  assert.equal(LOAD_UI_SCHEMA_TOOL_DEFINITION.name, "load_ui_schema");
  assert.ok(LOAD_UI_SCHEMA_TOOL_DEFINITION.description.length > 20);
  assert.equal(LOAD_UI_SCHEMA_TOOL_DEFINITION.input_schema.type, "object");
  assert.deepEqual(LOAD_UI_SCHEMA_TOOL_DEFINITION.input_schema.required, ["formats"]);
  assert.deepEqual(LOAD_UI_SCHEMA_TOOL_DEFINITION.input_schema.properties.formats.items.enum, [
    ...LIVE_FORMAT_KEYS,
  ]);

  const serialized = JSON.parse(JSON.stringify(LOAD_UI_SCHEMA_TOOL_DEFINITION)) as Record<
    string,
    unknown
  >;
  assert.equal(serialized["name"], "load_ui_schema");
  assert.equal("execute" in serialized, false);
});

test("returns exact schema contract for every live visual format key", () => {
  const expectedAssertions: Record<(typeof LIVE_FORMAT_KEYS)[number], RegExp[]> = {
    comparison_table: [/sara-ui:table/, /comparison_table/, /criterion/, /optionId/],
    diagrams: [/mermaid/, /svg/, /sequenceDiagram/, /foreignObject/],
    charts: [/sara-ui:chart/, /xAxisLabels/, /xValues/, /doughnut/],
    pipeline: [/sara-ui:pipeline/, /execution_pipeline/, /stages/],
    widget: [/sara-ui:widget/, /SaraWidget/, /initialHeight/],
  };

  for (const key of LIVE_FORMAT_KEYS) {
    const result = LOAD_UI_SCHEMA_TOOL_DEFINITION.execute({ formats: [key] });
    assert.equal(result.isError, undefined, `Expected no error for '${key}'`);
    for (const pattern of expectedAssertions[key]) {
      assert.match(result.content, pattern, `Schema output for '${key}' failed ${pattern}`);
    }
  }
});

test("covers live catalog categories and avoids duplicated category preamble when batching keys", () => {
  assert.deepEqual(UI_FORMAT_CATEGORIES, [
    "comparison",
    "visuals_and_diagrams",
    "interactive_widget",
  ]);
  assert.deepEqual(UI_FORMAT_KEYS, [...LIVE_FORMAT_KEYS]);
  assert.equal(Object.keys(UI_FORMAT_CATALOG).length, LIVE_FORMAT_KEYS.length);

  const batched = LOAD_UI_SCHEMA_TOOL_DEFINITION.execute({
    formats: ["diagrams", "charts", "pipeline", "diagrams"],
  });
  assert.equal(batched.isError, undefined);

  const headerOccurrences =
    batched.content.match(/## Diagrams, Charts & Execution Pipelines/g) ?? [];
  assert.equal(headerOccurrences.length, 1);

  const diagramOccurrences = batched.content.match(/### diagrams/g) ?? [];
  assert.equal(diagramOccurrences.length, 1);
  assert.match(batched.content, /### charts/);
  assert.match(batched.content, /### pipeline/);
});

test("resolves aliases and rejects retired or unknown format keys", () => {
  const aliased = executeLoadUiSchema({ formats: ["table", "mermaid", "sara-ui:chart"] });
  assert.equal(aliased.isError, undefined);
  assert.match(aliased.content, /### comparison_table/);
  assert.match(aliased.content, /### diagrams/);
  assert.match(aliased.content, /### charts/);

  const singular = executeLoadUiSchema({ format: "sandbox" });
  assert.equal(singular.isError, undefined);
  assert.match(singular.content, /### widget/);

  const empty = executeLoadUiSchema({});
  assert.equal(empty.isError, true);
  assert.match(empty.content, /Available keys/);

  for (const retired of ["composite", "ripple", "gantt", "a2ui", "openui", "decision_brief"]) {
    const res = executeLoadUiSchema({ formats: [retired] });
    assert.equal(res.isError, true, `Expected retired key '${retired}' to be rejected`);
  }

  const mixed = executeLoadUiSchema({ formats: ["widget", "nonexistent_block"] });
  assert.equal(mixed.isError, undefined);
  assert.match(mixed.content, /### widget/);
  assert.match(mixed.content, /Ignored unknown format key/);
});
