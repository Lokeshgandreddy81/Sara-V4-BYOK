import assert from "node:assert/strict";
import { describe, it } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ArtifactPreviewPanel } from "./ArtifactPreviewPanel.tsx";

describe("ArtifactPreviewPanel", () => {
  it("renders HTML artifacts in a sandboxed iframe without allow-same-origin", () => {
    const html = renderToStaticMarkup(
      React.createElement(ArtifactPreviewPanel, {
        payload: {
          kind: "artifact",
          artifactId: "art-html",
          format: "html",
          title: "Interactive Chart",
          source: "<h1>Hello World</h1>",
        },
      })
    );

    assert.match(html, /artifact-html-iframe/);
    assert.match(html, /sandbox="allow-scripts"/);
    assert.doesNotMatch(html, /allow-same-origin/);
    assert.match(html, /Interactive Chart/);
  });

  it("renders Mermaid diagrams cleanly with line count", () => {
    const html = renderToStaticMarkup(
      React.createElement(ArtifactPreviewPanel, {
        payload: {
          kind: "artifact",
          format: "mermaid",
          title: "Request Lifecycle",
          source: "graph TD\n  A[Client] --> B[API]\n  B --> C[DB]",
        },
      })
    );

    assert.match(html, /artifact-mermaid-preview/);
    assert.match(html, /Request Lifecycle/);
    assert.match(html, /3 lines/);
  });

  it("renders Composite JSON artifacts as structured editorial sections without raw JSON", () => {
    const html = renderToStaticMarkup(
      React.createElement(ArtifactPreviewPanel, {
        payload: {
          kind: "artifact",
          format: "composite",
          title: "Architecture Brief",
          source: JSON.stringify({
            summary: "Two-tier cache reduces read latency by 60%.",
            sections: [
              { title: "L1 Cache", body: "In-process LRU with 30s TTL." },
              { title: "L2 Cache", body: "Shared Redis cluster across pods." },
            ],
          }),
        },
      })
    );

    assert.match(html, /artifact-composite-preview/);
    assert.match(html, /Two-tier cache reduces read latency/);
    assert.match(html, /L1 Cache/);
    assert.match(html, /Shared Redis cluster across pods/);
    assert.doesNotMatch(html, /"sections":/);
  });
});
