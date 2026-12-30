import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock3,
  CornerDownRight,
  FileText,
  GitBranch,
  Globe,
  LoaderCircle,
  Pencil,
  RotateCcw,
  Search,
  Terminal,
  Wrench,
  X,
} from "lucide-react";
import type {
  ChatAgentToolEvent,
  ChatPermissionRequest,
  ChatSubagentNode,
  ChatSwarmState,
  SubagentAttemptRecord,
  SubagentPatchPreviewRecord,
  ChatElicitationValue,
} from "@charan-interiors/contracts";
import { AssistantResponse } from "./AssistantResponse";
import {
  AttemptHistorySection,
  ContextManifestSection,
  EffectiveAccessSection,
  SteeringReceiptsSection,
} from "./ChildSessionDetailSections";
import { OPENCODE_QUESTION_NEUTRAL_BTN } from "./intelligent-ui/OpenCodeQuestionCard";
import { PatchReviewCard, type PatchReviewActionState } from "./PatchReviewCard";
import { SubagentProgressIndicator } from "./SubagentProgressIndicator";
import { SubagentApprovalBar } from "./SubagentApprovalBar";
import type { PermissionDecision } from "../state/permissionGate";
import { formatSubagentDuration } from "./subagentDuration";
import { CHILD_RETRY_PROMPT, isLiveSubagentStatus } from "../state/workspaceNavigation";
import { useSwarmHistory } from "./useSwarmHistory";

/** The space above a question that was scrolled into view. */
const QUESTION_MARGIN_PX = 16;

interface AgentInspectorDrawerProps {
  swarm: ChatSwarmState;
  agent: ChatSubagentNode;
  onClose: () => void;
  onSelectAgent?: (agentId: string) => void;
  onMessageAgent?: (agent: ChatSubagentNode, prompt: string) => void;
  /** The whole report, where the agent itself only carries the beginning. */
  report?: string | undefined;
  childFollowUps?: ReadonlyArray<{ id: string; role: "user" | "assistant"; content: string }>;
  toolEvents?: readonly ChatAgentToolEvent[];
  /** The user's message that the agent has not answered yet. */
  pendingFollowUp?: string | null;
  followUpError?: string | null;
  onCancelAgent?: (swarmId: string, agentId: string) => Promise<boolean>;
  onResizeStart?: (event: React.PointerEvent<HTMLDivElement>) => void;
  onResizeByKeyboard?: (delta: number) => void;
  previewWidth?: number;
  previewMinWidth?: number;
  previewMaxWidth?: number;
  embedded?: boolean;
  /**
   * `focus` is the full-screen agent view: the surrounding bar owns navigation, so the back
   * button is hidden, and wide screens split the body into the work and its context.
   */
  variant?: "panel" | "focus";
  headerActions?: React.ReactNode;
  /** The run's pending permission request; shown here when this agent is the one asking. */
  pendingPermission?: ChatPermissionRequest | null;
  /** Gets the request id the user answered, so a newer request is never resolved by mistake. */
  onPermissionDecision?: (
    decision: PermissionDecision,
    permissionId?: string,
    formValues?: Record<string, ChatElicitationValue>
  ) => void;
  /** Persisted attempt history (initial run, retries, follow-ups) from the child detail endpoint. */
  attempts?: readonly SubagentAttemptRecord[];
  onBranchAgent?: (agent: ChatSubagentNode) => void | Promise<void>;
  isBranching?: boolean;
  openBranchesCount?: number;
  onReturnToOpenBranches?: () => void;
  patchPreview?: SubagentPatchPreviewRecord;
  patchActionState?: PatchReviewActionState;
  onLoadPatchDetail?: (subagentId: string) => void;
  onApplyPatch?: (patch: SubagentPatchPreviewRecord, files?: string[]) => void | Promise<void>;
  onRejectPatch?: (patch: SubagentPatchPreviewRecord) => void | Promise<void>;
  onVerifyPatch?: (patch: SubagentPatchPreviewRecord, command?: string) => void | Promise<void>;
  onRollbackPatch?: (patch: SubagentPatchPreviewRecord, files?: string[]) => void | Promise<void>;
  onCommentPatch?: (
    patch: SubagentPatchPreviewRecord,
    body: string,
    filePath?: string
  ) => Promise<boolean> | boolean | void;
  onRequestPatchRevision?: (
    patch: SubagentPatchPreviewRecord,
    note: string
  ) => Promise<boolean> | boolean | void;
}

function formatToolDuration(durationMs?: number): string | null {
  if (typeof durationMs !== "number" || !Number.isFinite(durationMs) || durationMs < 0) {
    return null;
  }
  return durationMs < 1_000 ? `${Math.round(durationMs)}ms` : `${(durationMs / 1_000).toFixed(1)}s`;
}

function formatTokenCount(totalTokens?: number): string | null {
  if (typeof totalTokens !== "number" || !Number.isFinite(totalTokens) || totalTokens <= 0) {
    return null;
  }
  return totalTokens >= 1_000
    ? `${(totalTokens / 1_000).toFixed(1)}k tok`
    : `${Math.round(totalTokens)} tok`;
}

function formatToolName(toolName: string): string {
  return toolName
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim();
}

function mergeAgentToolEvents(
  swarmToolEvents: readonly ChatAgentToolEvent[],
  agentId: string,
  extraToolEvents?: readonly ChatAgentToolEvent[]
): ChatAgentToolEvent[] {
  const combined = [
    ...swarmToolEvents.filter((event) => event.agentId === agentId),
    ...(extraToolEvents ?? []),
  ];
  const byId = new Map<string, ChatAgentToolEvent>();
  for (const event of combined) {
    const existing = byId.get(event.id);
    if (!existing) {
      byId.set(event.id, event);
      continue;
    }
    const existingTerminal = existing.status !== "running";
    const incomingTerminal = event.status !== "running";
    if (existingTerminal && !incomingTerminal) {
      continue;
    }
    if (!existingTerminal && incomingTerminal) {
      byId.set(event.id, event);
      continue;
    }
    if (typeof event.durationMs === "number" && typeof existing.durationMs !== "number") {
      byId.set(event.id, event);
    }
  }
  return Array.from(byId.values());
}

