import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { describe, it } from "node:test";
import type { WorkspacePanelPayload } from "@charan-interiors/contracts";
import { resolveWorkspaceBenchmarkBoardPayload } from "../../benchmarks/publicApi";
import { parseChatModeMetadata, pickChatModeMetadata } from "./modeMetadata";
import {
  DEFAULT_WORKSPACE_PANEL_WIDTH,
  MIN_WORKSPACE_PANEL_WIDTH,
  WORKSPACE_PANEL_STORAGE_KEY,
  clampWorkspacePanelWidth,
  computeMaxWorkspacePanelWidth,
  getWorkspacePanelTitle,
  persistWorkspacePanelWidth,
  readPersistedWorkspacePanelWidth,
  resolveLatestWorkspacePanelMessage,
} from "./workspacePanelLayout";

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith("katex/dist/katex.min.css")) {
      return { format: "module", source: "export default {};", shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

const { resolveWorkspaceRoadmapPayload } = await import("../../roadmaps/publicApi.js");

describe("workspacePanelLayout", () => {
  it("clamps split-pane width between 320px and 65% of viewport width", () => {
    assert.equal(computeMaxWorkspacePanelWidth(1200), 780);
    assert.equal(clampWorkspacePanelWidth(200, { viewportWidth: 1200 }), MIN_WORKSPACE_PANEL_WIDTH);
    assert.equal(clampWorkspacePanelWidth(950, { viewportWidth: 1200 }), 780);
    assert.equal(clampWorkspacePanelWidth(520, { viewportWidth: 1200 }), 520);
    assert.equal(
      clampWorkspacePanelWidth(Number.NaN, { viewportWidth: 1200 }),
      DEFAULT_WORKSPACE_PANEL_WIDTH
    );
  });

  it("persists and restores split-pane width from storage with clamping", () => {
    const store = new Map<string, string>();
    const fakeStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    };

    persistWorkspacePanelWidth(612.4, fakeStorage);
    assert.equal(store.get(WORKSPACE_PANEL_STORAGE_KEY), "612");
    assert.equal(
      readPersistedWorkspacePanelWidth({ viewportWidth: 1440, storage: fakeStorage }),
      612
    );

    // Narrower viewport clamps stored value cleanly to 65%
    assert.equal(
      readPersistedWorkspacePanelWidth({ viewportWidth: 800, storage: fakeStorage }),
      520
    );
  });

  it("resolves latest auto-open workspacePanel message and ignores streaming messages", () => {
    const roadmapPanel: WorkspacePanelPayload = {
      kind: "roadmap",
      roadmapId: "skill-javascript",
      title: "JavaScript",
    };
    const benchPanel: WorkspacePanelPayload = {
      kind: "benchmark",
      evaluationId: "swe-bench-verified",
      title: "SWE-bench Verified",
    };

    const resolved = resolveLatestWorkspacePanelMessage([
      { id: "m1", role: "user" },
      { id: "m2", role: "assistant", workspacePanel: roadmapPanel },
      { id: "m3", role: "assistant", isStreaming: true, workspacePanel: benchPanel },
    ]);
    assert.deepEqual(resolved, { messageId: "m2", payload: roadmapPanel });
    assert.equal(getWorkspacePanelTitle(roadmapPanel), "JavaScript");
    assert.equal(getWorkspacePanelTitle(benchPanel), "SWE-bench Verified");
  });

  it("round-trips roadmap, roadmap_nodes, and benchmark payloads through modeMetadata", () => {
    const payloads: WorkspacePanelPayload[] = [
      { kind: "roadmap", roadmapId: "skill-javascript", title: "JavaScript" },
      {
        kind: "roadmap_nodes",
        roadmapId: "devops",
        title: "Docker Basics",
        nodeIds: ["docker"],
        reason: "Container fundamentals",
      },
      {
        kind: "benchmark",
        evaluationId: "swe-bench-verified",
        title: "SWE-bench Verified",
      },
    ];

    for (const payload of payloads) {
      const parsed = parseChatModeMetadata({ workspacePanel: payload });
      assert.deepEqual(parsed.workspacePanel, payload);
      const picked = pickChatModeMetadata(parsed);
      assert.deepEqual(picked.workspacePanel, payload);
    }
  });

  it("resolves roadmap aliases, node slices, and benchmark board mappings", () => {
    const jsRoadmap = resolveWorkspaceRoadmapPayload({
      kind: "roadmap",
      roadmapId: "javascript",
    });
    assert.equal(jsRoadmap.found, true);
    assert.equal(jsRoadmap.roadmapId, "skill-javascript");
    assert.ok(jsRoadmap.nodes.length > 0);

    const dockerSlice = resolveWorkspaceRoadmapPayload({
      kind: "roadmap_nodes",
      roadmapId: "devops",
      title: "Container Basics",
      nodeIds: ["docker"],
    });
    assert.equal(dockerSlice.found, true);
    assert.equal(dockerSlice.nodes.length, 1);
    assert.equal(dockerSlice.nodes[0]?.nodeId, "docker");

    const benchCompare = resolveWorkspaceBenchmarkBoardPayload({
      kind: "benchmark",
      modelIds: ["claude-sonnet-4-5", "gpt-5"],
    });
    assert.equal(benchCompare.view, "comparator");
    assert.equal(benchCompare.placement, "panel");

    const benchEval = resolveWorkspaceBenchmarkBoardPayload({
      kind: "benchmark",
      evaluationId: "swe-bench-verified",
    });
    assert.equal(benchEval.view, "evaluation");
  });
});
