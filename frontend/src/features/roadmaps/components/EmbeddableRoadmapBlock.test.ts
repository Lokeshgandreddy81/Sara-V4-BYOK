import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveEmbeddableRoadmapBlockData } from "./EmbeddableRoadmapBlock";

describe("resolveEmbeddableRoadmapBlockData", () => {
  it("resolves the Linear Algebra section inside machine-learning", () => {
    const data = resolveEmbeddableRoadmapBlockData({
      kind: "roadmap_block",
      roadmapId: "machine-learning",
      sectionQuery: "Linear Algebra",
      title: "Linear Algebra — Machine Learning",
      placement: "panel",
    });

    assert.equal(data.found, true);
    assert.equal(data.roadmapId, "machine-learning");
    assert.equal(data.roadmapTitle, "Machine Learning");
    assert.ok(data.nodes.length > 8, "Linear Algebra block should have > 8 nodes");
    assert.equal(data.isCompact, false);
    assert.ok(data.nodes.some((node) => node.nodeId === "linear-algebra"));
  });

  it("resolves explicit nodeIds into a compact block", () => {
    const data = resolveEmbeddableRoadmapBlockData({
      kind: "roadmap_block",
      roadmapId: "devops",
      nodeIds: ["docker", "docker-compose"],
      title: "Docker Essentials",
      placement: "inline",
    });

    assert.equal(data.found, true);
    assert.equal(data.roadmapId, "devops");
    assert.equal(data.nodes.length, 2);
    assert.equal(data.isCompact, true);
  });

  it("resolves full roadmap when no sectionQuery or nodeIds are provided", () => {
    const data = resolveEmbeddableRoadmapBlockData({
      kind: "roadmap_block",
      roadmapId: "devops",
      title: "DevOps Roadmap",
      placement: "panel",
    });

    assert.equal(data.found, true);
    assert.equal(data.nodes.length, data.totalRoadmapNodes);
    assert.ok(data.nodes.length > 50);
    assert.equal(data.isCompact, false);
  });

  it("returns found: false without fabricating nodes for unknown roadmaps or sections", () => {
    const unknownRoadmap = resolveEmbeddableRoadmapBlockData({
      kind: "roadmap_block",
      roadmapId: "zzqx-nonexistent-roadmap",
      title: "Unknown",
      placement: "inline",
    });
    assert.equal(unknownRoadmap.found, false);
    assert.deepEqual(unknownRoadmap.nodes, []);

    const unknownSection = resolveEmbeddableRoadmapBlockData({
      kind: "roadmap_block",
      roadmapId: "machine-learning",
      sectionQuery: "zzqx-nonexistent-section-999",
      title: "Unknown Section",
      placement: "inline",
    });
    assert.equal(unknownSection.found, false);
    assert.deepEqual(unknownSection.nodes, []);
  });
});
