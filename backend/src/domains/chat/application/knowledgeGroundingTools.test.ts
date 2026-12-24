import assert from "node:assert/strict";
import test from "node:test";
import {
  LOOKUP_BENCHMARK_DATA_TOOL_DEFINITION,
  LOOKUP_BENCHMARK_DATA_TOOL_NAME,
  LOOKUP_ROADMAP_NODE_TOOL_DEFINITION,
  LOOKUP_ROADMAP_NODE_TOOL_NAME,
  OPEN_WORKSPACE_PANEL_TOOL_DEFINITION,
  OPEN_WORKSPACE_PANEL_TOOL_NAME,
  executeLookupBenchmarkData,
  KNOWLEDGE_GROUNDING_TOOL_TRACE_SPECS,
  executeLookupRoadmapNode,
  executeOpenWorkspacePanel,
  hasCatalogRoadmap,
  resolveCatalogNodeId,
  toCatalogRoadmapNode,
} from "./knowledgeGroundingTools.js";
import { createToolTraceRegistry, describeToolStart, extractToolResultTrace } from "./toolTrace.js";

test("tool definitions expose expected names and schemas", () => {
  assert.equal(LOOKUP_ROADMAP_NODE_TOOL_DEFINITION.name, LOOKUP_ROADMAP_NODE_TOOL_NAME);
  assert.equal(LOOKUP_BENCHMARK_DATA_TOOL_DEFINITION.name, LOOKUP_BENCHMARK_DATA_TOOL_NAME);
  assert.equal(OPEN_WORKSPACE_PANEL_TOOL_DEFINITION.name, OPEN_WORKSPACE_PANEL_TOOL_NAME);
  assert.equal(LOOKUP_ROADMAP_NODE_TOOL_DEFINITION.input_schema.type, "object");
  assert.equal(LOOKUP_BENCHMARK_DATA_TOOL_DEFINITION.input_schema.type, "object");
  assert.equal(OPEN_WORKSPACE_PANEL_TOOL_DEFINITION.input_schema.type, "object");
});

test("executeLookupRoadmapNode resolves curated roadmap nodes with stage context, neighbors, and lookupTrace", () => {
  const result = executeLookupRoadmapNode({ topic: "Docker", roadmapId: "devops" });
  assert.notEqual(result.isError, true);

  const parsed = JSON.parse(result.content) as {
    found: boolean;
    lookupTrace: string[];
    matchedRoadmaps: Array<{ roadmapId: string; roadmapTitle: string; category: string }>;
    matchedNodes: Array<{
      roadmapId: string;
      nodeId: string;
      nodeTitle: string;
      stageContext: string;
      previousNodes: Array<{ nodeId: string; nodeTitle: string }>;
      nextNodes: Array<{ nodeId: string; nodeTitle: string }>;
    }>;
  };

  assert.equal(parsed.found, true);
  assert.ok(
    parsed.lookupTrace.some((line) => line.includes('Accessing Roadmaps catalog for "Docker"'))
  );
  assert.ok(
    parsed.lookupTrace.some((line) => line.includes("Inspecting roadmap: DevOps (devops)"))
  );
  assert.ok(parsed.matchedRoadmaps.some((r) => r.roadmapId === "devops"));
  assert.ok(parsed.matchedNodes.length >= 1);
  assert.equal(parsed.matchedNodes[0]?.roadmapId, "devops");
  assert.equal(parsed.matchedNodes[0]?.nodeId, "docker");
  assert.ok(parsed.matchedNodes[0]?.stageContext);
  assert.ok(Array.isArray(parsed.matchedNodes[0]?.previousNodes));
  assert.ok(Array.isArray(parsed.matchedNodes[0]?.nextNodes));
});

test("executeLookupRoadmapNode attaches node guides from the backend snapshot", () => {
  const result = executeLookupRoadmapNode({ topic: "Docker", roadmapId: "devops" });
  const parsed = JSON.parse(result.content) as {
    matchedNodes: Array<{
      nodeId: string;
      guide?: { description: string; resources: unknown[] };
    }>;
  };

  const docker = parsed.matchedNodes.find((node) => node.nodeId === "docker");
  assert.ok(docker?.guide, "expected the devops/docker node guide to be attached");
  assert.match(docker.guide.description, /container/i);
  assert.ok(docker.guide.resources.length > 0);
});

test("executeLookupRoadmapNode returns found: false without fabricating IDs for unmatched topics", () => {
  const result = executeLookupRoadmapNode({
    topic: "zzqx-nonexistent-hyperdimensional-toaster-99182",
  });
  assert.notEqual(result.isError, true);

  const parsed = JSON.parse(result.content) as {
    found: boolean;
    matchedRoadmaps: unknown[];
    matchedNodes: unknown[];
    note?: string;
  };

  assert.equal(parsed.found, false);
  assert.deepEqual(parsed.matchedRoadmaps, []);
  assert.deepEqual(parsed.matchedNodes, []);
  assert.ok(parsed.note && parsed.note.length > 0);
});

