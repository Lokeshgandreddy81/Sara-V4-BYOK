import React, { useMemo, useRef } from "react";
import type { ChatSubagentNode } from "@charan-interiors/contracts";
import { buildSwarmGraph } from "../state/swarmGraph";
import { nextGraphNodeId } from "../state/workspaceKeyboard";
import {
  WORKSPACE_BUCKET_LABELS,
  classifyChildSessionStatusBucket,
  type WorkspaceStatusBucket,
} from "../state/workspaceNavigation";

const NODE_WIDTH = 148;
const NODE_HEIGHT = 36;
const COLUMN_GAP = 48;
const ROW_GAP = 12;

const BUCKET_DOT: Record<WorkspaceStatusBucket, string> = {
  active: "bg-[var(--accent-brand,#0047ff)]",
  awaiting_approval: "bg-amber-500",
  interrupted: "bg-rose-500",
  finished: "bg-neutral-400",
};

/**
 * Layered dependency graph of a swarm: one column per handoff depth, edges from each agent's
 * handoff sources. Nodes are buttons, so the graph is usable by keyboard like the task list.
 */
export function SwarmDependencyGraph({
  agents,
  activeAgentId,
  awaitingApprovalAgentIds,
  onSelectAgent,
}: {
  agents: readonly ChatSubagentNode[];
  activeAgentId?: string | null;
  awaitingApprovalAgentIds?: ReadonlySet<string> | undefined;
  onSelectAgent: (agentId: string, trigger: HTMLButtonElement) => void;
}) {
  const graphRef = useRef<HTMLDivElement>(null);
  const graph = useMemo(() => buildSwarmGraph(agents), [agents]);
  if (graph.nodes.length === 0) return null;
  const width = graph.layers * NODE_WIDTH + (graph.layers - 1) * COLUMN_GAP;
  const height = graph.maxRows * NODE_HEIGHT + (graph.maxRows - 1) * ROW_GAP;
  const position = new Map(
    graph.nodes.map((node) => [
      node.id,
      {
        x: node.layer * (NODE_WIDTH + COLUMN_GAP),
        y: node.row * (NODE_HEIGHT + ROW_GAP),
      },
    ])
  );
  return (
    <div
      ref={graphRef}
      role="group"
      aria-label="Subagent dependency graph"
      data-testid="swarm-dependency-graph"
      className="overflow-x-auto pt-1.5"
    >
      <div className="relative" style={{ width, height }}>
        <svg
          aria-hidden="true"
          width={width}
          height={height}
          className="absolute inset-0 text-[var(--border-strong,#c7c7c7)]"
        >
          {graph.edges.map((edge) => {
            const from = position.get(edge.from)!;
            const to = position.get(edge.to)!;
            const x1 = from.x + NODE_WIDTH;
            const y1 = from.y + NODE_HEIGHT / 2;
            const x2 = to.x;
            const y2 = to.y + NODE_HEIGHT / 2;
            const bend = Math.max(16, (x2 - x1) / 2);
            return (
              <path
                key={`${edge.from}->${edge.to}`}
                data-testid="swarm-graph-edge"
                data-from={edge.from}
                data-to={edge.to}
                d={`M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`}
                fill="none"
                stroke="currentColor"
                strokeWidth={1.25}
              />
            );
          })}
        </svg>
        {graph.nodes.map((node) => {
          const pos = position.get(node.id)!;
          const bucket = classifyChildSessionStatusBucket(node.status, {
            hasPendingPatch: awaitingApprovalAgentIds?.has(node.id) ?? false,
          });
          const isActive = activeAgentId === node.id;
          return (
            <button
              key={node.id}
              type="button"
              data-testid="swarm-graph-node"
              data-agent-id={node.id}
              data-status-bucket={bucket}
              aria-pressed={isActive}
              aria-label={`Open ${node.name} preview · ${WORKSPACE_BUCKET_LABELS[bucket]}`}
              onClick={(event) => onSelectAgent(node.id, event.currentTarget)}
              onKeyDown={(event) => {
                const nextId = nextGraphNodeId(graph.nodes, node.id, event.key);
                if (!nextId) return;
                event.preventDefault();
                const target = Array.from(
                  graphRef.current?.querySelectorAll<HTMLButtonElement>(
                    '[data-testid="swarm-graph-node"]'
                  ) ?? []
                ).find((el) => el.dataset.agentId === nextId);
                target?.focus();
              }}
              style={{ left: pos.x, top: pos.y, width: NODE_WIDTH, height: NODE_HEIGHT }}
              className={`absolute flex items-center gap-1.5 rounded-full border px-3 text-left text-[12px] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/40 ${
                isActive
                  ? "border-[var(--text-strong,#171717)] bg-[var(--surface-raised,#fafafa)]"
                  : "border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-base,#ffffff)] hover:bg-[var(--surface-raised,#fafafa)]"
              }`}
            >
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${BUCKET_DOT[bucket]}`}
              />
              <span className="truncate text-[var(--text-strong,#161616)]">{node.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
