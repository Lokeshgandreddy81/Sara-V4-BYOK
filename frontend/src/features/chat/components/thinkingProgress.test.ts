import assert from "node:assert/strict";
import test from "node:test";
import {
  AppendConversationMessageRequestSchema,
  CHAT_ACTIVITY_LIMITS,
  ConversationMessageMetadataSchema,
  MAX_PLAN_TASKS,
} from "@charan-interiors/contracts";
import {
  activitiesToSave,
  applyChatProgressEvent,
  getInitialChatProgress,
  isComparisonWorkspaceStage,
  normalizeChatSwarmState,
  parseChatClarificationRequest,
  planTasks,
  resolveClarificationAssistantContent,
  retainProgressOnPermissionPause,
  retainTaskProgressOnPause,
  type LiveChatProgress,
} from "./thinkingProgress.js";

test("comparison workspace progress stages keep the loading skeleton visible until fallback or ready", () => {
  let progress = applyChatProgressEvent(null, {
    type: "status",
    summary: "Building comparison workspace",
  });
  assert.equal(isComparisonWorkspaceStage(progress), true);

  progress = applyChatProgressEvent(progress, {
    type: "status",
    summary: "Checking comparison format",
  });
  assert.equal(isComparisonWorkspaceStage(progress), true);

  progress = applyChatProgressEvent(progress, {
    type: "status",
    summary: "Repairing comparison format",
  });
  assert.equal(isComparisonWorkspaceStage(progress), true);

  progress = applyChatProgressEvent(progress, {
    type: "status",
    summary: "Switching to a text comparison",
  });
  assert.equal(isComparisonWorkspaceStage(progress), false);

  progress = applyChatProgressEvent(progress, {
    type: "status",
    summary: "Comparison workspace ready",
  });
  assert.equal(isComparisonWorkspaceStage(progress), false);
});

test("swarm progress events track subagent lifecycle and inter-agent messages", () => {
  let progress = applyChatProgressEvent(null, {
    type: "swarm_started",
    swarmId: "swarm-1",
    goal: "Explain consensus",
    agents: [
      {
        id: "arch",
        name: "Architect",
        role: "Protocols",
        objective: "Explain Raft",
        delegatedInstruction: "Explain Raft's leader election from the supplied context.",
        status: "queued",
      },
    ],
    delegatedContext: [{ role: "user", content: "How does Raft work?" }],
    toolsAvailable: true,
  });
  assert.equal(progress?.mode, "swarm");
  if (progress?.mode === "swarm") {
    assert.equal(progress.swarm.agents[0]?.status, "queued");
    assert.equal(
      progress.swarm.agents[0]?.delegatedInstruction,
      "Explain Raft's leader election from the supplied context."
    );
    assert.equal(progress.swarm.delegatedContext?.[0]?.content, "How does Raft work?");
    assert.equal(progress.swarm.toolsAvailable, true);
  }

  progress = applyChatProgressEvent(progress, {
    type: "swarm_agent_update",
    swarmId: "swarm-1",
    agent: {
      id: "arch",
      name: "Architect",
      role: "Protocols",
      objective: "Explain Raft",
      status: "completed",
      reviewStatus: "failed",
      recoveryStatus: "transient_retry",
      summary: "Raft uses leader election.",
      specialistResult: {
        confidence: "medium",
        unverifiedAssumptionsCount: 1,
        hasBlockingGap: false,
        axisPosition: null,
        headline: "Raft elects a leader.",
        conclusion: "The leader coordinates log replication.",
        keyPoints: [
          { claim: "Terms prevent stale leaders.", basis: "reasoning", confidence: "high" },
        ],
        assumptions: ["The cluster can reach a majority."],
        gaps: [],
        parseStatus: "strict_json",
      },
    },
  });
  progress = applyChatProgressEvent(progress, {
    type: "swarm_message",
    swarmId: "swarm-1",
    message: {
      id: "m-1",
      from: "arch",
      to: "coordinator",
      round: 1,
      content: "Leader election completed.",
    },
  });
  progress = applyChatProgressEvent(progress, {
    type: "swarm_tool_update",
    swarmId: "swarm-1",
    toolEvent: {
      id: "tool-1",
      agentId: "arch",
      toolName: "Search",
      status: "running",
      summary: "Searching references.",
    },
  });
  progress = applyChatProgressEvent(progress, {
    type: "swarm_tool_update",
    swarmId: "swarm-1",
    toolEvent: {
      id: "tool-1",
      agentId: "arch",
      toolName: "Search",
      status: "completed",
      summary: "Search completed.",
      durationMs: 80,
    },
  });
  progress = applyChatProgressEvent(progress, {
    type: "swarm_phase",
    swarmId: "swarm-1",
    phase: "completed",
  });

  assert.equal(progress?.mode, "swarm");
  if (progress?.mode === "swarm") {
    assert.equal(progress.swarm.phase, "completed");
    assert.equal(progress.swarm.agents[0]?.status, "completed");
    assert.equal(progress.swarm.agents[0]?.reviewStatus, "failed");
    assert.equal(progress.swarm.agents[0]?.recoveryStatus, "transient_retry");
    assert.equal(progress.swarm.agents[0]?.specialistResult?.headline, "Raft elects a leader.");
    assert.equal(progress.swarm.messages.length, 1);
    assert.equal(progress.swarm.toolEvents[0]?.status, "completed");
  }
});

