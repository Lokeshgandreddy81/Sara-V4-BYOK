import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ConversationMessageMetadataSchema,
  KnowledgeBlockPayloadSchema,
  WorkspacePanelPayloadSchema,
} from "./index.js";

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

  it("validates roadmap_block payloads and rejects unknown keys", () => {
    const ok = KnowledgeBlockPayloadSchema.safeParse({
      kind: "roadmap_block",
      roadmapId: "machine-learning",
      sectionQuery: "Linear Algebra",
      nodeIds: ["vectors", "matrices"],
      title: "Linear Algebra — Machine Learning",
      placement: "inline",
    });
    assert.equal(ok.success, true);

    const extraKey = WorkspacePanelPayloadSchema.safeParse({
      kind: "roadmap_block",
      roadmapId: "machine-learning",
      title: "Linear Algebra",
      placement: "panel",
      unexpected: true,
    });
    assert.equal(extraKey.success, false);
  });

  it("validates benchmark_board payloads across all views and rejects unknown keys", () => {
    for (const view of [
      "overview",
      "leaderboard",
      "coding_agents",
      "comparator",
      "evaluation",
    ] as const) {
      const ok = KnowledgeBlockPayloadSchema.safeParse({
        kind: "benchmark_board",
        view,
        ...(view === "evaluation" ? { evaluationId: "swe-bench-verified" } : {}),
        ...(view === "comparator" ? { modelIds: ["claude-sonnet-4-5", "gpt-5"] } : {}),
        title: `Benchmark (${view})`,
        placement: view === "evaluation" ? "inline" : "panel",
      });
      assert.equal(ok.success, true);
    }

    const extraKey = WorkspacePanelPayloadSchema.safeParse({
      kind: "benchmark_board",
      view: "overview",
      title: "Sara Analysis",
      placement: "panel",
      extra: 123,
    });
    assert.equal(extraKey.success, false);

    const inMeta = ConversationMessageMetadataSchema.safeParse({
      workspacePanel: {
        kind: "benchmark_board",
        view: "overview",
        title: "Sara Analysis Intelligence Index",
        placement: "panel",
      },
    });
    assert.equal(inMeta.success, true);
  });

  it("validates roadmap, roadmap_nodes, and benchmark workspace panel variants strictly", () => {
    const roadmapOk = WorkspacePanelPayloadSchema.safeParse({
      kind: "roadmap",
      roadmapId: "skill-javascript",
      focusNodeId: "variables",
      title: "JavaScript",
    });
    assert.equal(roadmapOk.success, true);

    const roadmapExtra = WorkspacePanelPayloadSchema.safeParse({
      kind: "roadmap",
      roadmapId: "skill-javascript",
      unexpected: true,
    });
    assert.equal(roadmapExtra.success, false);

    const nodesOk = WorkspacePanelPayloadSchema.safeParse({
      kind: "roadmap_nodes",
      roadmapId: "devops",
      title: "Container Basics",
      nodeIds: ["linux", "docker"],
      reason: "Prerequisites and core target",
    });
    assert.equal(nodesOk.success, true);

    const nodesEmpty = WorkspacePanelPayloadSchema.safeParse({
      kind: "roadmap_nodes",
      title: "Empty",
      nodeIds: [],
    });
    assert.equal(nodesEmpty.success, false);

    const benchmarkOk = WorkspacePanelPayloadSchema.safeParse({
      kind: "benchmark",
      modelIds: ["claude-sonnet-4-5", "gpt-5"],
      title: "Model Comparison",
    });
    assert.equal(benchmarkOk.success, true);

    const benchmarkNeither = WorkspacePanelPayloadSchema.safeParse({
      kind: "benchmark",
      title: "Missing targets",
    });
    assert.equal(benchmarkNeither.success, false);

    const metaRoundTrip = ConversationMessageMetadataSchema.safeParse({
      workspacePanel: {
        kind: "roadmap_nodes",
        roadmapId: "devops",
        title: "Docker Path",
        nodeIds: ["docker"],
      },
    });
    assert.equal(metaRoundTrip.success, true);
  });
});
