import {
  type ChatElicitationValue,
  SelectiveRerunResponseSchema,
  SubagentAttemptRecordSchema,
  SubagentPatchPreviewSchema,
  SubagentRunMetadataSchema,
  TeamPresetSchema,
  WorkspaceApprovalItemSchema,
  WorkspaceChildSessionSchema,
  WorkspaceSpendDashboardSchema,
  type BranchSubagentRequest,
  type ChatAgentToolEvent,
  type ChatSubagentStatus,
  type CreateTeamPresetRequest,
  type SelectiveRerunRequest,
  type SelectiveRerunResponse,
  type SubagentAttemptRecord,
  type SubagentRunMetadata,
  type TeamPreset,
  type UpdateTeamPresetRequest,
  type WorkspaceApprovalItem,
  type WorkspaceChildSession,
  type WorkspaceSessionFilter,
  type WorkspaceSpendDashboard,
  type SubagentPatchComment,
  type SubagentPatchPreviewRecord,
  type SubagentPatchVerificationRecord,
} from "@charan-interiors/contracts";
import { getSupabaseAccessToken } from "../integrations/supabaseAuth";
import {
  applyPiiRedactionHeader,
  askToSendUnredactedImages,
  isUnredactedImagesConsentRequired,
  rememberPiiRedactionOn,
  UNREDACTED_IMAGES_CONSENT_HEADER,
} from "../../features/customize/publicApi";
import { consumeAiSdkUiMessageStream } from "./aiSdkUiMessageStream";
import { createSseChunkReader, createSseFrameScanner, type SseFrame } from "./sseStreamScanner";

export interface PersistedSubagentRun {
  id: string;
  conversationId: string;
  parentRunId: string | null;
  parentAgentId: string | null;
  role: string;
  typeName: string;
  objective: string;
  status: ChatSubagentStatus;
  toolEvents: ChatAgentToolEvent[];
  messages: Array<{ id?: string; role: "user" | "assistant"; content: string; createdAt: number }>;
  summary?: string | null;
  error?: string | null;
  startedAt: number;
  updatedAt: number;
  finishedAt?: number | null;
  /** Model, context manifest, effective access and steering receipts, when recorded. */
  metadata?: SubagentRunMetadata;
  attempts?: SubagentAttemptRecord[];
}

const VALID_TOOL_EVENT_STATUSES = new Set<ChatAgentToolEvent["status"]>([
  "running",
  "completed",
  "failed",
]);

function normalizeToolEvents(raw: unknown): ChatAgentToolEvent[] {
  if (!Array.isArray(raw)) return [];
  const events: ChatAgentToolEvent[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const candidate = item as Record<string, unknown>;
    if (
      typeof candidate.id !== "string" ||
      typeof candidate.agentId !== "string" ||
      typeof candidate.toolName !== "string" ||
      typeof candidate.summary !== "string" ||
      typeof candidate.status !== "string" ||
      !VALID_TOOL_EVENT_STATUSES.has(candidate.status as ChatAgentToolEvent["status"])
    ) {
      continue;
    }
    const trimmedId = candidate.id.trim().slice(0, 120);
    if (!trimmedId) {
      continue;
    }
    const target =
      typeof candidate.target === "string" ? candidate.target.trim().slice(0, 120) : "";
    const input = typeof candidate.input === "string" ? candidate.input.trim().slice(0, 400) : "";
    const output =
      typeof candidate.output === "string" ? candidate.output.trim().slice(0, 800) : "";
    events.push({
      id: trimmedId,
      agentId: candidate.agentId.slice(0, 120),
      toolName: candidate.toolName.slice(0, 80),
      status: candidate.status as ChatAgentToolEvent["status"],
      summary: candidate.summary.slice(0, 240),
      ...(typeof candidate.durationMs === "number" &&
      Number.isFinite(candidate.durationMs) &&
      candidate.durationMs >= 0
        ? { durationMs: candidate.durationMs }
        : {}),
      ...(target ? { target } : {}),
      ...(input ? { input } : {}),
      ...(output ? { output } : {}),
    });
  }
  return events;
}

function normalizePersistedSubagentMessages(raw: unknown): PersistedSubagentRun["messages"] {
  if (!Array.isArray(raw)) return [];
  const messages: PersistedSubagentRun["messages"] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const candidate = item as Record<string, unknown>;
    if (
      (candidate.role !== "user" && candidate.role !== "assistant") ||
      typeof candidate.content !== "string"
    ) {
      continue;
    }
    messages.push({
      ...(typeof candidate.id === "string" ? { id: candidate.id } : {}),
      role: candidate.role,
      content: candidate.content,
      createdAt:
        typeof candidate.createdAt === "number" && Number.isFinite(candidate.createdAt)
          ? candidate.createdAt
          : 0,
    });
  }
  return messages;
}

function normalizePersistedSubagentRun(raw: unknown): PersistedSubagentRun | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as Record<string, unknown>;
  if (
    typeof candidate.id !== "string" ||
    typeof candidate.conversationId !== "string" ||
    typeof candidate.role !== "string" ||
    typeof candidate.status !== "string"
  ) {
    return null;
  }
  return {
    id: candidate.id,
    conversationId: candidate.conversationId,
    parentRunId: typeof candidate.parentRunId === "string" ? candidate.parentRunId : null,
    parentAgentId: typeof candidate.parentAgentId === "string" ? candidate.parentAgentId : null,
    role: candidate.role,
    typeName: typeof candidate.typeName === "string" ? candidate.typeName : "specialist",
    objective: typeof candidate.objective === "string" ? candidate.objective : "",
    status: candidate.status as ChatSubagentStatus,
    toolEvents: normalizeToolEvents(candidate.toolEvents),
    messages: normalizePersistedSubagentMessages(candidate.messages),
    ...(typeof candidate.summary === "string" || candidate.summary === null
      ? { summary: candidate.summary }
      : {}),
    ...(typeof candidate.error === "string" || candidate.error === null
      ? { error: candidate.error }
      : {}),
    startedAt:
      typeof candidate.startedAt === "number" && Number.isFinite(candidate.startedAt)
        ? candidate.startedAt
        : 0,
    updatedAt:
      typeof candidate.updatedAt === "number" && Number.isFinite(candidate.updatedAt)
        ? candidate.updatedAt
        : 0,
    ...(typeof candidate.finishedAt === "number" && Number.isFinite(candidate.finishedAt)
      ? { finishedAt: candidate.finishedAt }
      : candidate.finishedAt === null
        ? { finishedAt: null }
        : {}),
    ...normalizeRunDetails(candidate),
  };
}

