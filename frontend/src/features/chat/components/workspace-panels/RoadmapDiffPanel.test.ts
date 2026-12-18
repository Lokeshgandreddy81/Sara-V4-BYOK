import assert from "node:assert/strict";
import { describe, it } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RoadmapDiffPanel } from "./RoadmapDiffPanel.tsx";

describe("RoadmapDiffPanel", () => {
  it("renders shared core, unique nodes, progress overlay, and 1-2 recommended next nodes", () => {
    const html = renderToStaticMarkup(
      React.createElement(RoadmapDiffPanel, {
        payload: {
          kind: "roadmap_diff",
          leftRoadmapId: "backend",
          rightRoadmapId: "devops",
          leftTitle: "Backend",
          rightTitle: "DevOps",
          sharedNodes: [
            { id: "docker", title: "Docker" },
            { id: "linux", title: "Linux Basics" },
          ],
          leftOnlyNodes: [{ id: "postgres", title: "PostgreSQL" }],
          rightOnlyNodes: [{ id: "terraform", title: "Terraform" }],
        },
        progressMap: {
          docker: "done",
        },
      })
    );

    assert.match(html, /Backend vs DevOps/);
    assert.match(html, /2 shared core/);
    assert.match(html, /1 completed/);
    assert.match(html, /Recommended Next/);
    assert.match(html, /Linux Basics/);
    assert.match(html, /PostgreSQL/);
    assert.match(html, /Terraform/);
    assert.match(html, /data-completed="true"/);
  });
});
