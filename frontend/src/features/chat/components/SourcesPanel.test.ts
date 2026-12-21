import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SourcesPanel } from "./SourcesPanel";

test("SourcesPanel renders clickable page jump buttons only for valid page citations when handler is provided", () => {
  const withJump = renderToStaticMarkup(
    createElement(SourcesPanel, {
      sources: [
        { title: "Graph Engineering.pdf · p. 14", snippet: "Temporal edges" },
        { title: "Notes p. 3", snippet: "Inline page marker" },
        { title: "notes.txt", snippet: "Plain context note" },
        { title: "Book.pdf · p. 0", snippet: "Invalid page zero" },
        { title: "Chapter 4 overview", snippet: "No page citation" },
        { title: "MDN Docs", url: "https://developer.mozilla.org", snippet: "Web docs" },
      ],
      onClose: () => {},
      onOpenPageInChapters: () => {},
    })
  );

  assert.match(withJump, /data-testid="source-jump-page-14"/);
  assert.match(withJump, /data-testid="source-jump-page-3"/);
  assert.match(withJump, /p\.\s*14/);
  assert.match(withJump, /href="https:\/\/developer\.mozilla\.org"/);
  assert.doesNotMatch(withJump, /data-testid="source-jump-page-0"/);

  const withoutHandler = renderToStaticMarkup(
    createElement(SourcesPanel, {
      sources: [{ title: "Graph Engineering.pdf · p. 14", snippet: "Temporal edges" }],
      onClose: () => {},
    })
  );

  assert.doesNotMatch(withoutHandler, /data-testid="source-jump-page-14"/);
});