function statusLabel(agent: ChatSubagentNode) {
  if (agent.reviewStatus === "pending") return "Reviewing";
  if (agent.reviewStatus === "failed") return "Review failed";
  if (agent.status === "waiting_approval") return "Awaiting approval";
  if (agent.status === "running") return "Thinking";
  if (agent.status === "queued") return "Queued";
  if (agent.status === "idle") return "Ready for follow-up";
  if (agent.status === "cancelled") return "Stopped";
  if (agent.status === "timed_out") return "Timed out";
  if (agent.status === "aborted") return "Interrupted";
  if (agent.status === "failed") return "Failed";
  if (agent.status === "completed") return "Complete";
  if (agent.status === "unknown") return "Status unavailable";
  return agent.status.replaceAll("_", " ");
}

function isFailed(agent: ChatSubagentNode) {
  return (
    ["failed", "timed_out", "aborted", "cancelled"].includes(agent.status) ||
    agent.reviewStatus === "failed"
  );
}

/** Alt+Arrow moves by word in text fields (macOS Option+Arrow), so leave it to them. */
function isTextEntryTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLInputElement && !["button", "checkbox", "radio"].includes(target.type))
  );
}

export function AgentInspectorDrawer({
  swarm,
  agent,
  onClose,
  onSelectAgent,
  onMessageAgent,
  report,
  childFollowUps = [],
  toolEvents,
  pendingFollowUp = null,
  followUpError = null,
  onCancelAgent,
  onResizeStart,
  onResizeByKeyboard,
  previewWidth,
  previewMinWidth = 360,
  previewMaxWidth = 900,
  embedded = false,
  variant = "panel",
  headerActions,
  pendingPermission = null,
  onPermissionDecision,
  attempts,
  onBranchAgent,
  isBranching = false,
  openBranchesCount = 0,
  onReturnToOpenBranches,
  patchPreview,
  patchActionState,
  onLoadPatchDetail,
  onApplyPatch,
  onRejectPatch,
  onVerifyPatch,
  onRollbackPatch,
  onCommentPatch,
  onRequestPatchRevision,
}: AgentInspectorDrawerProps) {
  const drawerRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const composerTextareaRef = useRef<HTMLTextAreaElement>(null);
  const [isMobileModal, setIsMobileModal] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [childPrompt, setChildPrompt] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const result = agent.specialistResult;
  const answer = report ?? agent.summary;
  const hasStructuredResult = result && result.parseStatus !== "prose_fallback";
  const displayedToolEvents = mergeAgentToolEvents(swarm.toolEvents, agent.id, toolEvents);
  const scope = JSON.stringify([swarm.swarmId, agent.id]);
  const activity = useSwarmHistory(scope, "Agent activity pages", displayedToolEvents, 12);
  const followUps = useSwarmHistory(scope, "Follow-up pages", childFollowUps, 12);
  const activeToolEvent = displayedToolEvents.find((event) => event.status === "running");
  // What the agent is doing right now, when the stream says so. Shown in the header in place of
  // a generic "Thinking" so the title never contradicts the live step.
  const liveAction =
    agent.status === "running"
      ? activeToolEvent?.summary?.trim() || agent.currentAction?.trim() || null
      : agent.status === "waiting_approval"
        ? agent.currentAction?.trim() || null
        : null;
  const agentArchetypeCount = agent.archetype
    ? swarm.agents.filter((candidate) => candidate.archetype === agent.archetype).length
    : 0;
  const takeaways =
    swarm.digest?.agentTakeaways
      .filter(
        (item) =>
          item.title === agent.name ||
          (Boolean(agent.archetype) &&
            agentArchetypeCount === 1 &&
            item.archetype === agent.archetype &&
            !swarm.agents.some(
              (candidate) => candidate.id !== agent.id && candidate.name === item.title
            ))
      )
      .slice(0, 3) ?? [];
  const coordinationNotes = swarm.messages.filter((message) => {
    if (message.from === agent.id && message.to === "coordinator" && message.round === 1) {
      return false;
    }
    return (
      message.from === agent.id ||
      message.from === agent.name ||
      message.to === agent.id ||
      message.to === agent.name ||
      message.kind === "decision"
    );
  });
  const notes = useSwarmHistory(scope, "Coordination note pages", coordinationNotes, 8);
  const resolveAgreedDecisions = (): Array<{ topic: string; decision: string }> => {
    if (swarm.digest?.agreedDecisions.length) {
      return swarm.digest.agreedDecisions.slice(0, 6);
    }
    const liveDecisions: Array<{ topic: string; decision: string }> = [];
    const seen = new Set<string>();
    for (const message of swarm.messages) {
      if (message.kind !== "decision" || !message.content.trim()) continue;
      const separatorIndex = message.content.indexOf(": ");
      const topic =
        separatorIndex > 0 ? message.content.slice(0, separatorIndex).trim() : "Constraint";
      const decision =
        separatorIndex > 0
          ? message.content.slice(separatorIndex + 2).trim()
          : message.content.trim();
      const key = `${topic}\u0000${decision}`;
      if (!decision || seen.has(key)) continue;
      seen.add(key);
      liveDecisions.push({ topic, decision });
      if (liveDecisions.length >= 6) break;
    }
    return liveDecisions;
  };
  const agreedDecisions = resolveAgreedDecisions();
  const resolveAgentDisplayName = (agentRef: string) =>
    agentRef === "coordinator"
      ? "Coordinator"
      : (swarm.agents.find((item) => item.id === agentRef || item.name === agentRef)?.name ??
        agentRef);
  const elapsedMs =
    agent.status === "running" || agent.status === "waiting_approval"
      ? typeof agent.startedAt === "number"
        ? Math.max(0, now - agent.startedAt)
        : null
      : typeof agent.durationMs === "number"
        ? Math.max(0, agent.durationMs)
        : null;
  const elapsedSeconds = elapsedMs === null ? null : Math.floor(elapsedMs / 1_000);
  const elapsedLabel = elapsedSeconds === null ? null : formatSubagentDuration(elapsedSeconds);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 767px)");
    const update = () => setIsMobileModal(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (!isMobileModal || embedded) return;

    const drawer = drawerRef.current;
    if (!drawer) return;
    triggerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();

    // The pane is a fixed full-screen surface on narrow layouts. Inert every
    // sibling along its DOM path so background controls leave both tab and AT navigation.
    const previousInert = new Map<HTMLElement, boolean>();
    let current: HTMLElement = drawer;
    while (current.parentElement) {
      const parent = current.parentElement;
      for (const sibling of Array.from(parent.children)) {
        if (sibling === current || !(sibling instanceof HTMLElement)) continue;
        previousInert.set(sibling, sibling.inert);
        sibling.inert = true;
      }
      current = parent;
    }

    // While any stylesheet is loading, WebKit lets focus() on an inert element blur the focused
    // one. The chat behind this pane focuses its composer when it mounts, so take focus back.
    const keepFocusInside = ({ target, relatedTarget }: FocusEvent) => {
      if (!(target instanceof HTMLElement) || !(relatedTarget instanceof Element)) return;
      if (relatedTarget.closest("[inert]")) target.focus({ preventScroll: true });
    };
    drawer.addEventListener("focusout", keepFocusInside);

    return () => {
      drawer.removeEventListener("focusout", keepFocusInside);
      for (const [element, wasInert] of previousInert) element.inert = wasInert;
      if (triggerRef.current?.isConnected) triggerRef.current.focus();
    };
  }, [embedded, isMobileModal]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
        return;
      }
      if (
        !embedded &&
        onSelectAgent &&
        swarm.agents.length > 1 &&
        event.altKey &&
        !event.metaKey &&
        !event.ctrlKey &&
        (event.key === "ArrowLeft" || event.key === "ArrowRight") &&
        !isTextEntryTarget(event.target)
      ) {
        const idx = swarm.agents.findIndex((item) => item.id === agent.id);
        if (idx >= 0) {
          event.preventDefault();
          const delta = event.key === "ArrowRight" ? 1 : -1;
          const next = swarm.agents[(idx + delta + swarm.agents.length) % swarm.agents.length]!;
          onSelectAgent(next.id);
          return;
        }
      }
      if (!isMobileModal || event.key !== "Tab") return;
      const drawer = drawerRef.current;
      if (!drawer) return;
      const focusable = Array.from(
        drawer.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((element) => element.getClientRects().length > 0);
      if (focusable.length === 0) {
        event.preventDefault();
        drawer.focus();
        return;
      }
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      if (
        event.shiftKey &&
        (document.activeElement === first || !drawer.contains(document.activeElement))
      ) {
        event.preventDefault();
        last.focus();
      } else if (
        !event.shiftKey &&
        (document.activeElement === last || !drawer.contains(document.activeElement))
      ) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [agent.id, embedded, isMobileModal, onClose, onSelectAgent, swarm.agents]);

  useEffect(() => {
    const ticking = agent.status === "running" || agent.status === "waiting_approval";
    if (!ticking || typeof agent.startedAt !== "number") return;
    const elapsedAtMount = Math.max(0, Date.now() - agent.startedAt);
    const monotonicStart = performance.now();
    setNow(agent.startedAt + elapsedAtMount);
    const timer = window.setInterval(() => {
      setNow(agent.startedAt! + elapsedAtMount + (performance.now() - monotonicStart));
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [agent.id, agent.startedAt, agent.status]);

  const isSendingFollowUp = pendingFollowUp !== null;
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const newestQuestionRef = useRef<HTMLDivElement>(null);
  const wasSendingRef = useRef(false);
  // A report can be long, so what the user just asked, and then its answer, come into view.
  useEffect(() => {
    const area = scrollAreaRef.current;
    const question = newestQuestionRef.current;
    if (area && question && (isSendingFollowUp || wasSendingRef.current)) {
      // scrollIntoView would also move the page around the panel.
      const distance = question.getBoundingClientRect().top - area.getBoundingClientRect().top;
      area.scrollTop += distance - QUESTION_MARGIN_PX;
    }
    wasSendingRef.current = isSendingFollowUp;
  }, [isSendingFollowUp, childFollowUps.length]);

  const canCancel = isLiveSubagentStatus(agent.status);
  const hasChildPrompt = childPrompt.trim().length > 0;
  const submitChildMessage = () => {
    if (!onMessageAgent || isSendingFollowUp) return;
    const trimmed = childPrompt.trim();
    if (!trimmed) return;
    onMessageAgent(agent, trimmed);
    setChildPrompt("");
  };

  useLayoutEffect(() => {
    const textarea = composerTextareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 180)}px`;
  }, [childPrompt]);
  const cancelAgent = async () => {
    if (!onCancelAgent || !canCancel || isCancelling) return;
    setIsCancelling(true);
    setCancelError(null);
    try {
      const accepted = await onCancelAgent(swarm.swarmId, agent.id);
      if (!accepted) {
        setCancelError("Could not stop this subagent — it may have already finished.");
      }
    } catch {
      setCancelError("Could not stop this subagent right now.");
    } finally {
      setIsCancelling(false);
    }
  };

  useEffect(() => {
    setCancelError(null);
  }, [agent.id, agent.status]);

  const isFocus = variant === "focus";
  const titleId = embedded ? `agent-inspector-title-${agent.id}` : "agent-inspector-title";
  const canSwitchSiblings = !embedded && Boolean(onSelectAgent) && swarm.agents.length > 1;
  const currentAgentIndex = canSwitchSiblings
    ? swarm.agents.findIndex((item) => item.id === agent.id)
    : -1;
  const prevSiblingAgent =
    currentAgentIndex >= 0
      ? swarm.agents[(currentAgentIndex - 1 + swarm.agents.length) % swarm.agents.length]
      : undefined;
  const nextSiblingAgent =
    currentAgentIndex >= 0
      ? swarm.agents[(currentAgentIndex + 1) % swarm.agents.length]
      : undefined;

  const taskCard = (
    <>
      <section
        aria-label="Task"
        data-testid="child-task-card"
        className="rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-4 py-3"
      >
        <h3 className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--text-weak,#5c5c5c)]">
          Task
        </h3>
        <p
          data-testid="child-objective"
          aria-label="Objective"
          className="mt-1 whitespace-pre-wrap break-words text-[13.5px] leading-6 text-[var(--text-strong,#161616)]"
        >
          {agent.objective}
        </p>
      </section>
    </>
  );
  const approvalBar = (
    <>
      {pendingPermission?.subagentId === agent.id && onPermissionDecision ? (
        <SubagentApprovalBar request={pendingPermission} onDecision={onPermissionDecision} />
      ) : null}
    </>
  );
  const lineageSection = (
    <>
      {agent.parentAgentId ? (
        <section aria-label="Started by">
          <h3 className="font-medium text-[var(--text-strong,#161616)]">Started by</h3>
          <p className="mt-1">{resolveAgentDisplayName(agent.parentAgentId)}</p>
        </section>
      ) : null}
      {agent.handoffFrom?.length ? (
        <section aria-label="Handoff lineage">
          <h3 className="font-medium text-[var(--text-strong,#161616)]">Handoff lineage</h3>
          <ul className="mt-1 list-disc pl-5">
            {agent.handoffFrom.map((agentId) => (
              <li key={agentId}>{resolveAgentDisplayName(agentId)}</li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
  const contextDetails = (
    <>
      <ContextManifestSection
        manifest={agent.contextManifest}
        resolveAgentName={resolveAgentDisplayName}
      />
      <EffectiveAccessSection access={agent.effectiveAccess} />
      <AttemptHistorySection attempts={attempts ?? agent.attempts} />
    </>
  );
  const responseSection = (
    <>
      <section className="space-y-2.5" aria-label="Agent response" aria-live="polite">
        {(agent.status === "running" || agent.status === "waiting_approval") && !liveAction && (
          <div className="mb-2 text-[13px] text-[var(--text-weak,#5c5c5c)]" role="status">
            {agent.status === "waiting_approval"
              ? "Waiting for your approval…"
              : "Thinking through the assignment…"}
          </div>
        )}
        {hasStructuredResult && result ? (
          <div className="space-y-3">
            <div className="assistant-markdown min-w-0">
              <AssistantResponse
                content={result.conclusion || result.headline}
                isStreaming={false}
                showSpeechPlayback={false}
              />
            </div>
            {result.keyPoints.length > 0 && (
              <ul className="list-disc space-y-1.5 pl-5 leading-6">
                {result.keyPoints.map((point, index) => (
                  <li key={`${index}-${point.claim}`}>
                    {point.claim}{" "}
                    <span className="text-xs text-[var(--text-muted,#808080)]">
                      {point.basis} · {point.confidence}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {result.assumptions.length > 0 && (
              <div>
                <h3 className="font-medium text-[var(--text-strong,#161616)]">Assumptions</h3>
                <ul className="mt-1 list-disc pl-5">
                  {result.assumptions.map((value) => (
                    <li key={value}>{value}</li>
                  ))}
                </ul>
              </div>
            )}
            {result.gaps.length > 0 && (
              <div>
                <h3 className="font-medium text-[var(--text-strong,#161616)]">Open questions</h3>
                <ul className="mt-1 list-disc pl-5">
                  {result.gaps.map((value) => (
                    <li key={value}>{value}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ) : result?.parseStatus === "prose_fallback" ? (
          <p className="text-sm text-[var(--text-muted,#808080)]">
            The agent&apos;s answer could not be formatted.
          </p>
        ) : answer ? (
          <div
            data-testid={agent.status === "running" ? "agent-live-stream" : undefined}
            className="assistant-markdown min-w-0"
          >
            <AssistantResponse
              content={answer}
              isStreaming={agent.status === "running"}
              showSpeechPlayback={false}
            />
          </div>
        ) : isLiveSubagentStatus(agent.status) ? null : (
          // Only a finished agent can have "returned" nothing; a queued or paused one is still due.
          <p className="text-sm text-[var(--text-muted,#808080)]">No answer was returned.</p>
        )}
      </section>
      {agent.recoveryStatus && (
        <p className="text-xs text-[var(--text-muted,#808080)]">
          {agent.recoveryStatus === "primary_model"
            ? "Recovered on primary model"
            : "Recovered after retry"}
        </p>
      )}
    </>
  );
  const takeawaySections = (
    <>
      {takeaways.map((item, index) => (
        <section key={`${item.title}-${index}`}>
          <h3 className="font-medium text-[var(--text-strong,#161616)]">Takeaway</h3>
          <p className="mt-1">{item.takeaway}</p>
        </section>
      ))}
    </>
  );
  const scratchSection = (
    <>
      {agent.scratchFiles?.length ? (
        <section aria-label="Scratch artifacts" className="space-y-1.5">
          <h3 className="font-medium text-[var(--text-strong,#161616)]">Scratch artifacts</h3>
          <ul className="flex flex-wrap gap-1.5" role="list">
            {agent.scratchFiles.slice(0, 8).map((file) => (
              <li
                key={file}
                className="inline-flex items-center rounded-md bg-[var(--surface-raised,#fafafa)] px-2 py-1 font-mono text-[12px] text-[var(--text-strong,#161616)] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.08)]"
              >
                {file}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
  const patchSection = (
    <>
      {patchPreview && (
        <section aria-label="Patch proposal" className="space-y-2">
          <PatchReviewCard
            patch={patchPreview}
            defaultExpanded
            actionState={patchActionState}
            onLoadDetail={onLoadPatchDetail}
            onApply={onApplyPatch}
            onReject={onRejectPatch}
            onVerify={onVerifyPatch}
            onRollback={onRollbackPatch}
            onComment={onCommentPatch}
            onRequestRevision={onRequestPatchRevision}
          />
        </section>
      )}
    </>
  );
  const activitySection = (
    <>
      {displayedToolEvents.length > 0 && (
        <section aria-label="Tool results" className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[12.5px] font-medium text-[var(--text-strong,#161616)]">
              Live execution
            </h3>
            <span className="rounded-full border border-[var(--border-weak)] bg-[var(--surface-inset,#f2f2f2)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-muted,#808080)] tabular-nums">
              {displayedToolEvents.length} {displayedToolEvents.length === 1 ? "action" : "actions"}
            </span>
          </div>
          <ul className="space-y-1 border-l border-[var(--border-weak)] pl-3">
            {activity.items.map((event) => {
              const durationLabel = formatToolDuration(event.durationMs);
              const isRunning = event.status === "running";
              const isFailed = event.status === "failed";
              const statusLabel = isRunning ? "Running" : isFailed ? "Failed" : "Done";
              const lowerName = event.toolName.toLowerCase();
              const ToolIcon = /\b(search|grep|find|lookup)\b/.test(lowerName)
                ? Search
                : /\b(web|fetch|browse|url)\b/.test(lowerName)
                  ? Globe
                  : /\b(run|exec|test|build|typecheck|bash|shell|terminal)\b/.test(lowerName)
                    ? Terminal
                    : /\b(edit|write|update|patch|sync|save)\b/.test(lowerName)
                      ? Pencil
                      : /\b(read|view|inspect|open|file|check)\b/.test(lowerName)
                        ? FileText
                        : /\b(wait|sleep|schedule)\b/.test(lowerName)
                          ? Clock3
                          : Wrench;
              const hasPayload = Boolean(event.target || event.input || event.output);
              return (
                <li
                  key={event.id}
                  className={`rounded-[8px] px-2.5 py-2 text-[12.5px] leading-5 text-[var(--text-strong,#161616)] transition-colors ${
                    isRunning
                      ? "bg-[var(--surface-raised,#fafafa)]/70"
                      : "hover:bg-[var(--surface-raised,#fafafa)]/40"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          role="img"
                          aria-label={`Activity ${statusLabel}`}
                          className={`flex h-4 w-4 shrink-0 items-center justify-center ${
                            isRunning
                              ? "text-[var(--accent-brand,#0047ff)]"
                              : isFailed
                                ? "text-red-500"
                                : "text-[var(--text-muted,#808080)]"
                          }`}
                        >
                          <ToolIcon size={13} aria-hidden="true" />
                        </span>
                        <span
                          className={`truncate font-medium ${
                            isRunning
                              ? "text-[var(--text-strong,#161616)]"
                              : "text-[var(--text-weak,#5c5c5c)]"
                          }`}
                        >
                          {formatToolName(event.toolName)}
                        </span>
                        {isRunning ? (
                          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-[var(--accent-brand,#0047ff)]">
                            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--accent-brand,#0047ff)]" />
                            Running
                          </span>
                        ) : isFailed ? (
                          <span className="shrink-0 text-[11px] font-medium text-red-500">
                            Failed
                          </span>
                        ) : null}
                      </div>
                      {event.summary ? (
                        <p className="mt-0.5 break-words pl-6 text-[12px] leading-4 text-[var(--text-muted,#808080)]">
                          {event.summary}
                        </p>
                      ) : null}
                    </div>
                    {durationLabel ? (
                      <span className="shrink-0 font-mono text-[11px] leading-5 tabular-nums text-[var(--text-muted,#808080)]/80">
                        {durationLabel}
                      </span>
                    ) : null}
                  </div>
                  {hasPayload ? (
                    <details className="mt-1.5 pl-6">
                      <summary className="cursor-pointer select-none text-[11px] font-medium text-[var(--text-muted,#808080)] hover:text-[var(--text-weak,#5c5c5c)]">
                        Inspect I/O
                      </summary>
                      <div className="mt-1.5 space-y-1.5 rounded-[8px] bg-[var(--surface-inset,#f2f2f2)]/55 px-2.5 py-2 text-[11px] leading-4">
                        {event.target ? (
                          <div>
                            <div className="mb-0.5 text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted,#808080)]">
                              Target
                            </div>
                            <pre className="overflow-x-auto whitespace-pre-wrap break-words font-mono text-[var(--text-weak,#5c5c5c)]">
                              {event.target}
                            </pre>
                          </div>
                        ) : null}
                        {event.input ? (
                          <div>
                            <div className="mb-0.5 text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted,#808080)]">
                              Input
                            </div>
                            <pre className="overflow-x-auto whitespace-pre-wrap break-words font-mono text-[var(--text-weak,#5c5c5c)]">
                              {event.input}
                            </pre>
                          </div>
                        ) : null}
                        {event.output ? (
                          <div>
                            <div className="mb-0.5 text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted,#808080)]">
                              Output
                            </div>
                            <pre className="max-h-36 overflow-y-auto whitespace-pre-wrap break-words font-mono text-[var(--text-weak,#5c5c5c)]">
                              {event.output}
                            </pre>
                          </div>
                        ) : null}
                      </div>
                    </details>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {activity.controls}
        </section>
      )}
    </>
  );
  const receiptsSection = (
    <>
      <SteeringReceiptsSection receipts={agent.steeringReceipts} />
    </>
  );
  const notesSection = (
    <>
      {coordinationNotes.length > 0 && (
        <section aria-label="Peer and coordination notes" className="space-y-1.5">
          <h3 className="font-medium text-[var(--text-strong,#161616)]">Peer &amp; coordination notes</h3>
          <ul className="space-y-1.5">
            {notes.items.map((note) => (
              <li
                key={note.id}
                className="rounded-lg bg-[var(--surface-raised,#fafafa)] px-3 py-1.5 text-[13px] leading-5 text-[var(--text-strong,#161616)] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.08)]"
              >
                <span className="font-medium">
                  {resolveAgentDisplayName(note.from)} → {resolveAgentDisplayName(note.to)}
                </span>
                {note.kind ? (
                  <span className="ml-1.5 text-[11px] uppercase tracking-[0.06em] text-[var(--text-weak,#5c5c5c)]">
                    {note.kind}
                  </span>
                ) : null}
                <p className="mt-0.5 text-[var(--text-weak,#5c5c5c)]">{note.content}</p>
                {note.handoffContracts?.map((contract, index) => (
                  <div
                    key={`${note.id}-contract-${index}`}
                    data-testid="handoff-contract-card"
                    className="mt-1.5 space-y-1 rounded border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-1.5 text-[12px] text-[var(--text-weak,#5c5c5c)]"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-[var(--text-strong,#161616)]">
                      <span className="min-w-0 truncate">
                        Typed handoff · {contract.goal || contract.nextOwner}
                      </span>
                      <span className="shrink-0 uppercase text-[var(--text-weak,#5c5c5c)]">
                        {contract.confidence} confidence
                      </span>
                    </div>
                    {contract.findings.length > 0 ? (
                      <p className="text-[var(--text-weak,#5c5c5c)]">
                        <span className="font-medium text-[var(--text-strong,#161616)]">
                          Findings:
                        </span>{" "}
                        {contract.findings.slice(0, 3).join(" · ")}
                      </p>
                    ) : null}
                    {contract.verifiedFacts.length > 0 ? (
                      <p className="text-[var(--text-weak,#5c5c5c)]">
                        <span className="font-medium text-[var(--text-strong,#161616)]">
                          Verified:
                        </span>{" "}
                        {contract.verifiedFacts.slice(0, 3).join(" · ")}
                      </p>
                    ) : null}
                    {contract.openQuestions.length > 0 ? (
                      <p className="text-[var(--text-weak,#5c5c5c)]">
                        <span className="font-medium text-[var(--text-strong,#161616)]">
                          Open questions:
                        </span>{" "}
                        {contract.openQuestions.slice(0, 2).join(" · ")}
                      </p>
                    ) : null}
                  </div>
                ))}
              </li>
            ))}
          </ul>
          {notes.controls}
        </section>
      )}
    </>
  );
  const decisionsSection = (
    <>
      {agreedDecisions.length > 0 && (
        <section aria-label="Agreed constraints" className="space-y-1.5">
          <h3 className="font-medium text-[var(--text-strong,#161616)]">Agreed constraints</h3>
          <ul className="list-disc space-y-1 pl-5 text-[13px] leading-5 text-[var(--text-weak,#5c5c5c)]">
            {agreedDecisions.map((item) => (
              <li key={`${item.topic}-${item.decision}`}>
                <span className="font-medium text-[var(--text-strong,#161616)]">{item.topic}:</span>{" "}
                {item.decision}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
  const newestQuestion = pendingFollowUp
    ? null
    : [...followUps.items].reverse().find((item) => item.role === "user");
  const followUpsSection = (
    <>
      {(childFollowUps.length > 0 || pendingFollowUp) && (
        <section
          aria-label="Child session follow-ups"
          className="space-y-2.5 pt-2 border-t border-[var(--border-weak,rgba(0,0,0,0.08))]"
        >
          {followUps.items.map((item) => (
            <div
              key={item.id}
              ref={item === newestQuestion ? newestQuestionRef : undefined}
              className={
                item.role === "user"
                  ? "flex justify-end"
                  : "text-[13px] leading-relaxed text-[var(--text-strong,#161616)]"
              }
            >
              {item.role === "user" ? (
                <div className="max-w-[88%] rounded-[10px] bg-[color-mix(in_srgb,var(--text-strong,#161616)_7.5%,transparent)] px-3 py-1.5 text-[13px] text-[var(--text-strong,#161616)]">
                  {item.content}
                </div>
              ) : (
                <div className="assistant-markdown min-w-0">
                  <AssistantResponse
                    content={item.content}
                    isStreaming={false}
                    showSpeechPlayback={false}
                  />
                </div>
              )}
            </div>
          ))}
          {followUps.controls}
          {pendingFollowUp && (
            <>
              <div ref={newestQuestionRef} className="flex justify-end">
                <div className="max-w-[88%] rounded-[10px] bg-[color-mix(in_srgb,var(--text-strong,#161616)_7.5%,transparent)] px-3 py-1.5 text-[13px] text-[var(--text-strong,#161616)]">
                  {pendingFollowUp}
                </div>
              </div>
              <p className="flex items-center gap-2 text-[13px] text-[var(--text-weak,#5c5c5c)]" role="status">
                <SubagentProgressIndicator />
                {agent.name} is working on a reply…
              </p>
            </>
          )}
        </section>
      )}
    </>
  );

  return (
    <aside
      ref={drawerRef}
      role={!embedded && isMobileModal ? "dialog" : "region"}
      aria-modal={!embedded && isMobileModal ? true : undefined}
      tabIndex={-1}
      aria-labelledby={titleId}
      data-testid="agent-inspector-drawer"
      data-agent-id={agent.id}
      data-mobile-fullscreen={!embedded && isMobileModal ? "true" : undefined}
      className={
        embedded
          ? "flex h-full min-h-0 min-w-0 flex-col bg-[var(--surface-base,#ffffff)] text-[var(--text-strong,#161616)]"
          : "agent-preview-pane fixed inset-0 z-[70] flex h-[100dvh] w-full min-h-0 flex-col border-l-0 bg-[var(--surface-base,#ffffff)] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-[var(--text-strong,#161616)] xl:h-auto xl:border-l xl:border-[var(--border-weak,rgba(0,0,0,0.08))] xl:pt-0 xl:pb-0"
      }
    >
      {!embedded && onResizeStart && (
        <div
          role="separator"
          aria-label="Resize subagent preview"
          aria-orientation="vertical"
          aria-valuemin={previewMinWidth}
          aria-valuemax={previewMaxWidth}
          aria-valuenow={previewWidth ?? 560}
          tabIndex={0}
          onPointerDown={onResizeStart}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft") {
              event.preventDefault();
              onResizeByKeyboard?.(24);
            } else if (event.key === "ArrowRight") {
              event.preventDefault();
              onResizeByKeyboard?.(-24);
            }
          }}
          className="agent-preview-resizer absolute inset-y-0 left-0 z-10 w-2 cursor-col-resize touch-none outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-neutral-400"
        />
      )}
      <header className="shrink-0 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base,#ffffff)] px-4 py-2.5 sm:px-5">
        <div
          data-component="subagent-bar"
          className="flex min-w-0 items-center justify-between gap-2"
        >
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            {isFocus ? null : (
              <button
                ref={closeRef}
                type="button"
                aria-label={embedded ? `Close ${agent.name}` : "Back to chat"}
                title={embedded ? `Close ${agent.name}` : "Back to chat"}
                onClick={onClose}
                className="inline-flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-weak,#737373)] transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-[var(--text-strong,#171717)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#7698fd)] cursor-pointer"
              >
                <ArrowLeft size={15} strokeWidth={1.85} aria-hidden="true" />
              </button>
            )}
            <span
              className="flex h-4 w-4 shrink-0 items-center justify-center text-[var(--text-muted,#808080)]"
              aria-hidden="true"
            >
              {agent.status === "waiting_approval" ? (
                <span className="h-2 w-2 rounded-full bg-[var(--text-strong,#161616)] animate-pulse motion-reduce:animate-none" />
              ) : agent.status === "running" ? (
                <SubagentProgressIndicator />
              ) : isFailed(agent) ? (
                <X size={14} />
              ) : agent.status === "completed" ||
                agent.status === "idle" ||
                agent.status === "released" ||
                agent.status === "closed" ? (
                <Check size={14} />
              ) : (
                <Circle size={12} />
              )}
            </span>
            <h2
              id={titleId}
              className="truncate text-[13.5px] font-medium leading-5 text-[var(--text-strong,#161616)]"
            >
              {agent.name}
            </h2>
            <span className="flex min-w-0 shrink items-center gap-1 whitespace-nowrap text-[11.5px] tabular-nums text-[var(--text-weak,#5c5c5c)]">
              <span aria-hidden="true">·</span>
              {liveAction ? (
                <span
                  data-testid="agent-live-action"
                  title={liveAction}
                  className="min-w-0 max-w-[22rem] truncate"
                >
                  <span className="sr-only">{statusLabel(agent)}: </span>
                  {liveAction}
                </span>
              ) : (
                <span>{statusLabel(agent)}</span>
              )}
              {elapsedLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span
                    role="timer"
                    aria-label={`${statusLabel(agent)} time ${elapsedLabel}`}
                    data-testid="agent-thinking-timer"
                    className="shrink-0"
                  >
                    {elapsedLabel}
                  </span>
                </>
              )}
              {agent.archetype && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="capitalize">{agent.archetype}</span>
                </>
              )}
              {agent.usage?.totalTokens ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span
                    data-testid="agent-token-usage"
                    title={`${agent.usage.inputTokens.toLocaleString()} in / ${agent.usage.outputTokens.toLocaleString()} out${agent.modelId ? ` · ${agent.modelId}` : ""}`}
                    className="shrink-0"
                  >
                    {formatTokenCount(agent.usage.totalTokens)}
                  </span>
                </>
              ) : null}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            {openBranchesCount > 0 && onReturnToOpenBranches ? (
              <button
                type="button"
                data-testid="inspector-open-branches-pill"
                onClick={onReturnToOpenBranches}
                aria-label={`Back to ${openBranchesCount} open branched ${openBranchesCount === 1 ? "chat" : "chats"}`}
                title={`Back to ${openBranchesCount} open branched ${openBranchesCount === 1 ? "chat" : "chats"}`}
                className="mr-1 inline-flex h-6 items-center gap-1 rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-1.5 text-[11.5px] font-medium text-[var(--text-weak,#5c5c5c)] tabular-nums transition-colors hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
              >
                <GitBranch
                  size={12}
                  strokeWidth={1.85}
                  aria-hidden="true"
                  className="text-[var(--text-muted,#808080)]"
                />
                <span>{openBranchesCount}</span>
              </button>
            ) : null}
            {canSwitchSiblings && prevSiblingAgent && nextSiblingAgent ? (
              <div
                role="group"
                aria-label="Switch subagent"
                className="flex shrink-0 items-center gap-0.5"
              >
                <button
                  type="button"
                  data-testid="inspector-prev-agent"
                  aria-label={`Previous subagent (${prevSiblingAgent.name})`}
                  title={`Previous: ${prevSiblingAgent.name} (Alt+Left)`}
                  onClick={() => onSelectAgent?.(prevSiblingAgent.id)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-weak,#5c5c5c)] transition-colors hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))] sm:h-7 sm:w-7 cursor-pointer"
                >
                  <ChevronLeft size={15} strokeWidth={1.85} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  data-testid="inspector-next-agent"
                  aria-label={`Next subagent (${nextSiblingAgent.name})`}
                  title={`Next: ${nextSiblingAgent.name} (Alt+Right)`}
                  onClick={() => onSelectAgent?.(nextSiblingAgent.id)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-weak,#5c5c5c)] transition-colors hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))] sm:h-7 sm:w-7 cursor-pointer"
                >
                  <ChevronRight size={15} strokeWidth={1.85} aria-hidden="true" />
                </button>
              </div>
            ) : null}
            {headerActions}
            {onBranchAgent ? (
              <button
                type="button"
                data-testid="branch-agent-button"
                aria-label={`Branch ${agent.name} into a new conversation`}
                title={isBranching ? "Branching…" : "Branch into new chat"}
                disabled={isBranching}
                aria-busy={isBranching || undefined}
                onClick={() => void onBranchAgent(agent)}
                className="inline-flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-weak,#5c5c5c)] transition-colors hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))] disabled:opacity-60 cursor-pointer"
              >
                <GitBranch size={14} strokeWidth={1.85} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
      </header>

      <div
        ref={scrollAreaRef}
        className="min-h-0 flex-1 overflow-y-auto px-5 py-4 text-sm text-[var(--text-weak,#5c5c5c)] sm:px-8"
      >
        {isFocus ? (
          <div className="mx-auto grid max-w-6xl gap-x-10 gap-y-4 lg:grid-cols-[minmax(0,1fr)_300px]">
            <div data-testid="agent-focus-main" className="min-w-0 space-y-4">
              {taskCard}
              {approvalBar}
              {responseSection}
              {patchSection}
              {activitySection}
              {followUpsSection}
            </div>
            <aside
              aria-label="Agent context"
              data-testid="agent-focus-context"
              className="min-w-0 space-y-4 empty:hidden lg:border-l lg:border-[var(--border-weak,rgba(0,0,0,0.08))] lg:pl-8"
            >
              {lineageSection}
              {notesSection}
              {decisionsSection}
              {takeawaySections}
              {scratchSection}
              {receiptsSection}
              {contextDetails}
            </aside>
          </div>
        ) : (
          <div className="mx-auto max-w-3xl space-y-4">
            {taskCard}
            {approvalBar}
            {lineageSection}
            {contextDetails}
            {responseSection}
            {takeawaySections}
            {scratchSection}
            {patchSection}
            {activitySection}
            {receiptsSection}
            {notesSection}
            {decisionsSection}
            {followUpsSection}
          </div>
        )}
      </div>

      {canCancel || onMessageAgent ? (
        <footer className="relative z-10 w-full min-w-0 shrink-0 bg-gradient-to-t from-[var(--surface-base)] from-70% via-[var(--surface-base)]/95 to-transparent px-5 pt-3 pb-2 sm:px-7 sm:pb-2.5">
          <div className={isFocus ? "mx-auto max-w-6xl lg:pr-[340px]" : "mx-auto max-w-3xl"}>
            {followUpError ? (
              <p
                role="alert"
                className="mb-2 rounded-[8px] bg-[var(--surface-raised,#fafafa)] px-3 py-2 text-[12px] font-[530] text-[color-mix(in_srgb,#dc2626_65%,var(--text-strong))] shadow-[inset_0_0_0_0.5px_rgba(180,35,24,0.22)]"
              >
                {followUpError}
              </p>
            ) : null}
            {onMessageAgent ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submitChildMessage();
                }}
                data-testid="agent-composer-shell"
                className="relative flex flex-col gap-0 rounded-xl border border-[var(--border-weak,#e7e7e7)] bg-[var(--surface-raised,#ffffff)] shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-colors duration-150 sm:min-h-[88px]"
              >
                <textarea
                  ref={composerTextareaRef}
                  value={childPrompt}
                  onChange={(e) => setChildPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      submitChildMessage();
                    }
                  }}
                  placeholder={
                    isSendingFollowUp
                      ? `Sending to ${agent.name}…`
                      : canCancel
                        ? `Steer ${agent.name} or queue follow-up…`
                        : `Follow up with ${agent.name}…`
                  }
                  aria-label={`Message ${agent.name}`}
                  rows={1}
                  className="chat-composer-input w-full resize-none select-text bg-transparent ps-4 pe-[12px] pt-4 pb-2 text-[13px] font-[440] leading-[20px] tracking-normal text-[var(--text-strong,#161616)] text-left outline-none placeholder:font-[440] placeholder:text-[var(--text-muted,#8c8c8c)] placeholder:text-[13px] min-h-11 max-h-[180px] overflow-y-auto"
                />
                <div className="chat-composer-actions mt-auto flex min-h-11 sm:h-11 shrink-0 items-center justify-between gap-2 select-none px-0.5 sm:px-2 pb-1 sm:pb-0">
                  <div className="flex min-w-0 items-center gap-2 ps-3.5 sm:ps-2 pe-2">
                    <span
                      data-testid="agent-composer-target"
                      title={agent.role ? `${agent.name} — ${agent.role}` : agent.name}
                      className="inline-flex h-[28px] min-w-0 max-w-[240px] sm:max-w-[340px] items-center gap-1.5 border-0 border-transparent bg-transparent p-0 text-[12px] leading-[18px] shadow-none"
                    >
                      <CornerDownRight
                        size={13}
                        strokeWidth={1.75}
                        className="shrink-0 text-[var(--text-muted,#8c8c8c)]"
                        aria-hidden="true"
                      />
                      <span className="shrink-0 font-[440] text-[var(--text-muted,#8c8c8c)]">
                        To
                      </span>
                      <span className="min-w-0 truncate font-medium text-[var(--text-strong,#161616)]">
                        {agent.name}
                      </span>
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {isFailed(agent) && onMessageAgent ? (
                      <button
                        type="button"
                        disabled={isSendingFollowUp}
                        data-testid="retry-agent-button"
                        aria-label={`Retry ${agent.name}`}
                        title={`Retry ${agent.name}`}
                        onClick={() => onMessageAgent(agent, CHILD_RETRY_PROMPT)}
                        className={`${OPENCODE_QUESTION_NEUTRAL_BTN} h-8 w-8 sm:h-[28px] sm:w-[28px] shrink-0 justify-center p-0`}
                      >
                        <RotateCcw size={13} strokeWidth={1.85} aria-hidden="true" />
                      </button>
                    ) : null}
                    {canCancel && onCancelAgent ? (
                      <button
                        type="button"
                        disabled={isCancelling}
                        onClick={() => void cancelAgent()}
                        className={`${OPENCODE_QUESTION_NEUTRAL_BTN} px-2.5 py-1 text-[12px]`}
                      >
                        {isCancelling ? "Stopping…" : "Stop agent"}
                      </button>
                    ) : null}
                    <button
                      type="submit"
                      disabled={isSendingFollowUp || !hasChildPrompt}
                      aria-label={`Send message to ${agent.name}`}
                      aria-busy={isSendingFollowUp || undefined}
                      title={
                        isSendingFollowUp
                          ? `Sending to ${agent.name}…`
                          : hasChildPrompt
                            ? `Send message to ${agent.name}`
                            : "Type a message to send"
                      }
                      className={`group h-11 w-11 rounded-md sm:h-[28px] sm:w-[28px] flex items-center justify-center border-0 bg-transparent p-0 shadow-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 ${
                        hasChildPrompt && !isSendingFollowUp
                          ? "cursor-pointer"
                          : "cursor-not-allowed"
                      }`}
                    >
                      <span
                        className={`flex h-8 w-8 sm:h-[28px] sm:w-[28px] items-center justify-center rounded-md transition-all duration-150 ${
                          hasChildPrompt && !isSendingFollowUp
                            ? "bg-[var(--text-strong,#171717)] text-[var(--surface-base,#ffffff)] hover:opacity-90 active:scale-95"
                            : "bg-[var(--text-muted,#b4b4b4)] text-[var(--surface-base,#ffffff)] opacity-100"
                        }`}
                      >
                        {isSendingFollowUp ? (
                          <LoaderCircle
                            size={15}
                            className="animate-spin motion-reduce:animate-none"
                            aria-hidden="true"
                          />
                        ) : (
                          <ArrowUp
                            size={16}
                            strokeWidth={2.5}
                            className={`transition-transform duration-150 ${
                              hasChildPrompt ? "group-hover:-translate-y-0.5" : ""
                            }`}
                          />
                        )}
                      </span>
                    </button>
                  </div>
                </div>
              </form>
            ) : (
              <div
                data-testid="agent-composer-shell"
                className="relative flex flex-col gap-0 rounded-xl border border-[var(--border-weak,#e7e7e7)] bg-[var(--surface-inset,#f5f5f5)] sm:min-h-[88px]"
              >
                <textarea
                  aria-label="Subagent composer is locked"
                  disabled
                  value="This agent is working independently…"
                  readOnly
                  rows={1}
                  className="chat-composer-input w-full resize-none bg-transparent ps-4 pe-[12px] pt-4 pb-2 text-[13px] font-[440] leading-[20px] text-[var(--text-muted,#8c8c8c)] outline-none disabled:cursor-not-allowed disabled:opacity-100 min-h-11"
                />
                {canCancel && onCancelAgent ? (
                  <div className="chat-composer-actions mt-auto flex min-h-11 sm:h-11 shrink-0 items-center justify-end gap-2 select-none px-0.5 sm:px-2 pb-1 sm:pb-0">
                    {cancelError ? (
                      <span role="alert" className="mr-auto ps-3 text-[11.5px] text-rose-700">
                        {cancelError}
                      </span>
                    ) : null}
                    <button
                      type="button"
                      disabled={isCancelling}
                      onClick={() => void cancelAgent()}
                      className={`${OPENCODE_QUESTION_NEUTRAL_BTN} px-2.5 py-1 text-[12px]`}
                    >
                      {isCancelling ? "Stopping…" : "Stop agent"}
                    </button>
                  </div>
                ) : null}
              </div>
            )}
          </div>
        </footer>
      ) : (
        <footer className="relative z-10 w-full min-w-0 shrink-0 bg-gradient-to-t from-[var(--surface-base)] from-70% via-[var(--surface-base)]/95 to-transparent px-5 pt-3 pb-2 sm:px-7 sm:pb-2.5">
          <div className={isFocus ? "mx-auto max-w-6xl lg:pr-[340px]" : "mx-auto max-w-3xl"}>
            <div className="rounded-xl border border-[var(--border-weak,#e7e7e7)] bg-[var(--surface-raised,#fafafa)] px-4 py-3">
              <p className="text-[13px] font-[440] leading-[20px] text-[var(--text-muted,#8c8c8c)]">
                This agent&apos;s preview is read-only.
              </p>
            </div>
          </div>
        </footer>
      )}
    </aside>
  );
}