function normalizeAttempts(raw: unknown): SubagentAttemptRecord[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    const parsed = SubagentAttemptRecordSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

function normalizeRunDetails(
  candidate: Record<string, unknown>
): Pick<PersistedSubagentRun, "metadata" | "attempts"> {
  const metadata = SubagentRunMetadataSchema.safeParse(candidate.metadata);
  const attempts = normalizeAttempts(candidate.attempts);
  return {
    ...(metadata.success && Object.keys(metadata.data).length > 0
      ? { metadata: metadata.data }
      : {}),
    ...(attempts.length > 0 ? { attempts } : {}),
  };
}

export interface WorkspaceSessionQuery {
  status?: WorkspaceSessionFilter | undefined;
  /** `all`, `unassigned` or a project ID. */
  projectId?: string | undefined;
  owner?: string | undefined;
  q?: string | undefined;
  limit?: number | undefined;
}

/** Child sessions across the signed-in user's conversations. Empty on any failure. */
export async function fetchWorkspaceSessions(
  filters: WorkspaceSessionQuery = {},
  expectedUserId?: string,
  getAccessToken: typeof getSupabaseAccessToken = getSupabaseAccessToken,
  fetcher: typeof fetch = fetch
): Promise<WorkspaceChildSession[]> {
  const params = new URLSearchParams();
  if (filters.status && filters.status !== "all") params.set("status", filters.status);
  if (filters.projectId && filters.projectId !== "all") params.set("projectId", filters.projectId);
  if (filters.owner) params.set("owner", filters.owner);
  if (filters.q?.trim()) params.set("q", filters.q.trim().slice(0, 200));
  if (filters.limit) params.set("limit", String(Math.min(200, Math.max(1, filters.limit))));
  const query = params.toString();
  try {
    const response = await authenticatedChatFetch(
      `/api/chat/workspace/sessions${query ? `?${query}` : ""}`,
      { method: "GET" },
      expectedUserId,
      getAccessToken,
      fetcher
    );
    if (!response.ok) return [];
    const payload = (await response.json().catch(() => null)) as { sessions?: unknown } | null;
    if (!payload || !Array.isArray(payload.sessions)) return [];
    return payload.sessions.flatMap((item) => {
      const parsed = WorkspaceChildSessionSchema.safeParse(item);
      return parsed.success ? [parsed.data] : [];
    });
  } catch {
    return [];
  }
}

export type WorkspaceApprovalKind = "all" | "permission" | "patch_review";

export interface WorkspaceApprovalQuery {
  kind?: WorkspaceApprovalKind | undefined;
  projectId?: string | undefined;
  q?: string | undefined;
  limit?: number | undefined;
}

export interface WorkspaceApprovalListResult {
  approvals: WorkspaceApprovalItem[];
  counts: { total: number; permission: number; patchReview: number };
}

/** Grouped pending approvals (tool permission prompts + unreviewed child patches). */
export async function fetchWorkspaceApprovals(
  filters: WorkspaceApprovalQuery = {},
  expectedUserId?: string,
  getAccessToken: typeof getSupabaseAccessToken = getSupabaseAccessToken,
  fetcher: typeof fetch = fetch
): Promise<WorkspaceApprovalListResult> {
  const empty: WorkspaceApprovalListResult = {
    approvals: [],
    counts: { total: 0, permission: 0, patchReview: 0 },
  };
  const params = new URLSearchParams();
  if (filters.kind && filters.kind !== "all") params.set("kind", filters.kind);
  if (filters.projectId && filters.projectId !== "all") params.set("projectId", filters.projectId);
  if (filters.q?.trim()) params.set("q", filters.q.trim().slice(0, 200));
  if (filters.limit) params.set("limit", String(Math.min(200, Math.max(1, filters.limit))));
  const query = params.toString();
  try {
    const response = await authenticatedChatFetch(
      `/api/chat/workspace/approvals${query ? `?${query}` : ""}`,
      { method: "GET" },
      expectedUserId,
      getAccessToken,
      fetcher
    );
    if (!response.ok) return empty;
    const payload = (await response.json().catch(() => null)) as {
      approvals?: unknown;
      counts?: { total?: unknown; permission?: unknown; patchReview?: unknown };
    } | null;
    if (!payload || !Array.isArray(payload.approvals)) return empty;
    const approvals = payload.approvals.flatMap((item) => {
      const parsed = WorkspaceApprovalItemSchema.safeParse(item);
      return parsed.success ? [parsed.data] : [];
    });
    const counts = {
      total: typeof payload.counts?.total === "number" ? payload.counts.total : approvals.length,
      permission:
        typeof payload.counts?.permission === "number"
          ? payload.counts.permission
          : approvals.filter((item) => item.kind === "permission").length,
      patchReview:
        typeof payload.counts?.patchReview === "number"
          ? payload.counts.patchReview
          : approvals.filter((item) => item.kind === "patch_review").length,
    };
    return { approvals, counts };
  } catch {
    return empty;
  }
}

export interface WorkspaceSpendQuery {
  projectId?: string | undefined;
  q?: string | undefined;
  limit?: number | undefined;
}

const EMPTY_WORKSPACE_SPEND: WorkspaceSpendDashboard = {
  ownerId: "",
  totals: {
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    unpricedTokens: 0,
    runsCount: 0,
    measuredRunsCount: 0,
    unpricedRunsCount: 0,
    activeRunsCount: 0,
  },
  entries: [],
};

/** Live spend & budget dashboard across the signed-in user's owned runs. */
export async function fetchWorkspaceSpend(
  filters: WorkspaceSpendQuery = {},
  expectedUserId?: string,
  getAccessToken: typeof getSupabaseAccessToken = getSupabaseAccessToken,
  fetcher: typeof fetch = fetch
): Promise<WorkspaceSpendDashboard> {
  const params = new URLSearchParams();
  if (filters.projectId && filters.projectId !== "all") params.set("projectId", filters.projectId);
  if (filters.q?.trim()) params.set("q", filters.q.trim().slice(0, 200));
  if (filters.limit) params.set("limit", String(Math.min(200, Math.max(1, filters.limit))));
  const query = params.toString();
  try {
    const response = await authenticatedChatFetch(
      `/api/chat/workspace/spend${query ? `?${query}` : ""}`,
      { method: "GET" },
      expectedUserId,
      getAccessToken,
      fetcher
    );
    if (!response.ok) return EMPTY_WORKSPACE_SPEND;
    const payload = await response.json().catch(() => null);
    const parsed = WorkspaceSpendDashboardSchema.safeParse(payload);
    return parsed.success ? parsed.data : EMPTY_WORKSPACE_SPEND;
  } catch {
    return EMPTY_WORKSPACE_SPEND;
  }
}

export interface ConversationSubagentDetail {
  run: PersistedSubagentRun;
  attempts: SubagentAttemptRecord[];
  statusBucket: WorkspaceChildSession["statusBucket"];
  awaitingApprovalReason?: "permission" | "patch_review";
  patchPreview?: SubagentPatchPreviewRecord;
  deepLink: string;
}

/** One child session with metadata and attempt history, or null when unavailable. */
export async function fetchConversationSubagentDetail(
  conversationId: string,
  subagentId: string,
  expectedUserId?: string,
  getAccessToken: typeof getSupabaseAccessToken = getSupabaseAccessToken,
  fetcher: typeof fetch = fetch
): Promise<ConversationSubagentDetail | null> {
  if (!conversationId.trim() || !subagentId.trim()) return null;
  try {
    const response = await authenticatedChatFetch(
      `/api/chat/conversations/${encodeURIComponent(conversationId)}/subagents/${encodeURIComponent(subagentId)}`,
      { method: "GET" },
      expectedUserId,
      getAccessToken,
      fetcher
    );
    if (!response.ok) return null;
    const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    const run = normalizePersistedSubagentRun(payload?.run ?? null);
    const bucket = WorkspaceChildSessionSchema.shape.statusBucket.safeParse(payload?.statusBucket);
    if (!payload || !run || !bucket.success) return null;
    const attempts = normalizeAttempts(payload.attempts);
    const patch = payload.patchPreview ? parsePatchPreview(payload.patchPreview) : null;
    return {
      run: attempts.length > 0 ? { ...run, attempts } : run,
      attempts,
      statusBucket: bucket.data,
      ...(payload.awaitingApprovalReason === "permission" ||
      payload.awaitingApprovalReason === "patch_review"
        ? { awaitingApprovalReason: payload.awaitingApprovalReason }
        : {}),
      ...(patch ? { patchPreview: patch } : {}),
      deepLink: typeof payload.deepLink === "string" ? payload.deepLink : "",
    };
  } catch {
    return null;
  }
}

/** Starts a new conversation from a child session in the same project. */
export async function branchConversationSubagent(
  conversationId: string,
  subagentId: string,
  input: BranchSubagentRequest = {},
  expectedUserId?: string,
  getAccessToken: typeof getSupabaseAccessToken = getSupabaseAccessToken,
  fetcher: typeof fetch = fetch
): Promise<
  | {
      ok: true;
      conversationId: string;
      title: string;
      branchUrl: string;
      /** The stored conversation as the server returned it, messages included. */
      conversation: Record<string, unknown>;
    }
  | { ok: false; error: string }
> {
  try {
    const response = await authenticatedChatFetch(
      `/api/chat/conversations/${encodeURIComponent(conversationId)}/subagents/${encodeURIComponent(subagentId)}/branch`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      },
      expectedUserId,
      getAccessToken,
      fetcher
    );
    const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    const conversation = payload?.conversation as
      (Record<string, unknown> & { id?: unknown; title?: unknown }) | undefined;
    if (!response.ok || typeof conversation?.id !== "string") {
      return {
        ok: false,
        error:
          typeof payload?.error === "string" && payload.error.trim()
            ? payload.error
            : `Could not branch this child session (${response.status}).`,
      };
    }
    return {
      ok: true,
      conversationId: conversation.id,
      title: typeof conversation.title === "string" ? conversation.title : "Branch",
      branchUrl:
        typeof payload?.branchUrl === "string"
          ? payload.branchUrl
          : `/chat?conversation=${encodeURIComponent(conversation.id)}`,
      conversation,
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Could not branch this child session.",
    };
  }
}

