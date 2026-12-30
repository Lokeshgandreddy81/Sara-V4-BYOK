import assert from "node:assert/strict";
import test from "node:test";
import { createSubagentUiProjector } from "./subagentUiProjection.js";

for (const outcome of ["completed", "failed", "cancelled"] as const) {
  test(`finalizing a ${outcome} parent run never reports unfinished children as completed`, () => {
    const projector = createSubagentUiProjector({ swarmId: `projection-${outcome}` });
    projector.ensureStarted();
    projector.upsertAgent({
      id: "running-agent",
      name: "Running agent",
      role: "Research",
      objective: "Collect evidence",
      status: "running",
    });
    projector.upsertAgent({
      id: "queued-agent",
      name: "Queued agent",
      role: "Review",
      objective: "Review the findings",
      status: "queued",
    });
    projector.upsertAgent({
      id: "finished-agent",
      name: "Finished agent",
      role: "Analysis",
      objective: "Analyze the evidence",
      status: "completed",
    });

    const snapshot = projector.finalize(outcome);

    assert.ok(snapshot);
    assert.equal(snapshot.phase, outcome);
    assert.equal(
      snapshot.agents.find((agent) => agent.id === "running-agent")?.status,
      "cancelled"
    );
    assert.equal(snapshot.agents.find((agent) => agent.id === "queued-agent")?.status, "cancelled");
    assert.equal(
      snapshot.agents.find((agent) => agent.id === "finished-agent")?.status,
      "completed"
    );
    assert.ok(
      snapshot.agents
        .filter((agent) => agent.id === "running-agent" || agent.id === "queued-agent")
        .every((agent) => agent.summary === "Parent run ended before this subagent completed.")
    );
  });
}

test("finalized projections ignore late worker events and preserve earlier event values", () => {
  const updates: { status: string }[] = [];
  let eventCount = 0;
  const projector = createSubagentUiProjector({
    onProgress(event) {
      eventCount++;
      if (event.type === "swarm_agent_update") updates.push(event.agent);
    },
  });
  const worker = { id: "worker", name: "Researcher", role: "research", objective: "Read evidence" };
  projector.upsertAgent({ ...worker, status: "running" });
  const final = projector.finalize("failed");
  const count = eventCount;
  projector.ensureStarted("late start");
  projector.setGoal("late goal");
  projector.setPhase("deliberating");
  projector.upsertAgent({ ...worker, status: "completed", summary: "late result" });
  projector.appendMessage({ from: "worker", to: "Sara", content: "late message" });
  projector.recordToolEvent({
    id: "late",
    agentId: "worker",
    toolName: "Read",
    status: "completed",
    summary: "late",
  });
  assert.deepEqual(projector.finalize("completed"), final);
  assert.equal(eventCount, count);
  assert.deepEqual(
    updates.map((agent) => agent.status),
    ["running", "cancelled"]
  );
});

test("message IDs stay distinct when the projection drops older messages", () => {
  for (const swarmId of ["projection", "s".repeat(96)]) {
    const emitted: string[] = [];
    const projector = createSubagentUiProjector({
      swarmId,
      onProgress(event) {
        if (event.type === "swarm_message") emitted.push(event.message.id);
      },
    });
    for (let i = 1; i <= 100; i++) {
      projector.appendMessage({ from: "worker", to: "Sara", content: String(i) });
    }

    const retained = projector.getSnapshot()!.messages.map((message) => message.id);
    assert.equal(new Set(emitted).size, 100);
    assert.ok(emitted.every((id) => id.length <= 96));
    assert.equal(new Set(retained).size, 96);
    assert.deepEqual(retained, emitted.slice(4));
    assert.match(retained[95]!, /-msg-100$/);
  }
});

