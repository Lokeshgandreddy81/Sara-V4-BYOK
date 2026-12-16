import assert from "node:assert/strict";
import test from "node:test";
import type { ChatSubagentNode, WorkspaceChildSession } from "@charan-interiors/contracts";
import {
  buildFallbackSwarmForPersistedChild,
  buildWorkspaceDeepLink,
  classifyChildSessionStatusBucket,
  countWorkspaceSessionsByStatus,
  filterWorkspaceSessions,
  findSwarmIdForChild,
  formatActivityAge,
  groupWorkspaceSessionsByConversation,
  isLiveSubagentStatus,
  parseWorkspaceDeepLink,
  updateWorkspaceSearch,
  withAgentsPane,
  buildAgentRailItems,
} from "./workspaceNavigation";

function session(
  id: string,
  overrides: Partial<WorkspaceChildSession> = {}
): WorkspaceChildSession {
  return {
    id,
    conversationId: `conv-${id}`,
    conversationTitle: `Chat ${id}`,
    projectId: null,
    ownerId: "owner",
    parentRunId: "run-1",
    parentAgentId: null,
    role: `Role ${id}`,
    typeName: "self",
    objective: `Objective ${id}`,
    status: "completed",
    statusBucket: "finished",
    toolEventsCount: 0,
    startedAt: 1,
    updatedAt: 1,
    finishedAt: 2,
    deepLink: `/chat?conversation=conv-${id}&child=${id}`,
    ...overrides,
  };
}

test("status buckets match the server rule, with approvals outranking status", () => {
  assert.equal(classifyChildSessionStatusBucket("running"), "active");
  assert.equal(classifyChildSessionStatusBucket("queued"), "active");
  assert.equal(classifyChildSessionStatusBucket("idle"), "active");
  assert.equal(classifyChildSessionStatusBucket("completed"), "finished");
  assert.equal(classifyChildSessionStatusBucket("released"), "finished");
  assert.equal(classifyChildSessionStatusBucket("timed_out"), "interrupted");
  assert.equal(classifyChildSessionStatusBucket("cancelled"), "interrupted");
  assert.equal(classifyChildSessionStatusBucket("unknown"), "interrupted");
  assert.equal(
    classifyChildSessionStatusBucket("completed", { hasPendingPatch: true }),
    "awaiting_approval"
  );
  assert.equal(
    classifyChildSessionStatusBucket("running", { hasPendingPermission: true }),
    "awaiting_approval"
  );
});

test("filters combine status, project, owner and text, newest first", () => {
  const items = [
    session("a", { statusBucket: "active", status: "running", projectId: "p1", updatedAt: 5 }),
    session("b", { statusBucket: "finished", projectId: "p1", updatedAt: 9 }),
    session("c", { statusBucket: "awaiting_approval", projectId: null, updatedAt: 7 }),
    session("d", { statusBucket: "interrupted", projectId: "p2", ownerId: "other" }),
  ];
  const ids = (list: WorkspaceChildSession[]) => list.map((item) => item.id);
  assert.deepEqual(ids(filterWorkspaceSessions(items, {})), ["b", "c", "a", "d"]);
  assert.deepEqual(ids(filterWorkspaceSessions(items, { status: "active" })), ["a"]);
  assert.deepEqual(ids(filterWorkspaceSessions(items, { status: "awaiting_approval" })), ["c"]);
  assert.deepEqual(ids(filterWorkspaceSessions(items, { projectId: "p1" })), ["b", "a"]);
  assert.deepEqual(ids(filterWorkspaceSessions(items, { projectId: "unassigned" })), ["c"]);
  assert.deepEqual(ids(filterWorkspaceSessions(items, { ownerId: "other" })), ["d"]);
  assert.deepEqual(ids(filterWorkspaceSessions(items, { query: "  OBJECTIVE B " })), ["b"]);
  assert.deepEqual(
    ids(filterWorkspaceSessions(items, { status: "finished", projectId: "p2" })),
    []
  );
  assert.deepEqual(countWorkspaceSessionsByStatus(items), {
    all: 4,
    active: 1,
    awaiting_approval: 1,
    interrupted: 1,
    finished: 1,
  });
});

test("deep links round-trip conversation, run, child, filter and project", () => {
  const link = buildWorkspaceDeepLink({
    conversationId: "conv 1",
    runId: "run/2",
    childId: "child&3",
    filter: "interrupted",
    projectId: "p1",
  });
  assert.equal(
    link,
    "/chat?conversation=conv+1&run=run%2F2&child=child%263&filter=interrupted&project=p1"
  );
  assert.deepEqual(parseWorkspaceDeepLink(link.slice("/chat".length)), {
    view: null,
    conversationId: "conv 1",
    runId: "run/2",
    childId: "child&3",
    filter: "interrupted",
    projectId: "p1",
    pane: null,
  });
  assert.equal(
    buildWorkspaceDeepLink({ conversationId: "c", filter: "all", projectId: "all" }),
    "/chat?conversation=c"
  );
});

