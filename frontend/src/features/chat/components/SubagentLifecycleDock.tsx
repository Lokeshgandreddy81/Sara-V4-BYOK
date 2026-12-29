import React, { useEffect, useMemo, useRef, useState } from "react";
import { LoaderCircle, X } from "lucide-react";
import type { ChatSubagentNode } from "@charan-interiors/contracts";
import { SubagentProgressIndicator } from "./SubagentProgressIndicator";
import { formatSubagentDuration } from "./subagentDuration";
import { isLiveSubagentStatus } from "../state/workspaceNavigation";

interface SubagentLifecycleDockProps {
  swarmId: string;
  agents: ChatSubagentNode[];
  onSelectAgent: (agentId: string) => void;
  onInspectAgent?: (swarmId: string, agentId: string) => void;
  onCancelAgent: (swarmId: string, agentId: string) => Promise<boolean>;
}

function formatElapsed(startedAt: number | undefined, now: number) {
  if (typeof startedAt !== "number") return "—";
  return formatSubagentDuration((now - startedAt) / 1_000);
}

export function SubagentLifecycleDock({
  swarmId,
  agents,
  onSelectAgent,
  onInspectAgent,
  onCancelAgent,
}: SubagentLifecycleDockProps) {
  const runningAgents = useMemo(
    () => agents.filter((agent) => isLiveSubagentStatus(agent.status)),
    [agents]
  );
  const waitingApprovalCount = useMemo(
    () => runningAgents.filter((agent) => agent.status === "waiting_approval").length,
    [runningAgents]
  );
  const [isOpen, setIsOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [stoppingAgentIds, setStoppingAgentIds] = useState<Set<string>>(() => new Set());
  const [cancelError, setCancelError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen || runningAgents.length === 0) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [isOpen, runningAgents.length]);

  useEffect(() => {
    if (!isOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) {
        setIsOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen]);

  useEffect(() => {
    if (runningAgents.length === 0) setIsOpen(false);
    setStoppingAgentIds((current) => {
      const next = new Set(
        [...current].filter((id) => runningAgents.some((agent) => agent.id === id))
      );
      return next.size === current.size ? current : next;
    });
  }, [runningAgents]);

  useEffect(() => {
    if (!isOpen) setCancelError(null);
  }, [isOpen]);

  if (runningAgents.length === 0) return null;
  // Only running agents are "working"; queued and paused ones are named for what they are, so
  // the dock agrees with the agents list instead of rounding everything live up to "working".
  const workingCount = runningAgents.filter((agent) => agent.status === "running").length;
  const queuedCount = runningAgents.filter((agent) => agent.status === "queued").length;
  const countParts = (
    [
      [workingCount, "working"],
      [queuedCount, "queued"],
      [waitingApprovalCount, "awaiting approval"],
    ] as const
  )
    .filter(([count]) => count > 0)
    .map(([count, word], index) =>
      index === 0 ? `${count} subagent${count === 1 ? "" : "s"} ${word}` : `${count} ${word}`
    );
  const countLabel = countParts.join(" · ");

  const stopAgent = async (agentId: string) => {
    if (stoppingAgentIds.has(agentId)) return;
    setCancelError(null);
    setStoppingAgentIds((current) => new Set(current).add(agentId));
    let accepted = false;
    try {
      accepted = await onCancelAgent(swarmId, agentId);
    } catch {
      setCancelError("Could not stop subagent right now.");
    }
    if (!accepted) {
      setCancelError((prev) => prev ?? "Subagent could not be stopped.");
      setStoppingAgentIds((current) => {
        const next = new Set(current);
        next.delete(agentId);
        return next;
      });
      return;
    }
    window.setTimeout(() => {
      setStoppingAgentIds((current) => {
        if (!current.has(agentId)) return current;
        const next = new Set(current);
        next.delete(agentId);
        return next;
      });
    }, 10_000);
  };

  return (
    <div
      data-component="session-activity-chips"
      className="chat-composer-column mb-2 flex justify-start"
    >
      <div ref={rootRef} className="relative inline-flex max-w-full">
        {isOpen && (
          <div
            ref={popoverRef}
            role="dialog"
            aria-label="Running subagents"
            id="subagent-lifecycle-popover"
            data-testid="subagent-lifecycle-popover"
            data-component="session-activity-panel"
            onKeyDown={(event) => {
              const items = Array.from(
                popoverRef.current?.querySelectorAll<HTMLButtonElement>(
                  'button[data-slot="session-activity-select"]'
                ) ?? []
              );
              if (items.length === 0) return;
              const idx = items.indexOf(document.activeElement as HTMLButtonElement);
              if (event.key === "ArrowDown") {
                event.preventDefault();
                items[(idx + 1 + items.length) % items.length]?.focus();
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                items[(idx - 1 + items.length) % items.length]?.focus();
              } else if (event.key === "Home") {
                event.preventDefault();
                items[0]?.focus();
              } else if (event.key === "End") {
                event.preventDefault();
                items[items.length - 1]?.focus();
              }
            }}
            className="absolute bottom-full left-0 z-30 mb-2 grid max-h-[min(270px,70vh)] w-max min-w-[240px] max-w-[min(360px,calc(100vw-56px))] grid-cols-[auto_auto_minmax(0,1fr)_auto] content-start gap-x-2 overflow-y-auto rounded-[10px] border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-base,#ffffff)] p-1.5 shadow-[0_6px_20px_rgba(0,0,0,0.14),0_1px_3px_rgba(0,0,0,0.08)] animate-in fade-in slide-in-from-bottom-1 duration-150 motion-reduce:animate-none"
          >
            {cancelError && (
              <p
                role="alert"
                className="col-span-4 mb-1 rounded-[6px] bg-[var(--surface-raised,#fafafa)] px-2 py-1 text-[11.5px] font-medium text-[color-mix(in_srgb,#dc2626_65%,var(--text-strong))] shadow-[inset_0_0_0_0.5px_rgba(180,35,24,0.2)]"
              >
                {cancelError}
              </p>
            )}
            <ul className="col-span-4 grid grid-cols-subgrid content-start gap-y-0.5">
              {runningAgents.map((agent) => {
                const age = formatElapsed(agent.startedAt, now);
                const isStopping = stoppingAgentIds.has(agent.id);
                const archetype = agent.archetype
                  ? agent.archetype.charAt(0).toUpperCase() + agent.archetype.slice(1)
                  : "General";
                const actionText =
                  agent.currentAction?.trim() ||
                  (agent.status === "waiting_approval"
                    ? "Awaiting approval…"
                    : agent.status === "queued"
                      ? "Queued…"
                      : null);
                return (
                  <li
                    key={agent.id}
                    data-agent-id={agent.id}
                    data-agent-status={agent.status}
                    className="group col-span-4 grid min-h-8 min-w-0 grid-cols-subgrid items-center rounded-[6px] px-1.5 py-1 hover:bg-[var(--surface-inset,#f2f2f2)] focus-within:bg-[var(--surface-inset,#f2f2f2)] [@media(hover:none)]:min-h-11"
                  >
                    {agent.status === "waiting_approval" ? (
                      <span
                        data-testid="subagent-dock-waiting"
                        aria-label="Awaiting approval"
                        className="h-2 w-2 rounded-full bg-amber-500 animate-pulse motion-reduce:animate-none"
                      />
                    ) : agent.status === "queued" ? (
                      <span
                        data-testid="subagent-dock-queued"
                        aria-label="Queued"
                        className="h-2 w-2 rounded-full bg-neutral-400"
                      />
                    ) : (
                      <SubagentProgressIndicator testId="subagent-dock-spinner" />
                    )}
                    <button
                      type="button"
                      data-slot="session-activity-select"
                      className="col-span-2 grid min-w-0 grid-cols-subgrid items-center text-left text-[13px] leading-5 tracking-[-0.04px] text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                      aria-label={`Open ${agent.name} activity`}
                      onClick={() => {
                        setIsOpen(false);
                        onSelectAgent(agent.id);
                        onInspectAgent?.(swarmId, agent.id);
                      }}
                    >
                      <span className="truncate font-[530] leading-5 text-[var(--text-strong,#161616)]">
                        {archetype}
                      </span>
                      <span className="min-w-0 truncate font-[440] leading-5 text-[var(--text-weak,#5c5c5c)]">
                        {actionText ? `${agent.name} · ${actionText}` : agent.name}
                      </span>
                    </button>
                    <span
                      className="col-start-4 grid min-w-7 items-center justify-items-end"
                      data-slot="session-activity-end"
                    >
                      <span
                        data-slot="session-activity-elapsed"
                        aria-label={age === "—" ? "Run duration unavailable" : `Running for ${age}`}
                        className="col-start-1 row-start-1 inline-flex items-center whitespace-nowrap text-[11px] leading-5 tabular-nums text-[var(--text-muted,#808080)] group-hover:invisible group-focus-within:invisible [@media(hover:none)]:visible"
                      >
                        {age}
                      </span>
                      <button
                        type="button"
                        aria-label={
                          isStopping ? `Stopping ${agent.name}` : `Terminate ${agent.name}`
                        }
                        title="Terminate subagent"
                        disabled={isStopping}
                        onClick={() => void stopAgent(agent.id)}
                        data-slot="session-activity-stop"
                        className="invisible col-start-1 row-start-1 inline-flex h-7 w-7 items-center justify-center rounded-md border-0 text-[var(--text-weak,#5c5c5c)] opacity-0 transition-[opacity,visibility] hover:bg-red-50 hover:text-red-700 focus-visible:visible focus-visible:opacity-100 focus-visible:outline-none disabled:cursor-wait disabled:opacity-60 group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100 [@media(hover:none)]:visible [@media(hover:none)]:h-11 [@media(hover:none)]:w-11 [@media(hover:none)]:opacity-100"
                      >
                        {isStopping ? (
                          <LoaderCircle
                            size={14}
                            className="animate-spin motion-reduce:animate-none"
                          />
                        ) : (
                          <X size={14} />
                        )}
                      </button>
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        <button
          ref={triggerRef}
          type="button"
          aria-expanded={isOpen}
          aria-haspopup="dialog"
          aria-controls={isOpen ? "subagent-lifecycle-popover" : undefined}
          aria-label={`${isOpen ? "Hide" : "Show"} ${countLabel}`}
          data-expanded={isOpen || undefined}
          data-testid="subagent-lifecycle-dock"
          onClick={() => setIsOpen((open) => !open)}
          data-component="session-activity-chip"
          data-composer-pill
          className="inline-flex h-8 min-w-0 max-w-full items-center gap-1.5 rounded-[8px] border-0 bg-[var(--surface-raised,#fafafa)] px-2.5 text-[13px] font-[440] leading-5 tracking-[-0.04px] text-[var(--text-strong,#161616)] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.08)] transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#7698fd)] [@media(hover:none)]:min-h-11"
        >
          <span
            data-composer-pill-icon
            className="flex h-4 w-4 shrink-0 items-center justify-center"
          >
            {waitingApprovalCount > 0 &&
            runningAgents.every((agent) => agent.status === "waiting_approval") ? (
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-full bg-amber-500 animate-pulse motion-reduce:animate-none"
              />
            ) : (
              <SubagentProgressIndicator testId="subagent-dock-spinner" />
            )}
          </span>
          <span className="min-w-0 truncate tabular-nums">{countLabel}</span>
        </button>
      </div>
    </div>
  );
}
