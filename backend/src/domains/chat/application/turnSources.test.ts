import assert from "node:assert/strict";
import test from "node:test";
import { extractTurnSources } from "./turnSources.js";
import { loadTurnFiles } from "./turnFiles.js";

const paged = (...pages: string[]) =>
  pages.map((text, index) => `--- Page ${index + 1} ---\n${text}`).join("\n");

const filesOf = (attached: Record<string, string>, earlier: Record<string, string> = {}) => {
  const files = Object.entries({ ...earlier, ...attached });
  return loadTurnFiles({
    payload: {
      model: "claude-sonnet-5.5",
      messages: [
        {
          role: "user",
          content: "Explain.",
          attachments: Object.keys(attached).map((name) => ({ documentId: name, name })),
        },
      ],
      context: {
        projectFiles: files.map(([name, content]) => ({ documentId: name, name, content })),
      },
    },
  });
};

test("extractTurnSources extracts deduplicated markdown/bare URLs and attached files", async () => {
  const sources = extractTurnSources({
    content: [
      "Check [React Docs](https://react.dev/reference) and https://react.dev/reference again.",
      "Also inspect https://nodejs.org/api/test.html.",
    ].join("\n"),
    files: await filesOf({ "architecture.md": "System layout overview" }),
  });

  assert.equal(sources.length, 3);
  assert.deepEqual(sources[0], {
    title: "React Docs",
    url: "https://react.dev/reference",
    snippet: "react.dev",
    kind: "web",
  });
  assert.equal(sources[1]?.url, "https://nodejs.org/api/test.html");
  assert.equal(sources[2]?.kind, "file");
  assert.equal(sources[2]?.title, "architecture.md");
});

test("the pages that an answer cites are its sources, with the file they are in", async () => {
  const files = await filesOf(
    { "Demand.pdf": paged("Cover", "Demand falls.", "Exceptions.") },
    { "Supply.pdf": paged("Cover", "Supply rises.", "Limits.", "Outlook.") }
  );
  const titles = (content: string) =>
    extractTurnSources({ content, files }).map(({ title }) => title);

  assert.deepEqual(titles("Demand.pdf says so (p. 2), and Supply.pdf adds a limit (pp. 3-4)."), [
    "Demand.pdf · p. 2",
    "Supply.pdf · p. 3",
  ]);
  // Only one file has a page 4. A page that doesn't exist is no source.
  assert.deepEqual(titles("See page 4 and p. 9."), ["Supply.pdf · p. 4", "Demand.pdf"]);
  // Two files have a page 3, and nothing says which one is meant.
  assert.deepEqual(titles("See p. 3."), ["Demand.pdf"]);
  const [source] = extractTurnSources({ content: "Supply.pdf#page=2", files });
  assert.equal(source?.snippet, "Supply rises.");
});