test("executeLookupBenchmarkData resolves curated models, comparisons, evaluations, and coding-agent rows", () => {
  const queryRes = executeLookupBenchmarkData({ query: "Claude" });
  assert.notEqual(queryRes.isError, true);
  const queryParsed = JSON.parse(queryRes.content) as {
    found: boolean;
    lookupTrace: string[];
    datasetSummary: { totalModels: number; totalEvaluations: number; totalCodingAgentRows: number };
    models: Array<{ modelId: string; modelName: string; creator: string }>;
  };

  assert.equal(queryParsed.found, true);
  assert.ok(queryParsed.datasetSummary.totalModels > 300);
  assert.ok(queryParsed.lookupTrace.some((line) => line.includes("Accessing Benchmarks dataset")));
  assert.ok(queryParsed.models.length >= 2);

  const firstId = queryParsed.models[0]!.modelId;
  const secondId = queryParsed.models[1]!.modelId;
  const compareRes = executeLookupBenchmarkData({ modelIds: [firstId, secondId] });
  assert.notEqual(compareRes.isError, true);
  const compareParsed = JSON.parse(compareRes.content) as {
    found: boolean;
    models: Array<{ modelId: string }>;
  };
  assert.equal(compareParsed.found, true);
  assert.deepEqual(compareParsed.models.map((m) => m.modelId).sort(), [firstId, secondId].sort());

  const evalRes = executeLookupBenchmarkData({ evaluationId: "swe-bench-verified" });
  assert.notEqual(evalRes.isError, true);
  const evalParsed = JSON.parse(evalRes.content) as {
    found: boolean;
    evaluations: Array<{ evaluationId: string }>;
  };
  assert.equal(evalParsed.found, true);
  assert.ok(evalParsed.evaluations.some((e) => e.evaluationId === "swe-bench-verified"));

  const codingRes = executeLookupBenchmarkData({
    includeCodingAgents: true,
    sortBy: "intelligence",
    limit: 5,
  });
  assert.notEqual(codingRes.isError, true);
  const codingParsed = JSON.parse(codingRes.content) as {
    found: boolean;
    codingAgentBenchmarks?: unknown[];
  };
  assert.equal(codingParsed.found, true);
  assert.ok(Array.isArray(codingParsed.codingAgentBenchmarks));
  assert.ok((codingParsed.codingAgentBenchmarks?.length ?? 0) > 0);
});

test("executeLookupBenchmarkData evaluation rows carry model and creator names", () => {
  const critpt = JSON.parse(
    executeLookupBenchmarkData({ evaluationId: "critpt-v2-hard-subset", limit: 20 }).content
  ) as {
    datasetSummary: { availableEvaluationIds: string[] };
    evaluations: Array<{
      evaluationId: string;
      topResults: Array<{ modelId: string; modelName: string; creatorDisplayName: string }>;
    }>;
  };
  const critptEvaluation = critpt.evaluations.find(
    (evaluation) => evaluation.evaluationId === "critpt-v2-hard-subset"
  );
  assert.ok(critptEvaluation && critptEvaluation.topResults.length > 0);
  assert.ok(
    critptEvaluation.topResults.some(
      (row) => row.modelName === "GPT-6.3 Astra (max)" && row.creatorDisplayName === "OpenAI"
    )
  );

  for (const evaluationId of critpt.datasetSummary.availableEvaluationIds) {
    const parsed = JSON.parse(
      executeLookupBenchmarkData({ evaluationId, limit: 20 }).content
    ) as typeof critpt;
    const evaluation = parsed.evaluations.find((e) => e.evaluationId === evaluationId);
    assert.ok(evaluation, `expected ${evaluationId} to resolve`);
    for (const row of evaluation.topResults) {
      assert.ok(row.modelId, `${evaluationId}: row without modelId`);
      assert.ok(row.modelName, `${evaluationId}/${row.modelId}: missing modelName`);
      assert.ok(
        row.creatorDisplayName,
        `${evaluationId}/${row.modelId}: missing creatorDisplayName`
      );
    }
  }
});

test("executeLookupBenchmarkData returns found: false without fabricating scores for unknown models", () => {
  const result = executeLookupBenchmarkData({
    query: "zzqx-nonexistent-quantum-llm-99999",
  });
  assert.notEqual(result.isError, true);

  const parsed = JSON.parse(result.content) as {
    found: boolean;
    models: unknown[];
    evaluations: unknown[];
    absentNote?: string;
  };

  assert.equal(parsed.found, false);
  assert.deepEqual(parsed.models, []);
  assert.deepEqual(parsed.evaluations, []);
  assert.ok(parsed.absentNote && parsed.absentNote.length > 0);
});

