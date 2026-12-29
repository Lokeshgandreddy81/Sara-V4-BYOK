import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ChatSubagentStatus, ChatSwarmState, TeamPreset } from "@charan-interiors/contracts";

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith("katex/dist/katex.min.css")) {
      return { format: "module", source: "export default {};", shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

const { AgentSwarmPanel } = await import("./AgentSwarmPanel.js");
const { SwarmDependencyGraph } = await import("./SwarmDependencyGraph.js");

function renderSwarm(swarm: ChatSwarmState, props: Record<string, unknown> = {}) {
  return renderToStaticMarkup(createElement(AgentSwarmPanel, { swarm, ...props }));
}

test("agent rows use compact task surfaces and keep assignments and output off the chat canvas", () => {
  const markup = renderSwarm({
    swarmId: "preview-run",
    goal: "Compare caching approaches",
    phase: "deliberating",
    agents: [
      {
        id: "redis-specialist",
        name: "Redis Specialist",
        role: "Cache expert",
        objective: "Investigate cache invalidation and memory overhead.",
        delegatedInstruction: "PRIVATE_DELEGATED_INSTRUCTION",
        status: "running",
        summary: "Redis lowers read latency with an in-memory cache.",
      },
    ],
    delegatedContext: [{ role: "user", content: "PRIVATE_DELEGATED_CONTEXT" }],
    messages: [],
    toolEvents: [],
  });

  assert.match(markup, /aria-label="Open Redis Specialist preview · Thinking"/);
  assert.doesNotMatch(markup, /aria-haspopup=/);
  assert.match(markup, /data-component="task-tool-card"/);
  assert.match(
    markup,
    /data-component="task-tool-surface" class="-ml-2 flex min-w-0 flex-1 items-center gap-x-2 rounded-\[7px\] bg-transparent px-2 py-1.5 transition-colors group-hover:bg-\[var\(--surface-raised,#fafafa\)\] max-sm:flex-wrap"/
  );
  assert.match(markup, /data-component="task-tool-title"[^>]*>Redis Specialist</);
  assert.equal((markup.match(/data-testid="subagent-progress-indicator"/g) ?? []).length, 1);
  assert.doesNotMatch(markup, />Inspect</);
  assert.doesNotMatch(markup, /Investigate cache invalidation|Redis lowers read latency/);
  assert.doesNotMatch(markup, /PRIVATE_DELEGATED/);
  assert.doesNotMatch(markup, /Scope boundaries|Key findings|Current output/);
});

test("settled agent rows remain compact and the completion label appears once", () => {
  const markup = renderSwarm({
    swarmId: "complete-run",
    goal: "Review the release plan",
    phase: "completed",
    agents: [
      {
        id: "reviewer",
        name: "Release reviewer",
        role: "Risk review",
        objective: "Find blocking release risks.",
        status: "completed",
        summary: "The rollback path is ready.",
      },
    ],
    messages: [
      {
        id: "handoff",
        from: "reviewer",
        to: "coordinator",
        round: 2,
        kind: "handoff",
        status: "completed",
        content: "Verify rollback readiness.",
      },
    ],
    toolEvents: [],
  });

  assert.match(markup, /Thought for 0s · 1 handoff/);
  assert.equal((markup.match(/Thought for 0s · 1 handoff/g) ?? []).length, 1);
  assert.match(markup, /Release reviewer/);
  assert.match(markup, /aria-label="Open Release reviewer preview · Complete"/);
  assert.doesNotMatch(markup, /subagent-progress-indicator/);
  assert.doesNotMatch(
    markup,
    /Find blocking release risks|rollback path is ready|Verify rollback readiness/
  );
});

test("agents stay listed until the last one is done, also when Sara has begun to write", () => {
  const panelWith = (
    options: Parameters<typeof renderSwarm>[1],
    ...statuses: ChatSubagentStatus[]
  ) => {
    const markup = renderSwarm(
      {
        swarmId: "listed-run",
        goal: "Compare",
        phase: "deliberating",
        agents: statuses.map((status, index) => ({
          id: `agent-${index}`,
          name: `Agent ${index}`,
          role: "Research",
          objective: "Read.",
          status,
        })),
        messages: [],
        toolEvents: [],
      },
      options
    );
    return markup.match(/aria-expanded="(\w+)"/)![1] + markup.replace(/<[^>]*>/g, "|");
  };
  const panel = (...statuses: ChatSubagentStatus[]) =>
    panelWith({ collapseAfterResponse: true }, ...statuses);
  assert.match(panel("running", "running"), /^true\|+Working\|/);
  assert.match(panel("running", "queued", "completed"), /^true\|+2 of 3 still working\|/);
  assert.match(
    panel("waiting_approval", "completed"),
    /^true\|+1 of 2 still working · 1 waiting for you\|/
  );
  assert.match(panel("completed", "failed"), /^false\|+Reviewing findings\|/);
  // A saved answer starts folded, even if one of its agents never got to finish.
  assert.match(panelWith({ defaultExpanded: false }, "running", "completed"), /^false\|/);
});

test("agent tool summaries report recorded results and successful outcomes", () => {
  const markup = renderSwarm({
    swarmId: "tool-results-run",
    goal: "Review the release plan",
    phase: "completed",
    agents: [
      {
        id: "reviewer",
        name: "Release reviewer",
        role: "Risk review",
        objective: "Find blocking release risks.",
        status: "completed",
        toolSummary: { calls: 2, grounded: 1, partialEvidence: true },
      },
    ],
    messages: [],
    toolEvents: [],
  });

  assert.match(markup, />2 tool results · 1 succeeded</);
  assert.doesNotMatch(markup, />2 checks|grounded</);
});

test("planning shows one delegation placeholder before agent rows arrive", () => {
  const markup = renderSwarm({
    swarmId: "planning-run",
    goal: "Plan a comparison",
    phase: "planning",
    agents: [],
    messages: [],
    toolEvents: [],
  });

  assert.equal((markup.match(/Delegating subagents…/g) ?? []).length, 1);
  assert.doesNotMatch(markup, /chat-agent-row/);
});

test("the ways an agent can end stay distinguishable to assistive technology", () => {
  const markup = renderSwarm({
    swarmId: "terminal-run",
    goal: "Compare approaches",
    phase: "cancelled",
    agents: [
      {
        id: "failed",
        name: "Failed reviewer",
        role: "Review",
        objective: "Review.",
        status: "failed",
      },
      {
        id: "stopped",
        name: "Stopped analyst",
        role: "Analysis",
        objective: "Analyze.",
        status: "cancelled",
      },
      {
        id: "slow",
        name: "Slow critic",
        role: "Critic",
        objective: "Critique.",
        status: "timed_out",
      },
      {
        id: "cut-off",
        name: "Cut-off writer",
        role: "Writer",
        objective: "Write.",
        status: "aborted",
      },
    ],
    messages: [],
    toolEvents: [],
  });

  assert.match(markup, /aria-label="Open Failed reviewer preview · Failed"/);
  assert.match(markup, /aria-label="Open Stopped analyst preview · Stopped"/);
  assert.match(markup, /aria-label="Open Slow critic preview · Timed out"/);
  assert.match(markup, /aria-label="Open Cut-off writer preview · Interrupted"/);
});

test("swarm activity and coordination history remain available without exposing message bodies", () => {
  const markup = renderSwarm(
    {
      swarmId: "coordination-run",
      goal: "Review a design",
      phase: "deliberating",
      agents: [
        {
          id: "reviewer",
          name: "Design reviewer",
          role: "Review",
          objective: "Review.",
          status: "running",
        },
      ],
      messages: [
        {
          id: "handoff",
          from: "reviewer",
          to: "coordinator",
          round: 2,
          kind: "handoff",
          content: "SECRET_BODY",
          status: "completed",
        },
      ],
      toolEvents: [],
      digest: {
        agreedDecisions: [{ topic: "Cache policy", decision: "Keep invalidation explicit" }],
        agentTakeaways: [],
        unresolvedCaveats: ["Cold-start behavior still needs measurement"],
      },
    },
    {
      activities: [
        { id: "tool-1", kind: "tool", summary: "Checking the design file", status: "active" },
      ],
    }
  );

  assert.match(markup, /Checking the design file/);
  assert.match(markup, /aria-label="Agent coordination"/);
  assert.match(markup, /Design reviewer → Coordinator/);
  assert.match(markup, /Reply received/);
  assert.match(markup, /Agreed constraints/);
  assert.match(markup, /Cache policy: Keep invalidation explicit/);
  assert.match(markup, /Caveats/);
  assert.match(markup, /Cold-start behavior still needs measurement/);
  assert.doesNotMatch(markup, /SECRET_BODY/);
});

test("large rosters and coordination history are paged without losing the total count", () => {
  const markup = renderSwarm({
    swarmId: "multi-wave",
    goal: "Review findings",
    phase: "completed",
    agents: Array.from({ length: 48 }, (_, index) => ({
      id: `worker-${index + 1}`,
      name: `Worker ${index + 1}`,
      role: "Reviewer",
      objective: "Check reports",
      status: index === 8 ? "failed" : "completed",
    })),
    messages: Array.from({ length: 96 }, (_, index) => ({
      id: `update-${index + 1}`,
      from: "worker-1",
      to: "Sara",
      round: 1,
      kind: "update",
      content: "Update",
    })),
    toolEvents: [],
  });
  assert.match(markup, /48 subagents/);
  assert.match(markup, /aria-label="Open Worker 9 preview/);
  assert.doesNotMatch(markup, /aria-label="Open Worker 13 preview/);
  assert.match(markup, /aria-label="Subagent pages"/);
  assert.match(markup, /1–12 of 48/);
  assert.match(markup, /aria-label="Coordination history pages"/);
  assert.match(markup, /85–96 of 96/);
});

test("specialist badges distinguish unknown, zero, partial estimates and provider bills", () => {
  const worker = {
    id: "agent-1",
    name: "Reader",
    role: "Review",
    objective: "Read",
    status: "completed" as const,
  };
  const swarm: ChatSwarmState = {
    swarmId: "prices",
    goal: "Review",
    phase: "completed",
    agents: [worker],
    messages: [],
    toolEvents: [],
  };
  const measured = {
    ...worker,
    modelId: "claude-sonnet-5.5",
    providerId: "custom" as const,
    usage: { inputTokens: 10_000, outputTokens: 5_000, totalTokens: 15_000 },
  };
  assert.doesNotMatch(renderSwarm(swarm), /swarm-total-tokens|Billed|Est\. \$/);
  const missing = renderSwarm({ ...swarm, agents: [measured] });
  assert.match(missing, /15.0k tok · Cost unknown/);
  assert.doesNotMatch(missing, /Billed|Est\. \$/);
  const free = renderSwarm({
    ...swarm,
    agents: [{ ...measured, pricingStatus: "estimated", estimatedCostUsd: 0 }],
  });
  assert.match(free, /Est\. \$0.00/);
  assert.doesNotMatch(free, /Cost unknown|Billed/);
  const partial = renderSwarm({
    ...swarm,
    agents: [
      { ...measured, pricingStatus: "estimated", estimatedCostUsd: 0.07 },
      { ...measured, id: "agent-2", pricingStatus: "unpriced", unpricedTokens: 15_000 },
    ],
  });
  assert.match(partial, /30.0k tok · Est\. \$0.07 \+ unknown/);
  assert.match(partial, /15,000 unpriced tokens/);
  const billed = renderSwarm({
    ...swarm,
    agents: [{ ...measured, estimatedCostUsd: 0.07, billedCostUsd: 0.04 }],
  });
  assert.match(billed, /Billed \$0.04/);
  assert.doesNotMatch(billed, /Est\. \$0.07/);
});

test("the compact task list shows status buckets, model tags and inline stop and retry actions", () => {
  const markup = renderSwarm(
    {
      swarmId: "compact-run",
      goal: "Compact list",
      phase: "deliberating",
      agents: [
        {
          id: "live",
          name: "Live Worker",
          role: "research",
          objective: "Hidden objective",
          status: "running",
          providerId: "anthropic",
          modelId: "claude-haiku-5-5",
        },
        {
          id: "patch",
          name: "Patch Worker",
          role: "implementer",
          objective: "",
          status: "completed",
        },
        { id: "late", name: "Late Worker", role: "self", objective: "", status: "timed_out" },
        { id: "done", name: "Done Worker", role: "self", objective: "", status: "completed" },
      ],
      messages: [],
      toolEvents: [],
    },
    {
      onCancelAgent: async () => true,
      onRetryAgent: () => undefined,
      awaitingApprovalAgentIds: new Set(["patch"]),
    }
  );
  assert.match(markup, /data-testid="compact-task-list"/);
  const bucketOf = (id: string) =>
    markup.match(new RegExp(`data-agent-id="${id}"[^>]*data-status-bucket="([a-z_]+)"`))?.[1];
  assert.equal(bucketOf("live"), "active");
  assert.equal(bucketOf("patch"), "awaiting_approval");
  assert.equal(bucketOf("late"), "interrupted");
  assert.equal(bucketOf("done"), "finished");
  assert.match(markup, />Awaiting approval</);
  assert.match(markup, /data-testid="chat-agent-model-tag"[^>]*>anthropic · claude-haiku-5-5</);
  assert.equal((markup.match(/data-testid="chat-agent-stop"/g) ?? []).length, 1);
  assert.match(markup, /aria-label="Stop Live Worker"/);
  assert.equal((markup.match(/data-testid="chat-agent-retry"/g) ?? []).length, 1);
  assert.match(markup, /aria-label="Retry Late Worker"/);
  assert.doesNotMatch(markup, /Hidden objective/);
});

test("swarm panel defaults to the compact list and offers list and graph views when dependencies exist", () => {
  const swarm: ChatSwarmState = {
    swarmId: "graph-run",
    goal: "Ship",
    phase: "deliberating",
    agents: [
      { id: "a", name: "Researcher", role: "R", objective: "o", status: "completed" },
      { id: "b", name: "Writer", role: "W", objective: "o", status: "running", handoffFrom: ["a"] },
    ],
    messages: [],
    toolEvents: [],
  };
  const markup = renderToStaticMarkup(createElement(AgentSwarmPanel, { swarm }));
  assert.match(markup, /data-testid="compact-task-list"/);
  assert.doesNotMatch(markup, /swarm-dependency-graph/);
  assert.match(markup, /data-testid="swarm-view-list" aria-pressed="true"/);
  assert.match(markup, /data-testid="swarm-view-graph" aria-pressed="false"/);
  assert.doesNotMatch(markup, /data-testid="swarm-view-split"/);

  const flatSwarm: ChatSwarmState = {
    ...swarm,
    agents: [
      { id: "a", name: "Researcher", role: "R", objective: "o", status: "completed" },
      { id: "b", name: "Writer", role: "W", objective: "o", status: "running" },
    ],
  };
  const flatMarkup = renderToStaticMarkup(createElement(AgentSwarmPanel, { swarm: flatSwarm }));
  assert.doesNotMatch(flatMarkup, /data-testid="swarm-view-graph"/);
});

test("dependency graph renders one button per agent and an edge per handoff", () => {
  const markup = renderToStaticMarkup(
    createElement(SwarmDependencyGraph, {
      agents: [
        { id: "a", name: "Researcher", role: "R", objective: "o", status: "completed" },
        {
          id: "b",
          name: "Writer",
          role: "W",
          objective: "o",
          status: "failed",
          handoffFrom: ["a"],
        },
      ],
      activeAgentId: "b",
      onSelectAgent: () => undefined,
    })
  );
  const nodes = [
    ...markup.matchAll(
      /data-testid="swarm-graph-node" data-agent-id="(\w)" data-status-bucket="(\w+)" aria-pressed="(\w+)"/g
    ),
  ].map((m) => [m[1], m[2], m[3]]);
  assert.deepEqual(nodes, [
    ["a", "finished", "false"],
    ["b", "interrupted", "true"],
  ]);
  assert.match(markup, /data-testid="swarm-graph-edge" data-from="a" data-to="b"/);
  assert.match(markup, /aria-label="Open Writer preview · Interrupted"/);
});

test("AgentSwarmPanel renders selective re-run toggle for settled swarms when presets exist and hides it while running", () => {
  const teamPreset: TeamPreset = {
    id: "11111111-1111-4111-8111-111111111111",
    ownerId: "u1",
    name: "Audit Team",
    description: "",
    projectId: null,
    members: [
      {
        id: "researcher",
        name: "Researcher",
        typeName: "research",
        role: "Researcher",
        objective: "Research",
      },
    ],
    createdAt: 1,
    updatedAt: 2,
  };
  const settledMarkup = renderSwarm(
    {
      swarmId: "swarm-settled",
      goal: "Audit release",
      phase: "completed",
      agents: [
        {
          id: "researcher",
          name: "Researcher",
          role: "Researcher",
          objective: "Research",
          status: "completed",
        },
      ],
      messages: [],
      toolEvents: [],
    },
    {
      defaultExpanded: true,
      teamPresets: [teamPreset],
      activeTeamPresetId: teamPreset.id,
      onSelectiveRerun: async () => ({ ok: false, error: "noop" }),
    }
  );
  assert.match(settledMarkup, /data-testid="selective-rerun-section"/);
  assert.match(settledMarkup, /data-testid="selective-rerun-toggle"/);

  const runningMarkup = renderSwarm(
    {
      swarmId: "swarm-running",
      goal: "Audit release",
      phase: "deliberating",
      agents: [
        {
          id: "researcher",
          name: "Researcher",
          role: "Researcher",
          objective: "Research",
          status: "running",
        },
      ],
      messages: [],
      toolEvents: [],
    },
    {
      defaultExpanded: true,
      teamPresets: [teamPreset],
      activeTeamPresetId: teamPreset.id,
      onSelectiveRerun: async () => ({ ok: false, error: "noop" }),
    }
  );
  assert.doesNotMatch(runningMarkup, /data-testid="selective-rerun-section"/);
});

test("queued rows say Queued, and one-way notes carry no reply pill", () => {
  const live = renderSwarm({
    swarmId: "truth-run",
    goal: "Harden session expiry",
    phase: "deliberating",
    agents: [
      { id: "q", name: "Test runner", role: "Test", objective: "Run tests", status: "queued" },
      { id: "r", name: "Auth review", role: "Review", objective: "Review", status: "running" },
    ],
    messages: [
      { id: "note", from: "r", to: "q", round: 2, kind: "finding", content: "x" },
      {
        id: "ask",
        from: "Sara",
        to: "r",
        round: 2,
        kind: "followup",
        content: "y",
        status: "sent",
      },
    ],
    toolEvents: [],
  });
  const queuedRow =
    /data-agent-id="q"[\s\S]*?data-testid="chat-agent-status-pill"[^>]*>([\s\S]*?)<\/span><\/span>/.exec(
      live
    )?.[1] ?? "";
  assert.match(queuedRow, /bg-neutral-400/);
  assert.match(queuedRow, /Queued/);
  assert.doesNotMatch(queuedRow, /Active/);
  assert.doesNotMatch(live, /In progress/);
  assert.equal((live.match(/data-testid="coordination-reply-status"/g) ?? []).length, 1);
  assert.match(live, /Awaiting reply/);

  const settled = renderSwarm(
    {
      swarmId: "truth-run-settled",
      goal: "Harden session expiry",
      phase: "completed",
      agents: [
        { id: "r", name: "Auth review", role: "Review", objective: "Review", status: "completed" },
      ],
      messages: [
        {
          id: "ask",
          from: "Sara",
          to: "r",
          round: 2,
          kind: "followup",
          content: "y",
          status: "sent",
        },
      ],
      toolEvents: [],
    },
    { defaultExpanded: true }
  );
  assert.match(settled, /No reply/);
  assert.doesNotMatch(settled, /Awaiting reply/);
});

test("a subagent's pending permission shows Allow once and Deny on that agent's row only", () => {
  const swarm: ChatSwarmState = {
    swarmId: "approval-run",
    goal: "Harden session expiry",
    phase: "deliberating",
    agents: [
      {
        id: "writer",
        name: "Schema migration",
        role: "Write",
        objective: "Write the migration",
        status: "waiting_approval",
      },
      { id: "reader", name: "Auth review", role: "Read", objective: "Read", status: "running" },
    ],
    messages: [],
    toolEvents: [],
  };
  const pendingPermission = {
    id: "perm-1",
    title: "Write file",
    actionKind: "workspace_write" as const,
    target: "db/migrations/0042.sql",
    summary: "Create the sessions migration",
    subagentId: "writer",
    subagentName: "Schema migration",
  };
  const markup = renderSwarm(swarm, { pendingPermission, onPermissionDecision: () => {} });
  assert.equal((markup.match(/data-testid="subagent-approval-bar"/g) ?? []).length, 1);
  const writerItem = /data-agent-id="writer"[\s\S]*?<\/li>/.exec(markup)?.[0] ?? "";
  assert.match(writerItem, /data-testid="subagent-approval-allow"[^>]*>Allow once</);
  assert.match(writerItem, /data-testid="subagent-approval-deny"[^>]*>Deny</);
  assert.match(writerItem, /db\/migrations\/0042\.sql/);
  const readerItem = /data-agent-id="reader"[\s\S]*?<\/li>/.exec(markup)?.[0] ?? "";
  assert.doesNotMatch(readerItem, /subagent-approval-bar/);

  // Sara's own requests (no subagentId) and a missing handler render nothing on rows.
  const saraRequest = { ...pendingPermission, subagentId: undefined, subagentName: undefined };
  assert.doesNotMatch(
    renderSwarm(swarm, { pendingPermission: saraRequest, onPermissionDecision: () => {} }),
    /subagent-approval-bar/
  );
  assert.doesNotMatch(renderSwarm(swarm, { pendingPermission }), /subagent-approval-bar/);

  // With the asking agent already open in the inspector, the inspector asks; the row does not.
  const withInspectorOpen = renderSwarm(swarm, {
    pendingPermission,
    onPermissionDecision: () => {},
    inspectorAgentId: "writer",
    inspectorSwarmId: "approval-run",
    showInlineAgentPreview: false,
  });
  assert.doesNotMatch(withInspectorOpen, /subagent-approval-bar/);
});

test("an agent that another agent started is listed under it", () => {
  const agent = (id: string, name: string, parentAgentId?: string) => ({
    id,
    name,
    role: "research",
    objective: "",
    status: "completed" as const,
    ...(parentAgentId ? { parentAgentId } : {}),
  });
  const markup = renderSwarm({
    swarmId: "nested-run",
    goal: "Plan the trip",
    phase: "completed",
    agents: [agent("a", "Planner"), agent("b", "Writer"), agent("c", "Scout", "a")],
    messages: [],
    toolEvents: [],
  });
  const rows = [
    ...markup.matchAll(/data-level="(\d)"|data-component="task-tool-title"[^>]*>([^<]*)</g),
  ];
  assert.deepEqual(
    rows.map(([, level, name]) => level ?? name),
    ["0", "Planner", "1", "Scout", "0", "Writer"]
  );
  assert.match(markup, /aria-label="Open Scout preview[^"]*Started by Planner"/);
});
