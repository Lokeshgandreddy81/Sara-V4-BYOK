import type {
  SubagentRunMetadata,
  ChatSubagentNode,
  ChatSubagentStatus,
  ChatSwarmPhase,
  ChatSwarmState,
  WorkspaceChildSession,
  WorkspaceSessionFilter,
} from "@charan-interiors/contracts";

export type WorkspaceStatusBucket = Exclude<WorkspaceSessionFilter, "all">;

/** `all`, `unassigned` (no project) or a project ID. */
export type WorkspaceProjectFilter = string;

export const WORKSPACE_STATUS_FILTERS: ReadonlyArray<{
  value: WorkspaceSessionFilter;
  label: string;
}> = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "awaiting_approval", label: "Approval" },
  { value: "interrupted", label: "Interrupted" },
  { value: "finished", label: "Finished" },
];

export const WORKSPACE_BUCKET_LABELS: Record<WorkspaceStatusBucket, string> = {
  active: "Active",
  awaiting_approval: "Awaiting approval",
  interrupted: "Interrupted",
  finished: "Finished",
};

const ACTIVE = new Set<ChatSubagentStatus>(["queued", "running", "idle"]);
const LIVE = new Set<ChatSubagentStatus>(["queued", "running", "waiting_approval"]);

/**
 * True while a subagent can still act: queued, running, or paused on an approval prompt.
 * Use this, not `status === "running"`, wherever a stop, steer or terminal sweep applies.
 */
export function isLiveSubagentStatus(status: ChatSubagentStatus): boolean {
  return LIVE.has(status);
}

const FINISHED = new Set<ChatSubagentStatus>(["completed", "closed", "released"]);
const FILTERS = new Set<string>(WORKSPACE_STATUS_FILTERS.map((filter) => filter.value));

/** Same rule as the server: a pending approval outranks status; unknown is interrupted. */
export function classifyChildSessionStatusBucket(
  status: ChatSubagentStatus,
  pending: { hasPendingPermission?: boolean; hasPendingPatch?: boolean } = {}
): WorkspaceStatusBucket {
  if (status === "waiting_approval" || pending.hasPendingPermission || pending.hasPendingPatch) {
    return "awaiting_approval";
  }
  if (ACTIVE.has(status)) return "active";
  if (FINISHED.has(status)) return "finished";
  return "interrupted";
}

export interface WorkspaceSessionFilters {
  status?: WorkspaceSessionFilter | undefined;
  projectId?: WorkspaceProjectFilter | undefined;
  ownerId?: string | undefined;
  query?: string | undefined;
}

