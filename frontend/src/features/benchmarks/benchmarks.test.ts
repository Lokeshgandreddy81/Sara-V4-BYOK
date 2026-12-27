import assert from "node:assert/strict";
import test from "node:test";
import {
  CAPABILITY_INDEXES,
  type CapabilityIndexConfig,
} from "./components/data/capabilityIndexes.js";
import {
  ALL_CODING_AGENT_MODELS,
  DEFAULT_CODING_AGENT_MODEL_IDS,
  hasSafetyRefusalMeasurements,
  resolveCodingAgentToModelIds,
  ZERO_SAFETY_REFUSALS,
} from "./components/data/codingAgentBenchmarks.js";
import {
  ARTIFICIAL_ANALYSIS_CODING_AGENT_LEADERBOARD,
  buildAaCodingAgentSummaryCardDatasets,
  type ArtificialAnalysisCodingAgentLeaderboardRow,
} from "./components/data/aaCodingAgentLeaderboard.js";
import { computeResponsiveBarChartLayout } from "./components/ui/chartModelLabelLayout.js";
import {
  buildAaCodingAgentFullChartItems,
  CODING_AGENT_TOKEN_USAGE_MODELS,
  DEFAULT_CODING_AGENT_TOKEN_USAGE_MODEL_IDS,
  filterCodingAgentTokenUsageModels,
} from "./components/data/codingAgentTokenUsage.js";
import { BENCHMARK_MODELS, CREATOR_METADATA } from "./components/data/benchmarkModels.js";
import {
  IMAGE_MODELS_DATA,
  SPEECH_MODELS_DATA,
  VIDEO_MODELS_DATA,
} from "./components/data/multimodalModelsData.js";
import {
  AA_3D_V1_RESULTS,
  AA_ROBOTICS_V0_1_RESULTS,
  CRITPT_V2_HARD_RESULTS,
  FRONTIERCODE_20_RESULTS,
  TERMINAL_BENCH_41_RESULTS,
} from "./components/data/benchmarkEvaluations.js";
import { estimateWorkloadCost } from "./components/comparator/WorkloadCostEstimator.js";

test("CAPABILITY_INDEXES: structural integrity and descending metric ordering", () => {
  assert.ok(Array.isArray(CAPABILITY_INDEXES));
  assert.ok(CAPABILITY_INDEXES.length >= 5, "Expected at least 5 capability indexes");

  const requiredIndexIds = [
    "financeAndAccounting",
    "strategyAndOps",
    "legal",
    "healthcareAndMedical",
    "engineering",
    "economics",
  ];
  const indexIds = CAPABILITY_INDEXES.map((idx) => idx.id);

  for (const reqId of requiredIndexIds) {
    assert.ok(indexIds.includes(reqId), `Missing expected index ID: ${reqId}`);
  }

  for (const config of CAPABILITY_INDEXES) {
    assert.ok(config.id, "Index config must have an id");
    assert.ok(config.tabLabel, "Index config must have a tabLabel");
    assert.ok(config.title, "Index config must have a title");
    assert.ok(Array.isArray(config.models), "Models must be an array");
    assert.ok(config.models.length > 0, "Index must contain at least one model");

    // Verify models are ordered by descending index value
    for (let i = 0; i < config.models.length - 1; i++) {
      const current = config.models[i]!;
      const next = config.models[i + 1]!;
      assert.ok(
        current.value >= next.value,
        `Index ${config.id}: Model "${current.name}" (${current.value}) should be >= "${next.name}" (${next.value})`
      );
      assert.ok(current.color.startsWith("#"), `Model ${current.name} must have a valid hex color`);
      assert.ok(current.creator.length > 0, `Model ${current.name} must specify a creator`);
    }
  }
});

test("CAPABILITY_INDEXES: Gemini 4 Neon matches published AA effort scores", () => {
  const expected = {
    financeAndAccounting: [65, 63, 60, 55],
    strategyAndOps: [64, 62, 59, 55],
    legal: [64, 63, 60, 55],
    healthcareAndMedical: [60, 59, 56, 51],
  };
  const efforts = ["xhigh", "high", "medium", "low"];

  for (const [indexId, scores] of Object.entries(expected)) {
    const index = CAPABILITY_INDEXES.find((candidate) => candidate.id === indexId);
    assert.ok(index, `Missing capability index ${indexId}`);
    assert.deepEqual(
      efforts.map(
        (effort) => index.models.find((model) => model.name === `Gemini 4 Neon (${effort})`)?.value
      ),
      scores
    );
  }
});

test("Engineering Index reflects AA's current v5.0.2 leaders", () => {
  const engineering = CAPABILITY_INDEXES.find((candidate) => candidate.id === "engineering");
  assert.ok(engineering);
  assert.deepEqual(
    engineering.models.slice(0, 3).map(({ name, value }) => [name, value]),
    [
      ["Claude Fable 5.2 (max with fallback)", 73],
      ["Claude Fable 5.2 (xhigh)", 70],
      ["Claude Fable 5.2 (high)", 70],
    ]
  );
});

