import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  WorkspacePanelPayloadSchema,
  type WorkspacePanelPayload,
} from "@charan-interiors/contracts";

import type { ToolTraceSpec } from "./toolTrace.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const LOOKUP_ROADMAP_NODE_TOOL_NAME = "lookup_roadmap_node" as const;
export const LOOKUP_BENCHMARK_DATA_TOOL_NAME = "lookup_benchmark_data" as const;
export const OPEN_WORKSPACE_PANEL_TOOL_NAME = "open_workspace_panel" as const;

export interface RoadmapCatalogEntry {
  id: string;
  title: string;
  category: "role" | "skill" | "best-practice";
  isNew?: boolean;
  isPopular?: boolean;
}

type ConceptIndexTuple = readonly [nodeId: string, nodeTitle: string, stageContext: string];

interface NodeGuideResource {
  kind: string;
  title: string;
  url?: string;
  roadmapId?: string;
}

interface NodeGuideEntry {
  description: string;
  resources: readonly NodeGuideResource[];
}

interface RoadmapCatalogSnapshot {
  catalog: RoadmapCatalogEntry[];
}

interface BenchmarkEvaluationRow {
  modelId: string;
  modelName: string;
  creatorDisplayName: string;
  value: number;
  date?: string;
}

interface BenchmarkEvaluationRecord {
  id: string;
  name: string;
  category: string;
  subtitle: string;
  unit: "percent" | "elo";
  decimalPlaces?: number;
  badge?: string;
  sourceUrl?: string;
  results: BenchmarkEvaluationRow[];
}

interface BenchmarkModelRecord {
  id: string;
  name: string;
  creator: string;
  creatorDisplayName: string;
  releaseDate: string;
  weightsType: string;
  contextWindowTokens: number;
  maxOutputTokens: number | null;
  totalParametersB?: number;
  activeParametersB?: number;
  isReasoningModel: boolean;
  reasoningType: string;
  modalities: string[];
  quality: Record<string, number | null | undefined>;
  performance: {
    outputSpeedTokensPerSec: { median: number; p90?: number } | null;
    ttftSeconds: { median: number; p90?: number } | null;
    timeToFirstAnswerTokenSeconds?: number | null;
    endToEnd500TokensSec: number | null;
    timePerTaskMinutes?: number | null;
    endpointErrorRatePercent?: number | null;
    reasoningDurationMedianSec?: number | null;
  };
  pricing: {
    blendedPricePer1M: number;
    sourceBlendedPricePer1M?: number;
    sourceBlendedPriceBasis?: string;
    inputPricePer1M: number;
    outputPricePer1M: number;
    cacheHitPricePer1M: number | null;
    costPerTaskUsd: number | null;
  };
  pricingAvailable?: boolean;
  summary: string;
  tags: string[];
  officialUrl?: string;
}

interface CodingAgentBenchmarkRow {
  id: string;
  agent: string;
  model: string;
  effort: string;
  indexScore: number;
  frontierCodeAa20: number;
  terminalBench41: number;
  sweAtlasQnaAa: number;
  costUsd: number | null;
  timeDisplay: string;
  tokensMillions: number;
}

interface BenchmarkCatalogSnapshot {
  creators: Record<
    string,
    { name: string; shortName: string; accentColor: string; website: string }
  >;
  models: BenchmarkModelRecord[];
  evaluations: BenchmarkEvaluationRecord[];
  codingAgentResults: CodingAgentBenchmarkRow[];
  codingAgentModels?: Array<{
    id: string;
    name: string;
    creator: string;
    effort?: string;
  }>;
}

export interface KnowledgeGroundingToolResult {
  content: string;
  isError?: boolean;
}

let cachedRoadmapCatalog: RoadmapCatalogEntry[] | null = null;
let cachedConceptIndex: Record<string, ConceptIndexTuple[]> | null = null;
let cachedBenchmarkSnapshot: BenchmarkCatalogSnapshot | null = null;
const cachedNodeGuides = new Map<string, Record<string, NodeGuideEntry>>();

/**
 * Written by scripts/sync-knowledge-grounding-data.ts beside this module and copied next to the
 * bundle (dist/) by the backend build, so the same relative path resolves under tsx and in the
 * production image. Nothing here reads frontend/ at runtime.
 */
const SNAPSHOT_DIR = path.join(__dirname, "knowledgeGroundingSnapshot");

function readSnapshotJson<T>(relativePath: string): T | null {
  const filePath = path.join(SNAPSHOT_DIR, relativePath);
  if (!fs.existsSync(filePath)) {
    return null;
  }
  return JSON.parse(fs.readFileSync(filePath, "utf8")) as T;
}

function loadRoadmapCatalog(): RoadmapCatalogEntry[] {
  if (cachedRoadmapCatalog) {
    return cachedRoadmapCatalog;
  }
  const parsed = readSnapshotJson<RoadmapCatalogSnapshot>("roadmapCatalog.generated.json");
  cachedRoadmapCatalog = Array.isArray(parsed?.catalog) ? parsed.catalog : [];
  return cachedRoadmapCatalog;
}

function loadConceptIndex(): Record<string, ConceptIndexTuple[]> {
  if (cachedConceptIndex) {
    return cachedConceptIndex;
  }
  cachedConceptIndex =
    readSnapshotJson<Record<string, ConceptIndexTuple[]>>("roadmapConceptIndex.generated.json") ??
    {};
  return cachedConceptIndex;
}

let cachedNodeIdsByRoadmap: Map<string, Set<string>> | null = null;
let cachedNodeIdAliases: Record<string, Record<string, string | null>> | null = null;

function loadNodeIdsByRoadmap(): Map<string, Set<string>> {
  if (!cachedNodeIdsByRoadmap) {
    cachedNodeIdsByRoadmap = new Map(
      Object.entries(loadConceptIndex()).map(([roadmapId, tuples]) => [
        roadmapId,
        new Set(tuples.map((tuple) => tuple[0])),
      ])
    );
  }
  return cachedNodeIdsByRoadmap;
}

/** The anchor itself when it names a live catalog node exactly, otherwise undefined (I1). */
export function toCatalogRoadmapNode(
  anchor: { roadmapId: string; nodeId: string } | undefined
): { roadmapId: string; nodeId: string } | undefined {
  if (!anchor) return undefined;
  return resolveCatalogNodeId(anchor.roadmapId, anchor.nodeId) === anchor.nodeId
    ? { roadmapId: anchor.roadmapId, nodeId: anchor.nodeId }
    : undefined;
}

