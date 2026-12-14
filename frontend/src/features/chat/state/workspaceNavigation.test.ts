import assert from "node:assert/strict";
import test from "node:test";
import type { WorkspaceChildSession } from "@charan-interiors/contracts";
import {
  buildFallbackSwarmForPersistedChild,
  buildWorkspaceDeepLink,
  classifyChildSessionStatusBucket,
  countWorkspaceSessionsByStatus,
  filterWorkspaceSessions,
  findSwarmIdForChild,
  parseWorkspaceDeepLink,
  updateWorkspaceSearch,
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