test("ALL_CODING_AGENT_MODELS: data validation and unique IDs", () => {
  assert.ok(Array.isArray(ALL_CODING_AGENT_MODELS));
  assert.ok(ALL_CODING_AGENT_MODELS.length >= 10, "Expected at least 10 coding agent models");

  const seenIds = new Set<string>();

  for (const model of ALL_CODING_AGENT_MODELS) {
    assert.ok(model.id, "Model must have an ID");
    assert.ok(!seenIds.has(model.id), `Duplicate model ID detected: ${model.id}`);
    seenIds.add(model.id);

    assert.ok(model.name, "Model must have a name");
    assert.ok(model.agentName, "Model must specify an agent");
    assert.ok(model.indexScore >= 0 && model.indexScore <= 100, "Index score must be 0-100");
    assert.ok(model.turnsPerTask > 0, "Turns per task must be positive");
    assert.ok(model.modelColor.startsWith("#"), "Model color must be valid hex");
  }

  // DEFAULT_CODING_AGENT_MODEL_IDS validation
  assert.ok(DEFAULT_CODING_AGENT_MODEL_IDS.length > 0);
  for (const defaultId of DEFAULT_CODING_AGENT_MODEL_IDS) {
    assert.ok(
      seenIds.has(defaultId),
      `Default model ID "${defaultId}" does not exist in ALL_CODING_AGENT_MODELS`
    );
  }

  // ZERO_SAFETY_REFUSALS constant structure
  assert.equal(ZERO_SAFETY_REFUSALS.index.blocked, 0);
  assert.equal(ZERO_SAFETY_REFUSALS.deepSwe.fallbackOpus5, 0);
});

test("coding-agent model filters map measured configs to catalog models and omit unavailable safety rows", () => {
  const catalogIds = new Set(BENCHMARK_MODELS.map((model) => model.id));
  assert.deepEqual(resolveCodingAgentToModelIds("muse-code-wonder-full"), ["muse-wonder-full-max"]);
  assert.deepEqual(resolveCodingAgentToModelIds("antigravity-gemini-4-neon"), [
    "gemini-4-neon-xhigh",
  ]);
  assert.deepEqual(resolveCodingAgentToModelIds("codex-gpt-6-3-astra"), ["gpt-6-3-astra-max"]);
  assert.deepEqual(resolveCodingAgentToModelIds("codex-gpt-6-3-astra-xhigh"), [
    "gpt-6-3-astra-xhigh",
  ]);
  assert.deepEqual(resolveCodingAgentToModelIds("muse-code-ember-1-1"), ["muse-ember-1-1-max"]);
  assert.deepEqual(resolveCodingAgentToModelIds("zcode-glm-5-3-flash"), ["glm-5-3-flash"]);
  assert.deepEqual(
    resolveCodingAgentToModelIds("devin-fusion-opus-luna").sort(),
    ["claude-opus-5-5-max-with-fallback", "gpt-6-luna-high"].sort()
  );

  for (const model of ALL_CODING_AGENT_MODELS) {
    for (const modelId of resolveCodingAgentToModelIds(model.id)) {
      assert.ok(
        catalogIds.has(modelId),
        `Coding config ${model.id} maps to unknown catalog ID ${modelId}`
      );
    }
  }

  assert.equal(hasSafetyRefusalMeasurements({ safetyRefusals: ZERO_SAFETY_REFUSALS }), false);
  assert.equal(
    hasSafetyRefusalMeasurements({
      safetyRefusals: {
        index: { blocked: 0, fallbackOpus48: 0, fallbackOpus5: 0 },
        deepSwe: { blocked: 0, fallbackOpus48: 0, fallbackOpus5: 0 },
        terminalBench: { blocked: 0, fallbackOpus48: 0, fallbackOpus5: 0 },
        sweAtlas: { blocked: 0, fallbackOpus48: 0, fallbackOpus5: 0 },
      },
    }),
    true
  );
});

