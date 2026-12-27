import type { ChatSubagentNode } from "@charan-interiors/contracts";

export type SwarmView = "list" | "graph";

export interface SwarmGraphNode {
  id: string;
  name: string;
  status: ChatSubagentNode["status"];
  /** 0 for agents without known inputs; otherwise one more than the deepest input. */
  layer: number;
  /** Position within the layer, in input order. */
  row: number;
}

export interface SwarmGraphEdge {
  from: string;
  to: string;
}

export interface SwarmGraph {
  nodes: SwarmGraphNode[];
  edges: SwarmGraphEdge[];
  layers: number;
  maxRows: number;
}

/** Whether some agents build on others, so that a graph says more than a list. */
export const hasSwarmGraph = (
  agents: ReadonlyArray<Pick<ChatSubagentNode, "handoffFrom" | "parentAgentId">>
): boolean => agents.some((agent) => agent.parentAgentId || agent.handoffFrom?.length);

/**
 * Puts every agent right after the one that started it, with its level below the lead. Agents
 * whose starter is not in the list count as the lead's own.
 */
export function nestAgents<T extends Pick<ChatSubagentNode, "id" | "parentAgentId">>(
  agents: readonly T[]
): Array<{ agent: T; level: number }> {
  const ids = new Set(agents.map((agent) => agent.id));
  const startedBy = new Map<string | undefined, T[]>();
  for (const agent of agents) {
    const parent = ids.has(agent.parentAgentId ?? "") ? agent.parentAgentId : undefined;
    startedBy.set(parent, [...(startedBy.get(parent) ?? []), agent]);
  }
  const placed = new Map<T, number>();
  const place = (parent: string | undefined, level: number) => {
    for (const agent of startedBy.get(parent) ?? []) {
      if (placed.has(agent)) continue;
      placed.set(agent, level);
      place(agent.id, level + 1);
    }
  };
  place(undefined, 0);
  // Agents that name each other as their starter would otherwise be missing.
  for (const agent of agents) if (!placed.has(agent)) placed.set(agent, 0);
  return [...placed].map(([agent, level]) => ({ agent, level }));
}

/**
 * Lays out a swarm as a layered dependency graph. An edge runs from the agent that started
 * another one, and from each agent named in `handoffFrom`, to the agent that got the work.
 * References to unknown agents (such as the coordinator) are ignored, and cycles are broken so
 * every agent gets a finite layer.
 */
export function buildSwarmGraph(
  agents: ReadonlyArray<
    Pick<ChatSubagentNode, "id" | "name" | "status" | "handoffFrom" | "parentAgentId">
  >
): SwarmGraph {
  const byId = new Map(agents.map((agent) => [agent.id, agent]));
  const byName = new Map(agents.map((agent) => [agent.name, agent]));
  const inputs = new Map<string, string[]>();
  const edges: SwarmGraphEdge[] = [];
  for (const agent of agents) {
    const sources: string[] = [];
    const refs = [
      ...(agent.parentAgentId ? [agent.parentAgentId] : []),
      ...(agent.handoffFrom ?? []),
    ];
    for (const ref of refs) {
      const source = byId.get(ref) ?? byName.get(ref);
      if (!source || source.id === agent.id || sources.includes(source.id)) continue;
      sources.push(source.id);
      edges.push({ from: source.id, to: agent.id });
    }
    inputs.set(agent.id, sources);
  }

  const layers = new Map<string, number>();
  const visiting = new Set<string>();
  const layerOf = (id: string): number => {
    const known = layers.get(id);
    if (known !== undefined) return known;
    if (visiting.has(id)) return 0; // cycle: treat the back edge as having no depth
    visiting.add(id);
    const deepest = Math.max(-1, ...(inputs.get(id) ?? []).map(layerOf));
    visiting.delete(id);
    layers.set(id, deepest + 1);
    return deepest + 1;
  };

  const rows = new Map<number, number>();
  const nodes = agents.map((agent) => {
    const layer = layerOf(agent.id);
    const row = rows.get(layer) ?? 0;
    rows.set(layer, row + 1);
    return { id: agent.id, name: agent.name, status: agent.status, layer, row };
  });
  return {
    nodes,
    edges,
    layers: nodes.length ? Math.max(...nodes.map((node) => node.layer)) + 1 : 0,
    maxRows: Math.max(0, ...rows.values()),
  };
}