test("knowledge tool trace specs produce human-readable traces without raw JSON", () => {
  const registry = createToolTraceRegistry(KNOWLEDGE_GROUNDING_TOOL_TRACE_SPECS);
  const runningRoadmap = describeToolStart(LOOKUP_ROADMAP_NODE_TOOL_NAME, undefined, registry);
  assert.ok(runningRoadmap && /Roadmaps/i.test(runningRoadmap));

  const roadmapInput = { topic: "Docker", roadmapId: "devops" };
  const roadmapResult = executeLookupRoadmapNode(roadmapInput);
  const doneRoadmap = extractToolResultTrace(
    LOOKUP_ROADMAP_NODE_TOOL_NAME,
    roadmapInput,
    roadmapResult.content,
    registry
  );
  assert.ok(doneRoadmap);
  assert.match(doneRoadmap, /devops/i);
  assert.doesNotMatch(doneRoadmap, /\{|\}/);

  const benchmarkResult = executeLookupBenchmarkData({ query: "Claude", limit: 2 });
  const doneBenchmark = extractToolResultTrace(
    LOOKUP_BENCHMARK_DATA_TOOL_NAME,
    { query: "Claude" },
    benchmarkResult.content,
    registry
  );
  assert.ok(doneBenchmark);
  assert.match(doneBenchmark, /Benchmarks/i);
  assert.doesNotMatch(doneBenchmark, /\{|\}/);

  assert.equal(describeToolStart("unrelated_tool", undefined, registry), null);
});

test("executeOpenWorkspacePanel resolves roadmap aliases, node slices, and benchmark views", () => {
  const jsRoadmap = executeOpenWorkspacePanel({
    kind: "roadmap",
    roadmapId: "javascript",
  });
  assert.notEqual(jsRoadmap.isError, true);
  assert.equal(jsRoadmap.workspacePanel?.kind, "roadmap");
  if (jsRoadmap.workspacePanel?.kind === "roadmap") {
    assert.equal(jsRoadmap.workspacePanel.roadmapId, "skill-javascript");
    assert.equal(jsRoadmap.workspacePanel.title, "JavaScript");
  }

  const nodeSlice = executeOpenWorkspacePanel({
    kind: "roadmap_nodes",
    roadmapId: "devops",
    nodeIds: ["docker"],
    reason: "Container fundamentals",
  });
  assert.notEqual(nodeSlice.isError, true);
  assert.equal(nodeSlice.workspacePanel?.kind, "roadmap_nodes");
  if (nodeSlice.workspacePanel?.kind === "roadmap_nodes") {
    assert.equal(nodeSlice.workspacePanel.roadmapId, "devops");
    assert.deepEqual(nodeSlice.workspacePanel.nodeIds, ["docker"]);
    assert.equal(nodeSlice.workspacePanel.reason, "Container fundamentals");
  }

  const benchEval = executeOpenWorkspacePanel({
    kind: "benchmark",
    evaluationId: "swe-bench-verified",
  });
  assert.notEqual(benchEval.isError, true);
  assert.equal(benchEval.workspacePanel?.kind, "benchmark");
  if (benchEval.workspacePanel?.kind === "benchmark") {
    assert.equal(benchEval.workspacePanel.evaluationId, "swe-bench-verified");
  }

  const unknownRoadmap = executeOpenWorkspacePanel({
    kind: "roadmap",
    roadmapId: "nonexistent-roadmap-xyz",
  });
  assert.equal(unknownRoadmap.isError, true);
  assert.equal(unknownRoadmap.workspacePanel, undefined);
});

test("resolveCatalogNodeId keeps live ids, follows rename aliases, and drops unknown or retired ids", () => {
  const aliases = {
    frontend: { "old-git": "git-renamed", "git-renamed": "git", "dropped-node": null },
  };
  assert.equal(resolveCatalogNodeId("frontend", "git"), "git");
  assert.equal(resolveCatalogNodeId("frontend", "old-git", aliases), "git");
  assert.equal(resolveCatalogNodeId("frontend", "dropped-node", aliases), null);
  assert.equal(resolveCatalogNodeId("frontend", "never-existed", aliases), null);
  assert.equal(resolveCatalogNodeId("no-such-roadmap", "git"), null);
  assert.equal(hasCatalogRoadmap("frontend"), true);
  assert.equal(hasCatalogRoadmap("no-such-roadmap"), false);
  assert.deepEqual(toCatalogRoadmapNode({ roadmapId: "frontend", nodeId: "git" }), {
    roadmapId: "frontend",
    nodeId: "git",
  });
  assert.equal(toCatalogRoadmapNode({ roadmapId: "frontend", nodeId: "nope" }), undefined);
  assert.equal(toCatalogRoadmapNode(undefined), undefined);
});