test("AA Coding Agent Index v2.1: 54 unique complete rows and equal-weight index scores", () => {
  const rows = ARTIFICIAL_ANALYSIS_CODING_AGENT_LEADERBOARD;
  assert.equal(rows.length, 54, "Expected all 54 available AA leaderboard configurations");

  const rowsById = new Map(rows.map((row) => [row.id, row]));
  assert.equal(
    rowsById.get("67d0d20f297e10e1de111e2291ceebed")?.label,
    "GitHub Copilot - Copilot Fusion (max)"
  );
  assert.equal(
    rowsById.get("f547ba043e9627fd184c2e7e5fb35998")?.label,
    "Antigravity CLI - Gemini 4 Neon (Xhigh)"
  );
  assert.equal(
    rowsById.get("5ed77e67e5fff5913148e72e3ae8da3f")?.label,
    "Codex - GPT-6.3 Astra (Max)"
  );
  assert.equal(
    rowsById.get("f9ae65b1cb63ed0a2f249b75a6f9d0fc")?.label,
    "Muse Code - Muse Ember 1.1 (Max)"
  );
  assert.equal(
    rowsById.get("d04b23380964b9c6f01543ad9c6ae5cf")?.label,
    "ZCode - GLM-5.3-Flash (Max)"
  );

  const seenIds = new Set<string>();
  for (const row of rows) {
    assert.ok(row.id, "AA leaderboard row must have an ID");
    assert.ok(!seenIds.has(row.id), `Duplicate AA leaderboard ID: ${row.id}`);
    seenIds.add(row.id);

    assert.ok(row.agent.length > 0, `Row ${row.id} must specify an agent`);
    assert.ok(row.label.length > 0, `Row ${row.id} must specify its configuration`);
    for (const [field, value] of Object.entries({
      index: row.index,
      frontierCode: row.frontierCode,
      terminalBench: row.terminalBench,
      sweAtlas: row.sweAtlas,
      costUsd: row.costUsd,
      wallTimeSeconds: row.wallTimeSeconds,
      totalTokens: row.totalTokens,
    })) {
      assert.ok(Number.isFinite(value), `Row ${row.id} has non-finite ${field}`);
    }
    assert.ok(row.totalTokens > 0, `Row ${row.id} must have positive total-token usage`);

    const componentMean = (row.frontierCode + row.terminalBench + row.sweAtlas) / 3;
    if (row.scorePrecision === "whole-percent") {
      assert.ok(
        Math.abs(Math.round(row.index * 100) - Math.round(componentMean * 100)) <= 1,
        `Row ${row.id}: published whole-percent index should match its rounded component mean within 1 point`
      );
    } else {
      assert.ok(
        Math.abs(row.index - componentMean) < 1e-12,
        `Row ${row.id}: index ${row.index} does not equal the equal-weight mean ${componentMean}`
      );
    }
  }
});

test("coding-agent token usage maps published source rows and filters selected configurations", () => {
  assert.equal(CODING_AGENT_TOKEN_USAGE_MODELS.length, 54);
  assert.equal(DEFAULT_CODING_AGENT_TOKEN_USAGE_MODEL_IDS.length, 18);
  assert.deepEqual(
    CODING_AGENT_TOKEN_USAGE_MODELS.map((model) => model.id),
    ARTIFICIAL_ANALYSIS_CODING_AGENT_LEADERBOARD.map((row) => row.id)
  );
  for (const model of CODING_AGENT_TOKEN_USAGE_MODELS) {
    assert.ok(model.totalTokens > 0);
    assert.ok(
      model.catalogModelIds.every((id) => BENCHMARK_MODELS.some((catalog) => catalog.id === id))
    );
  }

  const neon = CODING_AGENT_TOKEN_USAGE_MODELS.find((model) =>
    model.name.includes("Gemini 4 Neon")
  );
  assert.ok(neon, "Antigravity CLI Gemini 4 Neon coding-agent result must exist");
  assert.deepEqual(neon.catalogModelIds, ["gemini-4-neon-xhigh"]);

  const gpt63Astra = CODING_AGENT_TOKEN_USAGE_MODELS.find(
    (model) => model.id === "5ed77e67e5fff5913148e72e3ae8da3f"
  );
  assert.ok(gpt63Astra, "Codex GPT-6.3 Astra (Max) coding-agent result must exist");
  assert.deepEqual(gpt63Astra.catalogModelIds, ["gpt-6-3-astra-max"]);

  const museEmber11 = CODING_AGENT_TOKEN_USAGE_MODELS.find(
    (model) => model.id === "f9ae65b1cb63ed0a2f249b75a6f9d0fc"
  );
  assert.ok(museEmber11, "Muse Code Muse Ember 1.1 (Max) coding-agent result must exist");
  assert.deepEqual(museEmber11.catalogModelIds, ["muse-ember-1-1-max"]);

  const copilotFusion = CODING_AGENT_TOKEN_USAGE_MODELS.find(
    (model) => model.id === "67d0d20f297e10e1de111e2291ceebed"
  );
  assert.ok(copilotFusion, "GitHub Copilot Fusion coding-agent result must exist");
  assert.equal(copilotFusion.name, "Copilot Fusion (max)");
  assert.equal(copilotFusion.creatorName, "GitHub");

  const zcodeFlash = CODING_AGENT_TOKEN_USAGE_MODELS.find(
    (model) => model.id === "d04b23380964b9c6f01543ad9c6ae5cf"
  );
  assert.ok(zcodeFlash, "ZCode GLM-5.3-Flash coding-agent result must exist");
  assert.deepEqual(zcodeFlash.catalogModelIds, ["glm-5-3-flash"]);
  assert.equal(zcodeFlash.creatorName, "Z AI");

  const devin = CODING_AGENT_TOKEN_USAGE_MODELS.find(
    (model) => model.agentName === "Devin Fusion CLI"
  );
  assert.ok(devin, "Devin Fusion CLI leaderboard configuration must exist");
  assert.deepEqual(
    [...devin.catalogModelIds].sort(),
    ["claude-opus-5-5-max-with-fallback", "gpt-6-luna-high"].sort()
  );

  const mistral = CODING_AGENT_TOKEN_USAGE_MODELS.find((model) =>
    model.name.startsWith("Mistral Large 4")
  );
  assert.ok(mistral, "Mistral Large 4 leaderboard configuration must exist");
  assert.ok(mistral.catalogModelIds.includes("mistral-large-4-preview"));

  const ordered = [...CODING_AGENT_TOKEN_USAGE_MODELS].sort(
    (a, b) => b.totalTokens - a.totalTokens
  );
  assert.deepEqual(
    DEFAULT_CODING_AGENT_TOKEN_USAGE_MODEL_IDS,
    ordered.slice(0, 18).map((model) => model.id)
  );

  const selectedIds = ordered.slice(0, 3).map((model) => model.id);
  const selected = filterCodingAgentTokenUsageModels(CODING_AGENT_TOKEN_USAGE_MODELS, selectedIds);
  assert.deepEqual(
    selected.map((model) => model.id),
    selectedIds
  );
});

