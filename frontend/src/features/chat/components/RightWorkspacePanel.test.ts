import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { describe, it } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith("katex/dist/katex.min.css")) {
      return { format: "module", source: "export default {};", shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

const { RightWorkspacePanel } = await import("./RightWorkspacePanel.js");

describe("RightWorkspacePanel", () => {
  it("dispatches all 5 WorkspacePanelPayload variants with a resize handle", () => {
    const labHtml = renderToStaticMarkup(
      React.createElement(RightWorkspacePanel, {
        payload: { kind: "lab_dock", mode: "sql", targetId: "sql-1", title: "SQL Sandbox" },
        onClose: () => undefined,
      })
    );
    assert.match(labHtml, /data-testid="right-workspace-panel"/);
    assert.match(labHtml, /data-panel-kind="lab_dock"/);
    assert.match(labHtml, /data-testid="right-workspace-panel-resizer"/);
    assert.match(labHtml, /data-testid="docked-lab-panel"/);

    const docHtml = renderToStaticMarkup(
      React.createElement(RightWorkspacePanel, {
        payload: {
          kind: "document",
          title: "Distributed Systems Notes",
          fileName: "distributed.pdf",
          page: 14,
          highlightText: "Linearizability is a single-object consistency guarantee.",
        },
        onClose: () => undefined,
      })
    );
    assert.match(docHtml, /data-panel-kind="document"/);
    assert.match(docHtml, /data-testid="document-preview-panel"/);
    assert.match(docHtml, /Page 14/);

    const artifactHtml = renderToStaticMarkup(
      React.createElement(RightWorkspacePanel, {
        payload: {
          kind: "artifact",
          format: "mermaid",
          title: "Request Flow",
          source: "graph LR\n  A[Client] --> B[API]",
        },
        onClose: () => undefined,
      })
    );
    assert.match(artifactHtml, /data-panel-kind="artifact"/);
    assert.match(artifactHtml, /data-testid="artifact-preview-panel"/);

    const diffHtml = renderToStaticMarkup(
      React.createElement(RightWorkspacePanel, {
        payload: {
          kind: "roadmap_diff",
          leftRoadmapId: "backend",
          rightRoadmapId: "devops",
          sharedNodes: [{ id: "n-1", title: "Linux" }],
          leftOnlyNodes: [{ id: "n-2", title: "PostgreSQL" }],
          rightOnlyNodes: [{ id: "n-3", title: "Terraform" }],
        },
        onClose: () => undefined,
      })
    );
    assert.match(diffHtml, /data-panel-kind="roadmap_diff"/);
    assert.match(diffHtml, /data-testid="roadmap-diff-panel"/);

    const feedHtml = renderToStaticMarkup(
      React.createElement(RightWorkspacePanel, {
        payload: {
          kind: "connector_feed",
          connectorId: "github",
          title: "Open Pull Requests",
          items: [{ id: "pr-1", label: "Add workspace panel suite", status: "open" }],
        },
        onClose: () => undefined,
      })
    );
    assert.match(feedHtml, /data-panel-kind="connector_feed"/);
    assert.match(feedHtml, /data-testid="connector-feed-panel"/);
    assert.match(feedHtml, /Add workspace panel suite/);
  });
});
