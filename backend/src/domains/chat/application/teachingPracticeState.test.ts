import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  TeachingPracticeSessionStore,
  getActivePromptAgent,
  toTeachingPracticeMetadata,
} from "./teachingPracticeState.js";

describe("TeachingPracticeSessionStore", () => {
  it("starts teaching mode in prober phase and transitions to teacher ONLY on successful probe_done", () => {
    let now = 1_000;
    const store = new TeachingPracticeSessionStore(() => ++now);

    const teaching = store.enterTeachingMode("conv-1", "Backpropagation");
    assert.equal(teaching.mode, "teaching");
    assert.equal(teaching.teachingPhase, "prober");
    assert.equal(teaching.probeDone, false);
    assert.equal(getActivePromptAgent(teaching), "prober");

    // Failed probe_done result does NOT advance phase
    const failed = store.recordProbeDone(
      "conv-1",
      { strands: [{ strand: "chain-rule", assessment: "solid" }] },
      false
    );
    assert.equal(failed.ok, false);
    assert.equal(failed.state.teachingPhase, "prober");
    assert.equal(failed.state.probeDone, false);

    // Open question blocks probe_done
    store.markQuestionOpened("conv-1");
    const blockedByOpen = store.recordProbeDone(
      "conv-1",
      { strands: [{ strand: "chain-rule", assessment: "solid" }] },
      true
    );
    assert.equal(blockedByOpen.ok, false);
    assert.match(blockedByOpen.error ?? "", /question is still open/i);
    assert.equal(blockedByOpen.state.teachingPhase, "prober");

    // Answering the open question allows probe_done to succeed
    store.markQuestionAnswered("conv-1");
    const succeeded = store.recordProbeDone(
      "conv-1",
      { strands: [{ strand: "chain-rule", assessment: "solid" }], summary: "Ready" },
      true
    );
    assert.equal(succeeded.ok, true);
    assert.equal(succeeded.state.teachingPhase, "teacher");
    assert.equal(succeeded.state.probeDone, true);
    assert.equal(getActivePromptAgent(succeeded.state), "teacher");

    // Second probe_done is refused
    const duplicate = store.recordProbeDone(
      "conv-1",
      { strands: [{ strand: "chain-rule", assessment: "solid" }] },
      true
    );
    assert.equal(duplicate.ok, false);
    assert.match(duplicate.error ?? "", /already concluded/i);
  });

  it("validates plan_init and visited plan nodes only in teacher phase", () => {
    const store = new TeachingPracticeSessionStore(() => 2_000);
    store.enterTeachingMode("conv-2", "Rust ownership");

    const earlyPlan = store.setPlanTree("conv-2", {
      nodes: [{ id: "ownership", title: "Ownership" }],
      edges: [],
    });
    assert.equal(earlyPlan.ok, false);

    store.recordProbeDone(
      "conv-2",
      { strands: [{ strand: "memory", assessment: "familiar" }] },
      true
    );

    const setPlan = store.setPlanTree("conv-2", {
      nodes: [
        { id: "ownership", title: "Ownership" },
        { id: "borrowing", title: "Borrowing" },
      ],
      edges: [{ from: "ownership", to: "borrowing" }],
    });
    assert.equal(setPlan.ok, true);
    assert.equal(setPlan.state.planTree?.nodes.length, 2);

    const badNode = store.markPlanNodeVisited("conv-2", "lifetimes");
    assert.equal(badNode.ok, false);
    assert.match(badNode.error ?? "", /Unknown nodeId/);

    const goodNode = store.markPlanNodeVisited("conv-2", "ownership");
    assert.equal(goodNode.ok, true);
    assert.equal(goodNode.state.currentPlanNodeId, "ownership");
    assert.deepEqual(goodNode.state.visitedPlanNodeIds, ["ownership"]);

    // Wholesale plan replacement drops stale node IDs
    const replaced = store.setPlanTree("conv-2", {
      nodes: [{ id: "borrowing", title: "Borrowing" }],
      edges: [],
    });
    assert.equal(replaced.ok, true);
    assert.equal(replaced.state.currentPlanNodeId, undefined);
    assert.deepEqual(replaced.state.visitedPlanNodeIds, []);
  });

  it("enforces single active problem and post-conclude pause in practice mode", () => {
    let now = 5_000;
    const store = new TeachingPracticeSessionStore(() => ++now);

    const practice = store.enterPracticeMode("conv-3", "Dynamic programming");
    assert.equal(practice.mode, "practice");
    assert.equal(getActivePromptAgent(practice), "practice");

    // Cannot conclude with no active problem
    const earlyConclude = store.concludePracticeProblem("conv-3", {
      outcome: "solved",
      verdict: "Correct.",
      rung: "R3",
      missClass: null,
      retest: false,
    });
    assert.equal(earlyConclude.ok, false);

    // Pose first problem
    const posed = store.posePracticeProblem("conv-3", {
      id: "prob-1",
      statement: "Compute the minimum coin count for amount S.",
      mode: "composition",
      target: ["dp-transition"],
      modelSolution: "dp[0] = 0; dp[a] = min(dp[a - c] + 1).",
    });
    assert.equal(posed.ok, true);
    assert.equal(posed.state.activeProblem?.id, "prob-1");

    // Refuses posing a second problem while one is active
    const doublePose = store.posePracticeProblem("conv-3", {
      id: "prob-2",
      statement: "Second problem",
      mode: "recall",
      modelSolution: "Answer",
    });
    assert.equal(doublePose.ok, false);
    assert.match(doublePose.error ?? "", /already active/i);

    // Conclude reveals committed modelSolution verbatim and sets concludePaused = true
    const concluded = store.concludePracticeProblem("conv-3", {
      outcome: "solved",
      verdict: "Clean recurrence and base case.",
      rung: "R4",
      missClass: null,
      retest: false,
    });
    assert.equal(concluded.ok, true);
    assert.equal(concluded.concluded?.modelSolution, "dp[0] = 0; dp[a] = min(dp[a - c] + 1).");
    assert.equal(concluded.state.activeProblem, null);
    assert.equal(concluded.state.concludePaused, true);

    // Next problem is blocked while paused
    const blockedNext = store.posePracticeProblem("conv-3", {
      id: "prob-2",
      statement: "Next problem",
      mode: "discrimination",
      modelSolution: "Next solution",
    });
    assert.equal(blockedNext.ok, false);
    assert.match(blockedNext.error ?? "", /Wait for the learner/i);

    // Clearing conclude pause allows posing next problem and clears lastConcludedProblem
    store.clearConcludePause("conv-3");
    const allowedNext = store.posePracticeProblem("conv-3", {
      id: "prob-2",
      statement: "Next problem",
      mode: "discrimination",
      modelSolution: "Next solution",
    });
    assert.equal(allowedNext.ok, true);
    assert.equal(allowedNext.state.activeProblem?.id, "prob-2");
    assert.equal(allowedNext.state.lastConcludedProblem, null);
  });

  it("cleanly switches between /teaching and /practice without leaking state", () => {
    const store = new TeachingPracticeSessionStore(() => 9_000);
    store.enterTeachingMode("conv-4", "SQL joins");
    store.recordProbeDone("conv-4", { strands: [{ strand: "tables", assessment: "ok" }] }, true);
    store.setPlanTree("conv-4", {
      nodes: [{ id: "inner-join", title: "Inner Join" }],
      edges: [],
    });
    store.markPlanNodeVisited("conv-4", "inner-join");

    const switchedToPractice = store.enterPracticeMode("conv-4", "SQL joins");
    assert.equal(switchedToPractice.mode, "practice");
    assert.equal(switchedToPractice.planTree, undefined);
    assert.equal(switchedToPractice.currentPlanNodeId, undefined);
    assert.deepEqual(switchedToPractice.visitedPlanNodeIds, []);
    assert.equal(switchedToPractice.probeDone, false);

    const practiceMeta = toTeachingPracticeMetadata(switchedToPractice);
    assert.equal(practiceMeta.mode, "practice");
    assert.equal(practiceMeta.phase, undefined);
    assert.equal(practiceMeta.concludePaused, false);

    store.posePracticeProblem("conv-4", {
      id: "p1",
      statement: "Write an INNER JOIN",
      mode: "recall",
      modelSolution: "SELECT * FROM a INNER JOIN b ON a.id = b.a_id;",
    });
    store.concludePracticeProblem("conv-4", {
      outcome: "solved",
      verdict: "Good",
      rung: "R2",
      missClass: null,
      retest: false,
    });

    const switchedToTeaching = store.enterTeachingMode("conv-4", "SQL indexes");
    assert.equal(switchedToTeaching.mode, "teaching");
    assert.equal(switchedToTeaching.teachingPhase, "prober");
    assert.equal(switchedToTeaching.activeProblem, null);
    assert.equal(switchedToTeaching.concludePaused, false);
    assert.equal(switchedToTeaching.lastConcludedProblem, null);

    const teachingMeta = toTeachingPracticeMetadata(switchedToTeaching);
    assert.equal(teachingMeta.mode, "teaching");
    assert.equal(teachingMeta.phase, "prober");
    assert.equal(teachingMeta.topic, "SQL indexes");
  });
});
