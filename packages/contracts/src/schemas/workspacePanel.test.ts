import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ConversationMessageMetadataSchema, WorkspacePanelPayloadSchema } from "./index.js";

describe("WorkspacePanelPayloadSchema", () => {
  it("validates roadmap_diff payloads with optional diff nodes", () => {
    const parsed = WorkspacePanelPayloadSchema.safeParse({
      kind: "roadmap_diff",
      leftRoadmapId: "backend",
      rightRoadmapId: "devops",
      title: "Backend vs DevOps",
      sharedNodes: [{ id: "docker", title: "Docker", stageContext: "Containers" }],
    });
    assert.equal(parsed.success, true);
  });

  it("validates lab_dock payloads across all 4 lab modes", () => {
    for (const mode of ["coding", "debug", "sql", "draw"] as const) {
      const parsed = WorkspacePanelPayloadSchema.safeParse({
        kind: "lab_dock",
        mode,
        targetId: `${mode}-1`,
        title: `Lab ${mode}`,
      });
      assert.equal(parsed.success, true);
    }
  });

  it("validates document payloads with page and highlightText", () => {
    const parsed = WorkspacePanelPayloadSchema.safeParse({
      kind: "document",
      title: "System Design Notes",
      fileName: "chapter-4.pdf",
      page: 12,
      highlightText: "Consistent hashing reduces key remapping.",
    });
    assert.equal(parsed.success, true);
  });

  it("validates artifact payloads for mermaid, html, and composite formats", () => {
    for (const format of ["mermaid", "html", "composite"] as const) {
      const parsed = WorkspacePanelPayloadSchema.safeParse({
        kind: "artifact",
        artifactId: `art-${format}`,
        format,
        title: `Artifact (${format})`,
        source: format === "mermaid" ? "graph TD; A-->B;" : "<div>Hello</div>",
      });
      assert.equal(parsed.success, true);
    }
  });

  it("validates connector_feed payloads and rejects unsafe URL schemes", () => {
    const ok = WorkspacePanelPayloadSchema.safeParse({
      kind: "connector_feed",
      connectorId: "github",
      title: "Open Pull Requests",
      summary: "2 active PRs",
      items: [
        {
          id: "pr-42",
          label: "Add workspace panel union",
          status: "open",
          detail: "Ready for review",
          url: "https://github.com/example/repo/pull/42",
        },
      ],
    });
    assert.equal(ok.success, true);

    const badUrl = WorkspacePanelPayloadSchema.safeParse({
      kind: "connector_feed",
      connectorId: "github",
      title: "Unsafe Link",
      items: [
        {
          id: "xss-1",
          label: "Bad link",
          url: "javascript:alert(1)",
        },
      ],
    });
    assert.equal(badUrl.success, false);
  });

  it("accepts workspacePanel inside ConversationMessageMetadataSchema", () => {
    const parsed = ConversationMessageMetadataSchema.safeParse({
      workspacePanel: {
        kind: "roadmap_diff",
        leftRoadmapId: "backend",
        rightRoadmapId: "devops",
      },
    });
    assert.equal(parsed.success, true);
  });
});
