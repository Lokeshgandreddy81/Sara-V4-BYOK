import type { ChatRequest } from "@charan-interiors/contracts";
import type { ResolvedRoadmapBlockNode, RoadmapBlockNodeAction } from "../../roadmaps/publicApi";

export interface RoadmapNodeActionMessage {
  text: string;
  roadmapAnchor: NonNullable<ChatRequest["roadmapAnchor"]>;
}

/**
 * The chat message a roadmap node's action sends. The text is what the learner sees; the anchor
 * carries the clicked node's catalog ids, because its title alone can match nodes in other
 * roadmaps.
 */
export function buildRoadmapNodeActionMessage(
  action: RoadmapBlockNodeAction,
  node: ResolvedRoadmapBlockNode
): RoadmapNodeActionMessage {
  const textByAction: Record<RoadmapBlockNodeAction, string> = {
    explain: `Explain "${node.nodeTitle}" from the ${node.roadmapTitle} roadmap`,
    diagnose: `/diagnose ${node.nodeTitle}`,
    practice: `/practice ${node.nodeTitle}`,
    flashcards: `/flashcards ${node.nodeTitle}`,
  };
  return {
    text: textByAction[action],
    roadmapAnchor: { roadmapId: node.roadmapId, nodeId: node.nodeId },
  };
}
