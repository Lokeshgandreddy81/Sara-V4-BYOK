import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { WorkspacePanelPayloadSchema } from "@charan-interiors/contracts";
import {
  COMPARE_ROADMAPS_TOOL_NAME,
  computeRoadmapDiff,
  executeCompareRoadmapsTool,
} from "./roadmapDiffTool.js";

describe("roadmapDiffTool", () => {
  it("computes shared core and unique nodes between backend and devops roadmaps", () => {
    const result = computeRoadmapDiff("backend", "devops");
    assert.equal(result.isError, undefined);
    assert.ok(result.workspacePanel);
    assert.equal(result.workspacePanel.kind, "roadmap_diff");
    assert.equal(result.workspacePanel.leftRoadmapId, "backend");
    assert.equal(result.workspacePanel.rightRoadmapId, "devops");
    assert.ok((result.workspacePanel.sharedNodes?.length ?? 0) > 0);
    assert.ok((result.workspacePanel.leftOnlyNodes?.length ?? 0) > 0);
    assert.ok((result.workspacePanel.rightOnlyNodes?.length ?? 0) > 0);
    assert.ok((result.workspacePanel.recommendedNextNodes?.length ?? 0) >= 1);
    assert.ok((result.workspacePanel.recommendedNextNodes?.length ?? 0) <= 2);

    const parsed = WorkspacePanelPayloadSchema.safeParse(result.workspacePanel);
    assert.equal(parsed.success, true);
  });

  it("skips completed node IDs when picking recommended next nodes", () => {
    const baseline = computeRoadmapDiff("backend", "devops");
    const firstRecId = baseline.workspacePanel?.recommendedNextNodes?.[0]?.id;
    assert.ok(firstRecId);

    const next = executeCompareRoadmapsTool({
      leftRoadmapId: "backend",
      rightRoadmapId: "devops",
      completedNodeIds: [firstRecId],
    });
    assert.equal(next.isError, undefined);
    const nextIds = (next.workspacePanel?.recommendedNextNodes ?? []).map((n) => n.id);
    assert.equal(nextIds.includes(firstRecId), false);
    assert.equal(COMPARE_ROADMAPS_TOOL_NAME, "compare_roadmaps");
  });

  it("returns an informative error for unknown roadmap slugs", () => {
    const result = executeCompareRoadmapsTool({
      leftRoadmapId: "backend",
      rightRoadmapId: "nonexistent-roadmap-slug",
    });
    assert.equal(result.isError, true);
    assert.match(result.content, /nonexistent-roadmap-slug/);
  });
});