test("verification issues and legacy peer messages both survive progress normalization", () => {
  let progress = applyChatProgressEvent(null, {
    type: "swarm_started",
    swarmId: "swarm-history",
    goal: "Compare two options",
    agents: [],
  });
  progress = applyChatProgressEvent(progress, {
    type: "swarm_message",
    swarmId: "swarm-history",
    message: { id: "old-review", from: "a", to: "b", round: 2, content: "Historical review" },
  });
  progress = applyChatProgressEvent(progress, {
    type: "swarm_message",
    swarmId: "swarm-history",
    message: {
      id: "audit-issue",
      from: "verifier",
      to: "coordinator",
      round: 4,
      kind: "verification",
      content: "A concrete issue was found.",
    },
  });

  assert.equal(progress?.mode, "swarm");
  if (progress?.mode === "swarm") {
    assert.equal(progress.swarm.messages[0]?.content, "Historical review");
    assert.equal(progress.swarm.messages[1]?.kind, "verification");
  }
});

test("invalid agent updates are rejected while dynamic spawn updates add a swarm row", () => {
  const progress = applyChatProgressEvent(null, {
    type: "swarm_started",
    swarmId: "swarm-validated",
    goal: "Review the plan",
    agents: [
      {
        id: "known",
        name: "Known specialist",
        role: "Review",
        objective: "Review the plan.",
        status: "queued",
      },
    ],
  });
  const invalid = applyChatProgressEvent(progress, {
    type: "swarm_agent_update",
    swarmId: "swarm-validated",
    agent: { id: "invented", name: "Made up", status: "running" },
  });
  assert.equal(invalid, progress);

  const unknown = applyChatProgressEvent(progress, {
    type: "swarm_agent_update",
    swarmId: "swarm-validated",
    agent: {
      id: "invented",
      name: "Made up",
      role: "Review",
      objective: "Not planned.",
      status: "running",
    },
  });
  assert.notEqual(unknown, progress);
  assert.equal(unknown?.mode, "swarm");
  if (unknown?.mode === "swarm") {
    assert.equal(unknown.swarm.agents.length, 2);
    assert.equal(unknown.swarm.agents[1]?.name, "Made up");
    assert.equal(unknown.swarm.agents[1]?.status, "running");
  }
});

test("dynamic lifecycle states and attributed follow-up events normalize safely", () => {
  const progress = applyChatProgressEvent(null, {
    type: "swarm_started",
    swarmId: "stateful-run",
    goal: "Review the plan",
    agents: [
      {
        id: "pricing",
        name: "Pricing review",
        role: "Pricing",
        objective: "Check the stated cap.",
        status: "idle",
      },
      {
        id: "risk",
        name: "Risk review",
        role: "Risk",
        objective: "Assess exposure.",
        status: "aborted",
        handoffFrom: ["pricing", 42, " prior-review "],
        archetype: "critic",
      },
    ],
  });
  const followedUp = applyChatProgressEvent(progress, {
    type: "swarm_message",
    swarmId: "stateful-run",
    message: {
      id: "followup-1",
      from: "Sara",
      to: "pricing",
      round: 1,
      kind: "followup",
      status: "sent",
      content: "Recheck the customer impact using the 50k cap.",
    },
  });

  assert.equal(followedUp?.mode, "swarm");
  if (followedUp?.mode === "swarm") {
    assert.equal(followedUp.swarm.agents[0]?.status, "idle");
    assert.equal(followedUp.swarm.agents[1]?.status, "aborted");
    assert.deepEqual(followedUp.swarm.agents[1]?.handoffFrom, ["pricing", "prior-review"]);
    assert.equal(followedUp.swarm.agents[1]?.archetype, "critic");
    assert.equal(followedUp.swarm.messages[0]?.kind, "followup");
    assert.equal(followedUp.swarm.messages[0]?.to, "pricing");
    assert.equal(
      followedUp.swarm.messages[0]?.content,
      "Recheck the customer impact using the 50k cap."
    );
  }
  const legacy = normalizeChatSwarmState({
    swarmId: "legacy-run",
    goal: "Legacy payload",
    phase: "completed",
    agents: [
      {
        id: "legacy",
        name: "Legacy specialist",
        role: "Reviewer",
        objective: "Review the plan.",
        status: "completed",
        archetype: "made_up",
      },
    ],
    messages: [],
    toolEvents: [],
  });
  assert.equal(legacy?.agents[0]?.archetype, undefined);
});

test("reconciliation coordination events normalize as a distinct safe kind", () => {
  let progress = applyChatProgressEvent(null, {
    type: "swarm_started",
    swarmId: "conflict-run",
    goal: "Resolve conflicting recommendations",
    agents: [],
  });
  progress = applyChatProgressEvent(progress, {
    type: "swarm_message",
    swarmId: "conflict-run",
    message: {
      id: "reconcile-1",
      from: "Sara",
      to: "critic-1",
      round: 1,
      kind: "reconciliation",
      status: "sent",
      content: "Private steering detail is intentionally not displayed.",
    },
  });
  assert.equal(progress?.mode, "swarm");
  if (progress?.mode === "swarm") assert.equal(progress.swarm.messages[0]?.kind, "reconciliation");
});