export function hasCatalogRoadmap(roadmapId: string): boolean {
  return loadNodeIdsByRoadmap().has(roadmapId);
}

/**
 * Maps a stored (roadmapId, nodeId) to the live catalog node id: the id itself when it is live,
 * the target of its rename alias chain (roadmapNodeIdAliases.json) when it was renamed, and null
 * when it is unknown or retired. Node ids are frozen (specs/roadmaps-fsrs-sync, I1/I2).
 */
export function resolveCatalogNodeId(
  roadmapId: string,
  nodeId: string,
  aliasMap?: Record<string, Record<string, string | null>>
): string | null {
  const live = loadNodeIdsByRoadmap().get(roadmapId);
  if (!live) return null;
  cachedNodeIdAliases ??=
    readSnapshotJson<Record<string, Record<string, string | null>>>(
      "roadmapNodeIdAliases.generated.json"
    ) ?? {};
  const aliases = (aliasMap ?? cachedNodeIdAliases)[roadmapId] ?? {};
  let current: string | null = nodeId;
  for (let hop = 0; current !== null && hop < 10; hop += 1) {
    if (live.has(current)) return current;
    if (!Object.prototype.hasOwnProperty.call(aliases, current)) return null;
    current = aliases[current] ?? null;
  }
  return null;
}

function loadNodeGuidesForRoadmap(roadmapId: string): Record<string, NodeGuideEntry> {
  const cached = cachedNodeGuides.get(roadmapId);
  if (cached) {
    return cached;
  }
  if (!/^[a-z0-9-]+$/i.test(roadmapId)) {
    return {};
  }
  let guides: Record<string, NodeGuideEntry>;
  try {
    guides = readSnapshotJson<Record<string, NodeGuideEntry>>(`nodeGuides/${roadmapId}.json`) ?? {};
  } catch {
    guides = {};
  }
  cachedNodeGuides.set(roadmapId, guides);
  return guides;
}

function loadBenchmarkSnapshot(): BenchmarkCatalogSnapshot {
  if (cachedBenchmarkSnapshot) {
    return cachedBenchmarkSnapshot;
  }
  cachedBenchmarkSnapshot = readSnapshotJson<BenchmarkCatalogSnapshot>(
    "benchmarkCatalog.generated.json"
  ) ?? {
    creators: {},
    models: [],
    evaluations: [],
    codingAgentResults: [],
  };
  return cachedBenchmarkSnapshot;
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9.+/-]+/g, " ")
    .trim();
}

function tokenize(value: string): string[] {
  return normalizeText(value)
    .split(/\s+/)
    .filter((token) => token.length >= 2);
}

function asTrimmedString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function asBoundedInteger(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, Math.round(value)));
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function scoreRoadmapNodeMatch(
  queryNorm: string,
  queryTokens: string[],
  roadmap: RoadmapCatalogEntry,
  node: ConceptIndexTuple
): number {
  const [nodeId, nodeTitle, stageContext] = node;
  const titleNorm = normalizeText(nodeTitle);
  const idNorm = normalizeText(nodeId);
  const stageNorm = normalizeText(stageContext);
  const roadmapTitleNorm = normalizeText(roadmap.title);
  const roadmapIdNorm = normalizeText(roadmap.id);

  let score = 0;

  if (titleNorm === queryNorm || idNorm === queryNorm) {
    score += 120;
  } else if (titleNorm.startsWith(queryNorm)) {
    score += 85;
  } else if (titleNorm.includes(queryNorm)) {
    score += 65;
  } else if (idNorm.includes(queryNorm)) {
    score += 55;
  }

  if (stageNorm.includes(queryNorm)) {
    score += 35;
  }

  if (roadmapTitleNorm === queryNorm || roadmapIdNorm === queryNorm) {
    score += 45;
  } else if (roadmapTitleNorm.includes(queryNorm) || roadmapIdNorm.includes(queryNorm)) {
    score += 20;
  }

  if (queryTokens.length > 0) {
    let matchedInTitle = 0;
    let matchedInAny = 0;
    for (const token of queryTokens) {
      if (titleNorm.includes(token) || idNorm.includes(token)) {
        matchedInTitle += 1;
        matchedInAny += 1;
      } else if (
        stageNorm.includes(token) ||
        roadmapTitleNorm.includes(token) ||
        roadmapIdNorm.includes(token)
      ) {
        matchedInAny += 1;
      }
    }
    score += matchedInTitle * 18;
    score += (matchedInAny - matchedInTitle) * 8;
    if (matchedInAny === queryTokens.length) {
      score += 25;
    }
  }

  if (score > 0 && roadmap.isPopular) {
    score += 3;
  }

  return score;
}