const DEFAULT_ACCESS_TOKEN_TIMEOUT_MS = 15_000;

async function resolveAccessTokenBounded(
  getAccessToken: typeof getSupabaseAccessToken,
  signal: AbortSignal | null | undefined,
  timeoutMs: number
): Promise<string | null> {
  if (signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }
  const tokenPromise = Promise.resolve().then(() => getAccessToken());
  if (!signal && !(timeoutMs > 0)) {
    return tokenPromise;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abortListener: (() => void) | undefined;
  const contenders: Array<Promise<string | null>> = [tokenPromise];
  if (signal) {
    contenders.push(
      new Promise<never>((_, reject) => {
        abortListener = () => reject(new DOMException("Aborted", "AbortError"));
        signal.addEventListener("abort", abortListener, { once: true });
      })
    );
  }
  if (timeoutMs > 0) {
    contenders.push(
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Authentication timed out. Please try again.")),
          timeoutMs
        );
      })
    );
  }
  try {
    return await Promise.race(contenders);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (signal && abortListener) {
      signal.removeEventListener("abort", abortListener);
    }
  }
}

export async function authenticatedChatFetch(
  input: RequestInfo | URL,
  init: RequestInit = {},
  expectedUserId?: string,
  getAccessToken: typeof getSupabaseAccessToken = getSupabaseAccessToken,
  fetcher: typeof fetch = fetch,
  tokenTimeoutMs: number = DEFAULT_ACCESS_TOKEN_TIMEOUT_MS
) {
  const token = await resolveAccessTokenBounded(getAccessToken, init.signal, tokenTimeoutMs);
  if (!token) throw new Error("Sign in to access your saved chats and artifacts.");
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  if (expectedUserId) headers.set("X-Expected-User-Id", expectedUserId);
  // Every signed-in request carries the redaction choice, so uploads, indexing and every chat
  // surface are redacted server-side, not only the main composer.
  applyPiiRedactionHeader(headers);
  const response = await fetcher(input, { ...init, headers });
  return await resendWithImagesConsent(response, input, init, headers, fetcher);
}

function isResendableBody(body: RequestInit["body"]): boolean {
  return (
    body === undefined ||
    body === null ||
    typeof body === "string" ||
    body instanceof FormData ||
    body instanceof Blob ||
    body instanceof URLSearchParams
  );
}

/**
 * Redaction can be on for the account while this device's copy still says off (changed on another
 * device), so the server, not the composer, is the one to report images it won't send unasked. It
 * answers before doing any work, so the same request is asked about and sent again; declining
 * returns the server's answer for the caller to show.
 */
async function resendWithImagesConsent(
  response: Response,
  input: RequestInfo | URL,
  init: RequestInit,
  headers: Headers,
  fetcher: typeof fetch
): Promise<Response> {
  if (
    response.status !== 409 ||
    headers.has(UNREDACTED_IMAGES_CONSENT_HEADER) ||
    !isResendableBody(init.body)
  ) {
    return response;
  }
  const answer = (await response
    .clone()
    .json()
    .catch(() => null)) as { resendable?: unknown } | null;
  if (!isUnredactedImagesConsentRequired(answer) || answer?.resendable !== true) return response;
  rememberPiiRedactionOn();
  const consented = new Headers(headers);
  if (!askToSendUnredactedImages(consented, "the images in this message")) return response;
  return fetcher(input, { ...init, headers: consented });
}

export async function cancelSubagent(
  swarmId: string,
  agentId: string,
  expectedUserId?: string,
  getAccessToken: typeof getSupabaseAccessToken = getSupabaseAccessToken,
  fetcher: typeof fetch = fetch
): Promise<"cancelled" | "pending" | "already_settled" | "unavailable"> {
  try {
    const response = await authenticatedChatFetch(
      `/api/chat/swarm/${encodeURIComponent(swarmId)}/agents/${encodeURIComponent(agentId)}/cancel`,
      { method: "POST" },
      expectedUserId,
      getAccessToken,
      fetcher
    );
    if (response.status === 404) return "unavailable";
    if (!response.ok) return "unavailable";
    const payload = (await response.json().catch(() => null)) as { status?: unknown } | null;
    return payload?.status === "pending" ||
      payload?.status === "cancelled" ||
      payload?.status === "already_settled"
      ? payload.status
      : "unavailable";
  } catch {
    return "unavailable";
  }
}

export async function fetchConversationSubagents(
  conversationId: string,
  expectedUserId?: string,
  getAccessToken: typeof getSupabaseAccessToken = getSupabaseAccessToken,
  fetcher: typeof fetch = fetch
): Promise<PersistedSubagentRun[]> {
  if (!conversationId.trim()) return [];
  try {
    const response = await authenticatedChatFetch(
      `/api/chat/conversations/${encodeURIComponent(conversationId)}/subagents`,
      { method: "GET" },
      expectedUserId,
      getAccessToken,
      fetcher
    );
    if (!response.ok) return [];
    const payload = (await response.json().catch(() => null)) as
      { runs?: unknown } | unknown[] | null;
    const rawRuns = Array.isArray(payload)
      ? payload
      : payload && typeof payload === "object" && Array.isArray(payload.runs)
        ? payload.runs
        : [];
    return rawRuns
      .map(normalizePersistedSubagentRun)
      .filter((run): run is PersistedSubagentRun => run !== null);
  } catch {
    return [];
  }
}

