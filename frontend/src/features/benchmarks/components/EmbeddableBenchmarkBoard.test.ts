import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  resolveEmbeddableBenchmarkBoardData,
  shouldRenderBenchmarkInlinePreview,
} from "./EmbeddableBenchmarkBoard";
import { BENCHMARK_MODELS } from "./data/benchmarkModels";

describe("EmbeddableBenchmarkBoard helpers", () => {
  it("resolves overview, leaderboard, and coding_agents boards as inline preview cards when rendered in chat", () => {
    for (const view of ["overview", "leaderboard", "coding_agents"] as const) {
      const payload = {
        kind: "benchmark_board" as const,
        view,
        title: `Board (${view})`,
        placement: "panel" as const,
      };
      const resolved = resolveEmbeddableBenchmarkBoardData(payload);
      assert.equal(resolved.found, true);
      assert.ok(resolved.totalCatalogModels > 100);
      assert.equal(shouldRenderBenchmarkInlinePreview(payload, "inline"), true);
      assert.equal(shouldRenderBenchmarkInlinePreview(payload, "panel"), false);
    }
  });

  it("renders single evaluation charts and 2-model comparators directly inline", () => {
    const evalPayload = {
      kind: "benchmark_board" as const,
      view: "evaluation" as const,
      evaluationId: "swe-bench-verified",
      title: "SWE-bench Verified",
      placement: "inline" as const,
    };
    const evalData = resolveEmbeddableBenchmarkBoardData(evalPayload);
    assert.equal(evalData.found, true);
    assert.equal(evalData.evaluation?.id, "swe-bench-verified");
    assert.equal(shouldRenderBenchmarkInlinePreview(evalPayload, "inline"), false);

    const firstTwoIds = BENCHMARK_MODELS.slice(0, 2).map((model) => model.id);
    const comparePayload = {
      kind: "benchmark_board" as const,
      view: "comparator" as const,
      modelIds: firstTwoIds,
      title: "Model Comparison",
      placement: "inline" as const,
    };
    const compareData = resolveEmbeddableBenchmarkBoardData(comparePayload);
    assert.equal(compareData.found, true);
    assert.equal(compareData.matchedModels.length, 2);
    assert.equal(shouldRenderBenchmarkInlinePreview(comparePayload, "inline"), false);
  });

  it("returns found: false without fabricating records for unknown evaluationId or modelIds", () => {
    const missingEval = resolveEmbeddableBenchmarkBoardData({
      kind: "benchmark_board",
      view: "evaluation",
      evaluationId: "zzqx-nonexistent-eval-999",
      title: "Missing Eval",
      placement: "inline",
    });
    assert.equal(missingEval.found, false);
    assert.equal(missingEval.evaluation, null);

    const missingModels = resolveEmbeddableBenchmarkBoardData({
      kind: "benchmark_board",
      view: "comparator",
      modelIds: ["zzqx-fake-model-1", "zzqx-fake-model-2"],
      title: "Missing Models",
      placement: "inline",
    });
    assert.equal(missingModels.found, false);
    assert.deepEqual(missingModels.matchedModels, []);
  });
});
