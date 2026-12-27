import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ChatSwarmState } from "@charan-interiors/contracts";

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith("katex/dist/katex.min.css")) {
      return { format: "module", source: "export default {};", shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

const { AgentInspectorDrawer } = await import("./AgentInspectorDrawer.js");

test("agent preview retains specialist findings, handoff lineage, and its takeaway", () => {
  const swarm: ChatSwarmState = {
    swarmId: "review-run",
    goal: "Review the cache plan",
    phase: "completed",
    agents: [
      {
        id: "cache-reviewer",
        name: "Cache reviewer",
        role: "Performance analyst",
        archetype: "analyst",
        objective: "Review invalidation and memory costs.",
        handoffFrom: ["coordinator"],
        status: "completed",
        durationMs: 65_000,
        specialistResult: {
          confidence: "high",
          unverifiedAssumptionsCount: 0,
          hasBlockingGap: false,
          axisPosition: null,
          headline: "Keep invalidation explicit",
          conclusion: "Explicit invalidation keeps cache behavior predictable.",
          keyPoints: [{ claim: "Invalidate on writes.", basis: "reasoning", confidence: "high" }],
          assumptions: ["Writes are observable."],
          gaps: ["Measure cold starts."],
          parseStatus: "strict_json",
        },
      },
    ],
    messages: [],
    toolEvents: [],
    digest: {
      agreedDecisions: [],
      unresolvedCaveats: [],
      agentTakeaways: [
        { title: "Cache reviewer", archetype: "analyst", takeaway: "Keep invalidation explicit." },
      ],
    },
  };
  const markup = renderToStaticMarkup(
    createElement(AgentInspectorDrawer, {
      swarm,
      agent: swarm.agents[0]!,
      onClose: () => undefined,
    })
  );

  assert.match(markup, /data-component="subagent-bar"/);
  assert.match(markup, />Complete</);
  assert.match(markup, /1m 05s/);
  assert.match(markup, />analyst</);
  assert.match(markup, /aria-label="Back to chat"/);
  assert.match(markup, /Handoff lineage/);
  assert.match(markup, /Coordinator/);
  assert.match(markup, /Explicit invalidation keeps cache behavior predictable\./);
  assert.match(markup, /Invalidate on writes\./);
  assert.match(markup, /reasoning · high/);
  assert.match(markup, /Measure cold starts\./);
  assert.match(markup, /Keep invalidation explicit\./);
});

test("queued specialists render Queued status and Stop agent action", () => {
  const swarm: ChatSwarmState = {
    swarmId: "swarm-queued-1",
    goal: "Run sequential pipeline",
    phase: "handoffs",
    agents: [
      {
        id: "agent-upstream",
        name: "Upstream Researcher",
        role: "Specialist",
        objective: "Gather facts",
        status: "running",
      },
      {
        id: "agent-queued",
        name: "Downstream Reviewer",
        role: "Specialist",
        objective: "Review facts",
        handoffFrom: ["agent-upstream"],
        status: "queued",
        summary: "Queued behind 1 upstream specialist.",
      },
    ],
    messages: [],
    toolEvents: [],
  };

  const markup = renderToStaticMarkup(
    createElement(AgentInspectorDrawer, {
      swarm,
      agent: swarm.agents[1]!,
      onClose: () => {},
      onCancelAgent: async () => true,
    })
  );

  assert.match(markup, />Queued</);
  assert.match(markup, />Stop agent</);
});

test("legacy agents with no recoverable status display Status unavailable", () => {
  const swarm: ChatSwarmState = {
    swarmId: "swarm-legacy-status",
    goal: "Inspect an older run",
    phase: "completed",
    agents: [
      {
        id: "legacy-agent",
        name: "Legacy agent",
        role: "Specialist",
        objective: "Review the archived task",
        status: "unknown",
      },
    ],
    messages: [],
    toolEvents: [],
  };
  const markup = renderToStaticMarkup(
    createElement(AgentInspectorDrawer, {
      swarm,
      agent: swarm.agents[0]!,
      onClose: () => undefined,
    })
  );

  assert.match(markup, />Status unavailable</);
  assert.doesNotMatch(markup, />Complete</);
});

test("takeaways remain isolated across peers with matching or missing archetypes", () => {
  const swarm: ChatSwarmState = {
    swarmId: "swarm-isolation-1",
    goal: "Compare findings",
    phase: "completed",
    agents: [
      {
        id: "peer-1",
        name: "Researcher Alpha",
        role: "Specialist",
        objective: "Check pricing",
        archetype: "explorer",
        status: "completed",
        summary: "Pricing analyzed.",
      },
      {
        id: "peer-2",
        name: "Researcher Beta",
        role: "Specialist",
        objective: "Check limits",
        archetype: "explorer",
        status: "completed",
        summary: "Limits analyzed.",
      },
      {
        id: "no-arch-1",
        name: "Custom Lead",
        role: "Specialist",
        objective: "Misc task",
        status: "completed",
        summary: "Custom done.",
      },
    ],
    messages: [],
    toolEvents: [],
    digest: {
      agreedDecisions: [],
      agentTakeaways: [
        { title: "Researcher Alpha", archetype: "explorer", takeaway: "ALPHA_ONLY_TAKEAWAY" },
        { title: "Another Unnamed Agent", takeaway: "OTHER_NO_ARCH_TAKEAWAY" },
      ],
      unresolvedCaveats: [],
    },
  };

  const peerBetaMarkup = renderToStaticMarkup(
    createElement(AgentInspectorDrawer, {
      swarm,
      agent: swarm.agents[1]!,
      onClose: () => {},
    })
  );
  assert.doesNotMatch(peerBetaMarkup, /ALPHA_ONLY_TAKEAWAY/);

  const noArchMarkup = renderToStaticMarkup(
    createElement(AgentInspectorDrawer, {
      swarm,
      agent: swarm.agents[2]!,
      onClose: () => {},
    })
  );
  assert.doesNotMatch(noArchMarkup, /OTHER_NO_ARCH_TAKEAWAY/);
});

test("agent preview displays scratch artifacts, peer coordination notes, and shared blackboard decisions", () => {
  const swarm: ChatSwarmState = {
    swarmId: "swarm-collab-1",
    goal: "Coordinate multi-agent handoff",
    phase: "completed",
    agents: [
      {
        id: "worker-1",
        name: "Queue Analyst",
        role: "Reliability",
        objective: "Audit backpressure",
        status: "completed",
        scratchFiles: ["queue-metrics.json", "retry-trace.md"],
        summary: "Queue depth spikes cleanly recover with DLQ.",
      },
      {
        id: "worker-2",
        name: "Latency Analyst",
        role: "Performance",
        objective: "Measure edge latency",
        status: "completed",
        summary: "Edge hits stay under 45ms.",
      },
    ],
    messages: [
      {
        id: "peer-1",
        from: "Queue Analyst",
        to: "Latency Analyst",
        round: 2,
        kind: "update",
        content: "Shared backpressure ceiling is 1,200 req/s.",
      },
      {
        id: "other-msg",
        from: "Latency Analyst",
        to: "Sara",
        round: 2,
        kind: "followup",
        content: "LATENCY_ONLY_FOLLOWUP",
      },
    ],
    toolEvents: [],
    digest: {
      agreedDecisions: [{ topic: "Throttle", decision: "Cap burst retry rate at 1,200 req/s" }],
      agentTakeaways: [],
      unresolvedCaveats: [],
    },
  };

  const markup = renderToStaticMarkup(
    createElement(AgentInspectorDrawer, {
      swarm,
      agent: swarm.agents[0]!,
      onClose: () => {},
    })
  );

  assert.match(markup, /Scratch artifacts/);
  assert.match(markup, /queue-metrics\.json/);
  assert.match(markup, /retry-trace\.md/);
  assert.match(markup, /Peer &amp; coordination notes/);
  assert.match(markup, /Shared backpressure ceiling is 1,200 req\/s\./);
  assert.doesNotMatch(markup, /LATENCY_ONLY_FOLLOWUP/);
  assert.match(markup, /Agreed constraints/);
  assert.match(markup, /Cap burst retry rate at 1,200 req\/s/);
});

test("agent preview derives agreed constraints live from decision messages before digest completes", () => {
  const swarm: ChatSwarmState = {
    swarmId: "swarm-live-decisions",
    goal: "Track live blackboard constraints",
    phase: "synthesizing",
    agents: [
      {
        id: "worker-1",
        name: "Queue Analyst",
        role: "Reliability",
        objective: "Audit backpressure",
        status: "running",
      },
    ],
    messages: [
      {
        id: "dec-1",
        from: "Sara",
        to: "Shared constraints",
        round: 1,
        kind: "decision",
        content: "Drain cap: Enforce 1,200 req/s throttle",
      },
    ],
    toolEvents: [],
  };

  const markup = renderToStaticMarkup(
    createElement(AgentInspectorDrawer, {
      swarm,
      agent: swarm.agents[0]!,
      onClose: () => {},
    })
  );

  assert.match(markup, /Agreed constraints/);
  assert.match(markup, /Drain cap:/);
  assert.match(markup, /Enforce 1,200 req\/s throttle/);
});

test("interactive child-session composer and follow-ups render when onMessageAgent is provided", () => {
  const swarm: ChatSwarmState = {
    swarmId: "swarm-child-1",
    goal: "Audit auth",
    phase: "completed",
    agents: [
      {
        id: "auth-agent",
        name: "Auth Auditor",
        role: "Security",
        objective: "Check session cookies",
        status: "completed",
      },
    ],
    messages: [],
    toolEvents: [],
  };

  const markup = renderToStaticMarkup(
    createElement(AgentInspectorDrawer, {
      swarm,
      agent: swarm.agents[0]!,
      onClose: () => {},
      onMessageAgent: () => {},
      childFollowUps: [
        { id: "u-1", role: "user", content: "@[Auth Auditor] Check CSRF too" },
        { id: "a-1", role: "assistant", content: "CSRF uses SameSite=Lax." },
      ],
    })
  );

  assert.match(markup, /aria-label="Child session follow-ups"/);
  assert.match(markup, /Check CSRF too/);
  assert.match(markup, /CSRF uses SameSite=Lax\./);
  assert.match(markup, /aria-label="Message Auth Auditor"/);
  assert.match(markup, /aria-label="Send message to Auth Auditor"/);
});

test("recent activity deduplicates events, caps at 12, and uses a compact status timeline", () => {
  const swarmEvents = Array.from({ length: 14 }, (_, idx) => ({
    id: `evt-${idx + 1}`,
    agentId: "worker-1",
    toolName: `Tool${idx + 1}`,
    status: idx === 0 ? ("running" as const) : ("completed" as const),
    summary: `Summary ${idx + 1}`,
    ...(idx === 0 ? {} : { durationMs: 40 + idx }),
  }));
  const swarm: ChatSwarmState = {
    swarmId: "swarm-tools-1",
    goal: "Inspect tool activity",
    phase: "completed",
    agents: [
      {
        id: "worker-1",
        name: "Code Reader",
        role: "Researcher",
        objective: "Read code",
        status: "completed",
      },
      {
        id: "worker-2",
        name: "Other Agent",
        role: "Analyst",
        objective: "Ignore",
        status: "completed",
      },
    ],
    messages: [],
    toolEvents: [
      ...swarmEvents,
      {
        id: "other-agent-evt",
        agentId: "worker-2",
        toolName: "OtherTool",
        status: "failed",
        summary: "OTHER_AGENT_ONLY_EVENT",
        durationMs: 100,
      },
    ],
  };

  const markup = renderToStaticMarkup(
    createElement(AgentInspectorDrawer, {
      swarm,
      agent: swarm.agents[0]!,
      onClose: () => {},
      toolEvents: [
        {
          id: "evt-14",
          agentId: "worker-1",
          toolName: "Tool14",
          status: "completed",
          summary: "Summary 14",
          durationMs: 1250,
        },
        {
          id: "evt-15",
          agentId: "worker-1",
          toolName: "WritePatch",
          status: "failed",
          summary: "Permission denied",
          durationMs: 18,
        },
      ],
    })
  );

  assert.match(markup, /Live execution/);
  assert.match(markup, /15 actions/);
  assert.doesNotMatch(markup, /OTHER_AGENT_ONLY_EVENT/);
  // Older events stay reachable on a separate page.
  assert.match(markup, /aria-label="Agent activity pages"/);
  assert.match(markup, /4–15 of 15/);
  assert.match(markup, />Older</);
  assert.doesNotMatch(markup, />Tool1</);
  assert.doesNotMatch(markup, />Tool3</);
  assert.match(markup, />Tool4</);
  assert.match(markup, />Tool14</);
  assert.match(markup, />Write Patch</);
  assert.match(markup, /Permission denied/);
  assert.match(markup, /aria-label="Activity Done"/);
  assert.match(markup, /aria-label="Activity Failed"/);
  assert.match(markup, /18ms/);
  assert.match(markup, /tabular-nums/);
});

test("a message the agent has not answered yet is shown, and no second one can be sent", () => {
  const swarm: ChatSwarmState = {
    swarmId: "swarm-sending-1",
    goal: "Follow up test",
    phase: "completed",
    agents: [
      {
        id: "agent-1",
        name: "Spec Reviewer",
        role: "Critic",
        objective: "Check edge cases",
        status: "completed",
      },
    ],
    messages: [],
    toolEvents: [],
  };

  const markup = renderToStaticMarkup(
    createElement(AgentInspectorDrawer, {
      swarm,
      agent: swarm.agents[0]!,
      onClose: () => {},
      onMessageAgent: () => {},
      pendingFollowUp: "And what about empty input?",
    })
  );

  assert.match(markup, /And what about empty input\?/);
  assert.match(markup, /Spec Reviewer is working on a reply…/);
  assert.match(markup, /Sending to Spec Reviewer…/);
  assert.match(markup, /aria-busy="true"/);
  assert.match(markup, /<button[^>]*type="submit"[^>]*disabled=""/);
  assert.match(markup, /data-testid="agent-composer-shell"/);
  assert.match(markup, /<textarea[^>]*chat-composer-input/);
  assert.match(markup, /chat-composer-actions/);
  assert.match(
    markup,
    /data-testid="agent-composer-target"[^>]*border-0 border-transparent bg-transparent[^>]*>.*<span[^>]*>To<\/span><span[^>]*>Spec Reviewer<\/span><\/span>/
  );
  assert.doesNotMatch(markup, /@Spec Reviewer/);
});

test("compact subagent navbar uses arrow-only back button and omits sibling pill tabs", () => {
  const swarm: ChatSwarmState = {
    swarmId: "swarm-compact-hdr",
    goal: "Review architecture",
    phase: "completed",
    agents: [
      {
        id: "r1",
        name: "Researcher",
        role: "Explorer",
        objective: "Gather facts",
        status: "completed",
        durationMs: 8_000,
      },
      {
        id: "r2",
        name: "Reviewer",
        role: "General stress-tester",
        objective: "Check edge cases",
        status: "completed",
        durationMs: 10_000,
      },
    ],
    messages: [],
    toolEvents: [],
  };

  const markup = renderToStaticMarkup(
    createElement(AgentInspectorDrawer, {
      swarm,
      agent: swarm.agents[1]!,
      onClose: () => {},
      onSelectAgent: () => {},
    })
  );

  assert.equal((markup.match(/data-testid="agent-thinking-timer"/g) ?? []).length, 1);
  assert.match(markup, /id="agent-inspector-title"[^>]*>Reviewer</);
  assert.match(markup, /aria-label="Back to chat"/);
  assert.doesNotMatch(markup, />Back to chat</);
  assert.doesNotMatch(markup, /aria-label="Child agent sessions"/);
  assert.doesNotMatch(markup, /aria-current="page"/);
  assert.match(markup, /data-testid="inspector-prev-agent"/);
  assert.match(markup, /data-testid="inspector-next-agent"/);
  assert.match(markup, /h-\[100dvh\]/);
});

test("child session detail pane renders model, context, access, attempts, receipts and branch", () => {
  const swarm: ChatSwarmState = {
    swarmId: "run-1",
    goal: "Fix the parser",
    phase: "deliberating",
    agents: [
      {
        id: "child-1",
        name: "Parser fixer",
        role: "Implementer",
        objective: "Fix the tokenizer edge case.",
        status: "failed",
        startedAt: 1_000,
        modelId: "claude-sonnet-5-5",
        catalogModelId: "claude-sonnet-5.5",
        providerId: "anthropic",
        contextManifest: {
          workspaceMode: "snapshot",
          baseRevision: "0123456789abcdef0123",
          uncommittedChanges: "copied",
          attachedDocuments: ["spec.md"],
          delegatedInstruction: "Only touch the tokenizer.",
        },
        effectiveAccess: {
          tools: ["read_file", "apply_patch"],
          workspace: "isolated-preview",
          canRunCommands: false,
          changesApplied: "after-review",
          browsing: "none",
        },
        steeringReceipts: [
          { id: "steer-2", message: "Add a test", status: "failed", createdAt: 3_000 },
          { id: "steer-1", message: "Focus on unicode", status: "applied", createdAt: 2_000 },
        ],
      },
    ],
    messages: [],
    toolEvents: [],
  };
  const markup = renderToStaticMarkup(
    createElement(AgentInspectorDrawer, {
      swarm,
      agent: swarm.agents[0]!,
      onClose: () => undefined,
      onMessageAgent: () => undefined,
      onBranchAgent: () => undefined,
      attempts: [
        {
          id: "followup-1",
          attemptNumber: 2,
          kind: "followup",
          status: "failed",
          startedAt: 5_000,
          finishedAt: 9_000,
          error: "Provider rejected the request",
        },
        { id: "child-1", attemptNumber: 1, kind: "initial", status: "completed", startedAt: 1_000 },
      ],
    })
  );

  assert.doesNotMatch(markup, /data-testid="child-model-provider"/);
  assert.match(markup, /data-testid="child-objective"[^>]*>Fix the tokenizer edge case\.</);
  assert.match(markup, /aria-label="Context manifest"/);
  assert.match(markup, /Snapshot/);
  assert.match(markup, />0123456789ab</);
  assert.match(markup, /spec\.md/);
  assert.match(markup, /Only touch the tokenizer\./);
  assert.match(markup, /aria-label="Effective access"/);
  assert.match(markup, /Isolated preview/);
  assert.match(markup, /Shell commands<\/dt><dd[^>]*>Disabled/);
  assert.match(markup, /After review/);
  assert.match(markup, />apply_patch</);
  assert.match(markup, /aria-label="Attempt history"/);
  const attemptOrder = [...markup.matchAll(/#(\d) (initial|follow-up)/g)].map((m) => m[0]);
  assert.deepEqual(attemptOrder, ["#1 initial", "#2 follow-up"]);
  assert.match(markup, /Provider rejected the request/);
  assert.match(markup, /aria-label="Steering receipts"/);
  const receiptOrder = [...markup.matchAll(/data-receipt-status="(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(receiptOrder, ["applied", "failed"]);
  assert.match(markup, /aria-label="Agent response"/);
  assert.match(markup, /data-testid="branch-agent-button"/);
  assert.match(markup, /data-testid="retry-agent-button"/);
  assert.match(markup, /aria-label="Retry Parser fixer"/);
  assert.doesNotMatch(markup, />Retry agent</);
  assert.doesNotMatch(markup, /basePath|\/Users\//);
});

test("child session detail pane omits empty metadata sections and the branch button without a handler", () => {
  const swarm: ChatSwarmState = {
    swarmId: "run-2",
    goal: "Legacy",
    phase: "completed",
    agents: [
      { id: "legacy", name: "Legacy", role: "Analyst", objective: "Old run", status: "completed" },
    ],
    messages: [],
    toolEvents: [],
  };
  const markup = renderToStaticMarkup(
    createElement(AgentInspectorDrawer, {
      swarm,
      agent: swarm.agents[0]!,
      onClose: () => undefined,
    })
  );
  for (const label of [
    "Context manifest",
    "Effective access",
    "Attempt history",
    "Steering receipts",
  ]) {
    assert.doesNotMatch(markup, new RegExp(`aria-label="${label}"`));
  }
  assert.doesNotMatch(markup, /branch-agent-button|child-model-provider/);
});

test("the objective is a task card and the header names the live step instead of Thinking", () => {
  const swarm: ChatSwarmState = {
    swarmId: "swarm-live-step",
    goal: "Harden session expiry",
    phase: "deliberating",
    agents: [
      {
        id: "auth",
        name: "Auth review",
        role: "Review",
        objective: "Audit the auth middleware",
        status: "running",
        startedAt: Date.now() - 5_000,
        currentAction: "Reading backend/src/middleware/auth.ts…",
      },
      {
        id: "idle",
        name: "Planner",
        role: "Plan",
        objective: "Plan the work",
        status: "running",
        startedAt: Date.now() - 5_000,
      },
    ],
    messages: [],
    toolEvents: [],
  };
  const render = (agent: ChatSwarmState["agents"][number]) =>
    renderToStaticMarkup(createElement(AgentInspectorDrawer, { swarm, agent, onClose: () => {} }));

  const live = render(swarm.agents[0]!);
  assert.match(live, /data-testid="child-task-card"/);
  assert.match(live, /data-testid="child-objective"[^>]*>Audit the auth middleware</);
  assert.doesNotMatch(live, /rounded-2xl bg-neutral-100/);
  assert.match(
    live,
    /data-testid="agent-live-action"[^>]*><span class="sr-only">Thinking: <\/span>Reading backend\/src\/middleware\/auth\.ts…</
  );
  // The step appears only in the header (its text and title); the body does not repeat it.
  assert.equal((live.match(/Reading backend\/src\/middleware\/auth\.ts…/g) ?? []).length, 2);
  assert.doesNotMatch(live, /Thinking through the assignment…/);

  const noStep = render(swarm.agents[1]!);
  assert.doesNotMatch(noStep, /data-testid="agent-live-action"/);
  assert.match(noStep, /Thinking through the assignment…/);
});

test("the inspector shows the approval bar only for the agent that asked", () => {
  const swarm: ChatSwarmState = {
    swarmId: "swarm-approval",
    goal: "Ship",
    phase: "deliberating",
    agents: [
      {
        id: "writer",
        name: "Schema migration",
        role: "Write",
        objective: "Write the migration",
        status: "waiting_approval",
        currentAction: "Waiting for approval: Write",
      },
      { id: "reader", name: "Auth review", role: "Read", objective: "Read", status: "running" },
    ],
    messages: [],
    toolEvents: [],
  };
  const pendingPermission = {
    id: "perm-2",
    title: "Write file",
    actionKind: "workspace_write" as const,
    target: "db/migrations/0042.sql",
    summary: "Create the sessions migration",
    subagentId: "writer",
  };
  const render = (agent: ChatSwarmState["agents"][number]) =>
    renderToStaticMarkup(
      createElement(AgentInspectorDrawer, {
        swarm,
        agent,
        onClose: () => {},
        pendingPermission,
        onPermissionDecision: () => {},
      })
    );
  const writer = render(swarm.agents[0]!);
  assert.match(writer, /data-testid="subagent-approval-bar"/);
  assert.match(writer, /data-testid="agent-live-action"[^>]*>.*Waiting for approval: Write</);
  assert.doesNotMatch(render(swarm.agents[1]!), /subagent-approval-bar/);
});

test("the focus variant drops its own back button and splits the work from its context", () => {
  const swarm: ChatSwarmState = {
    swarmId: "swarm-focus",
    goal: "Ship",
    phase: "deliberating",
    agents: [
      {
        id: "auth",
        name: "Auth review",
        role: "Review",
        objective: "Audit the middleware",
        status: "completed",
        summary: "Expiry is only checked on refresh.",
        handoffFrom: ["docs"],
      },
      { id: "docs", name: "Docs check", role: "Docs", objective: "o", status: "completed" },
    ],
    messages: [
      { id: "m1", from: "docs", to: "auth", round: 2, kind: "finding", content: "Docs drift" },
    ],
    toolEvents: [],
  };
  const render = (variant: "panel" | "focus") =>
    renderToStaticMarkup(
      createElement(AgentInspectorDrawer, {
        swarm,
        agent: swarm.agents[0]!,
        onClose: () => {},
        embedded: true,
        variant,
      })
    );
  const focus = render("focus");
  assert.doesNotMatch(focus, /aria-label="Close Auth review"/);
  const main = /data-testid="agent-focus-main"[\s\S]*?(?=<aside aria-label="Agent context")/.exec(
    focus
  )?.[0];
  const context = /<aside aria-label="Agent context"[\s\S]*?<\/aside>/.exec(focus)?.[0];
  assert.ok(main && context);
  assert.match(main, /data-testid="child-task-card"/);
  assert.match(main, /Expiry is only checked on refresh\./);
  assert.match(context, /Handoff lineage/);
  assert.match(context, /Peer &amp; coordination notes/);
  assert.doesNotMatch(context, /child-task-card/);

  const panel = render("panel");
  assert.match(panel, /aria-label="Close Auth review"/);
  assert.doesNotMatch(panel, /agent-focus-main|Agent context/);
});

test("an agent that is still due never says it returned nothing, and a paused one keeps its clock", () => {
  const startedAt = Date.now() - 65_000;
  const render = (status: ChatSwarmState["agents"][number]["status"]) => {
    const agent = {
      id: "writer",
      name: "Schema migration",
      role: "Implementer",
      objective: "Write the sessions migration",
      status,
      startedAt,
    };
    const swarm: ChatSwarmState = {
      swarmId: "swarm-due",
      goal: "Ship",
      phase: "deliberating",
      agents: [agent],
      messages: [],
      toolEvents: [],
    };
    return renderToStaticMarkup(
      createElement(AgentInspectorDrawer, { swarm, agent, onClose: () => {}, embedded: true })
    );
  };

  for (const status of ["queued", "running", "waiting_approval"] as const) {
    assert.doesNotMatch(render(status), /No answer was returned/, status);
  }
  assert.match(render("completed"), /No answer was returned/);
  assert.match(render("waiting_approval"), /data-testid="agent-thinking-timer"[^>]*>1m 05s</);
});