export function executeLookupRoadmapNode(
  input: Record<string, unknown>
): KnowledgeGroundingToolResult {
  const catalog = loadRoadmapCatalog();
  const conceptIndex = loadConceptIndex();

  const topic = asTrimmedString(input.topic) ?? asTrimmedString(input.query);
  const roadmapIdInput = asTrimmedString(input.roadmapId);
  const nodeIdInput = asTrimmedString(input.nodeId);
  const includeGuide = input.includeGuide !== false;
  const limit = asBoundedInteger(input.limit, 6, 1, 15);

  const catalogById = new Map(catalog.map((entry) => [entry.id, entry]));

  const lookupTrace: string[] = [];
  const intentLabel = topic ?? nodeIdInput ?? roadmapIdInput ?? "catalog";
  lookupTrace.push(`Accessing Roadmaps catalog for "${intentLabel}"`);

  // Catalog overview mode when no filters are supplied
  if (!topic && !roadmapIdInput && !nodeIdInput) {
    return {
      content: JSON.stringify(
        {
          found: true,
          totalRoadmaps: catalog.length,
          lookupTrace,
          roadmaps: catalog.map((entry) => ({
            roadmapId: entry.id,
            roadmapTitle: entry.title,
            category: entry.category,
            nodeCount: conceptIndex[entry.id]?.length ?? 0,
            ...(entry.isPopular ? { isPopular: true } : {}),
            ...(entry.isNew ? { isNew: true } : {}),
          })),
        },
        null,
        2
      ),
    };
  }

  // Resolve target roadmaps if roadmapId was provided
  let candidateRoadmaps = catalog;
  if (roadmapIdInput) {
    const exact = catalogById.get(roadmapIdInput.toLowerCase());
    if (exact) {
      candidateRoadmaps = [exact];
    } else {
      const roadmapNorm = normalizeText(roadmapIdInput);
      candidateRoadmaps = catalog.filter(
        (entry) =>
          normalizeText(entry.id).includes(roadmapNorm) ||
          normalizeText(entry.title).includes(roadmapNorm)
      );
    }
  }

  interface ScoredNodeMatch {
    roadmap: RoadmapCatalogEntry;
    nodes: ConceptIndexTuple[];
    index: number;
    score: number;
  }

  const scoredMatches: ScoredNodeMatch[] = [];
  const queryNorm = topic ? normalizeText(topic) : "";
  const queryTokens = topic ? tokenize(topic) : [];
  const nodeIdNorm = nodeIdInput ? nodeIdInput.toLowerCase() : undefined;

  for (const roadmap of candidateRoadmaps) {
    const nodes = conceptIndex[roadmap.id];
    if (!nodes || nodes.length === 0) {
      continue;
    }

    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      if (!node) continue;
      const [nodeId] = node;

      let score = 0;
      if (nodeIdNorm) {
        if (nodeId.toLowerCase() === nodeIdNorm) {
          score += 200;
        } else if (nodeId.toLowerCase().includes(nodeIdNorm)) {
          score += 80;
        }
      }

      if (queryNorm) {
        score += scoreRoadmapNodeMatch(queryNorm, queryTokens, roadmap, node);
      } else if (!nodeIdNorm && roadmapIdInput) {
        // Browsing a specific roadmap without a topic: preserve curriculum order
        score = Math.max(1, 1000 - i);
      }

      if (score > 0) {
        scoredMatches.push({ roadmap, nodes, index: i, score });
      }
    }
  }

  scoredMatches.sort((a, b) => b.score - a.score);

  // Deduplicate by roadmapId+nodeId and cap to limit
  const topMatches: ScoredNodeMatch[] = [];
  const seenKeys = new Set<string>();
  for (const match of scoredMatches) {
    const node = match.nodes[match.index];
    if (!node) continue;
    const key = `${match.roadmap.id}::${node[0]}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    topMatches.push(match);
    if (topMatches.length >= limit) break;
  }

  // Also collect matching roadmaps even if node matching was sparse
  const matchedRoadmapsMap = new Map<string, RoadmapCatalogEntry>();
  for (const match of topMatches) {
    matchedRoadmapsMap.set(match.roadmap.id, match.roadmap);
  }
  if (queryNorm) {
    for (const roadmap of candidateRoadmaps) {
      if (
        normalizeText(roadmap.title).includes(queryNorm) ||
        normalizeText(roadmap.id).includes(queryNorm)
      ) {
        matchedRoadmapsMap.set(roadmap.id, roadmap);
      }
    }
  }

  const matchedRoadmaps = Array.from(matchedRoadmapsMap.values()).slice(0, 6);
  for (const roadmap of matchedRoadmaps.slice(0, 3)) {
    lookupTrace.push(`Inspecting roadmap: ${roadmap.title} (${roadmap.id})`);
  }

  const serializedNodes = topMatches.map((match) => {
    const node = match.nodes[match.index]!;
    const [nodeId, nodeTitle, stageContext] = node;
    const previousNodes = match.nodes
      .slice(Math.max(0, match.index - 2), match.index)
      .map(([id, title, stage]) => ({
        nodeId: id,
        nodeTitle: title,
        stageContext: stage,
      }));
    const nextNodes = match.nodes
      .slice(match.index + 1, match.index + 3)
      .map(([id, title, stage]) => ({
        nodeId: id,
        nodeTitle: title,
        stageContext: stage,
      }));
    const sameStageSiblings = match.nodes
      .filter(([id, , stage]) => stage === stageContext && id !== nodeId)
      .slice(0, 3)
      .map(([id, title]) => ({ nodeId: id, nodeTitle: title }));

    const guide = includeGuide ? loadNodeGuidesForRoadmap(match.roadmap.id)[nodeId] : undefined;

    return {
      roadmapId: match.roadmap.id,
      roadmapTitle: match.roadmap.title,
      roadmapCategory: match.roadmap.category,
      nodeId,
      nodeTitle,
      stageContext,
      previousNodes,
      nextNodes,
      sameStageSiblings,
      ...(guide
        ? {
            guide: {
              description: guide.description,
              resources: guide.resources.slice(0, 5),
            },
          }
        : {}),
    };
  });

  for (const node of serializedNodes.slice(0, 3)) {
    lookupTrace.push(
      `Reading node: ${node.nodeTitle} (${node.nodeId}), stage context: ${node.stageContext}`
    );
  }

  const found = serializedNodes.length > 0 || matchedRoadmaps.length > 0;
  return {
    content: JSON.stringify(
      {
        found,
        query: {
          ...(topic ? { topic } : {}),
          ...(roadmapIdInput ? { roadmapId: roadmapIdInput } : {}),
          ...(nodeIdInput ? { nodeId: nodeIdInput } : {}),
        },
        lookupTrace,
        matchedRoadmaps: matchedRoadmaps.map((entry) => ({
          roadmapId: entry.id,
          roadmapTitle: entry.title,
          category: entry.category,
          nodeCount: conceptIndex[entry.id]?.length ?? 0,
        })),
        matchedNodes: serializedNodes,
        ...(!found
          ? {
              note: "No matching roadmap or node was found in Sara's curated Roadmaps catalog. Answer directly from technical knowledge without fabricating a roadmapId or nodeId.",
            }
          : {}),
      },
      null,
      2
    ),
  };
}

function compactModelSummary(model: BenchmarkModelRecord) {
  const nonNullQuality: Record<string, number> = {};
  for (const [key, value] of Object.entries(model.quality)) {
    if (typeof value === "number" && Number.isFinite(value)) {
      nonNullQuality[key] = value;
    }
  }

  return {
    modelId: model.id,
    modelName: model.name,
    creator: model.creator,
    creatorDisplayName: model.creatorDisplayName,
    releaseDate: model.releaseDate,
    weightsType: model.weightsType,
    contextWindowTokens: model.contextWindowTokens,
    maxOutputTokens: model.maxOutputTokens,
    ...(model.totalParametersB !== undefined ? { totalParametersB: model.totalParametersB } : {}),
    ...(model.activeParametersB !== undefined
      ? { activeParametersB: model.activeParametersB }
      : {}),
    isReasoningModel: model.isReasoningModel,
    reasoningType: model.reasoningType,
    modalities: model.modalities,
    quality: nonNullQuality,
    performance: {
      outputSpeedTokensPerSec: model.performance.outputSpeedTokensPerSec,
      ttftSeconds: model.performance.ttftSeconds,
      ...(model.performance.timeToFirstAnswerTokenSeconds !== undefined
        ? {
            timeToFirstAnswerTokenSeconds: model.performance.timeToFirstAnswerTokenSeconds,
          }
        : {}),
      endToEnd500TokensSec: model.performance.endToEnd500TokensSec,
      ...(model.performance.timePerTaskMinutes !== undefined
        ? { timePerTaskMinutes: model.performance.timePerTaskMinutes }
        : {}),
      ...(model.performance.endpointErrorRatePercent !== undefined
        ? {
            endpointErrorRatePercent: model.performance.endpointErrorRatePercent,
          }
        : {}),
      ...(model.performance.reasoningDurationMedianSec !== undefined
        ? {
            reasoningDurationMedianSec: model.performance.reasoningDurationMedianSec,
          }
        : {}),
    },
    pricing: {
      blendedPricePer1M: model.pricing.blendedPricePer1M,
      inputPricePer1M: model.pricing.inputPricePer1M,
      outputPricePer1M: model.pricing.outputPricePer1M,
      cacheHitPricePer1M: model.pricing.cacheHitPricePer1M,
      costPerTaskUsd: model.pricing.costPerTaskUsd,
      pricingAvailable: model.pricingAvailable !== false,
    },
    summary: model.summary,
    tags: model.tags,
    ...(model.officialUrl ? { officialUrl: model.officialUrl } : {}),
  };
}

function scoreModelMatch(
  queryNorm: string,
  queryTokens: string[],
  model: BenchmarkModelRecord
): number {
  const idNorm = normalizeText(model.id);
  const nameNorm = normalizeText(model.name);
  const creatorNorm = normalizeText(model.creatorDisplayName);
  const creatorKeyNorm = normalizeText(model.creator);
  const tagsNorm = normalizeText(model.tags.join(" "));

  let score = 0;

  if (idNorm === queryNorm || nameNorm === queryNorm) {
    score += 150;
  } else if (nameNorm.startsWith(queryNorm) || idNorm.startsWith(queryNorm)) {
    score += 100;
  } else if (nameNorm.includes(queryNorm) || idNorm.includes(queryNorm)) {
    score += 75;
  }

  if (creatorNorm === queryNorm || creatorKeyNorm === queryNorm) {
    score += 60;
  } else if (creatorNorm.includes(queryNorm) || creatorKeyNorm.includes(queryNorm)) {
    score += 30;
  }

  if (queryTokens.length > 0) {
    let matchedTokens = 0;
    let matchedNameTokens = 0;
    for (const token of queryTokens) {
      if (nameNorm.includes(token) || idNorm.includes(token)) {
        matchedTokens += 1;
        matchedNameTokens += 1;
      } else if (
        creatorNorm.includes(token) ||
        creatorKeyNorm.includes(token) ||
        tagsNorm.includes(token)
      ) {
        matchedTokens += 1;
      }
    }
    score += matchedNameTokens * 22;
    score += (matchedTokens - matchedNameTokens) * 9;
    if (matchedTokens === queryTokens.length) {
      score += 30;
    }
  }

  return score;
}

function scoreEvaluationMatch(
  queryNorm: string,
  queryTokens: string[],
  evaluation: BenchmarkEvaluationRecord
): number {
  const idNorm = normalizeText(evaluation.id);
  const nameNorm = normalizeText(evaluation.name);
  const categoryNorm = normalizeText(evaluation.category);
  const subtitleNorm = normalizeText(evaluation.subtitle);

  let score = 0;
  if (idNorm === queryNorm || nameNorm === queryNorm) {
    score += 150;
  } else if (nameNorm.includes(queryNorm) || idNorm.includes(queryNorm)) {
    score += 80;
  } else if (categoryNorm.includes(queryNorm) || subtitleNorm.includes(queryNorm)) {
    score += 30;
  }

  if (queryTokens.length > 0) {
    let matched = 0;
    for (const token of queryTokens) {
      if (nameNorm.includes(token) || idNorm.includes(token) || categoryNorm.includes(token)) {
        matched += 1;
      }
    }
    score += matched * 18;
    if (matched === queryTokens.length && queryTokens.length >= 2) {
      score += 25;
    }
  }

  return score;
}

function getSortMetricValue(model: BenchmarkModelRecord, sortBy: string): number | null {
  switch (sortBy) {
    case "intelligenceIndex":
      return typeof model.quality.intelligenceIndex === "number"
        ? model.quality.intelligenceIndex
        : null;
    case "blendedPricePer1M":
      return model.pricingAvailable === false ? null : model.pricing.blendedPricePer1M;
    case "outputSpeed":
      return model.performance.outputSpeedTokensPerSec?.median ?? null;
    case "ttft":
      return model.performance.ttftSeconds?.median ?? null;
    case "contextWindow":
      return model.contextWindowTokens;
    case "releaseDate": {
      const parsed = Date.parse(model.releaseDate);
      return Number.isFinite(parsed) ? parsed : null;
    }
    default:
      return null;
  }
}

export function executeLookupBenchmarkData(
  input: Record<string, unknown>
): KnowledgeGroundingToolResult {
  const snapshot = loadBenchmarkSnapshot();
  const query = asTrimmedString(input.query) ?? asTrimmedString(input.model);
  const modelIdInput = asTrimmedString(input.modelId);
  const modelIdsInput = asStringArray(input.modelIds);
  const creatorInput = asTrimmedString(input.creator);
  const evaluationIdInput =
    asTrimmedString(input.evaluationId) ?? asTrimmedString(input.evaluation);
  const sortByInput = asTrimmedString(input.sortBy);
  const limit = asBoundedInteger(input.limit, 8, 1, 20);

  const queryLower = (query ?? "").toLowerCase();
  const wantsCodingAgents =
    input.includeCodingAgents === true ||
    /coding[\s-]*agent|terminal[\s-]*bench|frontier[\s-]*code|swe[\s-]*atlas|claude code|codex|opencode|harness/i.test(
      `${query ?? ""} ${evaluationIdInput ?? ""}`
    );

  const lookupTrace: string[] = [];
  const intentLabel =
    modelIdInput ??
    (modelIdsInput.length > 0 ? modelIdsInput.join(", ") : undefined) ??
    evaluationIdInput ??
    query ??
    creatorInput ??
    sortByInput ??
    "overview";
  lookupTrace.push(`Accessing Benchmarks dataset for "${intentLabel}"`);

  let filteredModels = snapshot.models;
  if (creatorInput) {
    const creatorNorm = normalizeText(creatorInput);
    filteredModels = filteredModels.filter(
      (model) =>
        normalizeText(model.creator) === creatorNorm ||
        normalizeText(model.creatorDisplayName).includes(creatorNorm)
    );
  }

  // 1. Resolve explicit modelId / modelIds
  const explicitModels: BenchmarkModelRecord[] = [];
  const requestedModelQueries = [...(modelIdInput ? [modelIdInput] : []), ...modelIdsInput];
  const seenModelIds = new Set<string>();

  for (const rawTarget of requestedModelQueries) {
    const targetNorm = normalizeText(rawTarget);
    const exact = snapshot.models.find(
      (m) => normalizeText(m.id) === targetNorm || normalizeText(m.name) === targetNorm
    );
    if (exact && !seenModelIds.has(exact.id)) {
      seenModelIds.add(exact.id);
      explicitModels.push(exact);
      continue;
    }
    const tokens = tokenize(rawTarget);
    const best = snapshot.models
      .map((model) => ({
        model,
        score: scoreModelMatch(targetNorm, tokens, model),
      }))
      .filter((entry) => entry.score >= 30)
      .sort((a, b) => b.score - a.score)[0];
    if (best && !seenModelIds.has(best.model.id)) {
      seenModelIds.add(best.model.id);
      explicitModels.push(best.model);
    }
  }

  // 2. Match models by query or sortBy
  let matchedModels: BenchmarkModelRecord[] = [...explicitModels];
  if (query && explicitModels.length === 0) {
    const queryNorm = normalizeText(query);
    const queryTokens = tokenize(query);
    const scored = filteredModels
      .map((model) => ({
        model,
        score: scoreModelMatch(queryNorm, queryTokens, model),
      }))
      .filter((entry) => entry.score >= 22)
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        const idxA =
          typeof a.model.quality.intelligenceIndex === "number"
            ? a.model.quality.intelligenceIndex
            : -1;
        const idxB =
          typeof b.model.quality.intelligenceIndex === "number"
            ? b.model.quality.intelligenceIndex
            : -1;
        return idxB - idxA;
      });
    matchedModels = scored.slice(0, limit).map((entry) => entry.model);
  } else if (
    matchedModels.length === 0 &&
    (sortByInput || creatorInput || (!evaluationIdInput && !wantsCodingAgents))
  ) {
    const effectiveSort = sortByInput ?? "intelligenceIndex";
    const ascending = effectiveSort === "blendedPricePer1M" || effectiveSort === "ttft";
    matchedModels = filteredModels
      .map((model) => ({
        model,
        metric: getSortMetricValue(model, effectiveSort),
      }))
      .filter(
        (entry): entry is { model: BenchmarkModelRecord; metric: number } => entry.metric !== null
      )
      .sort((a, b) => (ascending ? a.metric - b.metric : b.metric - a.metric))
      .slice(0, limit)
      .map((entry) => entry.model);
  }

  // 3. Match evaluations
  let matchedEvaluations: BenchmarkEvaluationRecord[] = [];
  if (evaluationIdInput) {
    const evalNorm = normalizeText(evaluationIdInput);
    const evalTokens = tokenize(evaluationIdInput);
    matchedEvaluations = snapshot.evaluations
      .map((evaluation) => ({
        evaluation,
        score: scoreEvaluationMatch(evalNorm, evalTokens, evaluation),
      }))
      .filter((entry) => entry.score >= 20)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map((entry) => entry.evaluation);
  } else if (query) {
    const queryNorm = normalizeText(query);
    const queryTokens = tokenize(query);
    matchedEvaluations = snapshot.evaluations
      .map((evaluation) => ({
        evaluation,
        score: scoreEvaluationMatch(queryNorm, queryTokens, evaluation),
      }))
      .filter((entry) => entry.score >= 40)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map((entry) => entry.evaluation);
  }

  // 4. Match coding-agent benchmarks when relevant
  let matchedCodingAgents: CodingAgentBenchmarkRow[] = [];
  if (wantsCodingAgents) {
    const queryTokens = query ? tokenize(query) : [];
    const filtered =
      queryTokens.length > 0
        ? snapshot.codingAgentResults.filter((row) => {
            const haystack = normalizeText(`${row.agent} ${row.model} ${row.effort} ${row.id}`);
            return queryTokens.some((token) => haystack.includes(token));
          })
        : snapshot.codingAgentResults;
    const pool = filtered.length > 0 ? filtered : snapshot.codingAgentResults;
    matchedCodingAgents = [...pool].sort((a, b) => b.indexScore - a.indexScore).slice(0, limit);
  }

  for (const model of matchedModels.slice(0, 4)) {
    lookupTrace.push(`Inspecting model record: ${model.name} (${model.id})`);
  }
  for (const evaluation of matchedEvaluations.slice(0, 3)) {
    lookupTrace.push(`Inspecting evaluation: ${evaluation.name} (${evaluation.id})`);
  }
  if (matchedCodingAgents.length > 0) {
    lookupTrace.push(
      `Inspecting evaluation: Artificial Analysis Coding Agent Benchmarks (coding-agent-benchmarks)`
    );
  }

  const found =
    matchedModels.length > 0 || matchedEvaluations.length > 0 || matchedCodingAgents.length > 0;

  return {
    content: JSON.stringify(
      {
        found,
        query: {
          ...(query ? { query } : {}),
          ...(modelIdInput ? { modelId: modelIdInput } : {}),
          ...(modelIdsInput.length > 0 ? { modelIds: modelIdsInput } : {}),
          ...(creatorInput ? { creator: creatorInput } : {}),
          ...(evaluationIdInput ? { evaluationId: evaluationIdInput } : {}),
          ...(sortByInput ? { sortBy: sortByInput } : {}),
        },
        lookupTrace,
        datasetSummary: {
          totalModels: snapshot.models.length,
          totalEvaluations: snapshot.evaluations.length,
          totalCodingAgentRows: snapshot.codingAgentResults.length,
          availableEvaluationIds: snapshot.evaluations.map((e) => e.id),
        },
        models: matchedModels.map(compactModelSummary),
        evaluations: matchedEvaluations.map((evaluation) => ({
          evaluationId: evaluation.id,
          evaluationName: evaluation.name,
          category: evaluation.category,
          subtitle: evaluation.subtitle,
          unit: evaluation.unit,
          ...(evaluation.sourceUrl ? { sourceUrl: evaluation.sourceUrl } : {}),
          topResults: evaluation.results.slice(0, limit),
        })),
        ...(matchedCodingAgents.length > 0 ? { codingAgentBenchmarks: matchedCodingAgents } : {}),
        ...(!found
          ? {
              absentNote:
                "No matching model, evaluation, or coding-agent benchmark record was found in Sara's curated Benchmarks dataset. State clearly that it is absent from the Benchmarks dataset and do not fabricate scores or pricing.",
            }
          : {}),
        ...(queryLower.includes("cheapest") || queryLower.includes("fastest")
          ? {
              hint: "Use sortBy='blendedPricePer1M' for pricing rankings or sortBy='outputSpeed' / 'ttft' for speed rankings.",
            }
          : {}),
      },
      null,
      2
    ),
  };
}

/**
 * How the knowledge tools announce themselves in activity rows and thoughts (see toolTrace.ts).
 * Their outputs carry a `lookupTrace`, which the result trace shows as is.
 */
export interface OpenWorkspacePanelToolResult extends KnowledgeGroundingToolResult {
  workspacePanel?: WorkspacePanelPayload;
}

function resolveRoadmapCatalogEntry(rawIdOrName: string): RoadmapCatalogEntry | undefined {
  const trimmed = rawIdOrName.trim();
  if (!trimmed) return undefined;
  const catalog = loadRoadmapCatalog();
  const lower = trimmed.toLowerCase();
  const normalized = normalizeText(trimmed);
  const stripped = normalized
    .replace(/\b(roadmap|learning path|path|track|guide|developer)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const candidates = stripped && stripped !== normalized ? [normalized, stripped] : [normalized];

  for (const cand of candidates) {
    const slug = cand.replace(/\s+/g, "-");
    const exact =
      catalog.find(
        (entry) => entry.id.toLowerCase() === lower || entry.id.toLowerCase() === slug
      ) ??
      catalog.find(
        (entry) =>
          entry.id.toLowerCase() === `skill-${slug}` ||
          entry.id.toLowerCase() === `role-${slug}` ||
          entry.id.toLowerCase() === `best-practice-${slug}`
      ) ??
      catalog.find((entry) => normalizeText(entry.title) === cand) ??
      catalog.find(
        (entry) => normalizeText(entry.id) === cand || normalizeText(entry.title).includes(cand)
      );
    if (exact) return exact;
  }

  return [...catalog]
    .sort((a, b) => normalizeText(b.title).length - normalizeText(a.title).length)
    .find((entry) => {
      const titleNorm = normalizeText(entry.title);
      return titleNorm.length >= 2 && normalized.includes(titleNorm);
    });
}

function resolveNodeIdInRoadmap(
  tuples: readonly ConceptIndexTuple[],
  rawNodeIdOrTitle: string
): string | undefined {
  const trimmed = rawNodeIdOrTitle.trim();
  if (!trimmed) return undefined;
  const lower = trimmed.toLowerCase();
  const normalized = normalizeText(trimmed);
  const match =
    tuples.find(([id]) => id.toLowerCase() === lower) ??
    tuples.find(([, title]) => normalizeText(title) === normalized);
  return match?.[0];
}

function resolveBenchmarkModelId(
  models: readonly BenchmarkModelRecord[],
  rawIdOrName: string
): string | undefined {
  const trimmed = rawIdOrName.trim();
  if (!trimmed) return undefined;
  const lower = trimmed.toLowerCase();
  const normalized = normalizeText(trimmed);
  const exact =
    models.find((m) => m.id.toLowerCase() === lower) ??
    models.find((m) => normalizeText(m.name) === normalized);
  if (exact) return exact.id;

  const tokens = tokenize(trimmed);
  let best: { id: string; score: number } | undefined;
  for (const model of models) {
    const score = scoreModelMatch(normalized, tokens, model);
    if (score >= 45 && (!best || score > best.score)) {
      best = { id: model.id, score };
    }
  }
  return best?.id;
}

function resolveBenchmarkEvaluation(
  evaluations: readonly BenchmarkEvaluationRecord[],
  rawIdOrName: string
): BenchmarkEvaluationRecord | undefined {
  const trimmed = rawIdOrName.trim();
  if (!trimmed) return undefined;
  const lower = trimmed.toLowerCase();
  const normalized = normalizeText(trimmed);
  const exact =
    evaluations.find((ev) => ev.id.toLowerCase() === lower) ??
    evaluations.find((ev) => normalizeText(ev.name) === normalized);
  if (exact) return exact;

  const tokens = tokenize(trimmed);
  let best: { evaluation: BenchmarkEvaluationRecord; score: number } | undefined;
  for (const evaluation of evaluations) {
    const score = scoreEvaluationMatch(normalized, tokens, evaluation);
    if (score >= 45 && (!best || score > best.score)) {
      best = { evaluation, score };
    }
  }
  return best?.evaluation;
}

export function executeOpenWorkspacePanel(
  input: Record<string, unknown>
): OpenWorkspacePanelToolResult {
  const kind = asTrimmedString(input.kind);
  const customTitle = asTrimmedString(input.title);

  if (kind === "roadmap") {
    const rawRoadmapId = asTrimmedString(input.roadmapId);
    if (!rawRoadmapId) {
      return {
        content: JSON.stringify({
          error: "roadmapId is required when kind is 'roadmap'.",
        }),
        isError: true,
      };
    }
    const entry = resolveRoadmapCatalogEntry(rawRoadmapId);
    if (!entry) {
      return {
        content: JSON.stringify({
          error: `Roadmap '${rawRoadmapId}' was not found in the Roadmaps catalog.`,
        }),
        isError: true,
      };
    }
    const conceptIndex = loadConceptIndex();
    const tuples = conceptIndex[entry.id] ?? [];
    const rawFocusNodeId = asTrimmedString(input.focusNodeId);
    const resolvedFocusNodeId = rawFocusNodeId
      ? resolveNodeIdInRoadmap(tuples, rawFocusNodeId)
      : undefined;

    const candidate = {
      kind: "roadmap" as const,
      roadmapId: entry.id,
      ...(resolvedFocusNodeId ? { focusNodeId: resolvedFocusNodeId } : {}),
      title: customTitle ?? entry.title,
    };
    const parsed = WorkspacePanelPayloadSchema.safeParse(candidate);
    if (!parsed.success) {
      return {
        content: JSON.stringify({ error: "Invalid roadmap workspace panel payload." }),
        isError: true,
      };
    }
    return {
      content: JSON.stringify({
        opened: true,
        panel: parsed.data,
        note: "Interactive roadmap opened in the right-side workspace panel. Keep your left-side chat reply concise and oriented around this roadmap.",
      }),
      workspacePanel: parsed.data,
    };
  }

  if (kind === "roadmap_nodes") {
    const rawRoadmapId = asTrimmedString(input.roadmapId);
    const resolvedEntry = rawRoadmapId ? resolveRoadmapCatalogEntry(rawRoadmapId) : undefined;
    const conceptIndex = loadConceptIndex();
    const rawNodeIds = asStringArray(input.nodeIds);
    const reason = asTrimmedString(input.reason);

    const resolvedNodeIds: string[] = [];
    const seen = new Set<string>();
    let inferredRoadmapId = resolvedEntry?.id;

    const searchRoadmaps: Array<[string, readonly ConceptIndexTuple[]]> = resolvedEntry
      ? [[resolvedEntry.id, conceptIndex[resolvedEntry.id] ?? []]]
      : Object.entries(conceptIndex);

    for (const rawNode of rawNodeIds) {
      for (const [rmId, tuples] of searchRoadmaps) {
        const matchId = resolveNodeIdInRoadmap(tuples, rawNode);
        if (matchId) {
          if (!seen.has(matchId)) {
            seen.add(matchId);
            resolvedNodeIds.push(matchId);
          }
          if (!inferredRoadmapId) inferredRoadmapId = rmId;
          break;
        }
      }
      if (resolvedNodeIds.length >= 40) break;
    }

    if (resolvedNodeIds.length === 0) {
      return {
        content: JSON.stringify({
          error:
            "None of the provided nodeIds matched Sara's Roadmaps catalog. Call lookup_roadmap_node first to obtain verified nodeIds.",
        }),
        isError: true,
      };
    }

    const catalogEntry = inferredRoadmapId
      ? loadRoadmapCatalog().find((e) => e.id === inferredRoadmapId)
      : undefined;
    const candidate = {
      kind: "roadmap_nodes" as const,
      ...(inferredRoadmapId ? { roadmapId: inferredRoadmapId } : {}),
      title:
        customTitle ??
        (catalogEntry ? `${catalogEntry.title} — Focused Path` : "Focused Learning Path"),
      nodeIds: resolvedNodeIds,
      ...(reason ? { reason } : {}),
    };
    const parsed = WorkspacePanelPayloadSchema.safeParse(candidate);
    if (!parsed.success) {
      return {
        content: JSON.stringify({ error: "Invalid roadmap_nodes workspace panel payload." }),
        isError: true,
      };
    }
    return {
      content: JSON.stringify({
        opened: true,
        panel: parsed.data,
        note: "Focused roadmap node slice opened in the right-side workspace panel. Keep your left-side chat reply concise and avoid repeating the full node list verbatim.",
      }),
      workspacePanel: parsed.data,
    };
  }

  if (kind === "benchmark") {
    const snapshot = loadBenchmarkSnapshot();
    const rawModelIds = asStringArray(input.modelIds);
    const resolvedModelIds: string[] = [];
    const seenModels = new Set<string>();
    for (const raw of rawModelIds) {
      const matchId = resolveBenchmarkModelId(snapshot.models, raw);
      if (matchId && !seenModels.has(matchId)) {
        seenModels.add(matchId);
        resolvedModelIds.push(matchId);
      }
      if (resolvedModelIds.length >= 12) break;
    }

    const rawEvaluationId = asTrimmedString(input.evaluationId);
    const resolvedEval = rawEvaluationId
      ? resolveBenchmarkEvaluation(snapshot.evaluations, rawEvaluationId)
      : undefined;

    if (resolvedModelIds.length === 0 && !resolvedEval) {
      return {
        content: JSON.stringify({
          error:
            "Provide at least one verified modelId (in modelIds) or evaluationId. Call lookup_benchmark_data first to verify IDs.",
        }),
        isError: true,
      };
    }

    const candidate = {
      kind: "benchmark" as const,
      ...(resolvedModelIds.length > 0 ? { modelIds: resolvedModelIds } : {}),
      ...(resolvedEval ? { evaluationId: resolvedEval.id } : {}),
      title:
        customTitle ??
        (resolvedEval
          ? resolvedEval.name
          : resolvedModelIds.length > 1
            ? "Model Comparison"
            : "Benchmark Overview"),
    };
    const parsed = WorkspacePanelPayloadSchema.safeParse(candidate);
    if (!parsed.success) {
      return {
        content: JSON.stringify({ error: "Invalid benchmark workspace panel payload." }),
        isError: true,
      };
    }
    return {
      content: JSON.stringify({
        opened: true,
        panel: parsed.data,
        note: "Interactive benchmark view opened in the right-side workspace panel. Keep your left-side chat reply concise and highlight key trade-offs.",
      }),
      workspacePanel: parsed.data,
    };
  }

  return {
    content: JSON.stringify({
      error: "Unsupported kind. Use 'roadmap', 'roadmap_nodes', or 'benchmark'.",
    }),
    isError: true,
  };
}

export const KNOWLEDGE_GROUNDING_TOOL_TRACE_SPECS: ReadonlyArray<readonly [string, ToolTraceSpec]> =
  [
    [
      LOOKUP_ROADMAP_NODE_TOOL_NAME,
      {
        domain: "Roadmaps",
        action: "Looking up",
        targetKeys: ["topic", "query", "nodeId", "roadmapId"],
        trusted: true,
      },
    ],
    [
      LOOKUP_BENCHMARK_DATA_TOOL_NAME,
      {
        domain: "Benchmarks",
        action: "Looking up",
        targetKeys: ["modelId", "evaluationId", "query", "creator", "modelIds"],
        trusted: true,
      },
    ],
    [
      OPEN_WORKSPACE_PANEL_TOOL_NAME,
      {
        domain: "Workspace",
        action: "Opening",
        targetKeys: ["title", "roadmapId", "evaluationId", "kind"],
        trusted: true,
      },
    ],
  ];

export const LOOKUP_ROADMAP_NODE_TOOL_DEFINITION = {
  name: LOOKUP_ROADMAP_NODE_TOOL_NAME,
  description:
    "Query Sara's curated Roadmaps knowledge base (95 structured learning roadmaps, topic nodes, stage contexts, prerequisites/unlocks, and node guides). Call this FIRST whenever the user asks to explain a technical concept, skill, tool, architecture, or learning topic—or asks what to learn next.",
  input_schema: {
    type: "object",
    properties: {
      topic: {
        type: "string",
        description:
          "Technical concept, skill, tool, architecture, or learning topic to look up (e.g., 'React hooks', 'Docker', 'RAG', 'System Design', 'Kubernetes').",
      },
      roadmapId: {
        type: "string",
        description:
          "Optional roadmap ID to narrow the search or inspect a roadmap directly (e.g., 'frontend', 'backend', 'ai-engineer', 'devops').",
      },
      nodeId: {
        type: "string",
        description: "Optional exact node ID within a roadmap to inspect directly.",
      },
      includeGuide: {
        type: "boolean",
        description:
          "Include curated node guide descriptions and learning resources for matched nodes (default: true).",
      },
      limit: {
        type: "integer",
        description: "Maximum number of matched nodes to return (1-15, default: 6).",
      },
    },
    additionalProperties: false,
  },
  execute(input: Record<string, unknown>): KnowledgeGroundingToolResult {
    return executeLookupRoadmapNode(input);
  },
} as const;

export const LOOKUP_BENCHMARK_DATA_TOOL_DEFINITION = {
  name: LOOKUP_BENCHMARK_DATA_TOOL_NAME,
  description:
    "Query Sara's curated AI Benchmarks dataset (338+ AI models with specs, pricing, context windows, throughput/TTFT, 23 evaluation leaderboards, and Artificial Analysis coding-agent benchmarks). Call this FIRST whenever the user asks about any AI model, recent release, effort tier, creator, pricing, speed, evaluation score, or model comparison.",
  input_schema: {
    type: "object",
    properties: {
      query: {
        type: "string",
        description:
          "Model name, creator, evaluation name, or topic (e.g., 'Claude Opus 5.5', 'GPT-6.3 Astra', 'Gemini 4', 'SWE-bench', 'coding agent').",
      },
      modelId: {
        type: "string",
        description: "Optional exact model ID to inspect.",
      },
      modelIds: {
        type: "array",
        items: { type: "string" },
        description: "Optional list of model IDs or model names to compare side-by-side.",
      },
      creator: {
        type: "string",
        description:
          "Optional creator filter (e.g., 'anthropic', 'openai', 'google', 'deepseek', 'meta').",
      },
      evaluationId: {
        type: "string",
        description:
          "Optional evaluation ID or name to inspect a leaderboard (e.g., 'intelligence-index', 'swe-bench-verified', 'gpqa-diamond', 'terminal-bench-40').",
      },
      includeCodingAgents: {
        type: "boolean",
        description:
          "Include Artificial Analysis coding-agent benchmark rows (auto-enabled for coding-agent queries).",
      },
      sortBy: {
        type: "string",
        enum: [
          "intelligenceIndex",
          "blendedPricePer1M",
          "outputSpeed",
          "ttft",
          "contextWindow",
          "releaseDate",
        ],
        description: "Optional ranking metric for leaderboard queries.",
      },
      limit: {
        type: "integer",
        description: "Maximum number of models or leaderboard rows to return (1-20, default: 8).",
      },
    },
    additionalProperties: false,
  },
  execute(input: Record<string, unknown>): KnowledgeGroundingToolResult {
    return executeLookupBenchmarkData(input);
  },
} as const;

export const OPEN_WORKSPACE_PANEL_TOOL_DEFINITION = {
  name: OPEN_WORKSPACE_PANEL_TOOL_NAME,
  description:
    "Open an interactive Roadmap (full roadmap or focused node slice) or AI Benchmarks view in the resizable right-side workspace panel beside the chat. Use after lookup_roadmap_node or lookup_benchmark_data with verified IDs: use kind='roadmap' when the learner wants to learn a broad skill/role or asks where to start (e.g., 'I want to learn JS, where do I start?'), kind='roadmap_nodes' when they ask what prerequisites/nodes are needed for a specific topic, and kind='benchmark' when comparing AI models or inspecting an evaluation leaderboard. Keep the left chat reply concise once opened.",
  input_schema: {
    type: "object",
    properties: {
      kind: {
        type: "string",
        enum: ["roadmap", "roadmap_nodes", "benchmark"],
        description: "Workspace panel view kind to open beside the chat.",
      },
      roadmapId: {
        type: "string",
        description:
          "Verified roadmap ID (e.g., 'skill-javascript', 'frontend', 'backend', 'ai-engineer'). Required for kind='roadmap'; optional for kind='roadmap_nodes'.",
      },
      focusNodeId: {
        type: "string",
        description: "Optional node ID to highlight/scroll to when kind='roadmap'.",
      },
      nodeIds: {
        type: "array",
        items: { type: "string" },
        description:
          "Verified node IDs in prerequisite -> target -> next-unlock order for kind='roadmap_nodes'.",
      },
      reason: {
        type: "string",
        description:
          "Short explanation of why these nodes were selected (for kind='roadmap_nodes').",
      },
      modelIds: {
        type: "array",
        items: { type: "string" },
        description: "Verified benchmark model IDs to compare side-by-side when kind='benchmark'.",
      },
      evaluationId: {
        type: "string",
        description:
          "Verified benchmark evaluation ID to show a leaderboard slice when kind='benchmark'.",
      },
      title: {
        type: "string",
        description: "Optional concise header title for the right-side workspace panel.",
      },
    },
    required: ["kind"],
    additionalProperties: false,
  },
  execute(input: Record<string, unknown>): OpenWorkspacePanelToolResult {
    return executeOpenWorkspacePanel(input);
  },
} as const;