/** Applies status, project, owner and text filters; newest activity first. */
export function filterWorkspaceSessions<T extends WorkspaceChildSession>(
  items: readonly T[],
  filters: WorkspaceSessionFilters
): T[] {
  const status = filters.status ?? "all";
  const project = filters.projectId ?? "all";
  const query = filters.query?.trim().toLowerCase() ?? "";
  return items
    .filter((item) => status === "all" || item.statusBucket === status)
    .filter((item) =>
      project === "all"
        ? true
        : project === "unassigned"
          ? item.projectId === null
          : item.projectId === project
    )
    .filter((item) => !filters.ownerId || item.ownerId === filters.ownerId)
    .filter(
      (item) =>
        !query ||
        [item.role, item.typeName, item.objective, item.conversationTitle].some((field) =>
          field.toLowerCase().includes(query)
        )
    )
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Most urgent first: what a parent row's single dot should say about its agents. */
const BUCKET_URGENCY: readonly WorkspaceStatusBucket[] = [
  "awaiting_approval",
  "active",
  "interrupted",
  "finished",
];

export interface ConversationAgentGroup<T extends WorkspaceChildSession = WorkspaceChildSession> {
  /** Newest activity first. */
  sessions: T[];
  /** Agents still queued, running or waiting on an approval. */
  liveCount: number;
  awaitingApprovalCount: number;
  /** The most urgent bucket among the sessions, for the parent row's dot. */
  bucket: WorkspaceStatusBucket;
}

/**
 * Child sessions grouped under the conversation that started them, after the status and
 * project filters, so the sidebar can nest agents under their chat row.
 */
export function groupWorkspaceSessionsByConversation<T extends WorkspaceChildSession>(
  items: readonly T[],
  filters: Pick<WorkspaceSessionFilters, "status" | "projectId"> = {}
): Map<string, ConversationAgentGroup<T>> {
  const groups = new Map<string, ConversationAgentGroup<T>>();
  for (const item of filterWorkspaceSessions(items, filters)) {
    let group = groups.get(item.conversationId);
    if (!group) {
      group = { sessions: [], liveCount: 0, awaitingApprovalCount: 0, bucket: "finished" };
      groups.set(item.conversationId, group);
    }
    group.sessions.push(item);
    if (item.statusBucket === "awaiting_approval") group.awaitingApprovalCount += 1;
    if (item.statusBucket === "awaiting_approval" || isLiveSubagentStatus(item.status)) {
      group.liveCount += 1;
    }
    if (BUCKET_URGENCY.indexOf(item.statusBucket) < BUCKET_URGENCY.indexOf(group.bucket)) {
      group.bucket = item.statusBucket;
    }
  }
  return groups;
}

/** A deep link that opens its chat's agents workspace, with the link's child selected. */
export function withAgentsPane(deepLink: string): string {
  const [path, query = ""] = deepLink.split("?", 2);
  const params = new URLSearchParams(query);
  if (!params.get("conversation")) return deepLink;
  params.set("pane", "agents");
  return `${path}?${params.toString()}`;
}

/** One row of the agents workspace's left column. */
export interface AgentRailItem {
  id: string;
  name: string;
  status: ChatSubagentStatus;
  statusBucket: WorkspaceStatusBucket;
  /** The run (swarm) the agent belongs to, needed to open it. */
  runId: string | null;
  /** Last activity, when known; live agents not yet saved have none. */
  updatedAt: number | null;
  objective: string;
  currentAction: string | null;
}

type RailSwarm = Pick<ChatSwarmState, "swarmId" | "agents">;

/**
 * Every agent of one chat for the agents workspace, merged by freshness: snapshots saved in the
 * chat's messages first, then the server's child sessions (they know about pending approvals),
 * then the live run last. Most urgent first (awaiting approval, then working), then the most
 * recently active.
 */
export function buildAgentRailItems(
  sessions: readonly WorkspaceChildSession[],
  swarms: { history?: readonly RailSwarm[]; live?: RailSwarm | null } = {}
): AgentRailItem[] {
  const items = new Map<string, AgentRailItem>();
  const addSwarm = (swarm: RailSwarm) => {
    for (const agent of swarm.agents) {
      const known = items.get(agent.id);
      items.set(agent.id, {
        id: agent.id,
        name: agent.name || known?.name || agent.role,
        status: agent.status,
        statusBucket: classifyChildSessionStatusBucket(agent.status),
        runId: swarm.swarmId,
        updatedAt: known?.updatedAt ?? null,
        objective: agent.objective || known?.objective || "",
        currentAction: isLiveSubagentStatus(agent.status)
          ? agent.currentAction?.trim() || null
          : null,
      });
    }
  };
  for (const swarm of swarms.history ?? []) addSwarm(swarm);
  for (const session of sessions) {
    const known = items.get(session.id);
    items.set(session.id, {
      id: session.id,
      name: known?.name || session.role,
      status: session.status,
      statusBucket: session.statusBucket,
      runId: session.parentRunId ?? known?.runId ?? null,
      updatedAt: session.updatedAt,
      objective: session.objective || known?.objective || "",
      currentAction: null,
    });
  }
  if (swarms.live) addSwarm(swarms.live);
  const rank = (item: AgentRailItem) => BUCKET_URGENCY.indexOf(item.statusBucket);
  return [...items.values()].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (b.updatedAt ?? Number.MAX_SAFE_INTEGER) - (a.updatedAt ?? Number.MAX_SAFE_INTEGER)
  );
}

