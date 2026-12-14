import React, { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight, CircleStop, RotateCcw } from "lucide-react";
import {
  type ChatSubagentNode,
  type ChatSubagentReviewStatus,
  type ChatSubagentStatus,
  type ChatSwarmState,
} from "@charan-interiors/contracts";
import { AgentInspectorDrawer } from "./AgentInspectorDrawer";
import { SubagentProgressIndicator } from "./SubagentProgressIndicator";
import { useSwarmHistory } from "./useSwarmHistory";
import { ActivityTimeline } from "./ActivityTimeline";
import type { LiveChatActivity } from "./thinkingProgress";
import {
  WORKSPACE_BUCKET_LABELS,
  classifyChildSessionStatusBucket,
  formatModelProviderTag,
  type WorkspaceStatusBucket,
} from "../state/workspaceNavigation";
import type { SwarmView } from "../state/swarmGraph";
import { moveFocusInContainer } from "../state/workspaceKeyboard";
import { SwarmDependencyGraph } from "./SwarmDependencyGraph";

const SWARM_VIEWS: ReadonlyArray<{ value: SwarmView; label: string }> = [
  { value: "list", label: "List" },
  { value: "graph", label: "Graph" },
  { value: "split", label: "Split" },
];

interface AgentSwarmPanelProps {
  swarm: ChatSwarmState;
  elapsedSeconds?: number;
  defaultExpanded?: boolean;
  showCompletionDuration?: boolean;
  collapseAfterResponse?: boolean;
  inspectorAgentId?: string | null;
  inspectorSwarmId?: string | null;
  onInspectAgent?: (swarmId: string, agentId: string) => void;
  onCloseInspector?: () => void;
  onCancelAgent?: (swarmId: string, agentId: string) => Promise<boolean>;
  /** Starts a tracked retry of an interrupted child; the Retry action shows only when set. */
  onRetryAgent?: (swarmId: string, agentId: string) => void;
  /** Children with a pending patch review or permission prompt. */
  awaitingApprovalAgentIds?: ReadonlySet<string>;
  onResizeAgentPreview?: (event: React.PointerEvent<HTMLDivElement>) => void;
  showInlineAgentPreview?: boolean;
  activities?: LiveChatActivity[];
  interruptedRunNotice?: { runId: string; onResume?: () => void } | null;
}

function formatCompactTokens(totalTokens?: number): string | null {
  if (typeof totalTokens !== "number" || !Number.isFinite(totalTokens) || totalTokens < 0) {
    return null;
  }
  return totalTokens >= 1_000
    ? `${(totalTokens / 1_000).toFixed(1)}k tok`
    : `${Math.round(totalTokens)} tok`;
}

function formatCostLabel(agents: readonly ChatSubagentNode[]): string | null {
  // Use the worker's recorded estimate. Browser catalog prices can change after the run.
  const reported = agents.filter(
    (agent) =>
      agent.usage ||
      agent.pricingStatus ||
      agent.estimatedCostUsd !== undefined ||
      agent.billedCostUsd !== undefined
  );
  if (!reported.length) return null;
  const allBilled =
    reported.length === agents.length &&
    reported.every((agent) => agent.billedCostUsd !== undefined);
  let total = 0;
  let incomplete = reported.length < agents.length;
  let hasPrice = false;
  for (const agent of reported) {
    const amount = allBilled ? agent.billedCostUsd : agent.estimatedCostUsd;
    if (amount === undefined || (!allBilled && agent.pricingStatus === "unpriced")) {
      incomplete = true;
      continue;
    }
    if (!allBilled && (agent.pricingStatus === "partial" || (agent.unpricedTokens ?? 0) > 0))
      incomplete = true;
    total += amount;
    hasPrice = true;
  }
  if (!hasPrice || (incomplete && total === 0)) return "Cost unknown";
  const amount = total > 0 && total < 0.01 ? "<$0.01" : `$${total.toFixed(2)}`;
  return `${allBilled ? "Billed" : "Est."} ${amount}${incomplete ? " + unknown" : ""}`;
}

