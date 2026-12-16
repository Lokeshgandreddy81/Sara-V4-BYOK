import React from "react";
import { ArrowLeft } from "lucide-react";
import {
  WORKSPACE_BUCKET_LABELS,
  formatActivityAge,
  type AgentRailItem,
} from "../state/workspaceNavigation";
import { moveFocusInContainer } from "../state/workspaceKeyboard";
import { subagentStatusDotClass, WORKSPACE_BUCKET_DOT_CLASSES } from "../state/workspaceStatusDots";

interface AgentsWorkspaceRailProps {
  /** Title of the chat whose agents are listed; the back button returns to it. */
  conversationTitle: string;
  agents: readonly AgentRailItem[];
  selectedAgentId: string | null;
  onSelectAgent: (agent: AgentRailItem) => void;
  onBack: () => void;
  /** Phones show the column as a drawer, like the chat sidebar it replaces. */
  isOpenOnMobile: boolean;
  onCloseOnMobile: () => void;
  now?: number;
}

function summarize(agents: readonly AgentRailItem[]): string {
  let working = 0;
  let approval = 0;
  for (const agent of agents) {
    if (agent.statusBucket === "awaiting_approval") approval += 1;
    else if (agent.status === "running") working += 1;
  }
  const parts: string[] = [];
  if (working > 0) parts.push(`${working} working`);
  if (approval > 0) parts.push(`${approval} need${approval === 1 ? "s" : ""} approval`);
  return parts.join(" · ");
}

function dotClass(agent: AgentRailItem): string {
  return agent.statusBucket === "awaiting_approval"
    ? WORKSPACE_BUCKET_DOT_CLASSES.awaiting_approval
    : subagentStatusDotClass(agent.status);
}

/**
 * Left column of the agents workspace: every agent of the chat, most urgent first. Picking one
 * shows it in the right panel while the chat itself stays in the middle.
 */
export function AgentsWorkspaceRail({
  conversationTitle,
  agents,
  selectedAgentId,
  onSelectAgent,
  onBack,
  isOpenOnMobile,
  onCloseOnMobile,
  now = Date.now(),
}: AgentsWorkspaceRailProps) {
  const summary = summarize(agents);
  return (
    <>
      {isOpenOnMobile && (
        <button
          type="button"
          aria-label="Close agents list"
          onClick={onCloseOnMobile}
          className="fixed inset-0 z-30 border-0 bg-black/20 md:hidden"
        />
      )}
      <aside
        aria-label={`Agents in ${conversationTitle}`}
        data-testid="agents-workspace-rail"
        className={`${
          isOpenOnMobile ? "flex" : "hidden"
        } absolute inset-y-0 left-0 z-40 h-full w-[260px] shrink-0 flex-col border-r border-[var(--border-weak,#ebebeb)] bg-[var(--theme-bg-canvas,#fafafa)] shadow-[12px_0_36px_-28px_rgba(0,0,0,0.18)] md:static md:flex md:shadow-none`}
      >
        <div className="shrink-0 px-2 pt-3 pb-2">
          <button
            type="button"
            data-testid="agents-workspace-back"
            aria-label={`Back to ${conversationTitle}`}
            title={`Back to ${conversationTitle}`}
            onClick={onBack}
            className="flex w-full min-w-0 items-center gap-2 rounded-[7px] border-0 bg-transparent px-2 py-1.5 text-left text-[13px] font-medium text-[var(--text-strong,#171717)] transition-colors hover:bg-[var(--surface-inset,#f0f0f0)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#7698fd)] cursor-pointer md:h-[30px]"
          >
            <ArrowLeft size={15} strokeWidth={1.8} aria-hidden="true" className="shrink-0" />
            <span className="min-w-0 truncate">{conversationTitle}</span>
          </button>
        </div>
        <div className="flex shrink-0 items-baseline justify-between gap-2 px-4 pb-1.5">
          <h2 className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--text-weak,#5c5c5c)]">
            Agents <span className="tabular-nums">({agents.length})</span>
          </h2>
          {summary && (
            <span
              data-testid="agents-workspace-summary"
              className="min-w-0 truncate text-[11px] tabular-nums text-[var(--text-muted,#808080)]"
            >
              {summary}
            </span>
          )}
        </div>
        {agents.length === 0 ? (
          <p className="px-4 py-2 text-[12.5px] text-[var(--text-muted,#808080)]">
            No agents in this chat yet.
          </p>
        ) : (
          <ol
            data-testid="agents-workspace-list"
            className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-3"
            onKeyDown={(event) =>
              moveFocusInContainer(
                event.currentTarget,
                '[data-testid="agents-workspace-row"]',
                event,
                "vertical"
              )
            }
          >
            {agents.map((agent) => {
              const selected = agent.id === selectedAgentId;
              const detail = agent.currentAction || agent.objective;
              // A second line only where it says something live: the step a working agent is
              // on, or that one is waiting on the user. Settled agents stay one quiet line.
              const liveLine =
                agent.statusBucket === "awaiting_approval"
                  ? "Needs your approval"
                  : agent.status === "running"
                    ? agent.currentAction
                    : null;
              return (
                <li key={agent.id}>
                  <button
                    type="button"
                    data-testid="agents-workspace-row"
                    data-agent-id={agent.id}
                    data-agent-status={agent.status}
                    data-status-bucket={agent.statusBucket}
                    aria-current={selected ? "true" : undefined}
                    title={detail ? `${agent.name} · ${detail}` : agent.name}
                    onClick={() => onSelectAgent(agent)}
                    className={`flex w-full min-w-0 items-start gap-2 rounded-[7px] border-0 px-2 py-1.5 text-left text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#7698fd)] cursor-pointer ${
                      selected
                        ? "bg-[var(--surface-inset,#e7e7e7)] font-medium text-[var(--text-strong,#171717)]"
                        : "bg-transparent text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-inset,#f0f0f0)] hover:text-[var(--text-strong,#171717)]"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full ${dotClass(agent)}`}
                    />
                    <span className="sr-only">{WORKSPACE_BUCKET_LABELS[agent.statusBucket]}: </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate leading-5">{agent.name}</span>
                      {liveLine && (
                        <span
                          data-testid="agents-workspace-row-live"
                          className={`truncate text-[11.5px] leading-4 ${
                            agent.statusBucket === "awaiting_approval"
                              ? "font-medium text-[var(--text-weak,#5c5c5c)]"
                              : "font-normal text-[var(--text-muted,#808080)]"
                          }`}
                        >
                          {liveLine}
                        </span>
                      )}
                    </span>
                    {agent.updatedAt !== null && (
                      <time
                        dateTime={new Date(agent.updatedAt).toISOString()}
                        className="shrink-0 text-[11px] font-normal leading-5 tabular-nums text-[var(--text-muted,#808080)]"
                      >
                        {formatActivityAge(agent.updatedAt, now)}
                      </time>
                    )}
                  </button>
                </li>
              );
            })}
          </ol>
        )}
      </aside>
    </>
  );
}