test("activity events append, update checkpoints in place, and preserve real swarm phase", () => {
  let progress = applyChatProgressEvent(null, { type: "status", summary: "Assessing the request" });
  progress = applyChatProgressEvent(progress, {
    type: "activity",
    id: "narration-1",
    kind: "thought",
    summary: "I’ll check pricing and gateway limits in parallel.",
    status: "completed",
  });
  progress = applyChatProgressEvent(progress, {
    type: "swarm_started",
    swarmId: "dynamic-run",
    goal: "Check gateway pricing",
    agents: [],
  });
  progress = applyChatProgressEvent(progress, {
    type: "activity",
    id: "wait-1",
    kind: "wait",
    summary: "Waiting on pricing and gateway checks",
    status: "active",
  });
  progress = applyChatProgressEvent(progress, {
    type: "activity",
    id: "wait-1",
    kind: "wait",
    summary: "Waited · both checks finished",
    status: "completed",
  });

  assert.equal(progress?.mode, "swarm");
  if (progress?.mode === "swarm") {
    assert.equal(progress.swarm.phase, "planning");
    assert.deepEqual(
      progress.activities?.map(({ id, status, summary }) => ({ id, status, summary })),
      [
        {
          id: "narration-1",
          status: "completed",
          summary: "I’ll check pricing and gateway limits in parallel.",
        },
        { id: "wait-1", status: "completed", summary: "Waited · both checks finished" },
      ]
    );
  }

  const invalid = applyChatProgressEvent(progress, {
    type: "activity",
    id: "bad-event",
    kind: "tool",
    summary: "Read /Users/private/workspace/secrets.txt",
    status: "active",
  });
  assert.equal(invalid?.mode, "swarm");
  if (invalid?.mode === "swarm") {
    assert.match(invalid.activities?.[2]?.summary ?? "", /workspace file/);
    assert.doesNotMatch(invalid.activities?.[2]?.summary ?? "", /\/Users\/private/);
  }
});

test("tool updates are ignored when the swarm has no tool runtime", () => {
  const progress = applyChatProgressEvent(null, {
    type: "swarm_started",
    swarmId: "swarm-no-tools",
    goal: "Review the plan",
    agents: [],
    toolsAvailable: false,
  });
  assert.equal(
    applyChatProgressEvent(progress, {
      type: "swarm_tool_update",
      swarmId: "swarm-no-tools",
      toolEvent: {
        id: "unavailable-tool",
        agentId: "arch",
        toolName: "Search",
        status: "completed",
        summary: "Pretended search.",
      },
    }),
    progress
  );
});

test("swarm progress appears during planning and adopts the terminal state from the done event", () => {
  let progress = applyChatProgressEvent(null, {
    type: "swarm_started",
    swarmId: "swarm-live",
    goal: "Coordinate the launch review",
    agents: [],
  });

  assert.equal(progress?.mode, "swarm");
  if (progress?.mode === "swarm") {
    assert.equal(progress.swarm.phase, "planning");
    assert.equal(progress.swarm.agents.length, 0);
  }

  progress = applyChatProgressEvent(progress, {
    type: "done",
    swarmState: {
      swarmId: "swarm-live",
      goal: "Coordinate the launch review",
      phase: "completed",
      planningFallback: true,
      agents: [
        {
          id: "qa",
          name: "QA specialist",
          role: "Release verification",
          objective: "Identify launch-blocking risks.",
          status: "completed",
          summary: "Ran independent release analysis with a concrete finding.",
          durationMs: 1200,
        },
      ],
      messages: [
        {
          id: "swarm-live-r2-qa",
          from: "qa",
          to: "coordinator",
          round: 2,
          content: "Keep the canary gate dependent on the load test.",
          status: "sent",
        },
      ],
      toolEvents: [
        {
          id: "tool-arch",
          agentId: "qa",
          toolName: "Search",
          status: "completed",
          summary: "Checked release docs.",
        },
      ],
    },
  });

  assert.equal(progress?.mode, "swarm");
  if (progress?.mode === "swarm") {
    assert.equal(progress.swarm.phase, "completed");
    assert.equal(progress.swarm.planningFallback, true);
    assert.equal(
      progress.swarm.agents[0]?.summary,
      "Ran independent release analysis with a concrete finding."
    );
    assert.equal(progress.swarm.messages[0]?.round, 2);
    assert.equal(progress.swarm.messages[0]?.status, "sent");
    assert.equal(progress.swarm.toolEvents[0]?.summary, "Checked release docs.");
  }
});

test("invalid terminal swarm data does not erase valid live progress", () => {
  const progress = applyChatProgressEvent(
    applyChatProgressEvent(null, {
      type: "swarm_started",
      swarmId: "swarm-live",
      goal: "Coordinate the launch review",
      agents: [],
    }),
    { type: "done", swarmState: { swarmId: "swarm-live", agents: "invalid" } }
  );

  assert.equal(progress?.mode, "swarm");
  if (progress?.mode === "swarm") assert.equal(progress.swarm.swarmId, "swarm-live");
});

test("swarm failure and cancellation are accepted as terminal live states", () => {
  let progress = applyChatProgressEvent(null, {
    type: "swarm_started",
    swarmId: "swarm-terminal",
    goal: "Review the plan",
    agents: [],
  });
  progress = applyChatProgressEvent(progress, {
    type: "swarm_phase",
    swarmId: "swarm-terminal",
    phase: "failed",
  });
  assert.equal(progress?.mode === "swarm" ? progress.swarm.phase : null, "failed");

  progress = applyChatProgressEvent(progress, {
    type: "swarm_phase",
    swarmId: "swarm-terminal",
    phase: "cancelled",
  });
  assert.equal(progress?.mode === "swarm" ? progress.swarm.phase : null, "cancelled");

  const unchanged = applyChatProgressEvent(progress, {
    type: "swarm_phase",
    swarmId: "swarm-terminal",
    phase: "not-a-phase",
  });
  assert.equal(unchanged, progress);
});