/** Session counts per status filter, for the filter pills. */
export function countWorkspaceSessionsByStatus(
  items: readonly WorkspaceChildSession[]
): Record<WorkspaceSessionFilter, number> {
  const counts: Record<WorkspaceSessionFilter, number> = {
    all: items.length,
    active: 0,
    awaiting_approval: 0,
    interrupted: 0,
    finished: 0,
  };
  for (const item of items) counts[item.statusBucket] += 1;
  return counts;
}

export interface WorkspaceDeepLink {
  view: string | null;
  conversationId: string | null;
  runId: string | null;
  childId: string | null;
  filter: WorkspaceSessionFilter | null;
  projectId: string | null;
  /** `agents` when the chat's agents workspace is open. */
  pane: "agents" | null;
}

function readParam(params: URLSearchParams, name: string): string | null {
  const value = params.get(name)?.trim();
  return value ? value.slice(0, 200) : null;
}

/** Reads `conversation`, `run`, `child`, `pane`, `filter` and `project` from a query string. */
export function parseWorkspaceDeepLink(search: string): WorkspaceDeepLink {
  const params = new URLSearchParams(search);
  const filter = readParam(params, "filter");
  const conversationId = readParam(params, "conversation");
  const childId = conversationId ? readParam(params, "child") : null;
  return {
    view: readParam(params, "view"),
    conversationId,
    // A run or child means nothing without its conversation.
    runId: conversationId ? readParam(params, "run") : null,
    childId,
    pane: conversationId && readParam(params, "pane") === "agents" ? "agents" : null,
    filter: filter && FILTERS.has(filter) ? (filter as WorkspaceSessionFilter) : null,
    projectId: readParam(params, "project"),
  };
}

export interface WorkspaceDeepLinkTarget {
  conversationId: string;
  runId?: string | null | undefined;
  childId?: string | null | undefined;
  pane?: "agents" | null | undefined;
  filter?: WorkspaceSessionFilter | null | undefined;
  projectId?: string | null | undefined;
}

function applyTarget(params: URLSearchParams, target: WorkspaceDeepLinkTarget): void {
  params.set("conversation", target.conversationId);
  const optional: Array<[string, string | null | undefined]> = [
    ["run", target.runId],
    ["child", target.childId],
    ["pane", target.pane === "agents" ? "agents" : null],
    ["filter", target.filter && target.filter !== "all" ? target.filter : null],
    ["project", target.projectId && target.projectId !== "all" ? target.projectId : null],
  ];
  for (const [name, value] of optional) {
    if (value) params.set(name, value);
    else params.delete(name);
  }
}

/** `/chat?conversation=…&run=…&child=…` (plus filter and project when set). */
export function buildWorkspaceDeepLink(target: WorkspaceDeepLinkTarget): string {
  const params = new URLSearchParams();
  applyTarget(params, target);
  return `/chat?${params.toString()}`;
}

/**
 * The query string after opening (or, with `childId` null, closing) a child,
 * keeping unrelated parameters such as `view`.
 */
export function updateWorkspaceSearch(
  currentSearch: string,
  target: WorkspaceDeepLinkTarget
): string {
  const params = new URLSearchParams(currentSearch);
  applyTarget(params, target);
  const next = params.toString();
  return next ? `?${next}` : "";
}

/**
 * The swarm in a conversation's messages that contains this child, preferring
 * the given run ID; the latest matching message wins.
 */
export function findSwarmIdForChild(
  messages: ReadonlyArray<{
    swarmState?: { swarmId: string; agents: ReadonlyArray<{ id: string }> } | null | undefined;
  }>,
  childId: string,
  runId?: string | null
): string | null {
  let fallback: string | null = null;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const swarm = messages[index]?.swarmState;
    if (!swarm?.agents.some((agent) => agent.id === childId)) continue;
    if (!runId || swarm.swarmId === runId) return swarm.swarmId;
    fallback ??= swarm.swarmId;
  }
  return fallback;
}