test("a full projection retains terminal updates for every admitted worker", () => {
  const projector = createSubagentUiProjector({ swarmId: "multi-wave" });
  const worker = (id: number) => ({
    id: `agent-${id}`,
    name: `Worker ${id}`,
    role: "Research",
    objective: "Collect evidence",
  });
  for (let n = 1; n <= 49; n++) {
    projector.upsertAgent({ ...worker(n), status: "running" });
  }
  for (let n = 1; n <= 48; n++) {
    projector.upsertAgent({
      ...worker(n),
      status: n === 9 ? "failed" : "completed",
      summary: `Result ${n}`,
    });
  }
  for (let n = 1; n <= 193; n++) {
    projector.recordToolEvent({
      id: `tool-${n}`,
      agentId: "agent-9",
      toolName: "read_file",
      status: "completed",
      summary: `Read ${n}`,
    });
  }
  const state = projector.finalize()!;
  assert.equal(state.agents.length, 48);
  assert.equal(state.agents[8]?.status, "failed");
  assert.ok(state.agents.every((agent, i) => agent.summary === `Result ${i + 1}`));
  assert.equal(state.toolEvents.length, 192);
  assert.equal(state.toolEvents[0]?.id, "tool-2");
});

test("worker accounting survives later status updates and finalization without retaining mutable input", () => {
  const projector = createSubagentUiProjector({ swarmId: "accounting" });
  const worker = { id: "agent-1", name: "Reader", role: "Reviewer", objective: "Read files" };
  const accounting = {
    providerId: "anthropic" as const,
    modelId: "claude-sonnet-5-5",
    catalogModelId: "claude-sonnet-5.5",
    usage: { inputTokens: 1_000, outputTokens: 100, totalTokens: 1_100 },
    pricingStatus: "estimated" as const,
    pricingVersion: "2026-11-25",
    estimatedCostUsd: 0.003,
    unpricedTokens: 0,
  };
  projector.upsertAgent({ ...worker, status: "running", ...accounting });
  accounting.usage.totalTokens = 999;
  projector.upsertAgent({ ...worker, status: "completed" });
  assert.deepEqual(projector.finalize()?.agents[0], {
    ...worker,
    ...accounting,
    status: "completed",
    usage: { ...accounting.usage, totalTokens: 1100 },
  });
});

test("recordToolEvent preserves bounded target, input, and output previews", () => {
  const projector = createSubagentUiProjector({ swarmId: "tool-io" });
  projector.upsertAgent({
    id: "agent-1",
    name: "Researcher",
    role: "research",
    objective: "Check scores",
    status: "running",
  });
  projector.recordToolEvent({
    id: "tool-1",
    agentId: "agent-1",
    toolName: "web_fetch",
    status: "failed",
    summary: "web_fetch failed",
    durationMs: 25,
    target: `  https://www.espncricinfo.com/${"a".repeat(200)}  `,
    input: "i".repeat(500),
    output: 'espncricinfo.com answered "403 Forbidden" instead of the page.',
  });
  const stored = projector.getSnapshot()?.toolEvents[0];
  assert.equal(stored?.target?.length, 120);
  assert.match(stored?.target ?? "", /^https:\/\/www\.espncricinfo\.com\//);
  assert.equal(stored?.input?.length, 400);
  assert.equal(stored?.output, 'espncricinfo.com answered "403 Forbidden" instead of the page.');

  projector.recordToolEvent({
    id: "tool-secret",
    agentId: "agent-1",
    toolName: "Bash",
    status: "failed",
    summary: "Bash failed",
    input: "curl -H 'Authorization: Bearer sk-ant-api03-secretvalue1234567890' https://example.com",
    output: "OPENAI_API_KEY=sk-proj-secretvalue1234567890abcdef",
  });
  const secretEvent = projector.getSnapshot()?.toolEvents[1];
  assert.doesNotMatch(secretEvent?.input ?? "", /sk-ant-api03-secretvalue/);
  assert.doesNotMatch(secretEvent?.output ?? "", /sk-proj-secretvalue/);

  projector.recordToolEvent({
    id: "   ",
    agentId: "agent-1",
    toolName: "Bash",
    status: "failed",
    summary: "ignored blank id",
    durationMs: -5,
  });
  projector.recordToolEvent({
    id: "tool-neg",
    agentId: "agent-1",
    toolName: "Bash",
    status: "completed",
    summary: "negative duration stripped",
    durationMs: -12,
  });
  const events = projector.getSnapshot()?.toolEvents ?? [];
  assert.equal(events.length, 3);
  assert.equal(events[2]?.id, "tool-neg");
  assert.equal(events[2]?.durationMs, undefined);
});