test("done event preserves swarm digest, tool_evidence basis, and decision messages", () => {
  const progress = applyChatProgressEvent(null, {
    type: "done",
    swarmState: {
      swarmId: "swarm-digest",
      goal: "Evaluate architecture",
      phase: "completed",
      agents: [
        {
          id: "agent-1",
          name: "Explorer",
          role: "Specialist",
          objective: "Inspect repo",
          status: "idle",
          specialistResult: {
            confidence: "high",
            parseStatus: "strict_json",
            hasBlockingGap: false,
            axisPosition: null,
            headline: "Grounded finding",
            conclusion: "Confirmed via file read.",
            keyPoints: [
              {
                claim: "Token limit is 4096",
                basis: "tool_evidence",
                confidence: "high",
                evidenceRefs: ["ev_s0_1"],
              },
            ],
            assumptions: [],
            gaps: [],
          },
        },
      ],
      messages: [
        {
          id: "msg-decision-1",
          from: "Sara",
          to: "all",
          round: 1,
          kind: "decision",
          status: "completed",
          content: "Lock token cap at 4096.",
        },
      ],
      toolEvents: [],
      digest: {
        agreedDecisions: [{ topic: "Tokens", decision: "Lock cap at 4096" }],
        agentTakeaways: [{ title: "Explorer", archetype: "explorer", takeaway: "Confirmed 4096." }],
        unresolvedCaveats: ["Verify streaming fallback"],
      },
    },
  });

  assert.equal(progress?.mode, "swarm");
  if (progress?.mode === "swarm") {
    assert.equal(progress.swarm.agents[0]?.specialistResult?.keyPoints[0]?.basis, "tool_evidence");
    assert.equal(progress.swarm.messages[0]?.kind, "decision");
    assert.deepEqual(progress.swarm.digest?.agreedDecisions, [
      { topic: "Tokens", decision: "Lock cap at 4096" },
    ]);
    assert.equal(progress.swarm.digest?.agentTakeaways[0]?.takeaway, "Confirmed 4096.");
  }
});

test("live swarm_message and swarm_tool_update streams enforce array bounds, scrub control chars, and preserve decisions", () => {
  let progress = applyChatProgressEvent(null, {
    type: "swarm_started",
    swarmId: "swarm-bounds",
    goal: "Check stream limits",
    agents: [],
    toolsAvailable: true,
  });

  progress = applyChatProgressEvent(progress, {
    type: "swarm_message",
    swarmId: "swarm-bounds",
    message: {
      id: "critical-decision",
      from: "Sara",
      to: "all",
      round: 1,
      kind: "decision",
      content: "Keep edge\nrouting locked.\0",
    },
  });

  for (let i = 0; i < 104; i += 1) {
    progress = applyChatProgressEvent(progress, {
      type: "swarm_message",
      swarmId: "swarm-bounds",
      message: {
        id: `upd-${i}`,
        from: "Worker",
        to: "Sara",
        round: 1,
        kind: "update",
        content: `Update ${i}\nwith newline`,
      },
    });
  }

  for (let i = 0; i < 203; i += 1) {
    progress = applyChatProgressEvent(progress, {
      type: "swarm_tool_update",
      swarmId: "swarm-bounds",
      toolEvent: {
        id: `tool-${i}`,
        agentId: "agent-1",
        toolName: "read_file",
        status: "completed",
        summary: `Read file ${i}`,
      },
    });
  }

  assert.equal(progress?.mode, "swarm");
  if (progress?.mode === "swarm") {
    assert.equal(progress.swarm.messages.length, 96);
    const decision = progress.swarm.messages.find((m) => m.id === "critical-decision");
    assert.ok(decision, "critical decision message should survive update eviction");
    assert.equal(decision.content, "Keep edge routing locked.");
    assert.equal(progress.swarm.toolEvents.length, 192);
    assert.equal(progress.swarm.toolEvents[0]?.id, "tool-11");
    assert.equal(progress.swarm.toolEvents[191]?.id, "tool-202");
  }
});

