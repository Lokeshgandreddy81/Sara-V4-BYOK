import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { TeachingPracticeMetadataSchema } from "@charan-interiors/contracts";
import { resolveTeachingPracticeTurn } from "./slashCommands.js";
import {
  TeachingPracticeSessionStore,
  toTeachingPracticeMetadata,
} from "./teachingPracticeState.js";
import { executeTeachingPracticeTool } from "./teachingPracticeTools.js";

describe("teaching handoff and plan metadata", () => {
  it("moves to the teacher after probe_done and exposes the plan once plan_init runs", () => {
    const store = new TeachingPracticeSessionStore(() => 1);
    resolveTeachingPracticeTurn({
      conversationId: "c1",
      latestUserMessage: "/teaching backprop",
      store,
    });
    const done = executeTeachingPracticeTool({
      conversationId: "c1",
      toolName: "probe_done",
      input: { assessment: { strands: [{ strand: "derivatives", assessment: "solid" }] } },
      store,
    });
    assert.equal(done.ok, true, done.error);
    assert.equal(store.get("c1")?.teachingPhase, "teacher", "the handoff runs on this state");

    const plan = executeTeachingPracticeTool({
      conversationId: "c1",
      toolName: "plan_init",
      input: { mermaid: "graph TD\n  derivative[Derivatives] --> chain-rule[Chain rule]" },
      store,
    });
    assert.equal(plan.ok, true, plan.error);

    const metadata = toTeachingPracticeMetadata(store.get("c1")!);
    assert.equal(metadata.phase, "teacher");
    assert.deepEqual(
      metadata.plan?.nodes.map((node) => node.id),
      ["derivative", "chain-rule"]
    );
    assert.deepEqual(metadata.visitedPlanNodeIds, []);
    assert.equal(TeachingPracticeMetadataSchema.safeParse(metadata).success, true);
  });
});