export interface SubagentFollowUpContext {
  name?: string | undefined;
  role?: string | undefined;
  objective?: string | undefined;
  summary?: string | undefined;
  messages?: Array<{ role: "user" | "assistant"; content: string; createdAt?: number }> | undefined;
}

export async function sendSubagentFollowUp(
  params: {
    conversationId: string;
    subagentId: string;
    message: string;
    /** Parent run (swarm) that owns the child; routes a live steer to that run only. */
    runId?: string;
    /** `steer` delivers to a live worker only; `continue` may start a new reply from history. */
    mode: "steer" | "continue";
    model?: string;
    customModel?: string;
    customProvider?: string;
    effort?: string;
    /** What the user switched off for this chat, such as web search. */
    toolSwitches?: { disabledPluginIds?: string[]; disabledConnectors?: string[] };
    extraHeaders?: Record<string, string>;
    expectedUserId?: string;
    agentContext?: SubagentFollowUpContext;
  },
  getAccessToken: typeof getSupabaseAccessToken = getSupabaseAccessToken,
  fetcher: typeof fetch = fetch
): Promise<
  | {
      ok: true;
      status: "steered" | "queued" | "replied";
      run: PersistedSubagentRun | null;
      reply?: string;
    }
  | {
      ok: false;
      unavailable: boolean;
      error?: string;
    }
> {
  if (!params.conversationId.trim() || !params.subagentId.trim()) {
    return { ok: false, unavailable: true, error: "Subagent target is missing." };
  }
  try {
    const headers = new Headers(params.extraHeaders);
    headers.set("Content-Type", "application/json");
    const response = await authenticatedChatFetch(
      `/api/chat/conversations/${encodeURIComponent(params.conversationId)}/subagents/${encodeURIComponent(params.subagentId)}/message`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          message: params.message,
          mode: params.mode,
          ...(params.runId ? { runId: params.runId } : {}),
          ...(params.model ? { model: params.model } : {}),
          ...(params.customModel ? { customModel: params.customModel } : {}),
          ...(params.customProvider ? { customProvider: params.customProvider } : {}),
          ...(params.effort ? { effort: params.effort } : {}),
          ...params.toolSwitches,
          ...(params.agentContext ? { agentContext: params.agentContext } : {}),
        }),
      },
      params.expectedUserId,
      getAccessToken,
      fetcher
    );
    const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!response.ok) {
      const unavailable =
        response.status === 404 ||
        response.status === 405 ||
        response.status === 501 ||
        payload?.unavailable === true;
      const error =
        typeof payload?.error === "string" && payload.error.trim()
          ? payload.error
          : `Subagent follow-up failed (${response.status}).`;
      return { ok: false, unavailable, error };
    }
    if (payload && payload.ok === false) {
      return {
        ok: false,
        unavailable: payload.unavailable === true,
        error:
          typeof payload.error === "string" && payload.error.trim()
            ? payload.error
            : "Subagent follow-up failed.",
      };
    }
    const rawStatus = payload?.status;
    const reply = typeof payload?.reply === "string" ? payload.reply : undefined;
    const status: "steered" | "queued" | "replied" =
      rawStatus === "steered" || rawStatus === "queued" || rawStatus === "replied"
        ? rawStatus
        : reply !== undefined
          ? "replied"
          : response.status === 202
            ? "queued"
            : "replied";
    const run = normalizePersistedSubagentRun(payload?.run ?? null);
    return {
      ok: true,
      status,
      run,
      ...(reply !== undefined ? { reply } : {}),
    };
  } catch (error) {
    return {
      ok: false,
      unavailable: false,
      error: error instanceof Error ? error.message : "Failed to reach subagent.",
    };
  }
}

/** Passes a message on to a running answer. False when the run did not take it. */
export async function steerActiveRun(params: {
  runId: string;
  message: string;
  steerToken?: string | null;
  expectedUserId?: string;
}): Promise<boolean> {
  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (params.steerToken) {
      headers["X-Chat-Run-Token"] = params.steerToken;
    }
    const url = `/api/chat/runs/${encodeURIComponent(params.runId)}/steer`;
    const init: RequestInit = {
      method: "POST",
      headers,
      body: JSON.stringify({ message: params.message }),
    };
    const response = params.expectedUserId
      ? await authenticatedChatFetch(url, init, params.expectedUserId)
      : await fetch(url, init);
    return response.ok;
  } catch {
    return false;
  }
}

export async function cancelActiveRun(params: {
  runId: string;
  steerToken?: string | null;
  expectedUserId?: string;
}): Promise<"cancelled" | "unavailable"> {
  try {
    const headers: Record<string, string> = {};
    if (params.steerToken) {
      headers["X-Chat-Run-Token"] = params.steerToken;
    }
    const url = `/api/chat/runs/${encodeURIComponent(params.runId)}/cancel`;
    const init: RequestInit = { method: "POST", headers };
    const response = params.expectedUserId
      ? await authenticatedChatFetch(url, init, params.expectedUserId)
      : await fetch(url, init);
    return response.ok ? "cancelled" : "unavailable";
  } catch {
    return "unavailable";
  }
}

/** Resolves a pending mid-stream tool permission gate for an active chat run. */
export async function resolveActiveRunPermission(
  params: {
    runId: string;
    permissionId: string;
    approved: boolean;
    rememberScope?: "once" | "session";
    /** Answers to a connector's form, checked by the server against that form. */
    formValues?: Record<string, ChatElicitationValue>;
    steerToken?: string | null;
    expectedUserId?: string;
  },
  getAccessToken: typeof getSupabaseAccessToken = getSupabaseAccessToken
): Promise<"resolved" | "invalid" | "unavailable"> {
  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (params.steerToken && params.steerToken.trim()) {
      headers["X-Chat-Run-Token"] = params.steerToken;
    }
    const response = await authenticatedChatFetch(
      "/api/chat/runs/" +
        encodeURIComponent(params.runId) +
        "/permissions/" +
        encodeURIComponent(params.permissionId),
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          approved: params.approved,
          ...(params.rememberScope ? { rememberScope: params.rememberScope } : {}),
          ...(params.formValues ? { formValues: params.formValues } : {}),
        }),
      },
      params.expectedUserId,
      getAccessToken
    );
    if (response.status === 422) return "invalid";
    if (!response.ok) return "unavailable";
    const payload = (await response.json().catch(() => null)) as { status?: unknown } | null;
    return payload?.status === "resolved" ? "resolved" : "unavailable";
  } catch {
    return "unavailable";
  }
}

export function formatChatRequestError(payload: unknown, status: number): string {
  const data = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
  const message = typeof data.error === "string" ? data.error : `Chat request failed (${status}).`;
  const requestId = typeof data.requestId === "string" ? data.requestId : null;
  return requestId ? `${message}\nRequest ID: ${requestId}` : message;
}

type AgUiMessage = { role: string; content: string; open: boolean };

const AG_UI_EVENT_TYPES = new Set([
  "RUN_STARTED",
  "RUN_FINISHED",
  "RUN_ERROR",
  "TEXT_MESSAGE_START",
  "TEXT_MESSAGE_CONTENT",
  "TEXT_MESSAGE_END",
]);

function protocolError(message: string): Error {
  return new Error(`Invalid AG-UI stream: ${message}`);
}

