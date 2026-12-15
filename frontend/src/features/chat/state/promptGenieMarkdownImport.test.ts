import test from "node:test";
import assert from "node:assert/strict";
import {
  estimatePromptTokens,
  formatPresetPreviewSnippet,
  parseMarkdownImportText,
} from "./promptGenieMarkdownImport";

test("formatPresetPreviewSnippet strips duplicate leading heading and inline markdown", () => {
  assert.equal(
    formatPresetPreviewSnippet(
      "",
      "# Architecture Spec\n\n1. State **explicit** `invariants`.",
      "Architecture Spec"
    ),
    "1. State explicit invariants."
  );
  assert.equal(
    formatPresetPreviewSnippet(
      "Custom summary",
      "# Architecture Spec\n\nBody",
      "Architecture Spec"
    ),
    "Custom summary"
  );
});

test("parseMarkdownImportText normalizes CRLF/BOM and derives preset name from heading or filename", () => {
  const withHeading = parseMarkdownImportText({
    rawText: "\uFEFF# Architecture Spec Review\r\n\r\nVerify invariants and edge cases.\r\n",
    fileName: "arch-spec.md",
    maxChars: 16_000,
  });
  assert.equal(withHeading.ok, true);
  if (withHeading.ok) {
    assert.equal(withHeading.suggestedName, "Architecture Spec Review");
    assert.equal(
      withHeading.content,
      "# Architecture Spec Review\n\nVerify invariants and edge cases."
    );
    assert.ok(estimatePromptTokens(withHeading.content) > 0);
  }

  const withoutHeading = parseMarkdownImportText({
    rawText: "Keep responses crisp and concrete.",
    fileName: "executive_brief.markdown",
    maxChars: 16_000,
  });
  assert.equal(withoutHeading.ok, true);
  if (withoutHeading.ok) {
    assert.equal(withoutHeading.suggestedName, "executive brief");
  }
});

test("parseMarkdownImportText rejects unsupported extensions, oversized files, empty text, and over-limit content", () => {
  const badExt = parseMarkdownImportText({
    rawText: "hello",
    fileName: "prompt.pdf",
    maxChars: 16_000,
  });
  assert.equal(badExt.ok, false);

  const tooBigBytes = parseMarkdownImportText({
    rawText: "hello",
    fileName: "large.md",
    byteSize: 200 * 1024,
    maxChars: 16_000,
  });
  assert.equal(tooBigBytes.ok, false);

  const empty = parseMarkdownImportText({
    rawText: "   \n\t  ",
    fileName: "blank.md",
    maxChars: 16_000,
  });
  assert.equal(empty.ok, false);

  const overCharLimit = parseMarkdownImportText({
    rawText: "a".repeat(16_001),
    fileName: "long.md",
    maxChars: 16_000,
  });
  assert.equal(overCharLimit.ok, false);
  if (!overCharLimit.ok) {
    assert.match(overCharLimit.error, /16,000/);
  }
});
