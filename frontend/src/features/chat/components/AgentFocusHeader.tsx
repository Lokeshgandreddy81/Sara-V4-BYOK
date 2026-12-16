import React from "react";
import { ArrowLeft } from "lucide-react";
import type { ChatSubagentNode } from "@charan-interiors/contracts";
import { moveFocusInContainer } from "../state/workspaceKeyboard";
import { subagentStatusDotClass } from "../state/workspaceStatusDots";

interface AgentFocusHeaderProps {
  /** Title of the chat that started these agents; the back button returns to it. */
  parentTitle: string;
  /** Every agent in the run, in roster order, so siblings are one click away. */
  agents: readonly ChatSubagentNode[];
  activeAgentIds: readonly string[];
  onBack: () => void;
  onSelectAgent: (agentId: string) => void;
  actions?: React.ReactNode;
}

/**
 * Top bar of the full-screen agent view: a way back to the parent chat, then one tab per agent
 * in the run with a status dot, so switching workers never means going back to the chat.
 */
export function AgentFocusHeader({
  parentTitle,
  agents,
  activeAgentIds,
  onBack,
  onSelectAgent,
  actions,
}: AgentFocusHeaderProps) {
  const active = new Set(activeAgentIds);
  return (
    <div
      data-testid="agent-focus-header"
      className="flex min-h-11 shrink-0 items-center gap-2 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base,#ffffff)] px-2 sm:px-3"
    >
      <button
        type="button"
        data-testid="agent-focus-back"
        aria-label={`Back to ${parentTitle}`}
        title={`Back to ${parentTitle}`}
        onClick={onBack}
        className="inline-flex h-8 min-w-0 max-w-[40%] shrink-0 items-center gap-1.5 rounded-md border-0 bg-transparent px-2 text-[12.5px] font-medium text-[var(--text-weak,#5c5c5c)] transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#7698fd)] cursor-pointer sm:max-w-[16rem]"
      >
        <ArrowLeft size={14} strokeWidth={1.85} aria-hidden="true" className="shrink-0" />
        <span className="min-w-0 truncate">{parentTitle}</span>
      </button>
      <span
        aria-hidden="true"
        className="h-4 w-px shrink-0 bg-[var(--border-weak,rgba(0,0,0,0.12))]"
      />
      <div
        role="tablist"
        aria-label="Agents in this run"
        data-testid="agent-focus-tabs"
        className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        onKeyDown={(event) =>
          moveFocusInContainer(event.currentTarget, '[role="tab"]', event, "horizontal")
        }
      >
        {agents.map((agent) => {
          const selected = active.has(agent.id);
          return (
            <button
              key={agent.id}
              type="button"
              role="tab"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              data-testid="agent-focus-tab"
              data-agent-id={agent.id}
              data-agent-status={agent.status}
              title={agent.currentAction ? `${agent.name} · ${agent.currentAction}` : agent.name}
              onClick={() => onSelectAgent(agent.id)}
              // The pill is drawn on the inner span: phones give every button a 46px touch target,
              // which would otherwise stretch the pill into an oval taller than the bar.
              className={`group/tab inline-flex max-w-[12rem] shrink-0 items-center rounded-full border-0 bg-transparent p-0 text-[12px] focus-visible:outline-none cursor-pointer ${
                selected
                  ? "font-medium text-[var(--text-strong,#161616)]"
                  : "font-[440] text-[var(--text-weak,#5c5c5c)] hover:text-[var(--text-strong,#161616)]"
              }`}
            >
              <span
                className={`inline-flex h-7 min-w-0 items-center gap-1.5 rounded-full px-2.5 transition-colors group-focus-visible/tab:ring-2 group-focus-visible/tab:ring-[var(--theme-focus-ring,#7698fd)] ${
                  selected
                    ? "bg-[var(--surface-inset,#f2f2f2)]"
                    : "group-hover/tab:bg-[var(--surface-raised,#fafafa)]"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${subagentStatusDotClass(agent.status)}`}
                />
                <span className="min-w-0 truncate">{agent.name}</span>
              </span>
            </button>
          );
        })}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-1">{actions}</div> : null}
    </div>
  );
}