function cancelReaderBounded(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<void> {
  return Promise.race([
    reader.cancel().catch(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, 300)),
  ]);
}

export class StreamStallError extends Error {
  constructor(message = "Stream stalled with no data or heartbeat received.") {
    super(message);
    this.name = "StreamStallError";
  }
}

/** The connection closed before the server said the answer was finished. */
export class StreamEndedEarlyError extends Error {
  constructor() {
    super("The connection closed before the answer finished. Check your network, then retry.");
    this.name = "StreamEndedEarlyError";
  }
}

/** An answer in these modes can be a card only, such as a question to the learner. */
const STUDY_CARDS = ["teachingPractice", "flashcards", "coding"];

export async function consumeChatStream(
  response: Response,
  onDelta: (delta: string) => void,
  onEvent: (event: { type: string; data: Record<string, unknown> }) => void = () => undefined,
  options?: {
    onEventId?: (eventId: string) => void;
    onActivity?: () => void;
    /** Fires only when a parsed SSE frame (not a `: ping` keepalive comment) arrives. */
    onEventActivity?: () => void;
    idleTimeoutMs?: number;
    /**
     * Maximum time allowed without a parsed SSE frame (ignores `: ping` keepalives).
     * Throws `StreamStallError` so callers can trigger automatic reconnect/replay.
     */
    eventIdleTimeoutMs?: number;
    initialContent?: string;
    signal?: AbortSignal;
  }
) {
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    throw new Error(formatChatRequestError(payload, response.status));
  }
  if (options?.signal?.aborted) {
    await response.body?.cancel().catch(() => undefined);
    throw new DOMException("Aborted", "AbortError");
  }
  if (response.headers.get("x-vercel-ai-ui-message-stream") === "v1") {
    return consumeAiSdkUiMessageStream(response, onDelta, onEvent, options?.signal, {
      ...(options?.idleTimeoutMs !== undefined ? { idleTimeoutMs: options.idleTimeoutMs } : {}),
      ...(options?.eventIdleTimeoutMs !== undefined
        ? { eventIdleTimeoutMs: options.eventIdleTimeoutMs }
        : {}),
      ...(options?.onActivity ? { onActivity: options.onActivity } : {}),
      ...(options?.onEventActivity ? { onEventActivity: options.onEventActivity } : {}),
      createStallError: () => new StreamStallError(),
    });
  }
  if (!response.body) throw new Error("Chat service did not return a response stream.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let content = options?.initialContent ?? "";
  let streamError: string | null = null;
  let finalContent: string | null = null;
  let clarificationRequested = false;
  let hasStudyCard = false;
  let streamFormat: "sara" | "ag-ui" | null = null;
  let agUiRunId: string | null = null;
  let agUiThreadId: string | null = null;
  let agUiRunClosed = false;
  let agUiActiveMessageId: string | null = null;
  let terminalEventReceived = false;
  const agUiMessages = new Map<string, AgUiMessage>();
  const eventIdleTimeoutMs = options?.eventIdleTimeoutMs ?? 0;
  let eventIdleTimer: ReturnType<typeof setTimeout> | undefined;
  let rejectEventIdle: ((error: Error) => void) | null = null;
  const eventIdlePromise: Promise<never> | null =
    eventIdleTimeoutMs > 0
      ? new Promise<never>((_, reject) => {
          rejectEventIdle = reject;
        })
      : null;
  eventIdlePromise?.catch(() => undefined);
  const resetEventIdleTimer = () => {
    if (!(eventIdleTimeoutMs > 0) || !rejectEventIdle) return;
    if (eventIdleTimer !== undefined) clearTimeout(eventIdleTimer);
    eventIdleTimer = setTimeout(() => {
      rejectEventIdle?.(
        new StreamStallError("Stream stalled with no events received (keepalives only).")
      );
    }, eventIdleTimeoutMs);
  };
  const notifyEventProgress = () => {
    resetEventIdleTimer();
    options?.onEventActivity?.();
  };
  resetEventIdleTimer();
  const handleFrame = (frame: SseFrame) => {
    if (frame.id) {
      options?.onEventId?.(frame.id);
    }
    const eventName = frame.event;
    if (eventName === "heartbeat") {
      // The server is still producing this run (e.g. a reasoning model thinking before its first
      // token). Unlike `: ping`, this proves the run is alive, so it feeds the event-idle watchdog.
      notifyEventProgress();
      return;
    }
    const rawData = frame.data;
    if (!rawData) return;
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(rawData) as Record<string, unknown>;
    } catch {
      if (streamFormat === "ag-ui" || /^[A-Z][A-Z0-9_]+$/.test(eventName ?? "")) {
        throw protocolError("an AG-UI event contained malformed JSON.");
      }
      return;
    }

    const declaredType = typeof data.type === "string" ? data.type : "";
    const candidateAgUiType = AG_UI_EVENT_TYPES.has(declaredType)
      ? declaredType
      : AG_UI_EVENT_TYPES.has(eventName ?? "")
        ? eventName!
        : null;
    if (candidateAgUiType) {
      if (streamFormat === "sara") throw protocolError("Sara and AG-UI events cannot be mixed.");
      streamFormat = "ag-ui";
      const runId = typeof data.runId === "string" ? data.runId : "";

      if (candidateAgUiType === "RUN_STARTED") {
        if (agUiRunId !== null || !runId || typeof data.threadId !== "string" || !data.threadId) {
          throw protocolError("RUN_STARTED must open one run with thread and run IDs.");
        }
        if (typeof data.protocolVersion !== "string" || !/^1\./.test(data.protocolVersion)) {
          throw protocolError("only AG-UI protocol version 1.x is supported.");
        }
        agUiRunId = runId;
        agUiThreadId = data.threadId;
      } else if (candidateAgUiType === "RUN_ERROR" && agUiRunId === null) {
        const message = typeof data.message === "string" ? data.message.trim() : "";
        if (!message) throw protocolError("RUN_ERROR must include a readable message.");
        throw new Error(message);
      } else {
        if (agUiRunId === null) {
          throw protocolError("the first event must be RUN_STARTED or RUN_ERROR.");
        }
        if (agUiRunClosed) {
          throw protocolError("an event arrived outside an open run.");
        }
        if (candidateAgUiType === "RUN_FINISHED" || candidateAgUiType === "RUN_ERROR") {
          if (!runId || runId !== agUiRunId) throw protocolError("run ID changed or is missing.");
          if (data.threadId !== agUiThreadId) throw protocolError("thread ID changed mid-stream.");
        }

        if (candidateAgUiType === "TEXT_MESSAGE_START") {
          const messageId = typeof data.messageId === "string" ? data.messageId : "";
          const role = typeof data.role === "string" ? data.role : "assistant";
          if (!messageId || agUiActiveMessageId !== null) {
            throw protocolError(
              "TEXT_MESSAGE_START needs an ID and no message may already be open."
            );
          }
          const previous = agUiMessages.get(messageId);
          if (previous && previous.role !== role)
            throw protocolError("message role changed on reopen.");
          agUiMessages.set(messageId, { role, content: previous?.content ?? "", open: true });
          agUiActiveMessageId = messageId;
        } else if (candidateAgUiType === "TEXT_MESSAGE_CONTENT") {
          const messageId = typeof data.messageId === "string" ? data.messageId : "";
          const delta = typeof data.delta === "string" ? data.delta : null;
          const message = agUiMessages.get(messageId);
          if (!message || !message.open || agUiActiveMessageId !== messageId || delta === null) {
            throw protocolError("TEXT_MESSAGE_CONTENT must extend the currently open message.");
          }
          message.content += delta;
          if (message.role === "assistant") {
            content += delta;
            onDelta(delta);
          }
        } else if (candidateAgUiType === "TEXT_MESSAGE_END") {
          const messageId = typeof data.messageId === "string" ? data.messageId : "";
          const message = agUiMessages.get(messageId);
          if (!message || !message.open || agUiActiveMessageId !== messageId) {
            throw protocolError("TEXT_MESSAGE_END must close the currently open message.");
          }
          message.open = false;
          agUiActiveMessageId = null;
        } else if (candidateAgUiType === "RUN_FINISHED") {
          if (agUiActiveMessageId !== null)
            throw protocolError("RUN_FINISHED arrived with an open message.");
          if (data.outcome !== undefined) {
            if (!data.outcome || typeof data.outcome !== "object" || Array.isArray(data.outcome)) {
              throw protocolError("RUN_FINISHED outcome must be an object.");
            }
            const outcomeType = (data.outcome as Record<string, unknown>).type;
            if (outcomeType === "cancelled") {
              throw new Error("The agent stopped before completing a response.");
            }
            if (outcomeType === "interrupt") {
              throw new Error("The agent needs more input before it can complete this response.");
            }
            if (outcomeType !== "success" && typeof outcomeType !== "string") {
              throw protocolError("RUN_FINISHED outcome type must be a string.");
            }
          }
          agUiRunClosed = true;
          terminalEventReceived = true;
        } else if (candidateAgUiType === "RUN_ERROR") {
          const message = typeof data.message === "string" ? data.message.trim() : "";
          if (!message) throw protocolError("RUN_ERROR must include a readable message.");
          throw new Error(message);
        }
      }
      onEvent({ type: "ag-ui", data: { ...data, type: candidateAgUiType } });
      notifyEventProgress();
      return;
    }

    const unsupportedAgUiType = /^[A-Z][A-Z0-9_]+$/.test(declaredType)
      ? declaredType
      : eventName && /^[A-Z][A-Z0-9_]+$/.test(eventName)
        ? eventName
        : null;
    if (unsupportedAgUiType) {
      if (streamFormat === null)
        throw protocolError("the first event must be RUN_STARTED or RUN_ERROR.");
      if (streamFormat === "ag-ui") return;
    }

    if (
      streamFormat === "ag-ui" &&
      ["token", "done", "progress", "error"].includes(eventName ?? "")
    ) {
      throw protocolError("Sara and AG-UI events cannot be mixed.");
    }
    if (streamFormat === "ag-ui" && eventName && eventName !== "message") {
      // Sara-specific events are not part of the AG-UI subset accepted here.
      return;
    }
    if (
      eventName === "token" ||
      eventName === "done" ||
      eventName === "progress" ||
      eventName === "error"
    ) {
      if (streamFormat === "ag-ui") throw protocolError("Sara and AG-UI events cannot be mixed.");
      streamFormat = "sara";
    }
    onEvent({ type: eventName || "message", data });
    notifyEventProgress();
    if (eventName === "done" && typeof data.content === "string") {
      finalContent = data.content;
    }
    if (eventName === "done") {
      terminalEventReceived = true;
      hasStudyCard = STUDY_CARDS.some((mode) => data[mode]);
    }
    if (eventName === "progress" && data.type === "clarification") {
      clarificationRequested = true;
    }
    if (eventName === "token" && typeof data.delta === "string") {
      content += data.delta;
      onDelta(data.delta);
    }
    if (eventName === "error") {
      const details = [
        typeof data.provider === "string" ? `Provider: ${data.provider}` : null,
        typeof data.model === "string" ? `Model: ${data.model}` : null,
        typeof data.requestId === "string" ? `Request ID: ${data.requestId}` : null,
      ].filter((value): value is string => Boolean(value));
      streamError = [String(data.error || "Chat stream failed."), ...details]
        .filter(Boolean)
        .join("\n");
      terminalEventReceived = true;
    }
  };

  const scanner = createSseFrameScanner(handleFrame);
  const chunkReader = createSseChunkReader(reader, {
    ...(options?.signal ? { signal: options.signal } : {}),
    ...(options?.idleTimeoutMs !== undefined ? { idleTimeoutMs: options.idleTimeoutMs } : {}),
    createStallError: () => new StreamStallError(),
  });
  const shouldStop = () => terminalEventReceived;

  let completed = false;
  try {
    while (true) {
      const { value, done } = eventIdlePromise
        ? await Promise.race([chunkReader.readNext(), eventIdlePromise])
        : await chunkReader.readNext();
      if (value && value.byteLength > 0) {
        options?.onActivity?.();
      }
      const decoded = decoder.decode(value, { stream: !done });
      if (decoded) {
        scanner.push(decoded, shouldStop);
      }
      if (terminalEventReceived) {
        completed = true;
        break;
      }
      if (done) {
        completed = true;
        scanner.flush(shouldStop);
        break;
      }
    }
  } finally {
    if (eventIdleTimer !== undefined) clearTimeout(eventIdleTimer);
    rejectEventIdle = null;
    chunkReader.dispose();
    if (!completed) {
      await cancelReaderBounded(reader);
    }
    try {
      reader.releaseLock();
    } catch {
      // Ignore if stream was already released/cancelled.
    }
  }
  if (streamError) throw new Error(streamError);
  if (streamFormat === "ag-ui" && !agUiRunClosed) {
    throw protocolError("stream ended before RUN_FINISHED.");
  }
  // Also covers a reconnect that closed before sending anything: the text so far is not the answer.
  if (!terminalEventReceived) throw new StreamEndedEarlyError();
  const resolvedContent = finalContent ?? content;
  if (!resolvedContent && !clarificationRequested && !hasStudyCard) {
    throw new Error("The model returned an empty response.");
  }
  return resolvedContent;
}

