import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  EMBED_KNOWLEDGE_BLOCK_TOOL_DEFINITION,
  EMBED_KNOWLEDGE_BLOCK_TOOL_NAME,
  executeEmbedKnowledgeBlock,
  formatKnowledgeBlockActivitySummary,
} from "./knowledgeBlockTools.js";

describe("knowledgeBlockTools", () => {
  it("exposes expected tool name and schema", () => {
    assert.equal(EMBED_KNOWLEDGE_BLOCK_TOOL_DEFINITION.name, EMBED_KNOWLEDGE_BLOCK_TOOL_NAME);
    assert.equal(EMBED_KNOWLEDGE_BLOCK_TOOL_DEFINITION.input_schema.type, "object");
  });

  it("resolves Linear Algebra in machine-learning as a panel roadmap_block (>8 nodes)", () => {
    const res = executeEmbedKnowledgeBlock({
      kind: "roadmap_block",
      roadmapId: "machine-learning",
      sectionQuery: "Linear Algebra",
    });

    assert.notEqual(res.isError, true);
    assert.ok(res.knowledgeBlock);
    assert.equal(res.knowledgeBlock.kind, "roadmap_block");
    assert.equal(res.knowledgeBlock.roadmapId, "machine-learning");
    assert.equal(res.knowledgeBlock.placement, "panel");
    assert.ok((res.knowledgeBlock.nodeIds?.length ?? 0) > 8);
  });

  it("resolves small explicit nodeIds as an inline roadmap_block (<=8 nodes)", () => {
    const res = executeEmbedKnowledgeBlock({
      kind: "roadmap_block",
      roadmapId: "devops",
      nodeIds: ["docker", "docker-compose"],
    });

    assert.notEqual(res.isError, true);
    assert.ok(res.knowledgeBlock);
    assert.equal(res.knowledgeBlock.kind, "roadmap_block");
    assert.equal(res.knowledgeBlock.placement, "inline");
    assert.deepEqual(res.knowledgeBlock.nodeIds, ["docker", "docker-compose"]);
  });

  it("returns found: false without fabricating IDs for unknown roadmap or section", () => {
    const badRoadmap = executeEmbedKnowledgeBlock({
      kind: "roadmap_block",
      roadmapId: "zzqx-nonexistent-roadmap-999",
    });
    assert.equal(badRoadmap.knowledgeBlock, undefined);
    assert.equal((JSON.parse(badRoadmap.content) as { found: boolean }).found, false);

    const badSection = executeEmbedKnowledgeBlock({
      kind: "roadmap_block",
      roadmapId: "machine-learning",
      sectionQuery: "zzqx-nonexistent-section-999",
    });
    assert.equal(badSection.knowledgeBlock, undefined);
    assert.equal((JSON.parse(badSection.content) as { found: boolean }).found, false);
  });

  it("resolves Sara Analysis overview, leaderboard, and coding_agents as panel benchmark_boards", () => {
    const overview = executeEmbedKnowledgeBlock({
      kind: "benchmark_board",
      query: "Sara Analysis benchmark board",
    });
    assert.ok(overview.knowledgeBlock);
    assert.equal(overview.knowledgeBlock.kind, "benchmark_board");
    assert.equal(overview.knowledgeBlock.view, "overview");
    assert.equal(overview.knowledgeBlock.placement, "panel");

    const leaderboard = executeEmbedKnowledgeBlock({
      kind: "benchmark_board",
      view: "leaderboard",
    });
    assert.equal(leaderboard.knowledgeBlock?.placement, "panel");

    const coding = executeEmbedKnowledgeBlock({
      kind: "benchmark_board",
      view: "coding_agents",
    });
    assert.equal(coding.knowledgeBlock?.placement, "panel");
  });

  it("resolves single evaluation and 2-model comparator as inline, and 3-model comparator as panel", () => {
    const evalRes = executeEmbedKnowledgeBlock({
      kind: "benchmark_board",
      view: "evaluation",
      evaluationId: "swe-bench-verified",
    });
    assert.ok(evalRes.knowledgeBlock);
    assert.equal(evalRes.knowledgeBlock.kind, "benchmark_board");
    assert.equal(evalRes.knowledgeBlock.view, "evaluation");
    assert.equal(evalRes.knowledgeBlock.evaluationId, "swe-bench-verified");
    assert.equal(evalRes.knowledgeBlock.placement, "inline");

    const twoModel = executeEmbedKnowledgeBlock({
      kind: "benchmark_board",
      view: "comparator",
      modelIds: ["Claude", "GPT"],
    });
    assert.ok(twoModel.knowledgeBlock);
    assert.equal(twoModel.knowledgeBlock.kind, "benchmark_board");
    assert.equal(twoModel.knowledgeBlock.placement, "inline");
    assert.equal(twoModel.knowledgeBlock.modelIds?.length, 2);

    const threeModel = executeEmbedKnowledgeBlock({
      kind: "benchmark_board",
      view: "comparator",
      modelIds: ["Claude", "GPT", "Gemini"],
    });
    assert.ok(threeModel.knowledgeBlock);
    assert.equal(threeModel.knowledgeBlock.kind, "benchmark_board");
    assert.equal(threeModel.knowledgeBlock.placement, "panel");
    assert.equal(threeModel.knowledgeBlock.modelIds?.length, 3);
  });

  it("returns found: false without fabricating IDs for unknown evaluation or models", () => {
    const badEval = executeEmbedKnowledgeBlock({
      kind: "benchmark_board",
      view: "evaluation",
      evaluationId: "zzqx-nonexistent-eval-999",
    });
    assert.equal(badEval.knowledgeBlock, undefined);
    assert.equal((JSON.parse(badEval.content) as { found: boolean }).found, false);

    const badModels = executeEmbedKnowledgeBlock({
      kind: "benchmark_board",
      view: "comparator",
      modelIds: ["zzqx-fake-model-999"],
    });
    assert.equal(badModels.knowledgeBlock, undefined);
    assert.equal((JSON.parse(badModels.content) as { found: boolean }).found, false);
  });

  it("formats concise non-JSON activity summaries", () => {
    const running = formatKnowledgeBlockActivitySummary(EMBED_KNOWLEDGE_BLOCK_TOOL_NAME, {
      kind: "roadmap_block",
    });
    assert.ok(running && /roadmap/i.test(running));

    const res = executeEmbedKnowledgeBlock({
      kind: "benchmark_board",
      query: "Sara Analysis",
    });
    const done = formatKnowledgeBlockActivitySummary(
      EMBED_KNOWLEDGE_BLOCK_TOOL_NAME,
      { kind: "benchmark_board" },
      res.content
    );
    assert.ok(done && /Sara Analysis/i.test(done));
    assert.doesNotMatch(done, /\{|\}/);
    assert.equal(formatKnowledgeBlockActivitySummary("other_tool"), null);
  });
});