test("the parser ignores unknown filters and a child without its conversation", () => {
  const parsed = parseWorkspaceDeepLink("?view=projects&child=x&run=y&filter=paused");
  assert.equal(parsed.view, "projects");
  assert.equal(parsed.conversationId, null);
  assert.equal(parsed.childId, null);
  assert.equal(parsed.runId, null);
  assert.equal(parsed.filter, null);
});

test("updating the search keeps unrelated parameters and clears a closed child", () => {
  const opened = updateWorkspaceSearch("?view=chat&conversation=old", {
    conversationId: "c1",
    runId: "r1",
    childId: "k1",
  });
  assert.equal(opened, "?view=chat&conversation=c1&run=r1&child=k1");
  assert.equal(
    updateWorkspaceSearch(opened, { conversationId: "c1", childId: null }),
    "?view=chat&conversation=c1"
  );
});

test("a child resolves to its run's swarm, or the latest swarm that contains it", () => {
  const messages = [
    { swarmState: { swarmId: "run-1", agents: [{ id: "child" }] } },
    {},
    { swarmState: { swarmId: "run-2", agents: [{ id: "child" }, { id: "other" }] } },
  ];
  assert.equal(findSwarmIdForChild(messages, "child", "run-1"), "run-1");
  assert.equal(findSwarmIdForChild(messages, "child"), "run-2");
  assert.equal(findSwarmIdForChild(messages, "child", "run-missing"), "run-2");
  assert.equal(findSwarmIdForChild(messages, "nobody"), null);
});

test("buildFallbackSwarmForPersistedChild reconstructs a valid swarm and agent for persisted children", () => {
  const { swarm, agent } = buildFallbackSwarmForPersistedChild({
    id: "child-9",
    parentRunId: "run-9",
    role: "Researcher",
    typeName: "research",
    objective: "Audit logs",
    status: "failed",
    startedAt: 1_000,
    finishedAt: 3_500,
    summary: "Timed out",
    modelId: "gpt-6-astra",
    providerId: "openai",
    catalogModelId: "gpt-6-astra",
  });
  assert.equal(swarm.swarmId, "run-9");
  assert.equal(swarm.phase, "failed");
  assert.equal(swarm.agents.length, 1);
  assert.equal(agent.id, "child-9");
  assert.equal(agent.durationMs, 2_500);
  assert.equal(agent.summary, "Timed out");
  assert.equal(agent.catalogModelId, "gpt-6-astra");
});

test("only queued, running and approval-paused subagents count as live", () => {
  assert.equal(isLiveSubagentStatus("queued"), true);
  assert.equal(isLiveSubagentStatus("running"), true);
  assert.equal(isLiveSubagentStatus("waiting_approval"), true);
  for (const status of [
    "idle",
    "completed",
    "failed",
    "cancelled",
    "timed_out",
    "aborted",
    "closed",
    "released",
    "unknown",
  ] as const) {
    assert.equal(isLiveSubagentStatus(status), false, status);
  }
});

test("the agents workspace round-trips through the URL, with or without a chosen agent", () => {
  const open = updateWorkspaceSearch("?view=chat", {
    conversationId: "c1",
    runId: "r1",
    childId: "k1",
    pane: "agents",
  });
  assert.equal(open, "?view=chat&conversation=c1&run=r1&child=k1&pane=agents");
  assert.equal(parseWorkspaceDeepLink(open).pane, "agents");
  // The workspace is about the chat, so it survives with no agent picked yet.
  assert.equal(
    updateWorkspaceSearch(open, { conversationId: "c1", childId: null, pane: "agents" }),
    "?view=chat&conversation=c1&pane=agents"
  );
  // Back to the chat drops it.
  assert.equal(
    updateWorkspaceSearch(open, { conversationId: "c1", childId: null, pane: null }),
    "?view=chat&conversation=c1"
  );
  assert.equal(parseWorkspaceDeepLink("?pane=agents").pane, null);
  assert.equal(parseWorkspaceDeepLink("?conversation=c1&pane=full").pane, null);
});

test("activity age is compact", () => {
  const now = 10_000_000;
  assert.equal(formatActivityAge(now, now), "now");
  assert.equal(formatActivityAge(now - 5 * 60_000, now), "5m");
  assert.equal(formatActivityAge(now - 3 * 3_600_000, now), "3h");
  assert.equal(formatActivityAge(now - 2 * 86_400_000, now), "2d");
});

