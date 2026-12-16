import assert from "node:assert/strict";
import test from "node:test";
import { partitionStreamingMarkdownLines } from "./markdownBlockPartition";

test("partitionStreamingMarkdownLines keeps open tail mutable while freezing completed blocks", () => {
  const initialLines = [
    "# Summary",
    "First paragraph finished.",
    "",
    "```ts",
    "const x = 1;",
    "```",
    "",
    "Streaming tail paragraph still typing",
  ];
  const initial = partitionStreamingMarkdownLines(initialLines);
  assert.equal(initial.completedBlocks.length, 3);
  assert.deepEqual(
    initial.completedBlocks.map((b) => ({
      startIndex: b.startIndex,
      endIndex: b.endIndex,
      chunkText: b.chunkText,
    })),
    [
      { startIndex: 0, endIndex: 1, chunkText: "# Summary" },
      { startIndex: 1, endIndex: 2, chunkText: "First paragraph finished." },
      { startIndex: 3, endIndex: 6, chunkText: "```ts\nconst x = 1;\n```" },
    ]
  );
  assert.equal(initial.tailStartIndex, 7);

  // Appending to the streaming tail must leave completed block objects identical in content & boundaries.
  const updated = partitionStreamingMarkdownLines([
    ...initialLines.slice(0, 7),
    "Streaming tail paragraph still typing more words",
  ]);
  assert.deepEqual(updated.completedBlocks, initial.completedBlocks);
  assert.equal(updated.tailStartIndex, 7);
});

test("partitionStreamingMarkdownLines does not prematurely freeze an open fence or single-newline paragraph", () => {
  const singleNewlinePara = partitionStreamingMarkdownLines(["First line", ""]);
  assert.equal(singleNewlinePara.completedBlocks.length, 0);
  assert.equal(singleNewlinePara.tailStartIndex, 0);

  const openFence = partitionStreamingMarkdownLines(["Before fence:", "```python", "print(1)"]);
  assert.equal(openFence.completedBlocks.length, 1);
  assert.equal(openFence.completedBlocks[0]?.chunkText, "Before fence:");
  assert.equal(openFence.tailStartIndex, 1);
  assert.equal(openFence.tailPrecedingParagraph, "Before fence:");
});

test("partitionStreamingMarkdownLines freezes a table only after a non-table or blank separator follows", () => {
  const activeTable = partitionStreamingMarkdownLines([
    "| Col A | Col B |",
    "| --- | --- |",
    "| 1 | 2 |",
    "",
  ]);
  assert.equal(activeTable.completedBlocks.length, 0);
  assert.equal(activeTable.tailStartIndex, 0);

  const sealedTable = partitionStreamingMarkdownLines([
    "| Col A | Col B |",
    "| --- | --- |",
    "| 1 | 2 |",
    "",
    "Next section",
  ]);
  assert.equal(sealedTable.completedBlocks.length, 1);
  assert.equal(sealedTable.completedBlocks[0]?.startIndex, 0);
  assert.equal(sealedTable.completedBlocks[0]?.endIndex, 3);
  assert.equal(sealedTable.tailStartIndex, 4);
});

test("partitionStreamingMarkdownLines reuses immutable completed block references incrementally", () => {
  const lines1 = ["# Title", "Done paragraph.", "", "Streaming tail"];
  const part1 = partitionStreamingMarkdownLines(lines1);
  assert.equal(part1.completedBlocks.length, 2);

  const lines2 = ["# Title", "Done paragraph.", "", "Streaming tail with more text"];
  const part2 = partitionStreamingMarkdownLines(lines2, { lines: lines1, partition: part1 });
  assert.equal(part2.completedBlocks.length, 2);
  assert.equal(part2.completedBlocks[0], part1.completedBlocks[0]);
  assert.equal(part2.completedBlocks[1], part1.completedBlocks[1]);
  assert.equal(part2.tailStartIndex, part1.tailStartIndex);
});