export interface PersistedChildFallbackSource {
  id: string;
  parentRunId: string | null;
  role: string;
  typeName: string;
  objective: string;
  status: ChatSubagentStatus;
  startedAt: number;
  finishedAt?: number | null | undefined;
  summary?: string | null | undefined;
  toolSummary?: ChatSubagentNode["toolSummary"];
  modelId?: string | null | undefined;
  providerId?: ChatSubagentNode["providerId"] | null;
  catalogModelId?: string | null | undefined;
  contextManifest?: ChatSubagentNode["contextManifest"];
  effectiveAccess?: ChatSubagentNode["effectiveAccess"];
  steeringReceipts?: ChatSubagentNode["steeringReceipts"];
  attempts?: ChatSubagentNode["attempts"];
  toolEventsCount?: number | undefined;
  /** Persisted runs keep model and session details here. */
  metadata?: SubagentRunMetadata | undefined;
}

function fallbackPhaseForStatus(status: ChatSubagentStatus): ChatSwarmPhase {
  if (status === "completed" || status === "closed" || status === "released") return "completed";
  if (status === "cancelled") return "cancelled";
  if (status === "failed") return "failed";
  return "deliberating";
}

/**
 * Builds a minimal swarm/agent snapshot for deep-linked or persisted child sessions
 * whose parent assistant message did not embed a live `swarmState` copy.
 */
export function buildFallbackSwarmForPersistedChild(
  source: PersistedChildFallbackSource,
  preferredSwarmId?: string | null
): { swarm: ChatSwarmState; agent: ChatSubagentNode } {
  const swarmId = preferredSwarmId || source.parentRunId || source.id;
  const meta = source.metadata;
  const modelId = source.modelId ?? meta?.modelId;
  const providerId = source.providerId ?? meta?.providerId;
  const catalogModelId = source.catalogModelId ?? meta?.catalogModelId;
  const contextManifest = source.contextManifest ?? meta?.contextManifest;
  const effectiveAccess = source.effectiveAccess ?? meta?.effectiveAccess;
  const steeringReceipts = source.steeringReceipts ?? meta?.steeringReceipts;
  const agent: ChatSubagentNode = {
    id: source.id,
    name: source.role,
    role: source.role,
    objective: source.objective,
    status: source.status,
    startedAt: source.startedAt,
    ...(source.toolSummary ? { toolSummary: source.toolSummary } : {}),
    ...(source.summary ? { summary: source.summary } : {}),
    ...(source.finishedAt && source.startedAt
      ? { durationMs: Math.max(0, source.finishedAt - source.startedAt) }
      : {}),
    ...(modelId ? { modelId } : {}),
    ...(providerId ? { providerId } : {}),
    ...(catalogModelId ? { catalogModelId } : {}),
    ...(contextManifest ? { contextManifest } : {}),
    ...(effectiveAccess ? { effectiveAccess } : {}),
    ...(steeringReceipts ? { steeringReceipts } : {}),
    ...(source.attempts ? { attempts: source.attempts } : {}),
  };
  return {
    agent,
    swarm: {
      swarmId,
      goal: source.objective || source.role,
      phase: fallbackPhaseForStatus(source.status),
      agents: [agent],
      messages: [],
      toolEvents: [],
    },
  };
}

/** "now", "5m", "3h", "2d" — compact age of the latest activity. */
export function formatActivityAge(timestamp: number, now: number): string {
  const seconds = Math.max(0, Math.floor((now - timestamp) / 1_000));
  if (seconds < 60) return "now";
  if (seconds < 3_600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3_600)}h`;
  return `${Math.floor(seconds / 86_400)}d`;
}

/** Compact "provider · model" tag for a child session; null when no model is known. */
export function formatModelProviderTag(source: {
  modelId?: string | undefined;
  catalogModelId?: string | undefined;
  providerId?: string | null | undefined;
}): string | null {
  const model = source.catalogModelId ?? source.modelId;
  if (!model) return null;
  return source.providerId ? `${source.providerId} · ${model}` : model;
}

/** Prompt sent to a child session when the user retries it. */
export const CHILD_RETRY_PROMPT =
  "Retry your assignment from the beginning and provide your complete findings.";
