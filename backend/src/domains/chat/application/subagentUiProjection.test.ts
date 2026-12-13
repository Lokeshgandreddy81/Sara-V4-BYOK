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
