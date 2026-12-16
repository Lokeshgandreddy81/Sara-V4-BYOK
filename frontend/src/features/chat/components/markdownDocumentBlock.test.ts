import test from "node:test";
import assert from "node:assert/strict";
import { isMarkdownDocumentLanguage, isWideMarkdownDocument } from "./markdownDocumentBlock";

test("markdown document languages are recognized with info-string metadata", () => {
  assert.equal(isMarkdownDocumentLanguage("markdown"), true);
  assert.equal(isMarkdownDocumentLanguage("MD title=README"), true);
  assert.equal(isMarkdownDocumentLanguage("typescript"), false);
  assert.equal(isMarkdownDocumentLanguage(""), false);
});

test("documents with wide tables or long code lines use the wide surface", () => {
  const sentence = "A long explanatory sentence describing the trade-off in detail";
  assert.equal(
    isWideMarkdownDocument(
      `| Option | Pros | Cons |\n|---|---|---|\n| SSE | ${sentence} | ${sentence} |`
    ),
    true
  );
  assert.equal(isWideMarkdownDocument(`\`\`\`sh\n${"x".repeat(120)}\n\`\`\``), true);
});

test("prose documents and narrow tables keep the column width", () => {
  assert.equal(isWideMarkdownDocument(`# Title\n\n${"word ".repeat(60)}`), false);
  assert.equal(isWideMarkdownDocument("| A | B |\n|---|---|\n| 1 | 2 |"), false);
  assert.equal(
    isWideMarkdownDocument("| A | B | C | D | E |\n|---|---|---|---|---|\n| 1 | 2 | 3 | 4 | 5 |"),
    false
  );
});
