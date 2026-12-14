import React, { useEffect, useRef, useState } from "react";
import { Check, Circle, GitBranch, LayoutGrid, X } from "lucide-react";
import type { ChatSubagentNode, ChatSwarmState } from "@charan-interiors/contracts";
import { SubagentProgressIndicator } from "./SubagentProgressIndicator";

export type AgentWorkspaceLayout = "auto" | "columns" | "grid" | "dag" | "full";

export interface AgentWorkspaceGridSpec {
  columns: number;
  rows: number;
  scrollableRows: boolean;
  scrollableColumns: boolean;
  /** True when 3 agents in full view use a 1-tall-left + 2-stacked-right arrangement. */
  heroLeftTriple: boolean;
}

/**
 * Compute responsive grid geometry for any number of open subagent panels.
 */
export function resolveAgentWorkspaceGridSpec(
  count: number,
  layout: AgentWorkspaceLayout
): AgentWorkspaceGridSpec {
  const safeCount = Math.max(1, count);

  if (layout === "full") {
    if (safeCount === 1) {
      return {
        columns: 1,
        rows: 1,
        scrollableRows: false,
        scrollableColumns: false,
        heroLeftTriple: false,
      };
    }
    if (safeCount === 2) {
      return {
        columns: 2,
        rows: 1,
        scrollableRows: false,
        scrollableColumns: false,
        heroLeftTriple: false,
      };
    }
    if (safeCount === 3) {
      return {
        columns: 2,
        rows: 2,
        scrollableRows: false,
        scrollableColumns: false,
        heroLeftTriple: true,
      };
    }
    if (safeCount === 4) {
      return {
        columns: 2,
        rows: 2,
        scrollableRows: false,
        scrollableColumns: false,
        heroLeftTriple: false,
      };
    }
    if (safeCount <= 6) {
      return {
        columns: 3,
        rows: 2,
        scrollableRows: false,
        scrollableColumns: false,
        heroLeftTriple: false,
      };
    }
    return {
      columns: 3,
      rows: Math.ceil(safeCount / 3),
      scrollableRows: true,
      scrollableColumns: false,
      heroLeftTriple: false,
    };
  }

  if (layout === "columns") {
    return {
      columns: safeCount,
      rows: 1,
      scrollableRows: false,
      scrollableColumns: safeCount > 3,
      heroLeftTriple: false,
    };
  }

  if (layout === "dag") {
    return {
      columns: 1,
      rows: 1,
      scrollableRows: true,
      scrollableColumns: false,
      heroLeftTriple: false,
    };
  }

  if (layout === "grid") {
    const columns = safeCount === 1 ? 1 : safeCount <= 4 ? 2 : 3;
    const rows = Math.ceil(safeCount / columns);
    return {
      columns,
      rows,
      scrollableRows: rows > 2,
      scrollableColumns: false,
      heroLeftTriple: false,
    };
  }

  // "auto" adapts gracefully as subagents are opened one after another.
  if (safeCount === 1) {
    return {
      columns: 1,
      rows: 1,
      scrollableRows: false,
      scrollableColumns: false,
      heroLeftTriple: false,
    };
  }
  if (safeCount === 2) {
    return {
      columns: 1,
      rows: 2,
      scrollableRows: false,
      scrollableColumns: false,
      heroLeftTriple: false,
    };
  }
  if (safeCount <= 4) {
    return {
      columns: 2,
      rows: 2,
      scrollableRows: false,
      scrollableColumns: false,
      heroLeftTriple: safeCount === 3,
    };
  }
  const rows = Math.ceil(safeCount / 2);
  return {
    columns: 2,
    rows,
    scrollableRows: rows > 2,
    scrollableColumns: false,
    heroLeftTriple: false,
  };
}

const LAYOUT_OPTIONS: Array<{
  mode: AgentWorkspaceLayout;
  label: string;
}> = [
  { mode: "auto", label: "Adaptive" },
  { mode: "columns", label: "Columns" },
  { mode: "grid", label: "Grid" },
  { mode: "dag", label: "Handoff graph" },
  { mode: "full", label: "Full view" },
];

