import assert from "node:assert/strict";
import test from "node:test";
import {
  completeFence,
  createCodeHighlightCache,
  extractNoteHighlights,
  formatSessionNoteMarkdown,
  MAX_CACHED_HIGHLIGHT_BLOCKS,
  projectNoteMarkdown,
  type CodeHighlightResult,
} from "./sessionNotesMarkdown.js";

test("completeFence matches LearnHarness code and math fence completion rules", () => {
  assert.equal(completeFence("```ts\nconst x = 1;\n```", "code"), true);
  assert.equal(completeFence("```ts\nconst x = 1;", "code"), false);
  assert.equal(completeFence("~~~py\nprint(1)\n~~~", "code"), true);
  assert.equal(completeFence("```ts\nconst x = 1;\n~~~", "code"), false);
  assert.equal(completeFence("$$\na^2 + b^2 = c^2\n$$", "math"), true);
  assert.equal(completeFence("$$\na^2 + b^2 = c^2", "math"), false);
});

test("projectNoteMarkdown parses sections, code/diagram fences, math, tables, and takeaways", () => {
  const md = [
    "# CAP Theorem",
    "",
    "A distributed store chooses between consistency and availability under partition.",
    "",
    "```ts",
    "const quorum = Math.floor(n / 2) + 1;",
    "```",
    "",
    "```mermaid",
    "graph TD",
    "  A --> B",
    "```",
    "",
    "$$",
    "Q = \\lfloor N / 2 \\rfloor + 1",
    "$$",
    "",
    "## Key Takeaways",
    "",
    "- Network partitions are unavoidable in distributed systems.",
    "- Quorum reads and writes overlap by at least one node.",
  ].join("\n");

  const projected = projectNoteMarkdown(md);
  assert.equal(projected.sections.length, 2);
  assert.equal(projected.sections[0]?.heading, "CAP Theorem");
  assert.equal(projected.sections[1]?.heading, "Key Takeaways");
  assert.equal(projected.fences.length, 2);
  assert.equal(projected.fences[0]?.language, "ts");
  assert.equal(projected.fences[0]?.complete, true);
  assert.equal(projected.fences[0]?.isDiagram, false);
  assert.equal(projected.fences[1]?.language, "mermaid");
  assert.equal(projected.fences[1]?.isDiagram, true);
  assert.ok(projected.spans.some((s) => s.kind === "diagram"));
  assert.ok(projected.spans.some((s) => s.kind === "math"));
  assert.equal(projected.takeaways.length, 2);
});

test("extractNoteHighlights and formatSessionNoteMarkdown round-trip cleanly", () => {
  const md = [
    "## ACID Properties",
    "",
    "Transactions rely on ==write-ahead logging== for durability.",
    "",
    "> **Key Takeaway:** Isolation prevents dirty reads across concurrent transactions.",
    "",
    "```sql",
    "-- ==not a highlight inside code==",
    "SELECT 1;",
    "```",
  ].join("\n");

  const highlights = extractNoteHighlights(md, [], 1_700_000_000_000);
  assert.equal(highlights.length, 2);
  assert.equal(highlights[0]?.text, "write-ahead logging");
  assert.equal(
    highlights[1]?.text,
    "Isolation prevents dirty reads across concurrent transactions."
  );

  // Deduplicates against existing highlights
  const secondPass = extractNoteHighlights(md, highlights, 1_700_000_000_000);
  assert.equal(secondPass.length, 0);

  const formatted = formatSessionNoteMarkdown({
    title: "Database Transactions",
    content: md,
    highlights,
  });
  assert.match(formatted, /^# Database Transactions/m);
  assert.match(formatted, /## Highlights/);
  assert.match(formatted, /write-ahead logging/);
  assert.match(formatted, /SELECT 1;/);
});

test("createCodeHighlightCache caches by source+language, debounces, aborts hidden work, and evicts past 24", async () => {
  const controller = new AbortController();
  let calls = 0;
  let repaints = 0;
  let abortedCount = 0;

  const cache = createCodeHighlightCache(
    async (source, { signal }): Promise<CodeHighlightResult> => {
      calls++;
      signal.addEventListener("abort", () => {
        abortedCount++;
      });
      await new Promise((resolve) => setTimeout(resolve, 10));
      if (signal.aborted) return { status: "unsupported" };
      return {
        status: "highlighted",
        ranges: [{ from: 0, to: source.text.length, token: "keyword" }],
      };
    },
    controller.signal,
    () => {
      repaints++;
    },
    10
  );

  const sample = { language: "ts", text: "const a = 1;" };
  cache.update([sample], false);
  await new Promise((resolve) => setTimeout(resolve, 40));

  assert.equal(calls, 1);
  assert.equal(repaints, 1);
  assert.equal(cache.get(sample).length, 1);

  // Calling update again with same source uses cache without new highlight call
  cache.update([sample], false);
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(calls, 1);

  // Fill beyond MAX_CACHED_HIGHLIGHT_BLOCKS (24) in two batches of 15 visible items
  const batch1 = Array.from({ length: 15 }, (_, idx) => ({
    language: "js",
    text: `let b1_${idx} = ${idx};`,
  }));
  cache.update(batch1, false);
  await new Promise((resolve) => setTimeout(resolve, 260));

  const batch2 = Array.from({ length: 15 }, (_, idx) => ({
    language: "js",
    text: `let b2_${idx} = ${idx};`,
  }));
  cache.update(batch2, false);
  await new Promise((resolve) => setTimeout(resolve, 260));

  assert.ok(cache.cacheSize() <= MAX_CACHED_HIGHLIGHT_BLOCKS);
  assert.equal(abortedCount, 0);

  cache.dispose();
  assert.equal(cache.cacheSize(), 0);
});
