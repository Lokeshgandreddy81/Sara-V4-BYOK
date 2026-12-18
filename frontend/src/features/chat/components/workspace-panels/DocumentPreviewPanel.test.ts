import assert from "node:assert/strict";
import { describe, it } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DocumentPreviewPanel } from "./DocumentPreviewPanel.tsx";

describe("DocumentPreviewPanel", () => {
  it("renders title, file badge, page pill, highlight callout, and excerpt", () => {
    const html = renderToStaticMarkup(
      React.createElement(DocumentPreviewPanel, {
        payload: {
          kind: "document",
          title: "Distributed Systems Primer",
          fileName: "chapter-4.pdf",
          page: 14,
          highlightText: "Consistent hashing minimizes key remapping when nodes join.",
          excerpt: "Ring partitioning distributes keys uniformly using virtual nodes.",
        },
        onAskAboutHighlight: () => undefined,
      })
    );

    assert.match(html, /Distributed Systems Primer/);
    assert.match(html, /chapter-4\.pdf/);
    assert.match(html, /Page 14/);
    assert.match(html, /Consistent hashing minimizes key remapping/);
    assert.match(html, /Ring partitioning distributes keys uniformly/);
    assert.match(html, /Ask Sara/);
  });

  it("renders chapter badge and Open full chapter button when chapterId is present", () => {
    const html = renderToStaticMarkup(
      React.createElement(DocumentPreviewPanel, {
        payload: {
          kind: "document",
          title: "Chapter 3: Consensus",
          chapterId: "ch-consensus",
        },
        onOpenChapter: () => undefined,
      })
    );

    assert.match(html, /Chapter/);
    assert.match(html, /Open full chapter/);
  });
});
