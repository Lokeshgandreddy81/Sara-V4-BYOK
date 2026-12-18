import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  RoadmapDiffWorkspacePanelPayloadSchema,
  type RoadmapDiffNodeSummary,
  type RoadmapDiffWorkspacePanelPayload,
} from "@charan-interiors/contracts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const COMPARE_ROADMAPS_TOOL_NAME = "compare_roadmaps" as const;

type ConceptIndexTuple = readonly [nodeId: string, nodeTitle: string, stageContext: string];

interface RoadmapCatalogEntry {
  id: string;
  title: string;
  category: "role" | "skill" | "best-practice";
}

interface RoadmapCatalogSnapshot {
  catalog: RoadmapCatalogEntry[];
}

export interface CompareRoadmapsToolResult {
  content: string;
  isError?: boolean | undefined;
  workspacePanel?: RoadmapDiffWorkspacePanelPayload | undefined;
}

export const COMPARE_ROADMAPS_TOOL_DEFINITION = {
  name: COMPARE_ROADMAPS_TOOL_NAME,
  description:
    "Compare two Sara learning roadmaps (e.g., backend vs devops) to identify shared core nodes, unique skills on each path, and 1-2 recommended next topics, opening the comparison in the right workspace panel.",
  input_schema: {
    type: "object" as const,
    properties: {
      leftRoadmapId: {
        type: "string",
        description: "First roadmap slug (e.g. 'backend', 'frontend', 'ai-engineer').",
      },
      rightRoadmapId: {
        type: "string",
        description: "Second roadmap slug (e.g. 'devops', 'full-stack', 'mlops').",
      },
      completedNodeIds: {
        type: "array",
        items: { type: "string" },
        description: "Optional list of node IDs the learner has already completed.",
      },
    },
    required: ["leftRoadmapId", "rightRoadmapId"] as const,
    additionalProperties: false,
  },
};

const SNAPSHOT_DIR = path.join(__dirname, "knowledgeGroundingSnapshot");

let cachedCatalog: RoadmapCatalogEntry[] | null = null;
let cachedConceptIndex: Record<string, ConceptIndexTuple[]> | null = null;

function readSnapshotJson<T>(relativePath: string): T | null {
  const filePath = path.join(SNAPSHOT_DIR, relativePath);
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, "utf8")) as T;
}

function loadRoadmapCatalog(): RoadmapCatalogEntry[] {
  if (cachedCatalog) return cachedCatalog;
  const parsed = readSnapshotJson<RoadmapCatalogSnapshot>("roadmapCatalog.generated.json");
  cachedCatalog = Array.isArray(parsed?.catalog) ? parsed.catalog : [];
  return cachedCatalog;
}

function loadConceptIndex(): Record<string, ConceptIndexTuple[]> {
  if (cachedConceptIndex) return cachedConceptIndex;
  cachedConceptIndex =
    readSnapshotJson<Record<string, ConceptIndexTuple[]>>("roadmapConceptIndex.generated.json") ??
    {};
  return cachedConceptIndex;
}

function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function toNodeSummary(tuple: ConceptIndexTuple): RoadmapDiffNodeSummary {
  const [id, title, stageContext] = tuple;
  return {
    id,
    title,
    ...(stageContext.trim() ? { stageContext: stageContext.trim() } : {}),
  };
}