test("coding-agent top summary cards and full index chart derive all AA v2.1 metrics accurately", () => {
  // Synthetic fixture verifying top-10 selection, raw tie-breaking, unit formatting, and null-cost filtering.
  const syntheticRows: ArtificialAnalysisCodingAgentLeaderboardRow[] = Array.from(
    { length: 12 },
    (_, i) => ({
      id: `row-${i}`,
      agent: i === 0 ? "GitHub Copilot" : "Codex",
      label: `${i === 0 ? "GitHub Copilot" : "Codex"} - Model ${i}`,
      index: 0.6 - i * 0.01,
      frontierCode: 0.5,
      terminalBench: 0.5,
      sweAtlas: 0.5,
      costUsd: i === 1 ? null : i === 2 ? 0.0042 : 1 + i,
      wallTimeSeconds: i === 0 ? 3900 : 300 + i * 60,
      totalTokens: 1_000_000,
    })
  );
  // Swap two rows with identical rounded integer index (58) to confirm exact score orders them.
  syntheticRows[3] = {
    ...syntheticRows[3]!,
    id: "tie-low",
    label: "Codex - Tie Low",
    index: 0.581,
  };
  syntheticRows[4] = {
    ...syntheticRows[4]!,
    id: "tie-high",
    label: "Codex - Tie High",
    index: 0.584,
  };

  const syntheticCards = buildAaCodingAgentSummaryCardDatasets(syntheticRows);
  assert.equal(syntheticCards.index.items.length, 10);
  assert.equal(syntheticCards.index.allItems.length, 12);
  assert.equal(syntheticCards.index.items[0]?.label, "60");
  assert.ok(
    syntheticCards.index.items.findIndex((item) => item.name.includes("Tie High")) <
      syntheticCards.index.items.findIndex((item) => item.name.includes("Tie Low")),
    "Exact index should break rounded integer ties"
  );
  assert.equal(syntheticCards.time.items[0]?.label, "6.0m");
  assert.equal(syntheticCards.time.items.at(-1)?.label, "1.1h");
  assert.equal(
    syntheticCards.cost.items.length,
    9,
    "Null-cost top-10 row should be excluded from cost chart"
  );
  assert.equal(syntheticCards.cost.allItems.length, 11);
  assert.equal(syntheticCards.cost.items[0]?.label, "$0.004");
  assert.ok((syntheticCards.cost.items[0]?.value ?? 0) > 0);

  // Live published AA snapshot coverage for top 3 summary cards & full 54-row chart.
  const cards = buildAaCodingAgentSummaryCardDatasets();
  assert.equal(cards.index.items.length, 10);
  assert.equal(cards.time.items.length, 10);
  assert.equal(cards.cost.items.length, 10);
  assert.equal(cards.index.allItems.length, 54);
  assert.equal(cards.index.items[0]?.name, "GitHub Copilot\nCopilot Fusion (max)");
  assert.equal(cards.index.items[0]?.label, "60");
  assert.equal(cards.index.items[0]?.creator, "github");
  assert.ok(cards.index.items[1]?.name.includes("Perplexity CLI"));
  assert.equal(cards.index.items[1]?.label, "60");
  assert.equal(cards.cost.items[0]?.label, "$4.13");
  assert.equal(cards.time.items[0]?.label, "29.8m");

  const uniqueNames = new Set(cards.index.allItems.map((item) => item.name));
  assert.equal(uniqueNames.size, 54, "Card item names must stay unique for filter selection");
  for (const item of cards.index.allItems) {
    assert.ok(CREATOR_METADATA[item.creator], `Missing CREATOR_METADATA for "${item.creator}"`);
    assert.ok(item.color.startsWith("#"), `Invalid bar color on "${item.name}"`);
  }

  const fullChartItems = buildAaCodingAgentFullChartItems();
  assert.equal(fullChartItems.length, 54, "Full index chart must include uncataloged AA rows");
  const topFullBar = [...fullChartItems].sort((a, b) => b.exactIndexPct - a.exactIndexPct)[0];
  assert.equal(topFullBar?.name, "Copilot Fusion (max)");
  assert.equal(topFullBar?.agentName, "GitHub Copilot");
  assert.equal(topFullBar?.creatorId, "github");
  assert.equal(topFullBar?.indexScore, 60);
  assert.equal(topFullBar?.costDisplay, "$4.13");
  assert.equal(topFullBar?.timeDisplay, "29.8m");

  const devinFullBar = fullChartItems.find((item) => item.agentName === "Devin Fusion CLI");
  assert.equal(devinFullBar?.creatorId, "cognition");
  assert.equal(devinFullBar?.modelColor, "#2200FF");
  assert.ok(devinFullBar?.modelLines.join(" ").includes("+ GPT-6 Luna High"));

  const sonnetFullBar = fullChartItems.find(
    (item) => item.id === "4d278d53a18fbdcb5138d11466ea0b1b"
  );
  assert.ok(sonnetFullBar?.modelLines.join(" ").includes("Default Fallback"));

  const qwenTokenRow = CODING_AGENT_TOKEN_USAGE_MODELS.find(
    (model) => model.id === "6e872dc3aa0bc90635d8ae831e28f074"
  );
  assert.deepEqual(qwenTokenRow?.catalogModelIds, ["qwen3-8-max-0902"]);
});

