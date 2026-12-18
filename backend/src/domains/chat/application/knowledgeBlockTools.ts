import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  KnowledgeBlockPayloadSchema,
  type BenchmarkBoardView,
  type KnowledgeBlockPayload,
  type KnowledgeBlockPlacement,
} from "@charan-interiors/contracts";

export const EMBED_KNOWLEDGE_BLOCK_TOOL_NAME = "embed_knowledge_block" as const;

export interface EmbedKnowledgeBlockToolResult {
  content: string;
  isError?: boolean;
  knowledgeBlock?: KnowledgeBlockPayload;
}

interface RoadmapCatalogEntry {
  id: string;
  title: string;
  category: string;
}

interface BenchmarkModelEntry {
  id: string;
  name: string;
  creator: string;
  creatorDisplayName?: string;
}

interface BenchmarkEvaluationEntry {
  id: string;
  name: string;
  category?: string;
}

interface BenchmarkCatalogSnapshot {
  models: BenchmarkModelEntry[];
  evaluations: BenchmarkEvaluationEntry[];
  codingAgentResults?: unknown[];
  codingAgentModels?: unknown[];
}

type ConceptTuple = [string, string, string];

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const SNAPSHOT_DIR = path.join(MODULE_DIR, "knowledgeGroundingSnapshot");
const INLINE_ROADMAP_NODE_THRESHOLD = 8;

let cachedRoadmapCatalog: RoadmapCatalogEntry[] | null = null;
let cachedConceptIndex: Record<string, ConceptTuple[]> | null = null;
let cachedBenchmarkCatalog: BenchmarkCatalogSnapshot | null = null;

function loadRoadmapCatalog(): RoadmapCatalogEntry[] {
  if (cachedRoadmapCatalog) return cachedRoadmapCatalog;
  const raw = JSON.parse(
    fs.readFileSync(path.join(SNAPSHOT_DIR, "roadmapCatalog.generated.json"), "utf8")
  ) as { catalog?: RoadmapCatalogEntry[] } | RoadmapCatalogEntry[];
  cachedRoadmapCatalog = Array.isArray(raw) ? raw : (raw.catalog ?? []);
  return cachedRoadmapCatalog;
}

function loadConceptIndex(): Record<string, ConceptTuple[]> {
  if (cachedConceptIndex) return cachedConceptIndex;
  cachedConceptIndex = JSON.parse(
    fs.readFileSync(path.join(SNAPSHOT_DIR, "roadmapConceptIndex.generated.json"), "utf8")
  ) as Record<string, ConceptTuple[]>;
  return cachedConceptIndex;
}

function loadBenchmarkCatalog(): BenchmarkCatalogSnapshot {
  if (cachedBenchmarkCatalog) return cachedBenchmarkCatalog;
  cachedBenchmarkCatalog = JSON.parse(
    fs.readFileSync(path.join(SNAPSHOT_DIR, "benchmarkCatalog.generated.json"), "utf8")
  ) as BenchmarkCatalogSnapshot;
  return cachedBenchmarkCatalog;
}

function asTrimmedString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function asStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const items = value
    .map((entry) => (typeof entry === "string" ? entry.trim() : ""))
    .filter((entry) => entry.length > 0);
  return items.length > 0 ? items : undefined;
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function asPlacementOverride(value: unknown): KnowledgeBlockPlacement | undefined {
  return value === "inline" || value === "panel" ? value : undefined;
}

