import {
  DIAGNOSE_MAX_QUESTIONS,
  DIAGNOSE_MIN_QUESTIONS,
  type DiagnosticRoadmapAnchor,
  type DiagnosticSessionState,
  type TeachingPracticeSessionState,
} from "@charan-interiors/contracts";
import { logEvent } from "../../../platform/observability/logger.js";
import { RoadmapNodeProgressRepository } from "../repositories/roadmapNodeProgressRepository.js";
import {
  LOOKUP_ROADMAP_NODE_TOOL_DEFINITION,
  executeLookupRoadmapNode,
  resolveCatalogNodeId,
  type KnowledgeGroundingToolResult,
} from "./knowledgeGroundingTools.js";
import {
  TeachingPracticeSessionStore,
  teachingPracticeSessionStore,
} from "./teachingPracticeState.js";
import {
  getTeachingPracticeToolDefinitions,
  type TeachingPracticeAnthropicToolDefinition,
} from "./teachingPracticeTools.js";

/** A tool the /teaching, /practice or /diagnose loop offers: its own tools, plus the roadmap lookup for /diagnose. */
export type TeachingPracticeLoopTool =
  TeachingPracticeAnthropicToolDefinition | typeof LOOKUP_ROADMAP_NODE_TOOL_DEFINITION;

/** The /diagnose loop's tools: roadmap grounding first, then the server-held questions and the verdict. */
export function getDiagnoseLoopToolDefinitions(): TeachingPracticeLoopTool[] {
  return [LOOKUP_ROADMAP_NODE_TOOL_DEFINITION, ...getTeachingPracticeToolDefinitions("diagnoser")];
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function nodeTitles(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) =>
      entry && typeof entry === "object"
        ? asString((entry as Record<string, unknown>)["nodeTitle"])
        : undefined
    )
    .filter((title): title is string => Boolean(title))
    .slice(0, 10);
}

/**
 * The top matched node of a `lookup_roadmap_node` result, as the diagnostic anchor.
 * Read from the tool's own output so every ID comes from the catalog, never the model.
 */
export function extractRoadmapAnchor(content: string): DiagnosticRoadmapAnchor | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return undefined;
  }
  if (!parsed || typeof parsed !== "object") return undefined;
  const nodes = (parsed as Record<string, unknown>)["matchedNodes"];
  if (!Array.isArray(nodes) || !nodes[0] || typeof nodes[0] !== "object") return undefined;
  const top = nodes[0] as Record<string, unknown>;
  const roadmapId = asString(top["roadmapId"]);
  const nodeId = asString(top["nodeId"]);
  const nodeTitle = asString(top["nodeTitle"]);
  if (!roadmapId || !nodeId || !nodeTitle) return undefined;
  const roadmapTitle = asString(top["roadmapTitle"]);
  const stageContext = asString(top["stageContext"]);
  const previousNodeTitles = nodeTitles(top["previousNodes"]);
  const nextNodeTitles = nodeTitles(top["nextNodes"]);
  return {
    roadmapId,
    ...(roadmapTitle ? { roadmapTitle } : {}),
    nodeId,
    nodeTitle,
    ...(stageContext ? { stageContext } : {}),
    ...(previousNodeTitles.length > 0 ? { previousNodeTitles } : {}),
    ...(nextNodeTitles.length > 0 ? { nextNodeTitles } : {}),
  };
}

/**
 * Runs `lookup_roadmap_node` for the /diagnose agent and records it on the session:
 * the lookup unlocks diagnostic questions, and the first matched node becomes the anchor.
 */
export function executeDiagnoseRoadmapLookup(
  conversationId: string,
  input: Record<string, unknown>,
  store: TeachingPracticeSessionStore = teachingPracticeSessionStore
): KnowledgeGroundingToolResult {
  const result = executeLookupRoadmapNode(input);
  const anchor = extractRoadmapAnchor(result.content);
  // A lookup by exact ids (e.g. the ids the server's target note gave) names the learner's node;
  // a title search only guesses, so its top hit is not confirmed.
  const confirmed =
    anchor !== undefined &&
    input["roadmapId"] === anchor.roadmapId &&
    input["nodeId"] === anchor.nodeId;
  store.recordRoadmapLookup(conversationId, anchor, { confirmed });
  return result;
}

/**
 * The catalog node a client-sent `{roadmapId, nodeId}` names, or undefined when the pair is not
 * an exact catalog match. The lookup matches loosely, so only an exact id echo is accepted.
 */
export function resolveCatalogRoadmapAnchor(ids: {
  roadmapId: string;
  nodeId: string;
}): DiagnosticRoadmapAnchor | undefined {
  const result = executeLookupRoadmapNode({
    roadmapId: ids.roadmapId,
    nodeId: ids.nodeId,
    includeGuide: false,
    limit: 1,
  });
  const anchor = extractRoadmapAnchor(result.content);
  return anchor?.roadmapId === ids.roadmapId && anchor.nodeId === ids.nodeId ? anchor : undefined;
}

/**
 * Seeds the /diagnose anchor from the roadmap node the learner clicked, so the diagnostic targets
 * that node instead of whichever roadmap a title search ranks first. Counts as the lookup.
 * Returns the anchor when it was seeded.
 */