test("computeResponsiveBarChartLayout fits SVG width inside container without desktop or mobile overflow", () => {
  // Desktop 1056px inner card width fits 8 or 9 bars cleanly without forcing a 1140px scrollbar.
  const desktopToken = computeResponsiveBarChartLayout(1056, 8, 112);
  assert.equal(desktopToken.svgWidth, 1056);
  assert.equal(desktopToken.pageSize, 8);

  const desktopCost = computeResponsiveBarChartLayout(1056, 9, 112);
  assert.equal(desktopCost.svgWidth, 1056);
  assert.equal(desktopCost.pageSize, 9);

  // Tablet and phone containers reduce bars per page so slot width stays readable and svgWidth matches.
  const tablet = computeResponsiveBarChartLayout(680, 9, 112);
  assert.equal(tablet.svgWidth, 680);
  assert.equal(tablet.pageSize, 6);

  const mobile = computeResponsiveBarChartLayout(320, 8, 112);
  assert.equal(mobile.svgWidth, 320);
  assert.equal(mobile.pageSize, 2);

  // Clamps sub-240 measurements safely to the minimum readable chart width.
  const tiny = computeResponsiveBarChartLayout(0, 8, 112);
  assert.equal(tiny.svgWidth, 240);
  assert.equal(tiny.pageSize, 2);
});