function resolveRoadmapEntry(
  roadmapIdOrQuery: string,
  catalog: RoadmapCatalogEntry[]
): RoadmapCatalogEntry | undefined {
  const lowered = roadmapIdOrQuery.trim().toLowerCase();
  const normalized = normalizeText(roadmapIdOrQuery);
  const stripped = normalized
    .replace(/\b(roadmap|learning path|path|track|guide|developer)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const candidates = stripped && stripped !== normalized ? [normalized, stripped] : [normalized];

  for (const cand of candidates) {
    const slug = cand.replace(/\s+/g, "-");
    const match =
      catalog.find(
        (entry) => entry.id.toLowerCase() === lowered || entry.id.toLowerCase() === slug
      ) ??
      catalog.find(
        (entry) =>
          entry.id.toLowerCase() === `skill-${slug}` ||
          entry.id.toLowerCase() === `role-${slug}` ||
          entry.id.toLowerCase() === `best-practice-${slug}`
      ) ??
      catalog.find((entry) => normalizeText(entry.title) === cand) ??
      catalog.find(
        (entry) =>
          normalizeText(entry.title).includes(cand) || normalizeText(entry.id).includes(cand)
      );
    if (match) return match;
  }

  return [...catalog]
    .sort((a, b) => normalizeText(b.title).length - normalizeText(a.title).length)
    .find((entry) => {
      const titleNorm = normalizeText(entry.title);
      return titleNorm.length >= 2 && normalized.includes(titleNorm);
    });
}

function resolveRoadmapBlock(input: Record<string, unknown>): EmbedKnowledgeBlockToolResult {
  const roadmapQuery =
    asTrimmedString(input["roadmapId"]) ?? asTrimmedString(input["roadmapQuery"]);
  if (!roadmapQuery) {
    return {
      content: JSON.stringify({
        found: false,
        kind: "roadmap_block",
        note: "Missing roadmapId or roadmapQuery. Provide a curated roadmap identifier or title.",
      }),
    };
  }

  const catalog = loadRoadmapCatalog();
  const conceptIndex = loadConceptIndex();
  const roadmap = resolveRoadmapEntry(roadmapQuery, catalog);
  if (!roadmap) {
    return {
      content: JSON.stringify({
        found: false,
        kind: "roadmap_block",
        query: { roadmapQuery },
        note: `Roadmap "${roadmapQuery}" was not found in Sara's curated Roadmaps catalog. Do not fabricate a roadmapId.`,
      }),
    };
  }

  const allNodes = conceptIndex[roadmap.id] ?? [];
  const requestedNodeIds = asStringArray(input["nodeIds"]);
  const sectionQuery = asTrimmedString(input["sectionQuery"]);
  let matchedTuples: ConceptTuple[] = [];
  let isFullRoadmap = false;

  if (requestedNodeIds && requestedNodeIds.length > 0) {
    const wanted = new Set(requestedNodeIds.map((id) => id.toLowerCase()));
    matchedTuples = allNodes.filter(([nodeId]) => wanted.has(nodeId.toLowerCase()));
    if (matchedTuples.length === 0) {
      return {
        content: JSON.stringify({
          found: false,
          kind: "roadmap_block",
          roadmapId: roadmap.id,
          roadmapTitle: roadmap.title,
          note: `None of the requested nodeIds matched nodes in "${roadmap.title}" (${roadmap.id}).`,
        }),
      };
    }
  } else if (sectionQuery) {
    const normQuery = normalizeText(sectionQuery);
    const tokens = normQuery.split(/\s+/).filter(Boolean);
    const direct = allNodes.filter(([, nodeTitle, stageContext]) => {
      const normStage = normalizeText(stageContext);
      const normTitle = normalizeText(nodeTitle);
      return (
        normStage === normQuery ||
        normTitle === normQuery ||
        normStage.includes(normQuery) ||
        normTitle.includes(normQuery)
      );
    });
    if (direct.length > 0) {
      matchedTuples = direct;
    } else if (tokens.length > 0) {
      matchedTuples = allNodes.filter(([nodeId, nodeTitle, stageContext]) => {
        const haystack = normalizeText(`${stageContext} ${nodeTitle} ${nodeId}`);
        return tokens.every((token) => haystack.includes(token));
      });
    }
    if (matchedTuples.length === 1 && allNodes.length > 1) {
      const targetTuple = matchedTuples[0]!;
      const targetStageNorm = normalizeText(targetTuple[2] || "");
      const sameStage = targetStageNorm
        ? allNodes.filter((t) => normalizeText(t[2] || "") === targetStageNorm)
        : [];
      if (sameStage.length > 1 && sameStage.length <= 24) {
        matchedTuples = sameStage;
      } else {
        const idx = allNodes.findIndex((t) => t[0] === targetTuple[0]);
        if (idx >= 0) {
          const start = Math.max(0, idx - 4);
          const end = Math.min(allNodes.length, idx + 5);
          matchedTuples = allNodes.slice(start, end);
        }
      }
    }
    if (matchedTuples.length === 0) {
      return {
        content: JSON.stringify({
          found: false,
          kind: "roadmap_block",
          roadmapId: roadmap.id,
          roadmapTitle: roadmap.title,
          sectionQuery,
          note: `No section or nodes matching "${sectionQuery}" were found in "${roadmap.title}" (${roadmap.id}).`,
        }),
      };
    }
  } else {
    matchedTuples = allNodes;
    isFullRoadmap = true;
  }

  const computedPlacement: KnowledgeBlockPlacement =
    isFullRoadmap || matchedTuples.length > INLINE_ROADMAP_NODE_THRESHOLD ? "panel" : "inline";
  const placement = asPlacementOverride(input["placement"]) ?? computedPlacement;
  const title =
    asTrimmedString(input["title"]) ??
    (sectionQuery ? `${sectionQuery} — ${roadmap.title}` : `${roadmap.title} Roadmap`);

  const candidate: Record<string, unknown> = {
    kind: "roadmap_block",
    roadmapId: roadmap.id,
    title,
    placement,
    ...(sectionQuery ? { sectionQuery } : {}),
    ...(!isFullRoadmap && matchedTuples.length <= 200
      ? { nodeIds: matchedTuples.map(([nodeId]) => nodeId) }
      : {}),
  };

  const parsed = KnowledgeBlockPayloadSchema.safeParse(candidate);
  if (!parsed.success) {
    return {
      isError: true,
      content: JSON.stringify({
        found: false,
        kind: "roadmap_block",
        note: "Constructed roadmap block failed contract validation.",
      }),
    };
  }

  return {
    knowledgeBlock: parsed.data,
    content: JSON.stringify({
      found: true,
      knowledgeBlock: parsed.data,
      resolvedNodeCount: matchedTuples.length,
      roadmapTitle: roadmap.title,
      guidance:
        parsed.data.placement === "panel"
          ? "The interactive roadmap block is now open in the right-side panel. Do NOT dump the full node list/table in chat—tell the user to check the right-side panel and give only a brief 2-3 sentence summary or starting tip."
          : "The interactive roadmap block is rendered inline in chat. Do NOT repeat all nodes in a redundant table—add only a brief 2-3 sentence summary.",
      sampleNodes: matchedTuples.slice(0, 8).map(([nodeId, nodeTitle, stageContext]) => ({
        nodeId,
        nodeTitle,
        stageContext,
      })),
    }),
  };
}

function inferBenchmarkView(input: Record<string, unknown>): BenchmarkBoardView | undefined {
  const explicit = asTrimmedString(input["view"])?.toLowerCase();
  if (
    explicit === "overview" ||
    explicit === "leaderboard" ||
    explicit === "coding_agents" ||
    explicit === "comparator" ||
    explicit === "evaluation"
  ) {
    return explicit;
  }
  if (asTrimmedString(input["evaluationId"])) return "evaluation";
  const query = normalizeText(asTrimmedString(input["query"]) ?? "");
  if (!query) return undefined;
  if (query.includes("coding agent") || query.includes("coding agents")) return "coding_agents";
  if (query.includes("leaderboard") || query.includes("ranking")) return "leaderboard";
  if (query.includes("compar")) return "comparator";
  if (
    query.includes("sara analysis") ||
    query.includes("intelligence index") ||
    query.includes("overview")
  ) {
    return "overview";
  }
  return undefined;
}

function resolveBenchmarkBoard(input: Record<string, unknown>): EmbedKnowledgeBlockToolResult {
  const snapshot = loadBenchmarkCatalog();
  const evaluationInput = asTrimmedString(input["evaluationId"]);
  const rawQuery = asTrimmedString(input["query"]);
  const requestedModels = asStringArray(input["modelIds"]);

  let view = inferBenchmarkView(input);

  let matchedEvaluation: BenchmarkEvaluationEntry | undefined;
  const evalSearch = evaluationInput ?? (view === "evaluation" ? rawQuery : undefined);
  if (evalSearch) {
    const normEval = normalizeText(evalSearch);
    matchedEvaluation =
      snapshot.evaluations.find((ev) => ev.id.toLowerCase() === evalSearch.toLowerCase()) ??
      snapshot.evaluations.find((ev) => normalizeText(ev.name) === normEval) ??
      snapshot.evaluations.find(
        (ev) => normalizeText(ev.name).includes(normEval) || normalizeText(ev.id).includes(normEval)
      );
    if (!matchedEvaluation) {
      return {
        content: JSON.stringify({
          found: false,
          kind: "benchmark_board",
          evaluationQuery: evalSearch,
          note: `Evaluation "${evalSearch}" was not found in Sara's curated Benchmarks dataset. Do not fabricate evaluation IDs.`,
        }),
      };
    }
    view = "evaluation";
  }

  let resolvedModelIds: string[] | undefined;
  if (requestedModels && requestedModels.length > 0) {
    const matched: string[] = [];
    for (const token of requestedModels) {
      const lowered = token.toLowerCase();
      const norm = normalizeText(token);
      const foundModel =
        snapshot.models.find((m) => m.id.toLowerCase() === lowered) ??
        snapshot.models.find((m) => normalizeText(m.name) === norm) ??
        snapshot.models.find((m) => normalizeText(m.name).includes(norm));
      if (foundModel && !matched.includes(foundModel.id)) {
        matched.push(foundModel.id);
      }
    }
    if (matched.length === 0) {
      return {
        content: JSON.stringify({
          found: false,
          kind: "benchmark_board",
          requestedModels,
          note: "None of the requested models were found in Sara's curated Benchmarks dataset. Do not fabricate model IDs.",
        }),
      };
    }
    resolvedModelIds = matched;
    if (!view) view = "comparator";
  }

  if (!view && rawQuery) {
    const normQuery = normalizeText(rawQuery);
    const evalFallback = snapshot.evaluations.find(
      (ev) => normalizeText(ev.id) === normQuery || normalizeText(ev.name).includes(normQuery)
    );
    if (evalFallback) {
      matchedEvaluation = evalFallback;
      view = "evaluation";
    }
  }

  if (!view) {
    return {
      content: JSON.stringify({
        found: false,
        kind: "benchmark_board",
        note: "Could not determine a curated benchmark board view. Specify view ('overview', 'leaderboard', 'coding_agents', 'comparator', or 'evaluation').",
      }),
    };
  }

  const computedPlacement: KnowledgeBlockPlacement =
    view === "evaluation" || (view === "comparator" && (resolvedModelIds?.length ?? 0) <= 2)
      ? "inline"
      : "panel";
  const placement = asPlacementOverride(input["placement"]) ?? computedPlacement;

  const defaultTitles: Record<BenchmarkBoardView, string> = {
    overview: "Sara Analysis Intelligence Index",
    leaderboard: "LLM Benchmarks Leaderboard",
    coding_agents: "Coding Agents Benchmark Board",
    comparator: "Model Comparator",
    evaluation: matchedEvaluation ? matchedEvaluation.name : "Evaluation Benchmark",
  };

  const title = asTrimmedString(input["title"]) ?? defaultTitles[view];

  const candidate: Record<string, unknown> = {
    kind: "benchmark_board",
    view,
    title,
    placement,
    ...(matchedEvaluation ? { evaluationId: matchedEvaluation.id } : {}),
    ...(resolvedModelIds ? { modelIds: resolvedModelIds } : {}),
  };

  const parsed = KnowledgeBlockPayloadSchema.safeParse(candidate);
  if (!parsed.success) {
    return {
      isError: true,
      content: JSON.stringify({
        found: false,
        kind: "benchmark_board",
        note: "Constructed benchmark board failed contract validation.",
      }),
    };
  }

  return {
    knowledgeBlock: parsed.data,
    content: JSON.stringify({
      found: true,
      knowledgeBlock: parsed.data,
      totalModels: snapshot.models.length,
      totalEvaluations: snapshot.evaluations.length,
      guidance:
        parsed.data.placement === "panel"
          ? "The full interactive benchmark board/comparison is now open in the right-side panel. Do NOT repeat the full comparison table or metric matrix in chat—tell the user to check the right-side panel for the complete comparison and share only 2-3 concise takeaways."
          : "The interactive benchmark card/chart is rendered inline in chat. Do NOT repeat a full markdown table of all metrics—point the user to the interactive view and share only 2-3 concise takeaways.",
    }),
  };
}

export function executeEmbedKnowledgeBlock(
  input: Record<string, unknown>
): EmbedKnowledgeBlockToolResult {
  const kind = asTrimmedString(input["kind"]);
  if (kind === "roadmap_block") {
    return resolveRoadmapBlock(input);
  }
  if (kind === "benchmark_board") {
    return resolveBenchmarkBoard(input);
  }
  return {
    content: JSON.stringify({
      found: false,
      note: 'Invalid kind. Expected "roadmap_block" or "benchmark_board".',
    }),
  };
}

export function formatKnowledgeBlockActivitySummary(
  toolName: string,
  toolInput?: Record<string, unknown>,
  toolOutput?: string
): string | null {
  if (toolName !== EMBED_KNOWLEDGE_BLOCK_TOOL_NAME) return null;

  if (toolOutput) {
    try {
      const parsed = JSON.parse(toolOutput) as {
        found?: boolean;
        knowledgeBlock?: KnowledgeBlockPayload;
        resolvedNodeCount?: number;
      };
      if (parsed.found && parsed.knowledgeBlock) {
        if (parsed.knowledgeBlock.kind === "roadmap_block") {
          const countLabel =
            typeof parsed.resolvedNodeCount === "number"
              ? ` (${parsed.resolvedNodeCount} nodes, ${parsed.knowledgeBlock.placement})`
              : ` (${parsed.knowledgeBlock.placement})`;
          return `Embedded roadmap block: ${parsed.knowledgeBlock.title}${countLabel}`;
        }
        return `Embedded benchmark board: ${parsed.knowledgeBlock.title} (${parsed.knowledgeBlock.view}, ${parsed.knowledgeBlock.placement})`;
      }
      return "Checked curated knowledge catalog (no matching block found)";
    } catch {
      return "Prepared interactive knowledge block";
    }
  }

  const kind = asTrimmedString(toolInput?.["kind"]);
  if (kind === "roadmap_block") return "Resolving roadmap block for chat...";
  if (kind === "benchmark_board") return "Resolving benchmark board for chat...";
  return "Resolving interactive knowledge block...";
}

export const EMBED_KNOWLEDGE_BLOCK_TOOL_DEFINITION = {
  name: EMBED_KNOWLEDGE_BLOCK_TOOL_NAME,
  description:
    "Render an interactive curated Roadmap section/block or Benchmark board inline in chat (when compact) or in Sara's right-side workspace panel (when large or full-board). Call this DIRECTLY (no prior lookup needed) whenever the user asks to show, see, pull up, bring in, open, or compare a Roadmap block/section (e.g., Linear Algebra from Machine Learning) or ANY Benchmark board/graph (Sara Analysis overview, LLM leaderboard, Coding Agents leaderboard/graphs, Model Comparator, or a specific evaluation chart).",
  input_schema: {
    type: "object",
    properties: {
      kind: {
        type: "string",
        enum: ["roadmap_block", "benchmark_board"],
        description: "Whether to embed a curated roadmap block or benchmark board.",
      },
      roadmapId: {
        type: "string",
        description:
          "Curated roadmap ID or title (for kind='roadmap_block'), e.g. 'machine-learning'.",
      },
      roadmapQuery: {
        type: "string",
        description: "Optional natural-language roadmap name if exact roadmapId is unknown.",
      },
      sectionQuery: {
        type: "string",
        description:
          "Optional section/stage/topic filter within the roadmap, e.g. 'Linear Algebra'.",
      },
      nodeIds: {
        type: "array",
        items: { type: "string" },
        description: "Optional verified node IDs within the roadmap.",
      },
      view: {
        type: "string",
        enum: ["overview", "leaderboard", "coding_agents", "comparator", "evaluation"],
        description: "Benchmark board view (for kind='benchmark_board').",
      },
      query: {
        type: "string",
        description:
          "Optional natural-language board query, e.g. 'Sara Analysis' or 'coding agents'.",
      },
      evaluationId: {
        type: "string",
        description:
          "Curated evaluation ID or name when view='evaluation', e.g. 'swe-bench-verified'.",
      },
      modelIds: {
        type: "array",
        items: { type: "string" },
        description: "Optional curated model IDs or names to compare or filter.",
      },
      title: {
        type: "string",
        description: "Optional custom display title for the block or board.",
      },
      placement: {
        type: "string",
        enum: ["inline", "panel"],
        description:
          "Optional placement override. Defaults automatically to 'inline' for compact blocks (<=8 nodes, single evaluation, <=2-model comparison) and 'panel' for larger/full boards.",
      },
    },
    required: ["kind"],
  },
} as const;
