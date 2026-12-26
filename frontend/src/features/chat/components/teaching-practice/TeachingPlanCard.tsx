import React from "react";
import type { TeachingPlanTree } from "@charan-interiors/contracts";

export interface TeachingPlanCardProps {
  plan: TeachingPlanTree;
  visitedNodeIds?: readonly string[] | undefined;
  currentNodeId?: string | undefined;
}

type NodeStatus = "done" | "current" | "next" | "later";

/** Orders plan nodes so every prerequisite comes before what builds on it (Kahn's algorithm, stable). */
export function orderPlanNodes(plan: TeachingPlanTree): TeachingPlanTree["nodes"] {
  const indegree = new Map(plan.nodes.map((node) => [node.id, 0]));
  for (const edge of plan.edges) {
    if (indegree.has(edge.to)) indegree.set(edge.to, (indegree.get(edge.to) ?? 0) + 1);
  }
  const ordered: TeachingPlanTree["nodes"] = [];
  const remaining = [...plan.nodes];
  while (remaining.length > 0) {
    const index = remaining.findIndex((node) => (indegree.get(node.id) ?? 0) === 0);
    // A cycle should never reach here (plan_init rejects it); keep the rest in authored order.
    const [next] = remaining.splice(index >= 0 ? index : 0, 1);
    ordered.push(next!);
    for (const edge of plan.edges) {
      if (edge.from === next!.id && indegree.has(edge.to)) {
        indegree.set(edge.to, (indegree.get(edge.to) ?? 0) - 1);
      }
    }
  }
  return ordered;
}

const STATUS_LABEL: Record<NodeStatus, string> = {
  done: "Covered",
  current: "Now",
  next: "Next",
  later: "Later",
};

/** The teaching plan from `plan_init`: the path from the learner's starting point to the goal. */
export const TeachingPlanCard: React.FC<TeachingPlanCardProps> = ({
  plan,
  visitedNodeIds = [],
  currentNodeId,
}) => {
  const visited = new Set(visitedNodeIds);
  const nodes = orderPlanNodes(plan);
  const isOpen = (id: string) => id !== currentNodeId && !visited.has(id);
  const nextNodeId = nodes.find((node) => isOpen(node.id))?.id;
  const statusOf = (id: string): NodeStatus => {
    if (id === currentNodeId) return "current";
    if (visited.has(id)) return "done";
    return id === nextNodeId ? "next" : "later";
  };
  const prerequisitesOf = (id: string) =>
    plan.edges
      .filter((edge) => edge.to === id)
      .map((edge) => plan.nodes.find((node) => node.id === edge.from)?.title ?? edge.from);

  return (
    <section
      data-testid="teaching-plan-card"
      className="rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#ffffff)] p-4"
    >
      <header className="mb-3 flex items-baseline justify-between gap-3">
        <h3 className="font-serif text-[17px] font-medium tracking-tight text-[var(--text-strong,#161616)]">
          Lesson plan
        </h3>
        <span className="text-[11px] tabular-nums text-[var(--text-muted,#737373)]">
          {nodes.filter((node) => visited.has(node.id)).length}/{nodes.length} steps
        </span>
      </header>
      <ol className="space-y-1.5">
        {nodes.map((node, index) => {
          const status = statusOf(node.id);
          const prerequisites = prerequisitesOf(node.id);
          return (
            <li
              key={node.id}
              data-node-id={node.id}
              data-status={status}
              className="flex items-start gap-3 rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.08))] px-3 py-2"
            >
              <span className="mt-0.5 w-5 shrink-0 text-right font-mono text-[11px] tabular-nums text-[var(--text-muted,#737373)]">
                {index + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p
                  className={`text-[13px] leading-snug ${
                    status === "done"
                      ? "text-[var(--text-muted,#737373)]"
                      : "font-medium text-[var(--text-strong,#161616)]"
                  }`}
                >
                  {node.title}
                </p>
                {prerequisites.length > 0 && (
                  <p className="mt-0.5 text-[11px] text-[var(--text-muted,#8c8c8c)]">
                    Builds on {prerequisites.join(", ")}
                  </p>
                )}
              </div>
              <span
                className={`shrink-0 rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${
                  status === "current"
                    ? "border-[var(--text-strong,#161616)] bg-[var(--text-strong,#161616)] text-[var(--surface-base,#ffffff)]"
                    : "border-[var(--border-weak,rgba(0,0,0,0.12))] text-[var(--text-muted,#737373)]"
                }`}
              >
                {STATUS_LABEL[status]}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
};