test("BENCHMARK_MODELS & CREATOR_METADATA: calibration, pricing, and metadata consistency", () => {
  assert.ok(Array.isArray(BENCHMARK_MODELS));
  assert.ok(BENCHMARK_MODELS.length >= 20, "Expected at least 20 benchmark models");

  const modelIds = new Set<string>();

  for (const model of BENCHMARK_MODELS) {
    assert.ok(model.id, "Benchmark model must have an id");
    assert.ok(!modelIds.has(model.id), `Duplicate benchmark model id: ${model.id}`);
    modelIds.add(model.id);

    // Creator lookup
    assert.ok(
      CREATOR_METADATA[model.creator],
      `Model "${model.name}" has unknown creator "${model.creator}"`
    );

    // Pricing bounds
    assert.ok(
      model.pricing.inputPricePer1M >= 0,
      `Model ${model.id} input cost must be non-negative`
    );
    assert.ok(
      model.pricing.outputPricePer1M >= 0,
      `Model ${model.id} output cost must be non-negative`
    );

    // Speed and context length
    assert.ok(model.contextWindowTokens > 0, `Model ${model.id} context window must be positive`);
    assert.ok(
      model.performance.outputSpeedTokensPerSec === null ||
        model.performance.outputSpeedTokensPerSec.median >= 0,
      `Model ${model.id} output speed must be non-negative when reported`
    );

    // Quality check
    if (model.quality.intelligenceIndex !== null) {
      assert.ok(
        model.quality.intelligenceIndex >= 0 && model.quality.intelligenceIndex <= 100,
        `Model ${model.id} intelligence index out of range: ${model.quality.intelligenceIndex}`
      );
    }
  }

  const neonEfforts = ["xhigh", "high", "medium", "low"].map((effort) =>
    BENCHMARK_MODELS.find((model) => model.id === `gemini-4-neon-${effort}`)
  );
  assert.deepEqual(
    neonEfforts.map((model) => model?.quality.intelligenceIndex),
    [62, 60, 55, 44]
  );
  assert.deepEqual(
    neonEfforts.map((model) => model?.quality.briefcaseV11),
    [1699, 1632, 1518, 1297]
  );
  assert.deepEqual(
    neonEfforts.map((model) => model?.quality.critPtV2HardSubset),
    [60.5, 59, 61.5, 62]
  );

  // Creator metadata checks
  const majorCreators = ["anthropic", "google", "openai", "meta", "deepseek"];
  for (const creatorKey of majorCreators) {
    const meta = CREATOR_METADATA[creatorKey];
    assert.ok(meta, `Missing creator metadata for ${creatorKey}`);
    assert.ok(meta.name.length > 0);
    assert.ok(meta.accentColor.startsWith("#"));
  }
});

test("Muse Wonder Full does not report unpublished token pricing as free", () => {
  const model = BENCHMARK_MODELS.find((candidate) => candidate.id === "muse-wonder-full-max");

  assert.ok(model, "Muse Wonder Full benchmark data must exist");
  assert.equal(model.pricingAvailable, false);
  assert.equal(estimateWorkloadCost(model, 100_000, 25_000), null);
});

test("Artificial Analysis evaluation snapshots preserve full published leaderboard coverage", () => {
  assert.equal(CRITPT_V2_HARD_RESULTS.length, 54);
  assert.equal(AA_3D_V1_RESULTS.length, 34);
  assert.equal(AA_ROBOTICS_V0_1_RESULTS.length, 8);

  const critPtScores = new Map(CRITPT_V2_HARD_RESULTS.map(({ id, value }) => [id, value]));
  assert.equal(critPtScores.get("claude-fable-5-2"), 86.3);
  assert.equal(critPtScores.get("gpt-6-astra-medium"), 84.0);
  assert.equal(critPtScores.get("gpt-6-3-astra-max"), 72.0);
  assert.equal(critPtScores.get("gpt-6-2-astra"), 71.5);
  assert.equal(critPtScores.get("gpt-6-2-astra-xhigh"), 70.5);
  assert.equal(critPtScores.get("gpt-6-2-sol"), 62.5);
  assert.deepEqual(
    ["xhigh", "high", "medium", "low"].map((effort) => critPtScores.get(`gemini-4-neon-${effort}`)),
    [60.5, 59, 61.5, 62]
  );

  const catalogById = new Map(BENCHMARK_MODELS.map((model) => [model.id, model]));
  const catalogMetricKeys = [
    [CRITPT_V2_HARD_RESULTS, "critPtV2HardSubset"],
    [AA_3D_V1_RESULTS, "aa3dElo"],
    [AA_ROBOTICS_V0_1_RESULTS, "aaRobotics01"],
  ] as const;

  for (const [results, metricKey] of catalogMetricKeys) {
    const ids = new Set<string>();
    for (const result of results) {
      assert.ok(!ids.has(result.id), `Duplicate evaluation result: ${result.id}`);
      ids.add(result.id);
      if (!result.modelId) continue;
      const model = catalogById.get(result.modelId);
      assert.ok(model, `Missing catalog model for linked result ${result.modelId}`);
      assert.equal(model.quality[metricKey], result.value, `${result.name} score mismatch`);
    }
  }

  assert.deepEqual(
    AA_ROBOTICS_V0_1_RESULTS.slice(0, 3).map(({ name, value }) => [name, value]),
    [
      ["GPT-6.2 Astra", 79],
      ["GPT-6.2 Sol", 78],
      ["Claude Fable 5.2", 75],
    ],
    "AA-Robotics v0.1 must include the current source-published model results"
  );
});

test("Terminal-Bench 4.1 snapshot matches AA's latest published leaders", () => {
  assert.equal(TERMINAL_BENCH_41_RESULTS.length, 17);
  assert.deepEqual(
    TERMINAL_BENCH_41_RESULTS.slice(0, 4).map(({ name, value }) => [name, value]),
    [
      ["Claude Opus 5.6 (max, default fallback)", 73.0],
      ["Kimi K3.1 Pro", 68.2],
      ["Claude Sonnet 5.6 (max, default fallback)", 67.9],
      ["GPT-6.3 Astra (xhigh)", 66.7],
    ]
  );

  const modelsById = new Map(BENCHMARK_MODELS.map((model) => [model.id, model]));
  for (const result of TERMINAL_BENCH_41_RESULTS) {
    assert.ok(result.modelId);
    assert.equal(modelsById.get(result.modelId)?.quality.terminalBench41, result.value);
  }
});