/** Retains loaded unified diffs across summary updates for an unchanged patch digest. */
export function mergePatchPreviewPreservingDiffs(
  existing: SubagentPatchPreviewRecord | undefined,
  incoming: SubagentPatchPreviewRecord
): SubagentPatchPreviewRecord {
  if (!existing || existing.digest !== incoming.digest) return incoming;
  const diffsByPath = new Map<string, string>();
  for (const file of existing.changedFiles) {
    if (typeof file.diff === "string") diffsByPath.set(file.path, file.diff);
  }
  if (diffsByPath.size === 0) return incoming;
  return {
    ...incoming,
    changedFiles: incoming.changedFiles.map((file) => {
      if (typeof file.diff === "string") return file;
      const savedDiff = diffsByPath.get(file.path);
      return savedDiff !== undefined ? { ...file, diff: savedDiff } : file;
    }),
  };
}

function parsePatchPreview(raw: unknown): SubagentPatchPreviewRecord | null {
  const parsed = SubagentPatchPreviewSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

function readPatchError(payload: Record<string, unknown> | null, fallback: string): string {
  return typeof payload?.error === "string" && payload.error.trim() ? payload.error : fallback;
}

function readPatchConflicts(payload: Record<string, unknown> | null): string[] | undefined {
  if (!Array.isArray(payload?.conflicts)) return undefined;
  const valid = payload.conflicts.filter((entry): entry is string => typeof entry === "string");
  return valid.length > 0 ? valid : undefined;
}

export async function fetchConversationPatches(
  conversationId: string,
  expectedUserId?: string,
  getAccessToken: typeof getSupabaseAccessToken = getSupabaseAccessToken,
  fetcher: typeof fetch = fetch
): Promise<SubagentPatchPreviewRecord[]> {
  if (!conversationId.trim()) return [];
  try {
    const response = await authenticatedChatFetch(
      `/api/chat/conversations/${encodeURIComponent(conversationId)}/patches`,
      { method: "GET" },
      expectedUserId,
      getAccessToken,
      fetcher
    );
    if (!response.ok) return [];
    const payload = (await response.json().catch(() => null)) as { patches?: unknown } | null;
    if (!payload || !Array.isArray(payload.patches)) return [];
    return payload.patches
      .map(parsePatchPreview)
      .filter((patch): patch is SubagentPatchPreviewRecord => patch !== null);
  } catch {
    return [];
  }
}

export async function fetchConversationPatchDetail(
  conversationId: string,
  subagentId: string,
  expectedUserId?: string,
  getAccessToken: typeof getSupabaseAccessToken = getSupabaseAccessToken,
  fetcher: typeof fetch = fetch
): Promise<SubagentPatchPreviewRecord | null> {
  if (!conversationId.trim() || !subagentId.trim()) return null;
  try {
    const response = await authenticatedChatFetch(
      `/api/chat/conversations/${encodeURIComponent(conversationId)}/patches/${encodeURIComponent(subagentId)}`,
      { method: "GET" },
      expectedUserId,
      getAccessToken,
      fetcher
    );
    if (!response.ok) return null;
    const payload = (await response.json().catch(() => null)) as { patch?: unknown } | null;
    return payload ? parsePatchPreview(payload.patch) : null;
  } catch {
    return null;
  }
}

export type PatchMutationResult =
  | {
      ok: true;
      patch: SubagentPatchPreviewRecord | null;
      appliedFiles?: string[];
      deletedFiles?: string[];
      restoredFiles?: string[];
      removedFiles?: string[];
      verification?: SubagentPatchVerificationRecord;
      comment?: SubagentPatchComment;
    }
  | {
      ok: false;
      error: string;
      conflicts?: string[];
    };

async function postPatchAction(
  pathSuffix: string,
  params: {
    conversationId: string;
    subagentId: string;
    body: Record<string, unknown>;
    fallbackError: string;
    expectedUserId?: string;
  },
  getAccessToken: typeof getSupabaseAccessToken = getSupabaseAccessToken,
  fetcher: typeof fetch = fetch
): Promise<PatchMutationResult> {
  if (!params.conversationId.trim() || !params.subagentId.trim()) {
    return { ok: false, error: "Patch identifier is missing." };
  }
  try {
    const response = await authenticatedChatFetch(
      `/api/chat/conversations/${encodeURIComponent(params.conversationId)}/patches/${encodeURIComponent(params.subagentId)}/${pathSuffix}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params.body),
      },
      params.expectedUserId,
      getAccessToken,
      fetcher
    );
    const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!response.ok) {
      const conflicts = readPatchConflicts(payload);
      return {
        ok: false,
        error: readPatchError(payload, `${params.fallbackError} (${response.status}).`),
        ...(conflicts ? { conflicts } : {}),
      };
    }
    const patch = payload ? parsePatchPreview(payload.patch) : null;
    return {
      ok: true,
      patch,
      ...(Array.isArray(payload?.appliedFiles)
        ? {
            appliedFiles: payload.appliedFiles.filter(
              (item): item is string => typeof item === "string"
            ),
          }
        : {}),
      ...(Array.isArray(payload?.deletedFiles)
        ? {
            deletedFiles: payload.deletedFiles.filter(
              (item): item is string => typeof item === "string"
            ),
          }
        : {}),
      ...(Array.isArray(payload?.restoredFiles)
        ? {
            restoredFiles: payload.restoredFiles.filter(
              (item): item is string => typeof item === "string"
            ),
          }
        : {}),
      ...(Array.isArray(payload?.removedFiles)
        ? {
            removedFiles: payload.removedFiles.filter(
              (item): item is string => typeof item === "string"
            ),
          }
        : {}),
      ...(payload?.verification && typeof payload.verification === "object"
        ? { verification: payload.verification as SubagentPatchVerificationRecord }
        : {}),
      ...(payload?.comment && typeof payload.comment === "object"
        ? { comment: payload.comment as SubagentPatchComment }
        : {}),
    };
  } catch {
    return { ok: false, error: `${params.fallbackError}.` };
  }
}

export function applyConversationPatch(
  params: {
    conversationId: string;
    subagentId: string;
    digest: string;
    files?: string[];
    expectedUserId?: string;
  },
  getAccessToken: typeof getSupabaseAccessToken = getSupabaseAccessToken,
  fetcher: typeof fetch = fetch
): Promise<PatchMutationResult> {
  return postPatchAction(
    "apply",
    {
      conversationId: params.conversationId,
      subagentId: params.subagentId,
      body: {
        digest: params.digest,
        ...(params.files?.length ? { files: params.files } : {}),
      },
      fallbackError: "Could not apply patch",
      expectedUserId: params.expectedUserId,
    },
    getAccessToken,
    fetcher
  );
}

export function rejectConversationPatch(
  params: {
    conversationId: string;
    subagentId: string;
    digest: string;
    expectedUserId?: string;
  },
  getAccessToken: typeof getSupabaseAccessToken = getSupabaseAccessToken,
  fetcher: typeof fetch = fetch
): Promise<PatchMutationResult> {
  return postPatchAction(
    "reject",
    {
      conversationId: params.conversationId,
      subagentId: params.subagentId,
      body: { digest: params.digest },
      fallbackError: "Could not reject patch",
      expectedUserId: params.expectedUserId,
    },
    getAccessToken,
    fetcher
  );
}

export function verifyConversationPatch(
  params: {
    conversationId: string;
    subagentId: string;
    digest: string;
    command?: string;
    expectedUserId?: string;
  },
  getAccessToken: typeof getSupabaseAccessToken = getSupabaseAccessToken,
  fetcher: typeof fetch = fetch
): Promise<PatchMutationResult> {
  const trimmedCmd = params.command?.trim();
  return postPatchAction(
    "verify",
    {
      conversationId: params.conversationId,
      subagentId: params.subagentId,
      body: {
        digest: params.digest,
        ...(trimmedCmd ? { command: trimmedCmd } : {}),
      },
      fallbackError: "Could not verify patch",
      expectedUserId: params.expectedUserId,
    },
    getAccessToken,
    fetcher
  );
}

/** Sends a reviewed patch version back to its child; the note is also kept as a comment. */
export function requestConversationPatchRevision(
  params: {
    conversationId: string;
    subagentId: string;
    digest: string;
    note: string;
    expectedUserId?: string;
  },
  getAccessToken: typeof getSupabaseAccessToken = getSupabaseAccessToken,
  fetcher: typeof fetch = fetch
): Promise<PatchMutationResult> {
  return postPatchAction(
    "request-revision",
    {
      conversationId: params.conversationId,
      subagentId: params.subagentId,
      body: { digest: params.digest, note: params.note.trim() },
      fallbackError: "Could not request a revision",
      expectedUserId: params.expectedUserId,
    },
    getAccessToken,
    fetcher
  );
}

export function commentConversationPatch(
  params: {
    conversationId: string;
    subagentId: string;
    digest: string;
    body: string;
    filePath?: string;
    expectedUserId?: string;
  },
  getAccessToken: typeof getSupabaseAccessToken = getSupabaseAccessToken,
  fetcher: typeof fetch = fetch
): Promise<PatchMutationResult> {
  const trimmedFile = params.filePath?.trim();
  return postPatchAction(
    "comments",
    {
      conversationId: params.conversationId,
      subagentId: params.subagentId,
      body: {
        digest: params.digest,
        body: params.body.trim(),
        ...(trimmedFile ? { filePath: trimmedFile } : {}),
      },
      fallbackError: "Could not save review comment",
      expectedUserId: params.expectedUserId,
    },
    getAccessToken,
    fetcher
  );
}

export function rollbackConversationPatch(
  params: {
    conversationId: string;
    subagentId: string;
    digest: string;
    files?: string[];
    expectedUserId?: string;
  },
  getAccessToken: typeof getSupabaseAccessToken = getSupabaseAccessToken,
  fetcher: typeof fetch = fetch
): Promise<PatchMutationResult> {
  return postPatchAction(
    "rollback",
    {
      conversationId: params.conversationId,
      subagentId: params.subagentId,
      body: {
        digest: params.digest,
        ...(params.files?.length ? { files: params.files } : {}),
      },
      fallbackError: "Could not roll back patch",
      expectedUserId: params.expectedUserId,
    },
    getAccessToken,
    fetcher
  );
}

export interface TeamPresetQuery {
  projectId?: string | undefined;
  limit?: number | undefined;
}

/** Reusable multi-agent team presets owned by the signed-in user. Empty on any failure. */
export async function fetchTeamPresets(
  filters: TeamPresetQuery = {},
  expectedUserId?: string,
  getAccessToken: typeof getSupabaseAccessToken = getSupabaseAccessToken,
  fetcher: typeof fetch = fetch
): Promise<TeamPreset[]> {
  const params = new URLSearchParams();
  if (filters.projectId && filters.projectId !== "all") params.set("projectId", filters.projectId);
  if (filters.limit) params.set("limit", String(Math.min(200, Math.max(1, filters.limit))));
  const query = params.toString();
  try {
    const response = await authenticatedChatFetch(
      `/api/chat/workspace/teams${query ? `?${query}` : ""}`,
      { method: "GET" },
      expectedUserId,
      getAccessToken,
      fetcher
    );
    if (!response.ok) return [];
    const payload = (await response.json().catch(() => null)) as { teams?: unknown } | null;
    if (!payload || !Array.isArray(payload.teams)) return [];
    return payload.teams.flatMap((item) => {
      const parsed = TeamPresetSchema.safeParse(item);
      return parsed.success ? [parsed.data] : [];
    });
  } catch {
    return [];
  }
}

export type TeamPresetMutationResult =
  { ok: true; team: TeamPreset } | { ok: false; error: string; status?: number };

export async function createTeamPreset(
  input: CreateTeamPresetRequest,
  expectedUserId?: string,
  getAccessToken: typeof getSupabaseAccessToken = getSupabaseAccessToken,
  fetcher: typeof fetch = fetch
): Promise<TeamPresetMutationResult> {
  try {
    const response = await authenticatedChatFetch(
      "/api/chat/workspace/teams",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      },
      expectedUserId,
      getAccessToken,
      fetcher
    );
    const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error:
          typeof payload?.error === "string" && payload.error.trim()
            ? payload.error
            : `Could not create team preset (${response.status}).`,
      };
    }
    const parsed = TeamPresetSchema.safeParse(payload?.team);
    if (!parsed.success) {
      return { ok: false, error: "Server returned an invalid team preset." };
    }
    return { ok: true, team: parsed.data };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Could not create team preset.",
    };
  }
}

export async function updateTeamPreset(
  teamId: string,
  input: UpdateTeamPresetRequest,
  expectedUserId?: string,
  getAccessToken: typeof getSupabaseAccessToken = getSupabaseAccessToken,
  fetcher: typeof fetch = fetch
): Promise<TeamPresetMutationResult> {
  if (!teamId.trim()) return { ok: false, error: "Team preset ID is missing." };
  try {
    const response = await authenticatedChatFetch(
      `/api/chat/workspace/teams/${encodeURIComponent(teamId)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      },
      expectedUserId,
      getAccessToken,
      fetcher
    );
    const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error:
          typeof payload?.error === "string" && payload.error.trim()
            ? payload.error
            : `Could not update team preset (${response.status}).`,
      };
    }
    const parsed = TeamPresetSchema.safeParse(payload?.team);
    if (!parsed.success) {
      return { ok: false, error: "Server returned an invalid team preset." };
    }
    return { ok: true, team: parsed.data };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Could not update team preset.",
    };
  }
}