export function seedDiagnoseAnchorFromRequest(
  conversationId: string,
  ids: { roadmapId: string; nodeId: string },
  store: TeachingPracticeSessionStore = teachingPracticeSessionStore
): DiagnosticRoadmapAnchor | undefined {
  const anchor = resolveCatalogRoadmapAnchor(ids);
  if (!anchor) return undefined;
  const recorded = store.recordRoadmapLookup(conversationId, anchor, { confirmed: true });
  return recorded.ok && recorded.state.diagnostic?.anchor?.nodeId === anchor.nodeId
    ? anchor
    : undefined;
}

let defaultProgressRepo: RoadmapNodeProgressRepository | undefined;

/**
 * After a successful diagnose_verdict, remembers it on the diagnosed node only, as a provisional
 * record ("checked {date} · gap: …"). It never changes the node's status and never credits other
 * nodes, including the verdict's `verified` list (specs/roadmaps-fsrs-sync, I6, I8, F14). Only a
 * confirmed anchor is saved: a clicked node, or a lookup by exact ids. A failed write is logged and
 * never fails the chat turn. Returns whether a record was written.
 */
export async function recordDiagnoseVerdictOnNode(
  userId: string | null | undefined,
  conversationId: string,
  store: TeachingPracticeSessionStore = teachingPracticeSessionStore,
  repo: RoadmapNodeProgressRepository = (defaultProgressRepo ??=
    new RoadmapNodeProgressRepository())
): Promise<boolean> {
  const diagnostic = store.get(conversationId)?.diagnostic;
  const anchor = diagnostic?.anchor;
  const verdict = diagnostic?.verdict;
  // A typed /diagnose anchors on a title search's top hit, which may be another roadmap's node:
  // only an anchor the learner chose exactly is saved on the map.
  if (!userId || !anchor || !verdict || diagnostic?.anchorConfirmed !== true) return false;
  if (resolveCatalogNodeId(anchor.roadmapId, anchor.nodeId) !== anchor.nodeId) return false;
  try {
    await repo.recordDiagnosis(userId, anchor.roadmapId, anchor.nodeId, {
      gap: verdict.gap,
      nextStep: verdict.nextStep,
    });
    return true;
  } catch (error) {
    logEvent("ERROR /api/chat diagnose_verdict node record", {
      conversationId,
      errorType: error instanceof Error ? error.name : "UnknownError",
    });
    return false;
  }
}

/**
 * Appended to the learner's /diagnose message when the server seeded the anchor: names the exact
 * node, with what a lookup would have returned, so the model does not search by title again.
 */
export function formatDiagnoseTargetForModel(anchor: DiagnosticRoadmapAnchor): string {
  const lines = [
    `[Diagnostic target, already looked up by the server — the node the learner clicked on the roadmap. ${formatAnchor(anchor)}`,
  ];
  if (anchor.previousNodeTitles?.length) {
    lines.push(`Earlier nodes in this roadmap: ${anchor.previousNodeTitles.join(", ")}.`);
  }
  lines.push(
    `Diagnose readiness for this node. Questions are unlocked; call lookup_roadmap_node only with roadmapId "${anchor.roadmapId}" and nodeId "${anchor.nodeId}" if you need more of its context.]`
  );
  return lines.join(" ");
}

/** Appended to a graded /diagnose answer so the model knows where the budget stands. */
export function formatDiagnosticProgressForModel(diagnostic: DiagnosticSessionState): string {
  const answered = diagnostic.checks.length;
  const remaining = DIAGNOSE_MAX_QUESTIONS - diagnostic.posedCount;
  const next =
    remaining <= 0
      ? "No questions remain: call diagnose_verdict now."
      : answered < DIAGNOSE_MIN_QUESTIONS
        ? "Ask the next diagnostic question."
        : `Call diagnose_verdict if the gap is clear; otherwise ask ${remaining === 1 ? "the last question" : "one more question"}.`;
  return `[Diagnostic progress: ${answered} of at most ${DIAGNOSE_MAX_QUESTIONS} questions answered (at least ${DIAGNOSE_MIN_QUESTIONS} before the verdict). ${next}]`;
}

function formatAnchor(anchor: DiagnosticRoadmapAnchor): string {
  const lines = [
    `Roadmap anchor: ${anchor.nodeTitle} (${anchor.nodeId}) in ${anchor.roadmapTitle ?? anchor.roadmapId}${
      anchor.stageContext ? `, stage "${anchor.stageContext}"` : ""
    }.`,
  ];
  if (anchor.nextNodeTitles?.length) {
    lines.push(`It unlocks next: ${anchor.nextNodeTitles.join(", ")}.`);
  }
  return lines.join(" ");
}

/**
 * The learner turn that starts teaching after a readiness verdict: teach from the exact gap,
 * skip what was verified, and keep the plan anchored in the roadmap stage.
 */
export function buildDiagnoseHandoffText(state: TeachingPracticeSessionState | undefined): string {
  const verdict = state?.diagnostic?.verdict;
  const anchor = state?.diagnostic?.anchor;
  const lines = [
    "Next: teach me starting from the exact gap the diagnostic found. Do not re-teach what it verified.",
  ];
  if (verdict) {
    lines.push(
      `Verified (skip): ${verdict.verified.length > 0 ? verdict.verified.join("; ") : "nothing yet"}.`,
      `Exact gap (start here): ${verdict.gap}.`,
      `Next step: ${verdict.nextStep}`
    );
  }
  if (anchor) lines.push(formatAnchor(anchor));
  lines.push(
    "Make the gap the first node of the plan, build only what the target needs from there, and end where the roadmap's next unlocks begin. When it's reasoned out, call plan_init and present the plan; I'll accept it or ask for changes."
  );
  return lines.join("\n");
}