test("FrontierCode 2.0 snapshot includes AA's latest published leaders", () => {
  assert.equal(FRONTIERCODE_20_RESULTS.length, 17);
  assert.deepEqual(
    FRONTIERCODE_20_RESULTS.slice(0, 4).map(({ name, value }) => [name, value]),
    [
      ["Claude Opus 5.6 (max, default fallback)", 57.6],
      ["Claude Sonnet 5.6 (max, default fallback)", 52.1],
      ["Claude Fable 5.2 (high, default fallback)", 49.1],
      ["GPT-6.2 Astra (xhigh)", 49.0],
    ]
  );
});

test("SPEECH_MODELS_DATA includes latest Gemini Live, Transcribe, and TTS snapshots in sorted order", () => {
  const stt = SPEECH_MODELS_DATA.speechToText.items;
  for (let i = 0; i < stt.length - 1; i += 1) {
    assert.ok(stt[i]!.value <= stt[i + 1]!.value, "speechToText WER should sort ascending");
  }
  assert.equal(stt.find((m) => m.name.includes("Gemini 3.5\nTranscribe Live"))?.value, 4.0);
  assert.equal(stt.find((m) => m.name === "Gemini 3.5\nTranscribe")?.value, 2.6);
  assert.equal(stt.find((m) => m.name === "MAI-\nTranscribe-2.5")?.value, 1.9);

  const providerTts = SPEECH_MODELS_DATA.providerVoiceTextToSpeech.items;
  for (let i = 0; i < providerTts.length - 1; i += 1) {
    assert.ok(
      providerTts[i]!.value >= providerTts[i + 1]!.value,
      "providerVoiceTextToSpeech should sort descending"
    );
  }
  assert.equal(providerTts.find((m) => m.name.includes("Gemini 3.8"))?.value, 1286);

  const tts = SPEECH_MODELS_DATA.textToSpeech.items;
  for (let i = 0; i < tts.length - 1; i += 1) {
    assert.ok(tts[i]!.value >= tts[i + 1]!.value, "textToSpeech should sort descending");
  }
  assert.equal(tts.find((m) => m.name.includes("QwenAudio4"))?.value, 1262);
  assert.equal(tts.find((m) => m.name.includes("MOSS-TTS-2.0"))?.value, 1251);

  const sts = SPEECH_MODELS_DATA.speechToSpeech.items;
  for (let i = 0; i < sts.length - 1; i += 1) {
    assert.ok(sts[i]!.value >= sts[i + 1]!.value, "speechToSpeech should sort descending");
  }
  assert.equal(sts.find((m) => m.name.includes("Gemini 4 Live"))?.value, 87);
});

test("IMAGE_MODELS_DATA & VIDEO_MODELS_DATA include Dec 18, 2026 AA v2.1 leaders in sorted order", () => {
  const t2i = IMAGE_MODELS_DATA.textToImage.items;
  for (let i = 0; i < t2i.length - 1; i += 1) {
    assert.ok(t2i[i]!.value >= t2i[i + 1]!.value, "textToImage should sort descending");
  }
  assert.equal(t2i[0]?.value, 1264);
  assert.ok(t2i.some((m) => m.name.includes("Nano Banana 3") && m.value === 1212));

  const imgEdit = IMAGE_MODELS_DATA.imageEditing.items;
  for (let i = 0; i < imgEdit.length - 1; i += 1) {
    assert.ok(imgEdit[i]!.value >= imgEdit[i + 1]!.value, "imageEditing should sort descending");
  }
  assert.equal(imgEdit[0]?.value, 1218);

  const t2v = VIDEO_MODELS_DATA.textToVideo.items;
  for (let i = 0; i < t2v.length - 1; i += 1) {
    assert.ok(t2v[i]!.value >= t2v[i + 1]!.value, "textToVideo should sort descending");
  }
  assert.equal(t2v[0]?.value, 1269);
  assert.ok(t2v.some((m) => m.name.includes("Kling 4.5") && m.value === 1269));
  assert.ok(t2v.some((m) => m.name.includes("Muse Video 2") && m.value === 1262));
  assert.ok(t2v.some((m) => m.name.includes("Seedance 2.6") && m.value === 1238));
  assert.ok(t2v.some((m) => m.name === "PixVerse V7" && m.value === 1209));

  const i2v = VIDEO_MODELS_DATA.imageToVideo.items;
  for (let i = 0; i < i2v.length - 1; i += 1) {
    assert.ok(i2v[i]!.value >= i2v[i + 1]!.value, "imageToVideo should sort descending");
  }
  assert.ok(i2v.some((m) => m.name.includes("Kling 4.5") && m.value === 1246));
  assert.ok(i2v.some((m) => m.name.includes("Seedance 2.6") && m.value === 1217));
  assert.ok(i2v.some((m) => m.name === "PixVerse V7" && m.value === 1186));
  assert.ok(i2v.some((m) => m.name.includes("Muse Video 2") && m.value === 1185));
  assert.ok(i2v.some((m) => m.name === "Bach 1.0 Pro" && m.value === 1151));

  const vEdit = VIDEO_MODELS_DATA.videoEditing.items;
  for (let i = 0; i < vEdit.length - 1; i += 1) {
    assert.ok(vEdit[i]!.value >= vEdit[i + 1]!.value, "videoEditing should sort descending");
  }
  assert.equal(vEdit[0]?.value, 1255);
  assert.ok(vEdit.some((m) => m.name.includes("Muse Video 2") && m.value === 1255));
});