test("swarm updates normalize scratchFiles and preserve up to 10 delegatedContext turns", () => {
  const delegatedContext = Array.from({ length: 10 }, (_, idx) => ({
    role: (idx % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
    content: `Turn ${idx}`,
  }));
  let progress = applyChatProgressEvent(null, {
    type: "swarm_started",
    swarmId: "swarm-scratch",
    goal: "Audit scratch artifacts",
    delegatedContext,
    agents: [
      {
        id: "agent-1",
        name: "Verifier",
        role: "Audit",
        objective: "Verify outputs",
        status: "running",
      },
    ],
  });
  progress = applyChatProgressEvent(progress, {
    type: "swarm_agent_update",
    swarmId: "swarm-scratch",
    agent: {
      id: "agent-1",
      name: "Verifier",
      role: "Audit",
      objective: "Verify outputs",
      status: "completed",
      scratchFiles: ["notes.md", "", "metrics.json"],
    },
  });
  assert.equal(progress?.mode, "swarm");
  if (progress?.mode === "swarm") {
    assert.equal(progress.swarm.delegatedContext?.length, 10);
    assert.deepEqual(progress.swarm.agents[0]?.scratchFiles, ["notes.md", "metrics.json"]);
  }
});

test("swarm_agent_update merges partial agent patches into existing agents", () => {
  let progress = applyChatProgressEvent(null, {
    type: "swarm_started",
    swarmId: "swarm-partial",
    phase: "spawning",
    agents: [
      {
        id: "agent-1",
        name: "Researcher",
        role: "Analyst",
        objective: "Check requirements",
        status: "running",
      },
    ],
  });
  progress = applyChatProgressEvent(progress, {
    type: "swarm_agent_update",
    swarmId: "swarm-partial",
    agent: {
      id: "agent-1",
      status: "completed",
      summary: "Verified all constraints.",
    } as unknown as Parameters<typeof applyChatProgressEvent>[1] extends { agent: infer A }
      ? A
      : never,
  });
  assert.equal(progress?.mode, "swarm");
  if (progress?.mode === "swarm") {
    assert.equal(progress.swarm.agents[0]?.status, "completed");
    assert.equal(progress.swarm.agents[0]?.name, "Researcher");
    assert.equal(progress.swarm.agents[0]?.summary, "Verified all constraints.");
  }
});

test("retainTaskProgressOnPause preserves todowrite plans while resetting transient status", () => {
  const planProgress = applyChatProgressEvent(null, {
    type: "plan",
    tasks: [
      { id: "step-1", label: "Outline teaching steps", status: "in_progress" },
      { id: "step-2", label: "Draw architecture diagram", status: "pending" },
    ],
  });
  assert.equal(retainTaskProgressOnPause(planProgress), planProgress);

  const statusProgress = applyChatProgressEvent(null, {
    type: "status",
    summary: "Preparing your response",
  });
  assert.equal(retainTaskProgressOnPause(statusProgress), null);
  assert.equal(retainTaskProgressOnPause(null), null);
});

const plan = (...titles: string[]) => ({
  type: "plan",
  tasks: titles.map((title, index) => ({ id: `task-${index + 1}`, title, status: "pending" })),
});

test("the plan stays with the run while agents work on it, and can still change", () => {
  const agent = { id: "reader", name: "Reader", role: "Research", objective: "Read the prices" };
  const swarmId = "swarm-plan";
  const apply = (from: LiveChatProgress | null, ...events: Array<Record<string, unknown>>) =>
    events.reduce(applyChatProgressEvent, from);
  const statuses = (progress: LiveChatProgress | null) =>
    planTasks(progress)?.map((task) => task.status);

  const working = apply(
    null,
    plan("Collect the prices", "Compare them"),
    { type: "task", taskId: "task-1", status: "in_progress" },
    {
      type: "swarm_started",
      swarmId,
      goal: "Compare prices",
      agents: [{ ...agent, status: "running" }],
    },
    { type: "task", taskId: "task-1", status: "completed" },
    { type: "swarm_agent_update", swarmId, agent: { ...agent, status: "completed" } }
  );
  assert.equal(working?.mode === "swarm" && working.swarm.agents[0]?.status, "completed");
  assert.deepEqual(statuses(working), ["completed", "pending"]);

  const replanned = apply(working, plan("Collect the prices", "Compare them", "Write it up"));
  assert.equal(replanned?.mode === "swarm" && replanned.swarm.agents.length, 1);
  assert.equal(statuses(replanned)?.length, 3);
  assert.equal(statuses(apply(replanned, { type: "done" }))?.length, 3);

  const paused = retainTaskProgressOnPause(replanned);
  assert.equal(paused?.mode, "tasks", "a question to the reader leaves the plan on screen");
  assert.equal(statuses(paused)?.length, 3);
});

test("a plan as long as Sara may write is shown, and a longer one is not", () => {
  const titles = (count: number) => Array.from({ length: count }, (_, index) => `Step ${index}`);
  const shown = (count: number) =>
    planTasks(applyChatProgressEvent(null, plan(...titles(count))))?.length;
  assert.equal(shown(1), 1);
  assert.equal(shown(MAX_PLAN_TASKS), MAX_PLAN_TASKS);
  assert.equal(shown(MAX_PLAN_TASKS + 1), undefined);
});

test("resolveClarificationAssistantContent keeps streamed prose and formats tool-only clarifications", () => {
  const clarification = {
    title: "Depth preference",
    questions: [
      {
        id: "q1",
        prompt: "Which depth level do you prefer?",
        options: [
          { id: "o1", label: "Intuitive Visual Overview" },
          { id: "o2", label: "Systems Deep Dive" },
        ],
      },
    ],
  };

  assert.equal(
    resolveClarificationAssistantContent("Let me confirm one detail first.", clarification),
    "Let me confirm one detail first."
  );
  assert.equal(
    resolveClarificationAssistantContent("Task completed.", clarification),
    "**Depth preference**\n\n- Which depth level do you prefer?"
  );
  assert.equal(
    resolveClarificationAssistantContent("", clarification),
    "**Depth preference**\n\n- Which depth level do you prefer?"
  );
});

test("parseChatClarificationRequest accepts valid concise question prompts", () => {
  const parsed = parseChatClarificationRequest({
    type: "clarification",
    title: "Choose depth",
    questions: [
      {
        id: "q1",
        prompt: "Depth?",
        options: [
          { id: "o1", label: "Visual" },
          { id: "o2", label: "Math" },
        ],
      },
    ],
  });
  assert.equal(parsed?.questions[0]?.prompt, "Depth?");
});

test("swarm replay deduplicates one ID and preserves distinct post-rollover messages", () => {
  const swarmId = "projection";
  let progress = applyChatProgressEvent(null, {
    type: "swarm_started",
    swarmId,
    goal: "Track updates",
    agents: [],
  });
  for (const n of [97, 98, 99, 100, 97]) {
    progress = applyChatProgressEvent(progress, {
      type: "swarm_message",
      swarmId,
      message: {
        id: `${swarmId}-msg-${n}`,
        from: "worker",
        to: "Sara",
        round: 1,
        content: String(n),
      },
    });
  }
  assert.ok(progress?.mode === "swarm");
  assert.deepEqual(
    progress.swarm.messages.map((message) => message.content),
    ["97", "98", "99", "100"]
  );
});

for (const count of [9, 48]) {
  test(`live, terminal and archived progress retain ${count} workers and a failed ninth`, () => {
    const swarmId = "multi-wave";
    let progress = applyChatProgressEvent(null, {
      type: "swarm_started",
      swarmId,
      goal: "Check multi-wave history",
      agents: [],
      toolsAvailable: true,
    });
    for (let n = 1; n <= count; n++) {
      progress = applyChatProgressEvent(progress, {
        type: "swarm_agent_update",
        swarmId,
        agent: {
          id: `agent-${n}`,
          name: `Worker ${n}`,
          role: "reviewer",
          objective: "Review findings",
          status: n === 9 ? "failed" : "completed",
          summary: n === 9 ? "Review failed" : `Finished ${n}`,
          ...(n === 9
            ? { handoffFrom: Array.from({ length: 8 }, (_, i) => `agent-${i + 1}`) }
            : {}),
        },
      });
    }
    for (let n = 1; n <= 96; n++) {
      progress = applyChatProgressEvent(progress, {
        type: "swarm_message",
        swarmId,
        message: { id: `msg-${n}`, from: "agent-9", to: "Sara", round: 1, content: `Note ${n}` },
      });
    }
    for (let n = 1; n <= 192; n++) {
      progress = applyChatProgressEvent(progress, {
        type: "swarm_tool_update",
        swarmId,
        toolEvent: {
          id: `tool-${n}`,
          agentId: "agent-9",
          toolName: "read_file",
          status: "completed",
          summary: `Read ${n}`,
        },
      });
    }
    assert.ok(progress?.mode === "swarm");
    const live = progress.swarm;
    assert.equal(live.agents.length, count);
    assert.equal(live.agents[8]?.status, "failed");
    assert.equal(live.agents[8]?.summary, "Review failed");
    assert.equal(live.agents[8]?.handoffFrom?.length, 8);
    assert.equal(live.messages.length, 96);
    assert.equal(live.toolEvents.length, 192);
    const swarmState = { ...live, phase: "completed" };
    const terminal = applyChatProgressEvent(progress, { type: "done", swarmState });
    assert.ok(terminal?.mode === "swarm");
    assert.deepEqual(terminal.swarm, swarmState);
    const archive = AppendConversationMessageRequestSchema.parse({
      role: "assistant",
      content: "Finished",
      metadata: { swarmState: terminal.swarm },
    });
    assert.deepEqual(
      normalizeChatSwarmState(JSON.parse(JSON.stringify(archive)).metadata.swarmState),
      swarmState
    );
    if (count === 48) {
      for (const key of ["agents", "messages", "toolEvents"] as const) {
        const oversized = { ...swarmState, [key]: [...live[key], live[key][0]] };
        assert.equal(normalizeChatSwarmState(oversized), null);
        assert.equal(
          AppendConversationMessageRequestSchema.safeParse({
            ...archive,
            metadata: { swarmState: oversized },
          }).success,
          false
        );
      }
    }
  });
}

test("worker model, provider, usage and pricing survive live updates, completion and reload", () => {
  const agent = {
    id: "specialist",
    name: "Reader",
    role: "Review",
    objective: "Read findings",
    status: "running",
    modelId: "claude-sonnet-5-5",
    providerId: "anthropic",
    catalogModelId: "claude-sonnet-5.5",
    pricingStatus: "partial",
    pricingVersion: "2026-11-25",
    usage: { inputTokens: 1_000, outputTokens: 500, totalTokens: 1_500 },
    estimatedCostUsd: 0.004,
    unpricedTokens: 300,
    billedCostUsd: 0.008,
  };
  const swarmId = "accounting";
  let progress = applyChatProgressEvent(null, {
    type: "swarm_started",
    swarmId,
    goal: "Check prices",
    agents: [],
  });
  progress = applyChatProgressEvent(progress, { type: "swarm_agent_update", swarmId, agent });
  assert.ok(progress?.mode === "swarm");
  assert.deepEqual(progress.swarm.agents[0], agent);
  const completed = { ...agent, status: "completed" };
  progress = applyChatProgressEvent(progress, {
    type: "swarm_agent_update",
    swarmId,
    agent: { id: agent.id, status: "completed" },
  });
  assert.ok(progress?.mode === "swarm");
  assert.deepEqual(progress.swarm.agents[0], completed);
  const done = applyChatProgressEvent(progress, {
    type: "done",
    swarmState: { ...progress.swarm, phase: "completed" },
  });
  assert.ok(done?.mode === "swarm");
  assert.deepEqual(done.swarm.agents[0], completed);
  const archived = AppendConversationMessageRequestSchema.parse({
    role: "assistant",
    content: "Done",
    metadata: { swarmState: done.swarm },
  });
  assert.deepEqual(normalizeChatSwarmState(archived.metadata?.swarmState)?.agents[0], completed);
});

test("invalid accounting is rejected at archive time and the client retains the worker summary", () => {
  const worker = {
    id: "a",
    name: "Worker",
    role: "Reviewer",
    objective: "Read",
    status: "failed",
    summary: "Review failed",
  };
  for (const invalid of [
    { providerId: "unregistered" },
    { modelId: " " },
    { catalogModelId: "x".repeat(201) },
    { pricingStatus: "free" },
    { pricingVersion: "" },
    { unpricedTokens: -1 },
    { estimatedCostUsd: -0.04 },
    { billedCostUsd: Infinity },
    { usage: { inputTokens: 2, outputTokens: 1, totalTokens: 3.5 } },
  ]) {
    const swarmState = {
      swarmId: "invalid",
      goal: "Check pricing",
      phase: "completed",
      agents: [{ ...worker, ...invalid }],
      messages: [],
      toolEvents: [],
    };
    assert.equal(
      AppendConversationMessageRequestSchema.safeParse({
        role: "assistant",
        content: "Done",
        metadata: { swarmState },
      }).success,
      false
    );
    assert.deepEqual(normalizeChatSwarmState(swarmState)?.agents[0], worker);
  }
});

test("approval state, live step narration, typed kinds and handoff contracts survive live events and reload", () => {
  const agent = {
    id: "deployer",
    name: "Deployer",
    role: "Ops",
    objective: "Ship the fix",
    status: "running",
  } as const;
  const contract = {
    goal: "Audit session handling",
    findings: ["Session tokens rotate hourly."],
    verifiedFacts: ["[ev_s0_1] src/auth.ts: rotate()"],
    openQuestions: [],
    artifacts: ["src/auth.ts"],
    citations: ["ev_s0_1"],
    confidence: "high",
    nextOwner: "Deployer",
  } as const;
  let progress = applyChatProgressEvent(null, {
    type: "swarm_started",
    swarmId: "swarm-gate",
    goal: "Ship the fix",
    agents: [agent],
  });

  progress = applyChatProgressEvent(progress, {
    type: "swarm_agent_update",
    swarmId: "swarm-gate",
    agent: { ...agent, status: "waiting_approval", currentAction: "Waiting for approval: bash" },
  });
  assert.ok(progress?.mode === "swarm");
  assert.equal(progress.swarm.agents[0]?.status, "waiting_approval");
  assert.equal(progress.swarm.agents[0]?.currentAction, "Waiting for approval: bash");

  progress = applyChatProgressEvent(progress, {
    type: "swarm_agent_update",
    swarmId: "swarm-gate",
    agent: { ...agent, currentAction: "Reading auth.ts" },
  });
  assert.ok(progress?.mode === "swarm");
  assert.equal(progress.swarm.agents[0]?.status, "running");
  assert.equal(progress.swarm.agents[0]?.currentAction, "Reading auth.ts");

  // A full-node update without currentAction means the step ended: no stale narration.
  progress = applyChatProgressEvent(progress, {
    type: "swarm_agent_update",
    swarmId: "swarm-gate",
    agent: { ...agent },
  });
  assert.ok(progress?.mode === "swarm");
  assert.equal(progress.swarm.agents[0]?.currentAction, undefined);

  for (const kind of ["finding", "blocker", "artifact", "question"] as const) {
    progress = applyChatProgressEvent(progress, {
      type: "swarm_message",
      swarmId: "swarm-gate",
      message: { id: `m-${kind}`, from: "Deployer", to: "Sara", round: 1, content: kind, kind },
    });
  }
  progress = applyChatProgressEvent(progress, {
    type: "swarm_message",
    swarmId: "swarm-gate",
    message: {
      id: "m-handoff",
      from: "Sara",
      to: "Deployer",
      round: 1,
      content: "Handed off settled findings.",
      kind: "handoff",
      handoffContracts: [contract, { ...contract, goal: "Audit billing", nextOwner: "Deployer" }],
    },
  });
  progress = applyChatProgressEvent(progress, {
    type: "swarm_message",
    swarmId: "swarm-gate",
    message: {
      id: "m-bad-contract",
      from: "Sara",
      to: "Deployer",
      round: 1,
      content: "Malformed contract is dropped, the rest kept.",
      kind: "handoff",
      handoffContracts: [{ ...contract, confidence: "certain" }, contract],
    } as never,
  });
  assert.ok(progress?.mode === "swarm");
  assert.deepEqual(
    progress.swarm.messages.map((message) => message.kind),
    ["finding", "blocker", "artifact", "question", "handoff", "handoff"]
  );
  // Every upstream contract survives, in order; invalid ones are dropped individually.
  assert.deepEqual(
    progress.swarm.messages[4]?.handoffContracts?.map((item) => item.goal),
    ["Audit session handling", "Audit billing"]
  );
  assert.deepEqual(progress.swarm.messages[5]?.handoffContracts, [contract]);

  const live = {
    ...progress.swarm,
    agents: [{ ...agent, status: "waiting_approval" as const, currentAction: "Awaiting deploy" }],
  };
  const archive = AppendConversationMessageRequestSchema.parse({
    role: "assistant",
    content: "Finished",
    metadata: { swarmState: live },
  });
  const reloaded = normalizeChatSwarmState(JSON.parse(JSON.stringify(archive)).metadata.swarmState);
  assert.equal(reloaded?.agents[0]?.status, "waiting_approval");
  assert.equal(reloaded?.agents[0]?.currentAction, "Awaiting deploy");
  assert.deepEqual(
    reloaded?.messages[4]?.handoffContracts,
    progress.swarm.messages[4]?.handoffContracts
  );
});

test("a settled swarm never leaves an approval-paused or queued agent looking live", () => {
  const started = applyChatProgressEvent(null, {
    type: "swarm_started",
    swarmId: "swarm-ghost",
    goal: "Ship the migration",
    agents: [
      { id: "a", name: "Writer", role: "Write", objective: "Write it", status: "waiting_approval" },
      { id: "b", name: "Tester", role: "Test", objective: "Test it", status: "queued" },
      { id: "c", name: "Docs", role: "Docs", objective: "Doc it", status: "completed" },
    ],
  });
  for (const [phase, expected] of [
    ["cancelled", "cancelled"],
    ["failed", "failed"],
    ["completed", "completed"],
  ] as const) {
    const settled = applyChatProgressEvent(started, {
      type: "swarm_phase",
      swarmId: "swarm-ghost",
      phase,
    });
    assert.equal(settled?.mode, "swarm");
    if (settled?.mode !== "swarm") continue;
    assert.deepEqual(
      settled.swarm.agents.map((agent) => agent.status),
      [expected, expected, "completed"],
      phase
    );
  }
});

test("a permission pause keeps a live swarm on screen; other progress follows the task rule", () => {
  const swarm = applyChatProgressEvent(null, {
    type: "swarm_started",
    swarmId: "swarm-pause",
    goal: "Ship",
    agents: [{ id: "a", name: "Writer", role: "W", objective: "o", status: "waiting_approval" }],
  });
  assert.equal(retainProgressOnPermissionPause(swarm), swarm);
  const tasks = { mode: "tasks" as const, tasks: [] };
  assert.equal(retainProgressOnPermissionPause(tasks), tasks);
  assert.equal(retainProgressOnPermissionPause({ mode: "status", summary: "Working" }), null);
  assert.equal(retainProgressOnPermissionPause(null), null);
});

test("a thought grows piece by piece and keeps the place where it began", () => {
  const send = (progress: LiveChatProgress, event: Record<string, unknown>) =>
    applyChatProgressEvent(progress, {
      type: "activity",
      id: "thought-1",
      kind: "thought",
      ...event,
    })!;
  let progress = getInitialChatProgress();
  progress = send(progress, {
    summary: "Thinking",
    status: "active",
    delta: "Compare ",
    textOffset: 12,
    startedAtMs: 300,
  });
  progress = send(progress, {
    summary: "Thinking",
    status: "active",
    delta: "both.",
    textOffset: 40,
    startedAtMs: 900,
  });
  progress = send(progress, { summary: "Thought", status: "completed", durationMs: 1_200 });
  assert.deepEqual(progress.activities, [
    {
      ...progress.activities![0],
      summary: "Thought",
      status: "completed",
      text: "Compare both.",
      textOffset: 12,
      startedAtMs: 300,
      durationMs: 1_200,
    },
  ]);
});

test("a message Sara read is a step of the answer, kept however many steps follow", () => {
  const text = "Only suppliers from the EU.\n\nAnd in stock.";
  const read = {
    type: "activity",
    id: "note-1",
    kind: "note",
    summary: "Read your message",
    status: "completed",
    delta: text,
    textOffset: 12,
  };
  let progress = applyChatProgressEvent(getInitialChatProgress(), read);
  progress = applyChatProgressEvent(progress, read);
  assert.equal(progress?.activities?.length, 1, "a repeated event is the same message");
  assert.equal(progress?.activities?.[0]?.text, text);

  for (let step = 0; step < 200; step += 1) {
    progress = applyChatProgressEvent(progress, {
      type: "activity",
      id: `tool-${step}`,
      kind: "tool",
      summary: "Running Read",
    });
  }
  const saved = activitiesToSave(progress!.activities!);
  assert.equal(saved.length, CHAT_ACTIVITY_LIMITS.activities);
  assert.equal(saved[0]?.text, text);
  assert.equal(saved.at(-1)?.id, "tool-199");
});

test("steps are saved finished and within the size the server accepts", () => {
  const long = "word ".repeat(2_000);
  const saved = activitiesToSave([
    { id: "thought", kind: "thought", summary: "Thinking", status: "active", text: long },
    { id: "tool", kind: "tool", summary: "Running Read", toolName: "Read", status: "active" },
  ]);
  const message = ConversationMessageMetadataSchema.safeParse({ activities: saved });
  assert.ok(message.success, JSON.stringify(message.error?.issues));
  assert.equal(saved[0]!.status, "completed");
  assert.equal(saved[1]!.status, undefined, "a tool that was cut off did not finish");
});

test("tool event target, input, and output survive live updates and snapshot hydration within schema bounds", () => {
  let progress = applyChatProgressEvent(null, {
    type: "swarm_started",
    swarmId: "swarm-io",
    goal: "Fetch scores",
    toolsAvailable: true,
    agents: [
      {
        id: "a".repeat(120),
        name: "Tracker",
        role: "Research",
        objective: "Check scores",
        status: "running",
      },
    ],
  });
  progress = applyChatProgressEvent(progress, {
    type: "swarm_tool_update",
    swarmId: "swarm-io",
    toolEvent: {
      id: "   ",
      agentId: "a".repeat(120),
      toolName: "web_fetch",
      status: "failed",
      summary: "Ignored blank id",
    },
  });
  assert.equal(progress?.mode === "swarm" ? progress.swarm.toolEvents.length : -1, 0);

  progress = applyChatProgressEvent(progress, {
    type: "swarm_tool_update",
    swarmId: "swarm-io",
    toolEvent: {
      id: "ev-1",
      agentId: "a".repeat(140),
      toolName: "web_fetch",
      status: "failed",
      summary: "s".repeat(300),
      durationMs: 25,
      target: "  https://example.com/score  ",
      input: "GET https://example.com/score",
      output: "403 Forbidden",
    },
  });
  assert.equal(progress?.mode, "swarm");
  if (progress?.mode !== "swarm") return;
  const hydrated = normalizeChatSwarmState(progress.swarm);
  assert.ok(hydrated);
  assert.equal(hydrated.toolEvents.length, 1);
  assert.equal(hydrated.toolEvents[0]?.target, "https://example.com/score");
  assert.equal(hydrated.toolEvents[0]?.input, "GET https://example.com/score");
  assert.equal(hydrated.toolEvents[0]?.output, "403 Forbidden");
  assert.equal(hydrated.toolEvents[0]?.agentId.length, 120);
  assert.equal(hydrated.toolEvents[0]?.summary.length, 240);

  const parsed = ConversationMessageMetadataSchema.safeParse({ swarmState: hydrated });
  assert.ok(parsed.success, JSON.stringify(parsed.error?.issues));
});