export async function deleteTeamPreset(
  teamId: string,
  expectedUserId?: string,
  getAccessToken: typeof getSupabaseAccessToken = getSupabaseAccessToken,
  fetcher: typeof fetch = fetch
): Promise<{ ok: true; id: string } | { ok: false; error: string; status?: number }> {
  if (!teamId.trim()) return { ok: false, error: "Team preset ID is missing." };
  try {
    const response = await authenticatedChatFetch(
      `/api/chat/workspace/teams/${encodeURIComponent(teamId)}`,
      { method: "DELETE" },
      expectedUserId,
      getAccessToken,
      fetcher
    );
    const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error:
          typeof payload?.error === "string" && payload.error.trim()
            ? payload.error
            : `Could not delete team preset (${response.status}).`,
      };
    }
    return { ok: true, id: typeof payload?.id === "string" ? payload.id : teamId };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Could not delete team preset.",
    };
  }
}

export type SelectiveRerunClientResult =
  { ok: true; response: SelectiveRerunResponse } | { ok: false; error: string; status?: number };

/** Re-executes failed, stopped, or disputed team members and their downstream dependents. */
export async function runSelectiveTeamRerun(
  params: {
    conversationId: string;
    request: SelectiveRerunRequest;
    extraHeaders?: Record<string, string>;
    expectedUserId?: string;
  },
  getAccessToken: typeof getSupabaseAccessToken = getSupabaseAccessToken,
  fetcher: typeof fetch = fetch
): Promise<SelectiveRerunClientResult> {
  if (!params.conversationId.trim()) {
    return { ok: false, error: "Conversation ID is missing." };
  }
  try {
    const headers = new Headers(params.extraHeaders);
    headers.set("Content-Type", "application/json");
    const response = await authenticatedChatFetch(
      `/api/chat/conversations/${encodeURIComponent(params.conversationId)}/selective-rerun`,
      {
        method: "POST",
        headers,
        body: JSON.stringify(params.request),
      },
      params.expectedUserId,
      getAccessToken,
      fetcher
    );
    const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error:
          typeof payload?.error === "string" && payload.error.trim()
            ? payload.error
            : `Selective re-execution failed (${response.status}).`,
      };
    }
    const parsed = SelectiveRerunResponseSchema.safeParse(payload);
    if (!parsed.success) {
      return { ok: false, error: "Server returned an invalid selective re-execution response." };
    }
    return { ok: true, response: parsed.data };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Selective re-execution failed.",
    };
  }
}