interface AgentWorkspaceLayoutMenuProps {
  layout: AgentWorkspaceLayout;
  onChangeLayout: (layout: AgentWorkspaceLayout) => void;
}

/**
 * Compact macOS-inspired layout selector popover for arranging subagent panes.
 */
export function AgentWorkspaceLayoutMenu({
  layout,
  onChangeLayout,
}: AgentWorkspaceLayoutMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const firstItem = menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitemradio"]');
    firstItem?.focus();
    const handlePointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [isOpen]);

  const handleContainerKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!isOpen) return;
    if (event.key === "Escape") {
      event.stopPropagation();
      setIsOpen(false);
      triggerRef.current?.focus();
      return;
    }
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? []
    );
    if (items.length === 0) return;
    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "ArrowDown") {
      event.preventDefault();
      items[(currentIndex + 1 + items.length) % items.length]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      items[(currentIndex - 1 + items.length) % items.length]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      items[items.length - 1]?.focus();
    }
  };

  return (
    <div
      ref={containerRef}
      onKeyDown={handleContainerKeyDown}
      className="relative hidden xl:flex items-center gap-0.5"
    >
      <button
        ref={triggerRef}
        type="button"
        data-testid="agent-layout-menu-trigger"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-label="Arrange agent views"
        title="Arrange agent views"
        onClick={() => setIsOpen((prev) => !prev)}
        className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/40 ${
          isOpen
            ? "bg-neutral-100 text-neutral-900"
            : "text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
        }`}
      >
        <LayoutGrid size={14} strokeWidth={1.8} aria-hidden="true" />
      </button>

      {isOpen && (
        <div
          ref={menuRef}
          role="menu"
          aria-label="Arrange agent views"
          className="absolute right-0 top-full z-50 mt-1.5 w-40 rounded-[10px] bg-[var(--surface-base,#ffffff)] p-1 text-[var(--text-weak,#5c5c5c)] shadow-[0_0_0_0.5px_rgba(0,0,0,0.12),0_6px_20px_rgba(0,0,0,0.10)] animate-in fade-in zoom-in-95 duration-100"
        >
          <div className="space-y-0.5">
            {LAYOUT_OPTIONS.map((option) => {
              const active = option.mode === layout;
              return (
                <button
                  key={option.mode}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  onClick={() => {
                    onChangeLayout(option.mode);
                    setIsOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-[6px] px-2.5 py-1.5 text-left text-[12px] leading-4 transition-colors border-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))] ${
                    active
                      ? "bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-strong,#161616)] font-medium"
                      : "text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)]"
                  }`}
                >
                  <span className="truncate">{option.label}</span>
                  {active && (
                    <Check size={13} className="shrink-0 text-[var(--text-strong,#161616)]" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function buildAgentWaves(agents: readonly ChatSubagentNode[]): ChatSubagentNode[][] {
  const byId = new Map(agents.map((a) => [a.id, a]));
  const depthMemo = new Map<string, number>();
  const getDepth = (agent: ChatSubagentNode, trail = new Set<string>()): number => {
    const cached = depthMemo.get(agent.id);
    if (cached !== undefined) return cached;
    if (trail.has(agent.id)) return 0;
    trail.add(agent.id);
    const parents = (agent.handoffFrom ?? [])
      .map((id) => byId.get(id))
      .filter((p): p is ChatSubagentNode => Boolean(p));
    const depth =
      parents.length === 0 ? 0 : Math.max(...parents.map((p) => getDepth(p, trail))) + 1;
    depthMemo.set(agent.id, depth);
    return depth;
  };
  const waves = new Map<number, ChatSubagentNode[]>();
  for (const agent of agents) {
    const d = getDepth(agent);
    const list = waves.get(d) ?? [];
    list.push(agent);
    waves.set(d, list);
  }
  return [...waves.entries()].sort(([a], [b]) => a - b).map(([, list]) => list);
}

export function AgentHandoffDagView({
  swarm,
  activeAgentIds = [],
  onSelectAgent,
}: {
  swarm: ChatSwarmState;
  activeAgentIds?: readonly string[];
  onSelectAgent?: (agentId: string) => void;
}) {
  const waves = buildAgentWaves(swarm.agents);
  const activeSet = new Set(activeAgentIds);
  const nameById = new Map(swarm.agents.map((a) => [a.id, a.name]));
  const recentHandoffs = swarm.messages
    .filter((m) => m.kind === "handoff" || m.kind === "decision")
    .slice(-8);

  return (
    <div
      data-testid="agent-handoff-dag"
      className="h-full overflow-y-auto bg-neutral-50/50 p-4 sm:p-5"
    >
      <div className="mx-auto max-w-4xl space-y-4">
        <div className="flex items-center gap-2 text-[12px] font-medium text-neutral-600">
          <GitBranch size={13.5} className="text-neutral-500" aria-hidden="true" />
          <span>Execution waves &amp; handoff lineage</span>
        </div>
        {waves.map((wave, waveIndex) => (
          <section
            key={`wave-${waveIndex}`}
            aria-label={`Wave ${waveIndex + 1}`}
            className="space-y-2"
          >
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-neutral-400">
              Wave {waveIndex + 1}
            </h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {wave.map((agent) => {
                const failed = ["failed", "timed_out", "aborted", "cancelled"].includes(
                  agent.status
                );
                const tok =
                  agent.usage?.totalTokens && agent.usage.totalTokens > 0
                    ? agent.usage.totalTokens >= 1_000
                      ? `${(agent.usage.totalTokens / 1_000).toFixed(1)}k tok`
                      : `${agent.usage.totalTokens} tok`
                    : null;
                return (
                  <button
                    key={agent.id}
                    type="button"
                    data-testid="agent-dag-node"
                    data-agent-id={agent.id}
                    onClick={() => onSelectAgent?.(agent.id)}
                    className={`flex flex-col gap-1.5 rounded-[10px] border-[0.5px] bg-[var(--surface-base,#ffffff)] p-3 text-left transition-colors hover:border-black/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))] ${activeSet.has(agent.id) ? "border-[var(--text-strong,#161616)]/40 shadow-xs" : "border-[var(--border-weak,rgba(0,0,0,0.08))]"}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="flex h-4 w-4 shrink-0 items-center justify-center text-neutral-500">
                          {agent.status === "running" ? (
                            <SubagentProgressIndicator />
                          ) : failed ? (
                            <X size={13} />
                          ) : agent.status === "completed" ? (
                            <Check size={13} />
                          ) : (
                            <Circle size={11} />
                          )}
                        </span>
                        <span className="truncate text-[13px] font-medium text-neutral-900">
                          {agent.name}
                        </span>
                      </div>
                      {tok && (
                        <span className="shrink-0 text-[10.5px] tabular-nums text-neutral-500">
                          {tok}
                        </span>
                      )}
                    </div>
                    <p className="truncate text-[11.5px] text-neutral-500">{agent.role}</p>
                    {agent.handoffFrom?.length ? (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {agent.handoffFrom.map((parentId) => (
                          <span
                            key={parentId}
                            className="rounded-md bg-neutral-100 px-1.5 py-0.5 text-[10.5px] text-neutral-600"
                          >
                            ← {nameById.get(parentId) ?? parentId}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </section>
        ))}
        {recentHandoffs.length > 0 && (
          <section className="space-y-1.5 border-t border-neutral-200/70 pt-3">
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-neutral-400">
              Recent handoffs &amp; artifacts
            </h3>
            <ul className="space-y-1 text-[12px] text-neutral-600">
              {recentHandoffs.map((msg) => (
                <li key={msg.id} className="truncate">
                  <span className="font-medium text-neutral-800">
                    {nameById.get(msg.from) ?? msg.from} → {nameById.get(msg.to) ?? msg.to}:
                  </span>{" "}
                  {msg.content}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