test("BENCHMARK_MODELS includes December 2026 Artificial Analysis releases with valid pricing flags", () => {
  const byId = new Map(BENCHMARK_MODELS.map((m) => [m.id, m]));

  const deepseekV41Flash = byId.get("deepseek-v4-1-flash-1214-max");
  assert.ok(deepseekV41Flash, "DeepSeek V4.1 Flash 1214 (Max) must exist");
  assert.equal(deepseekV41Flash.quality.intelligenceIndex, 41);
  assert.equal(deepseekV41Flash.releaseDate, "2026-12-14");
  assert.ok(CREATOR_METADATA[deepseekV41Flash.creator]);

  const mistral5Flash = byId.get("mistral-5-flash-max");
  assert.ok(mistral5Flash, "Mistral 5 Flash (Max) must exist");
  assert.equal(mistral5Flash.quality.intelligenceIndex, 40);
  assert.equal(mistral5Flash.releaseDate, "2026-12-18");
  assert.ok(CREATOR_METADATA[mistral5Flash.creator]);

  const mistral5Nano = byId.get("mistral-5-nano-max");
  assert.ok(mistral5Nano, "Mistral 5 Nano (Max) must exist");
  assert.equal(mistral5Nano.quality.intelligenceIndex, 36);
  assert.equal(mistral5Nano.releaseDate, "2026-12-18");
  assert.ok(CREATOR_METADATA[mistral5Nano.creator]);

  const gpt63 = byId.get("gpt-6-3-astra-max");
  assert.ok(gpt63, "GPT-6.3 Astra (Max) must exist");
  assert.equal(gpt63.quality.intelligenceIndex, 61);
  assert.equal(gpt63.releaseDate, "2026-12-11");
  assert.ok(CREATOR_METADATA[gpt63.creator]);

  const ling33 = byId.get("ling-3-3-flash");
  assert.ok(ling33, "Ling 3.3 Flash must exist");
  assert.equal(ling33.quality.intelligenceIndex, 41);
  assert.ok(CREATOR_METADATA[ling33.creator]);

  const minimaxM4 = byId.get("minimax-m4-max");
  assert.ok(minimaxM4, "MiniMax-M4 (Max) must exist");
  assert.equal(minimaxM4.quality.intelligenceIndex, 47);

  const museEmber = byId.get("muse-ember-1-1-max");
  assert.ok(museEmber, "Muse Ember 1.1 (Max) must exist");
  assert.equal(museEmber.quality.intelligenceIndex, 41);

  const glm54 = byId.get("glm-5-4-max");
  assert.ok(glm54, "GLM-5.4 (Max) must exist");
  assert.equal(glm54.quality.intelligenceIndex, 42);

  const gemini4Hydrogen = byId.get("gemini-4-hydrogen-xhigh");
  assert.ok(gemini4Hydrogen, "Gemini 4 Hydrogen (Xhigh) must exist");
  assert.equal(gemini4Hydrogen.quality.intelligenceIndex, 54);

  const museEmberBase = byId.get("muse-ember-max");
  assert.ok(museEmberBase, "Muse Ember (Max) must exist");
  assert.equal(museEmberBase.quality.intelligenceIndex, 36);

  for (const unpricedId of [
    "beam-2-0-pre-rl-checkpoint",
    "nex-n3-flash-preview-max",
    "nanbeige4-3-3b",
    "minicpm5-15b-a2-5b",
  ]) {
    const model = byId.get(unpricedId);
    assert.ok(model, `${unpricedId} must exist`);
    assert.equal(model.pricingAvailable, false);
    assert.equal(estimateWorkloadCost(model, 100_000, 25_000), null);
  }
});
