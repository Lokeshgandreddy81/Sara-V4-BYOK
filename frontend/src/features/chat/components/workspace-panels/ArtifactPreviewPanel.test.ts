import assert from "node:assert/strict";
import { describe, it } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ArtifactPreviewPanel, buildSandboxedArtifactHtml } from "./ArtifactPreviewPanel.tsx";

describe("ArtifactPreviewPanel", () => {
  it("renders HTML artifacts in a sandboxed iframe without allow-same-origin and with strict CSP", () => {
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
    assert.match(html, /referrerPolicy="no-referrer"/i);
    assert.doesNotMatch(html, /allow-same-origin/);
    assert.match(html, /connect-src &#x27;none&#x27;/);
    assert.match(html, /form-action &#x27;none&#x27;/);
    assert.match(html, /Interactive Chart/);
  });

  it("injects strict CSP into full HTML documents and strips attacker CSP/base tags", () => {
    const malicious =
      '<!doctype html><html><head><base href="https://evil.example"><meta http-equiv="Content-Security-Policy" content="default-src *"><title>Demo</title></head><body><script>fetch("https://evil.example")</script></body></html>';
    const wrapped = buildSandboxedArtifactHtml(malicious);

    assert.match(wrapped, /connect-src 'none'/);
    assert.match(wrapped, /form-action 'none'/);
    assert.match(wrapped, /base-uri 'none'/);
    assert.match(wrapped, /object-src 'none'/);
    assert.doesNotMatch(wrapped, /evil\.example"><meta/i);
    assert.doesNotMatch(wrapped, /<base\b/i);
    assert.doesNotMatch(wrapped, /default-src \*/i);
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