test("agents group under their chat with the most urgent bucket and a live count", () => {
  const make = (
    id: string,
    conversationId: string,
    status: WorkspaceChildSession["status"],
    statusBucket: WorkspaceChildSession["statusBucket"],
    updatedAt: number,
    projectId: string | null = null
  ): WorkspaceChildSession => ({
    id,
    conversationId,
    conversationTitle: conversationId,
    projectId,
    ownerId: "o",
    parentRunId: "run",
    parentAgentId: null,
    role: id,
    typeName: "self",
    objective: "",
    status,
    statusBucket,
    toolEventsCount: 0,
    startedAt: 1,
    updatedAt,
    finishedAt: null,
    deepLink: `/chat?conversation=${conversationId}&run=run&child=${id}`,
  });
  const sessions = [
    make("done", "c1", "completed", "finished", 10),
    make("asks", "c1", "waiting_approval", "awaiting_approval", 30),
    make("runs", "c1", "running", "active", 20),
    make("idle", "c2", "idle", "active", 5, "p1"),
    make("broke", "c2", "failed", "interrupted", 6, "p1"),
  ];
  const groups = groupWorkspaceSessionsByConversation(sessions);
  const c1 = groups.get("c1")!;
  assert.deepEqual(
    c1.sessions.map((session) => session.id),
    ["asks", "runs", "done"]
  );
  assert.equal(c1.bucket, "awaiting_approval");
  assert.equal(c1.liveCount, 2);
  assert.equal(c1.awaitingApprovalCount, 1);
  const c2 = groups.get("c2")!;
  // Idle waits for a follow-up: it is in the active bucket but not working.
  assert.equal(c2.liveCount, 0);
  assert.equal(c2.bucket, "active");

  const interrupted = groupWorkspaceSessionsByConversation(sessions, { status: "interrupted" });
  assert.deepEqual([...interrupted.keys()], ["c2"]);
  assert.deepEqual(
    interrupted.get("c2")!.sessions.map((session) => session.id),
    ["broke"]
  );
  assert.deepEqual(
    [...groupWorkspaceSessionsByConversation(sessions, { projectId: "p1" }).keys()],
    ["c2"]
  );
});

test("sidebar links open the child inside its chat's agents workspace", () => {
  assert.equal(
    withAgentsPane("/chat?conversation=c1&run=r1&child=k1"),
    "/chat?conversation=c1&run=r1&child=k1&pane=agents"
  );
  assert.equal(
    withAgentsPane("/chat?conversation=c1&pane=agents"),
    "/chat?conversation=c1&pane=agents"
  );
  assert.equal(withAgentsPane("/chat?view=chat"), "/chat?view=chat");
});

test("the agents list merges saved snapshots, server sessions and the live run by freshness", () => {
  const sessions = [
    session("old", { conversationId: "c1", updatedAt: 100, status: "completed" }),
    // The server knows this one awaits a permission the message snapshot cannot show.
    session("paused", {
      conversationId: "c1",
      updatedAt: 50,
      status: "running",
      statusBucket: "awaiting_approval",
    }),
    session("live", {
      conversationId: "c1",
      updatedAt: 10,
      status: "running",
      statusBucket: "active",
    }),
  ];
  const agent = (id: string, status: ChatSubagentNode["status"], extra = {}) =>
    ({ id, name: `Agent ${id}`, role: "r", objective: "o", status, ...extra }) as ChatSubagentNode;
  const items = buildAgentRailItems(sessions, {
    history: [
      { swarmId: "run-0", agents: [agent("paused", "completed"), agent("legacy", "completed")] },
    ],
    live: {
      swarmId: "run-2",
      agents: [
        agent("live", "running", { currentAction: "Reading auth.ts…" }),
        agent("new", "queued"),
      ],
    },
  });
  // Most urgent first; within a bucket, newest first, with agents the server has not saved leading.
  assert.deepEqual(
    items.map((item) => [item.id, item.statusBucket]),
    [
      ["paused", "awaiting_approval"],
      ["new", "active"],
      ["live", "active"],
      ["legacy", "finished"],
      ["old", "finished"],
    ]
  );
  const byId = new Map(items.map((item) => [item.id, item]));
  assert.equal(byId.get("paused")!.name, "Agent paused");
  assert.equal(byId.get("live")!.runId, "run-2");
  assert.equal(byId.get("live")!.currentAction, "Reading auth.ts…");
  assert.equal(byId.get("legacy")!.runId, "run-0");
});