export function computeRoadmapDiff(
  leftRoadmapId: string,
  rightRoadmapId: string,
  completedNodeIds: readonly string[] = []
): CompareRoadmapsToolResult {
  const catalog = loadRoadmapCatalog();
  const conceptIndex = loadConceptIndex();

  const leftKey = leftRoadmapId.trim().toLowerCase();
  const rightKey = rightRoadmapId.trim().toLowerCase();
  const leftMeta = catalog.find((entry) => entry.id.toLowerCase() === leftKey);
  const rightMeta = catalog.find((entry) => entry.id.toLowerCase() === rightKey);
  const leftNodes = conceptIndex[leftMeta?.id ?? leftKey];
  const rightNodes = conceptIndex[rightMeta?.id ?? rightKey];

  if (!leftNodes || !rightNodes) {
    const missing = [!leftNodes ? leftRoadmapId : null, !rightNodes ? rightRoadmapId : null].filter(
      Boolean
    );
    const sampleIds = catalog
      .slice(0, 12)
      .map((entry) => entry.id)
      .join(", ");
    return {
      isError: true,
      content: `Unknown roadmap ID(s): ${missing.join(", ")}. Available examples: ${sampleIds}.`,
    };
  }

  const rightByNormTitle = new Map<string, ConceptIndexTuple>();
  for (const tuple of rightNodes) {
    const norm = normalizeTitle(tuple[1]);
    if (norm && !rightByNormTitle.has(norm)) {
      rightByNormTitle.set(norm, tuple);
    }
  }

  const sharedNodes: RoadmapDiffNodeSummary[] = [];
  const leftOnlyNodes: RoadmapDiffNodeSummary[] = [];
  const matchedRightTitles = new Set<string>();

  for (const tuple of leftNodes) {
    const norm = normalizeTitle(tuple[1]);
    if (norm && rightByNormTitle.has(norm)) {
      matchedRightTitles.add(norm);
      sharedNodes.push(toNodeSummary(tuple));
    } else {
      leftOnlyNodes.push(toNodeSummary(tuple));
    }
  }

  const rightOnlyNodes: RoadmapDiffNodeSummary[] = [];
  for (const tuple of rightNodes) {
    const norm = normalizeTitle(tuple[1]);
    if (!matchedRightTitles.has(norm)) {
      rightOnlyNodes.push(toNodeSummary(tuple));
    }
  }

  const completedSet = new Set(completedNodeIds.map((id) => id.trim()));
  const candidatePool = [...sharedNodes, ...leftOnlyNodes, ...rightOnlyNodes];
  const recommendedNextNodes = candidatePool
    .filter((node) => !completedSet.has(node.id))
    .slice(0, 2);

  const leftTitle = leftMeta?.title ?? leftRoadmapId;
  const rightTitle = rightMeta?.title ?? rightRoadmapId;

  const payload = RoadmapDiffWorkspacePanelPayloadSchema.parse({
    kind: "roadmap_diff",
    leftRoadmapId: leftMeta?.id ?? leftKey,
    rightRoadmapId: rightMeta?.id ?? rightKey,
    title: `${leftTitle} vs ${rightTitle}`,
    leftTitle,
    rightTitle,
    sharedNodes: sharedNodes.slice(0, 200),
    leftOnlyNodes: leftOnlyNodes.slice(0, 200),
    rightOnlyNodes: rightOnlyNodes.slice(0, 200),
    recommendedNextNodes,
  });

  const summaryLines = [
    `Roadmap comparison: ${leftTitle} (${leftNodes.length} nodes) vs ${rightTitle} (${rightNodes.length} nodes).`,
    `Shared core: ${sharedNodes.length} topics (${sharedNodes
      .slice(0, 8)
      .map((n) => n.title)
      .join(", ")}${sharedNodes.length > 8 ? ", ..." : ""}).`,
    `Unique to ${leftTitle}: ${leftOnlyNodes.length} topics (e.g., ${leftOnlyNodes
      .slice(0, 5)
      .map((n) => n.title)
      .join(", ")}).`,
    `Unique to ${rightTitle}: ${rightOnlyNodes.length} topics (e.g., ${rightOnlyNodes
      .slice(0, 5)
      .map((n) => n.title)
      .join(", ")}).`,
    recommendedNextNodes.length > 0
      ? `Recommended next: ${recommendedNextNodes.map((n) => n.title).join(", ")}.`
      : "",
  ].filter(Boolean);

  return {
    content: summaryLines.join("\n"),
    workspacePanel: payload,
  };
}

export function executeCompareRoadmapsTool(
  input: Record<string, unknown>
): CompareRoadmapsToolResult {
  const leftRoadmapId =
    typeof input["leftRoadmapId"] === "string" ? input["leftRoadmapId"].trim() : "";
  const rightRoadmapId =
    typeof input["rightRoadmapId"] === "string" ? input["rightRoadmapId"].trim() : "";
  if (!leftRoadmapId || !rightRoadmapId) {
    return {
      isError: true,
      content: "Both leftRoadmapId and rightRoadmapId are required.",
    };
  }
  const rawCompleted = input["completedNodeIds"];
  const completedNodeIds = Array.isArray(rawCompleted)
    ? rawCompleted.filter((item): item is string => typeof item === "string")
    : [];
  return computeRoadmapDiff(leftRoadmapId, rightRoadmapId, completedNodeIds);
}