function agentUsageTitle(agent: ChatSubagentNode): string {
  return [
    agent.usage &&
      `${agent.usage.inputTokens.toLocaleString()} in / ${agent.usage.outputTokens.toLocaleString()} out`,
    agent.providerId,
    agent.catalogModelId ?? agent.modelId,
    formatCostLabel([agent]),
    agent.pricingVersion,
    agent.unpricedTokens ? `${agent.unpricedTokens.toLocaleString()} unpriced tokens` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

function statusLabel(status: ChatSubagentStatus, reviewStatus?: ChatSubagentReviewStatus) {
  if (reviewStatus === "pending") return "Reviewing";
  if (reviewStatus === "failed") return "Review failed";
  if (status === "running") return "Thinking";
  if (status === "idle") return "Ready for follow-up";
  if (status === "closed") return "Closed";
  if (status === "aborted") return "Aborted";
  if (status === "completed") return "Complete";
  if (status === "released") return "Released";
  if (status === "failed") return "Failed";
  if (status === "timed_out") return "Timed out";
  if (status === "cancelled") return "Stopped";
  return "Queued";
}

const BUCKET_DOT_CLASSES: Record<WorkspaceStatusBucket, string> = {
  active: "bg-sky-500",
  awaiting_approval: "bg-amber-500",
  interrupted: "bg-rose-500",
  finished: "bg-neutral-400",
};

function coordinationAgentName(agentId: string, agents: ChatSubagentNode[]) {
  if (agentId === "coordinator") return "Coordinator";
  if (agentId === "Sara") return "Sara";
  return agents.find((agent) => agent.id === agentId || agent.name === agentId)?.name ?? agentId;
}

function CoordinationSummary({ swarm }: { swarm: ChatSwarmState }) {
  const decisions =
    swarm.digest?.agreedDecisions.map(({ topic, decision }) => `${topic}: ${decision}`) ?? [];
  const resolved = swarm.messages
    .filter(
      (message) =>
        (message.kind === "reconciliation" || message.kind === "handoff") &&
        message.status === "completed"
    )
    .slice(0, 4)
    .map((message) =>
      message.kind === "reconciliation"
        ? `Sara’s follow-up to ${coordinationAgentName(message.to, swarm.agents)} completed.`
        : `Handoff from ${coordinationAgentName(message.from, swarm.agents)} to ${coordinationAgentName(message.to, swarm.agents)} completed.`
    );
  const caveats = swarm.digest?.unresolvedCaveats.slice(0, 4) ?? [];
  if (!decisions.length && !resolved.length && !caveats.length) return null;
  return (
    <section
      aria-label="Coordination summary"
      className="mt-3 w-full space-y-2 rounded-lg border border-black/[0.07] bg-white px-3 py-2.5 text-[12px] font-[440] text-[var(--text-weak,#5c5c5c)]"
    >
      {decisions.length > 0 && (
        <div>
          <h3 className="font-medium text-neutral-900">Agreed constraints</h3>
          <ul className="mt-1 list-disc space-y-1 pl-4">
            {decisions.map((decision) => (
              <li key={decision}>{decision}</li>
            ))}
          </ul>
        </div>
      )}
      {resolved.length > 0 && (
        <div>
          <h3 className="font-medium text-neutral-900">Resolved coordination</h3>
          <ul className="mt-1 list-disc space-y-1 pl-4">
            {resolved.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      )}
      {caveats.length > 0 && (
        <div>
          <h3 className="font-medium text-neutral-900">Caveats</h3>
          <ul className="mt-1 list-disc space-y-1 pl-4">
            {caveats.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

export function AgentSwarmPanel({
  swarm,
  elapsedSeconds = 0,
  defaultExpanded = true,
  showCompletionDuration = true,
  collapseAfterResponse = false,
  inspectorAgentId: controlledInspectorAgentId,
  inspectorSwarmId: controlledInspectorSwarmId,
  onInspectAgent,
  onCloseInspector,
  onCancelAgent,
  onRetryAgent,
  awaitingApprovalAgentIds,
  onResizeAgentPreview,
  showInlineAgentPreview = true,
  activities,
  interruptedRunNotice,
}: AgentSwarmPanelProps) {
  const [isExpanded, setIsExpanded] = useState(defaultExpanded && swarm.phase !== "synthesizing");
  const [localInspectorAgentId, setLocalInspectorAgentId] = useState<string | null>(null);
  // The compact list stays the default; the graph is an optional view of the same agents.
  const [view, setView] = useState<SwarmView>("list");
  const inspectorTriggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (collapseAfterResponse || swarm.phase === "synthesizing") setIsExpanded(false);
  }, [collapseAfterResponse, swarm.phase]);

  const totalCount = swarm.agents.length;
  const countLabel = `${totalCount} ${totalCount === 1 ? "subagent" : "subagents"}`;
  const totalSwarmTokens = swarm.agents.reduce(
    (sum, agent) => sum + (agent.usage?.totalTokens ?? 0),
    0
  );
  const totalTokensLabel = swarm.agents.some((agent) => agent.usage)
    ? formatCompactTokens(totalSwarmTokens)
    : null;
  const costLabel = formatCostLabel(swarm.agents);
  const accountingLabel = [totalTokensLabel, costLabel].filter(Boolean).join(" · ");
  const elapsed = Math.floor(elapsedSeconds);
  const completedCount = swarm.agents.filter((agent) => agent.status === "completed").length;
  const idleCount = swarm.agents.filter((agent) => agent.status === "idle").length;
  const failedCount = swarm.agents.filter(
    (agent) => agent.status === "failed" || agent.reviewStatus === "failed"
  ).length;
  const timedOutCount = swarm.agents.filter((agent) => agent.status === "timed_out").length;
  const cancelledCount = swarm.agents.filter((agent) => agent.status === "cancelled").length;
  const releasedCount = swarm.agents.filter((agent) => agent.status === "released").length;
  const abortedCount = swarm.agents.filter((agent) => agent.status === "aborted").length;
  const closedCount = swarm.agents.filter((agent) => agent.status === "closed").length;
  const handoffCount = swarm.messages.filter(
    (message) => message.kind === "handoff" || (message.kind === undefined && message.round > 1)
  ).length;
  const isDelegating = ["planning", "spawning"].includes(swarm.phase);
  const hasRunningAgents = swarm.agents.some((agent) => agent.status === "running");
  const coordinationMessages = swarm.messages.filter(
    (message) =>
      message.round > 1 ||
      ["update", "followup", "handoff", "reconciliation", "verification"].includes(
        message.kind ?? ""
      )
  );

  const roster = useSwarmHistory(swarm.swarmId, "Subagent pages", swarm.agents, 12, false);
  const coordination = useSwarmHistory(
    swarm.swarmId,
    "Coordination history pages",
    coordinationMessages,
    12
  );

  const activeInspectorAgentId =
    controlledInspectorAgentId !== undefined
      ? controlledInspectorSwarmId === undefined || controlledInspectorSwarmId === swarm.swarmId
        ? controlledInspectorAgentId
        : null
      : localInspectorAgentId;
  const inspectedAgent = swarm.agents.find((agent) => agent.id === activeInspectorAgentId);
  const closeInspector = useCallback(() => {
    setLocalInspectorAgentId(null);
    onCloseInspector?.();
    window.requestAnimationFrame(() => inspectorTriggerRef.current?.focus());
  }, [onCloseInspector]);

  const completionLabel =
    swarm.phase === "completed"
      ? [
          showCompletionDuration ? `Thought for ${elapsed}s` : "",
          handoffCount > 0 ? `${handoffCount} ${handoffCount === 1 ? "handoff" : "handoffs"}` : "",
          failedCount > 0 ? `${failedCount} failed` : "",
          idleCount > 0 ? `${idleCount} ready for follow-up` : "",
          timedOutCount > 0 ? `${timedOutCount} timed out` : "",
          abortedCount > 0 ? `${abortedCount} aborted` : "",
          closedCount > 0 ? `${closedCount} closed` : "",
          releasedCount > 0 ? `${releasedCount} released` : "",
          cancelledCount > 0 ? `${cancelledCount} stopped` : "",
        ]
          .filter(Boolean)
          .join(" · ") || "Specialist work complete"
      : swarm.phase === "failed"
        ? `Failed${completedCount > 0 ? ` · ${completedCount} complete` : ""}`
        : swarm.phase === "cancelled"
          ? `Cancelled${completedCount > 0 ? ` · ${completedCount} complete` : ""}`
          : swarm.phase === "planning"
            ? "Mapping out the specialist plan"
            : swarm.phase === "spawning"
              ? `Launching ${totalCount} ${totalCount === 1 ? "specialist" : "specialists"}`
              : swarm.phase === "deliberating"
                ? "Reviewing findings"
                : swarm.phase === "handoffs"
                  ? "Waiting on specialist updates"
                  : swarm.phase === "verifying"
                    ? "Cross-checking findings for gaps"
                    : swarm.phase === "synthesizing"
                      ? "Bringing findings together"
                      : `Thinking ${elapsed}s`;

  return (
    <section
      aria-label="Agent activity"
      data-testid="chat-agent-swarm"
      className="w-full bg-transparent select-text"
    >
      {totalCount === 0 ? (
        <>
          <div
            className="mb-2 inline-flex h-9 w-fit max-w-full items-center gap-2 rounded-[8px] border-0 bg-[var(--surface-inset,#f2f2f2)] px-3 text-[13px] font-[530] leading-5 tracking-[-0.04px] text-[var(--text-strong,#161616)]"
            role="status"
            aria-live="polite"
            data-testid={isDelegating ? "chat-agent-delegating" : undefined}
            data-component={isDelegating ? "task-tool-delegating" : undefined}
          >
            {isDelegating && <SubagentProgressIndicator />}
            <span
              className={
                isDelegating ? "opencode-shimmer-text min-w-0 truncate" : "min-w-0 truncate"
              }
            >
              {isDelegating ? "Delegating subagents…" : completionLabel}
            </span>
          </div>
          <ActivityTimeline activities={activities} />
        </>
      ) : (
        <>
          {interruptedRunNotice && (
            <div
              data-testid="swarm-interrupted-banner"
              role="status"
              className="mb-2 flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[12px] text-amber-900"
            >
              <span>Run interrupted on server restart; settled findings were preserved.</span>
              {interruptedRunNotice.onResume && (
                <button
                  type="button"
                  onClick={interruptedRunNotice.onResume}
                  className="shrink-0 rounded-md bg-amber-900 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-amber-800"
                >
                  Resume from checkpoint
                </button>
              )}
            </div>
          )}
          {swarm.planningFallback && (
            <p
              className="mb-2 text-[12px] font-[440] text-[var(--text-muted,#808080)]"
              role="status"
            >
              Using default specialist assignments
            </p>
          )}
          <button
            type="button"
            aria-expanded={isExpanded}
            aria-label={`${isExpanded ? "Hide" : "Show"} ${countLabel}`}
            onClick={() => setIsExpanded((previous) => !previous)}
            className="mb-2 inline-flex h-8 min-w-0 items-center gap-2 rounded-[8px] border-0 bg-[var(--surface-raised,#fafafa)] px-2.5 text-[13px] font-[530] tracking-[-0.04px] text-[var(--text-strong,#161616)] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.08)] transition-colors hover:bg-[var(--surface-inset,#f2f2f2)]"
          >
            {(hasRunningAgents || isDelegating) && <SubagentProgressIndicator />}
            <span
              className={`truncate ${hasRunningAgents || isDelegating ? "opencode-shimmer-text" : ""}`}
            >
              {completionLabel}
            </span>
            <span className="shrink-0 rounded-[5px] border-0 bg-white px-2 py-0.5 text-[12px] font-[440] tabular-nums text-[var(--text-weak,#5c5c5c)] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.08)]">
              {countLabel}
            </span>
            {accountingLabel && (
              <span
                data-testid="swarm-total-tokens"
                title={[
                  totalTokensLabel &&
                    `${totalSwarmTokens.toLocaleString()} reported specialist tokens`,
                  costLabel,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                className="shrink-0 rounded-[5px] border-0 bg-white px-2 py-0.5 text-[11px] font-[440] tabular-nums text-[var(--text-weak,#5c5c5c)] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.08)]"
              >
                {accountingLabel}
              </span>
            )}
            <ChevronDown
              size={13}
              aria-hidden="true"
              className={`text-[var(--text-weak,#5c5c5c)] transition-transform ${isExpanded ? "rotate-180" : ""}`}
            />
          </button>
          <div className="chat-activity-collapse" data-open={isExpanded} aria-hidden={!isExpanded}>
            <div>
              {swarm.agents.length > 1 && (
                <div
                  role="group"
                  aria-label="Subagent view"
                  onKeyDown={(event) =>
                    moveFocusInContainer(event.currentTarget, "button", event, "horizontal")
                  }
                  className="flex items-center justify-end gap-1 pt-1.5"
                >
                  {SWARM_VIEWS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      data-testid={`swarm-view-${option.value}`}
                      aria-pressed={view === option.value}
                      onClick={() => setView(option.value)}
                      className={`inline-flex h-6 items-center rounded-full border px-2 text-[11px] font-medium transition-colors cursor-pointer ${
                        view === option.value
                          ? "border-[var(--text-strong,#171717)] bg-[var(--text-strong,#171717)] text-white"
                          : "border-[var(--border-weak,rgba(0,0,0,0.1))] bg-transparent text-[var(--text-weak,#5c5c5c)] hover:text-[var(--text-strong,#171717)]"
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              )}
              <div
                data-swarm-view={view}
                className={view === "split" ? "grid gap-3 md:grid-cols-2" : undefined}
              >
                {view !== "graph" && (
                  <ul
                    className="space-y-1.5 pt-1.5"
                    aria-label="Subagents"
                    data-testid="compact-task-list"
                    onKeyDown={(event) =>
                      moveFocusInContainer(
                        event.currentTarget,
                        '[data-testid="chat-agent-row"]',
                        event,
                        "vertical"
                      )
                    }
                  >
                    {roster.items.map((agent) => {
                      const stateLabel = statusLabel(agent.status, agent.reviewStatus);
                      const runningToolEvents = swarm.toolEvents.filter(
                        (event) => event.agentId === agent.id && event.status === "running"
                      );
                      const activeToolEvent = runningToolEvents[0];
                      const extraRunningTools = runningToolEvents.length - 1;
                      const toolSummary = agent.toolSummary;
                      const bucket = classifyChildSessionStatusBucket(agent.status, {
                        hasPendingPatch: awaitingApprovalAgentIds?.has(agent.id) ?? false,
                      });
                      const modelTag = formatModelProviderTag(agent);
                      const isLive = agent.status === "running" || agent.status === "queued";
                      return (
                        <li key={agent.id} className="flex min-w-0 items-center gap-1">
                          <button
                            type="button"
                            aria-label={`Open ${agent.name} preview · ${stateLabel}`}
                            onClick={(event) => {
                              inspectorTriggerRef.current = event.currentTarget;
                              setLocalInspectorAgentId(agent.id);
                              onInspectAgent?.(swarm.swarmId, agent.id);
                            }}
                            data-testid="chat-agent-row"
                            data-agent-id={agent.id}
                            data-agent-status={agent.status}
                            data-review-status={agent.reviewStatus ?? "none"}
                            data-status-bucket={bucket}
                            data-component="task-tool-card"
                            className="group flex w-full min-w-0 items-center gap-2 rounded-none border-0 bg-transparent p-0 text-left text-[13px] text-neutral-900 shadow-none dark:text-neutral-900"
                          >
                            <div
                              data-component="task-tool-surface"
                              className="flex min-w-0 flex-1 items-center gap-2 rounded-[8px] bg-neutral-100 px-3 py-2"
                            >
                              {agent.status === "running" && (
                                <SubagentProgressIndicator testId="subagent-progress-indicator" />
                              )}
                              <span
                                data-component="task-tool-title"
                                className="h-5 shrink-0 text-[13px] font-[530] leading-5 tracking-[-0.04px] text-[var(--text-strong,#161616)]"
                              >
                                {agent.name}
                              </span>
                              <span
                                data-testid="chat-agent-status-pill"
                                className="inline-flex h-5 shrink-0 items-center gap-1 rounded-full bg-white px-2 text-[11px] font-[500] text-[var(--text-weak,#5c5c5c)] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.08)]"
                              >
                                <span
                                  aria-hidden="true"
                                  className={`h-1.5 w-1.5 rounded-full ${BUCKET_DOT_CLASSES[bucket]}`}
                                />
                                {WORKSPACE_BUCKET_LABELS[bucket]}
                              </span>
                              {modelTag && (
                                <span
                                  data-testid="chat-agent-model-tag"
                                  title={modelTag}
                                  className="hidden max-w-[9rem] shrink truncate rounded-full px-1.5 text-[11px] font-[440] text-[var(--text-muted,#808080)] sm:inline"
                                >
                                  {modelTag}
                                </span>
                              )}
                              {activeToolEvent ? (
                                <span
                                  data-slot="basic-tool-tool-subtitle"
                                  className="min-w-0 flex-1 truncate text-[13px] font-[440] leading-5 tracking-[-0.04px] text-[var(--text-weak,#5c5c5c)]"
                                >
                                  {extraRunningTools > 0
                                    ? `${activeToolEvent.summary} (+${extraRunningTools} more)`
                                    : activeToolEvent.summary}
                                </span>
                              ) : toolSummary ? (
                                <span
                                  data-slot="basic-tool-tool-subtitle"
                                  className="min-w-0 flex-1 truncate text-[13px] font-[440] leading-5 tracking-[-0.04px] text-[var(--text-weak,#5c5c5c)]"
                                  data-testid="chat-agent-tool-summary"
                                >
                                  {toolSummary.calls}{" "}
                                  {toolSummary.calls === 1 ? "tool result" : "tool results"} ·{" "}
                                  {toolSummary.grounded} succeeded
                                </span>
                              ) : null}
                              {agent.usage ? (
                                <span
                                  data-testid="chat-agent-token-badge"
                                  title={agentUsageTitle(agent)}
                                  className="ml-auto shrink-0 text-[11px] font-[440] tabular-nums text-[var(--text-muted,#808080)]"
                                >
                                  {formatCompactTokens(agent.usage.totalTokens)}
                                </span>
                              ) : null}
                            </div>
                            <div
                              data-component="task-tool-action"
                              className="-translate-x-1 flex w-0 shrink-0 items-center justify-center overflow-hidden text-[var(--text-muted,#808080)] opacity-0 transition-[width,margin,opacity,transform] duration-150 group-hover:ml-0.5 group-hover:w-4 group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:ml-0.5 group-focus-visible:w-4 group-focus-visible:translate-x-0 group-focus-visible:opacity-100 [@media(hover:none)]:ml-0.5 [@media(hover:none)]:w-4 [@media(hover:none)]:translate-x-0 [@media(hover:none)]:opacity-100"
                            >
                              <ChevronRight size={13} aria-hidden="true" />
                            </div>
                          </button>
                          {isLive && onCancelAgent && (
                            <button
                              type="button"
                              data-testid="chat-agent-stop"
                              aria-label={`Stop ${agent.name}`}
                              title="Stop agent"
                              onClick={() => void onCancelAgent(swarm.swarmId, agent.id)}
                              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-muted,#808080)] hover:bg-black/[0.06] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                            >
                              <CircleStop size={13} aria-hidden="true" />
                            </button>
                          )}
                          {bucket === "interrupted" && onRetryAgent && (
                            <button
                              type="button"
                              data-testid="chat-agent-retry"
                              aria-label={`Retry ${agent.name}`}
                              title="Retry agent"
                              onClick={() => onRetryAgent(swarm.swarmId, agent.id)}
                              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-muted,#808080)] hover:bg-black/[0.06] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                            >
                              <RotateCcw size={13} aria-hidden="true" />
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
                {view !== "list" && (
                  <SwarmDependencyGraph
                    agents={swarm.agents}
                    activeAgentId={activeInspectorAgentId}
                    awaitingApprovalAgentIds={awaitingApprovalAgentIds}
                    onSelectAgent={(agentId, trigger) => {
                      inspectorTriggerRef.current = trigger;
                      setLocalInspectorAgentId(agentId);
                      onInspectAgent?.(swarm.swarmId, agentId);
                    }}
                  />
                )}
              </div>
              {roster.controls}
              <ActivityTimeline activities={activities} />
              {coordinationMessages.length > 0 && (
                <section
                  aria-label="Agent coordination"
                  className="mt-3 border-t border-black/[0.06] pt-3"
                >
                  <h3 className="mb-2 text-[13px] font-[530] tracking-[-0.04px] text-[var(--text-strong,#161616)]">
                    Coordination history
                  </h3>
                  <ol className="space-y-1.5">
                    {coordination.items.map((message) => {
                      const from =
                        message.from === "coordinator"
                          ? "Coordinator"
                          : message.from === "Sara"
                            ? "Sara"
                            : (swarm.agents.find(
                                (agent) => agent.id === message.from || agent.name === message.from
                              )?.name ?? message.from);
                      const to =
                        message.to === "coordinator"
                          ? "Coordinator"
                          : message.to === "Sara"
                            ? "Sara"
                            : (swarm.agents.find(
                                (agent) => agent.id === message.to || agent.name === message.to
                              )?.name ?? message.to);
                      const kind =
                        message.kind === "reconciliation"
                          ? "Conflict resolution"
                          : message.kind === "followup"
                            ? "Follow-up"
                            : message.kind === "verification"
                              ? "Verification"
                              : message.kind === "update"
                                ? "Update"
                                : message.kind === "decision"
                                  ? "Decision"
                                  : "Handoff";
                      const status =
                        message.status === "failed"
                          ? "Reply unavailable"
                          : message.status === "sent"
                            ? "Awaiting reply"
                            : message.status === "completed"
                              ? "Reply received"
                              : "In progress";
                      return (
                        <li
                          key={message.id}
                          className="flex min-w-0 flex-wrap items-center gap-x-2 text-[12px] font-[440] text-[var(--text-weak,#5c5c5c)]"
                        >
                          <span className="font-[530] text-[var(--text-strong,#161616)]">
                            {kind}
                          </span>
                          <span>
                            {from} → {to}
                          </span>
                          <span className="rounded-full bg-[var(--surface-inset,#f5f5f5)] px-2 py-0.5 text-[11px] font-[500] text-[var(--text-weak,#5c5c5c)]">
                            {status}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                  {coordination.controls}
                </section>
              )}
              <CoordinationSummary swarm={swarm} />
            </div>
          </div>
        </>
      )}
      {showInlineAgentPreview && inspectedAgent && (
        <AgentInspectorDrawer
          swarm={swarm}
          agent={inspectedAgent}
          onClose={closeInspector}
          onCancelAgent={onCancelAgent}
          onResizeStart={onResizeAgentPreview}
        />
      )}
    </section>
  );
}
