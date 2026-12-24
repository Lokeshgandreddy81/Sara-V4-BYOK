import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { TeachingPracticeMetadataSchema } from "@charan-interiors/contracts";
import {
  TeachingPracticeSessionStore,
  toTeachingPracticeMetadata,
} from "./teachingPracticeState.js";
import {
  executeTeachingPracticeTool,
  getTeachingPracticeToolDefinitions,
  parseMermaidPlan,
  withoutAnswerKeyPayload,
} from "./teachingPracticeTools.js";

describe("teachingPracticeTools", () => {
  it("scopes tool registries strictly by agent phase", () => {
    assert.deepEqual(
      getTeachingPracticeToolDefinitions("prober").map((t) => t.name),
      ["probe", "recall", "probe_done"]
    );
    assert.deepEqual(
      getTeachingPracticeToolDefinitions("teacher").map((t) => t.name),
      ["plan_init", "quiz", "explain"]
    );
    assert.deepEqual(
      getTeachingPracticeToolDefinitions("practice").map((t) => t.name),
      ["problem", "conclude"]
    );
  });

  it("parses valid Mermaid DAGs and rejects invalid slugs, self-loops, and cycles", () => {
    const valid = parseMermaidPlan(`
\`\`\`mermaid
graph TD
  chain-rule[Chain Rule] --> backprop[Backpropagation]
  backprop --> vanishing_grad["Vanishing Gradients"]
\`\`\`
`);
    assert.equal(valid.ok, true);
    if (valid.ok) {
      assert.equal(valid.tree.nodes.length, 3);
      assert.equal(valid.tree.edges.length, 2);
      assert.equal(valid.tree.nodes[0]?.id, "chain-rule");
      assert.equal(valid.tree.nodes[2]?.title, "Vanishing Gradients");
    }

    const badSlug = parseMermaidPlan("graph TD\n  BadSlug[Bad] --> ok[OK]");
    assert.equal(badSlug.ok, false);
    if (!badSlug.ok) assert.match(badSlug.error, /Invalid node slug/i);

    const selfLoop = parseMermaidPlan("flowchart LR\n  a[A] --> a");
    assert.equal(selfLoop.ok, false);
    if (!selfLoop.ok) assert.match(selfLoop.error, /Self-loop/i);

    const cycle = parseMermaidPlan("graph TD\n  a[A] --> b[B]\n  b --> c[C]\n  c --> a");
    assert.equal(cycle.ok, false);
    if (!cycle.ok) assert.match(cycle.error, /Cycle detected/i);
  });

  it("enforces prober -> teacher transition and validates quiz/explain against active plan_init tree", () => {
    const store = new TeachingPracticeSessionStore(() => 10_000);
    store.enterTeachingMode("conv-t1", "Backprop");

    // Teacher tool blocked in prober phase
    const blockedPlan = executeTeachingPracticeTool({
      conversationId: "conv-t1",
      toolName: "plan_init",
      input: { mermaid: "graph TD\n  a[A] --> b[B]" },
      store,
    });
    assert.equal(blockedPlan.ok, false);
    assert.match(blockedPlan.error ?? "", /disallowed in phase "prober"/i);

    // Probe rejects options with `description`
    const badProbe = executeTeachingPracticeTool({
      conversationId: "conv-t1",
      toolName: "probe",
      input: {
        question: "What is the derivative of x^2?",
        options: [{ label: "2x", description: "leaks answer" }, { label: "x" }],
        explanation: "Power rule",
        correctAnswer: "2x",
      },
      store,
    });
    assert.equal(badProbe.ok, false);

    // Valid probe opens a question and terminates turn
    const goodProbe = executeTeachingPracticeTool({
      conversationId: "conv-t1",
      toolName: "probe",
      input: {
        question: "What is the derivative of x^2?",
        options: [{ label: "2x" }, { label: "x" }],
        explanation: "Power rule",
        correctAnswer: "2x",
      },
      store,
    });
    assert.equal(goodProbe.ok, true);
    assert.equal(goodProbe.terminateTurn, true);
    assert.equal(goodProbe.details?.["needsReveal"], false);

    // probe_done refused while question is open
    const blockedDone = executeTeachingPracticeTool({
      conversationId: "conv-t1",
      toolName: "probe_done",
      input: { assessment: { strands: [{ strand: "calc", assessment: "solid" }] } },
      store,
    });
    assert.equal(blockedDone.ok, false);

    // Learner answers -> probe_done succeeds and transitions to teacher
    store.markQuestionAnswered("conv-t1");
    const done = executeTeachingPracticeTool({
      conversationId: "conv-t1",
      toolName: "probe_done",
      input: { assessment: { strands: [{ strand: "calc", assessment: "solid" }] } },
      store,
    });
    assert.equal(done.ok, true);
    assert.equal(done.terminateTurn, true);
    assert.equal(store.get("conv-t1")?.teachingPhase, "teacher");

    // Quiz without plan_init fails
    const noPlanQuiz = executeTeachingPracticeTool({
      conversationId: "conv-t1",
      toolName: "quiz",
      input: {
        role: "predict",
        nodeId: "chain-rule",
        question: "Predict what happens",
        options: [{ label: "A" }, { label: "B" }],
        explanation: "Because A",
        correctAnswer: "A",
      },
      store,
    });
    assert.equal(noPlanQuiz.ok, false);
    assert.match(noPlanQuiz.error ?? "", /plan_init/i);

    // plan_init succeeds and does not terminate turn
    const planRes = executeTeachingPracticeTool({
      conversationId: "conv-t1",
      toolName: "plan_init",
      input: { mermaid: "graph TD\n  chain-rule[Chain Rule] --> backprop[Backprop]" },
      store,
    });
    assert.equal(planRes.ok, true);
    assert.equal(planRes.terminateTurn, false);

    // Unknown nodeId rejected
    const badNodeQuiz = executeTeachingPracticeTool({
      conversationId: "conv-t1",
      toolName: "quiz",
      input: {
        role: "check",
        nodeId: "nonexistent",
        question: "Check",
        options: [{ label: "A" }, { label: "B" }],
        explanation: "Because A",
        correctAnswer: "A",
      },
      store,
    });
    assert.equal(badNodeQuiz.ok, false);
    assert.match(badNodeQuiz.error ?? "", /Unknown nodeId/i);

    // predict arrives open (needsReveal = false); check collapses (needsReveal = true)
    const predictQuiz = executeTeachingPracticeTool({
      conversationId: "conv-t1",
      toolName: "quiz",
      input: {
        role: "predict",
        nodeId: "chain-rule",
        question: "Predict",
        options: JSON.stringify([{ label: "A" }, { label: "B" }]),
        explanation: "Because A",
        correctAnswer: "A",
      },
      store,
    });
    assert.equal(predictQuiz.ok, true);
    assert.equal(predictQuiz.details?.["needsReveal"], false);

    const checkExplain = executeTeachingPracticeTool({
      conversationId: "conv-t1",
      toolName: "explain",
      input: {
        role: "check",
        nodeId: "backprop",
        question: "Explain backprop in your own words",
        correctAnswer: "Reverse-mode autodiff applying the chain rule from loss to weights.",
      },
      store,
    });
    assert.equal(checkExplain.ok, true);
    assert.equal(checkExplain.details?.["needsReveal"], true);
  });

  it("hides modelSolution in problem card and reveals it verbatim in conclude with pause", () => {
    const store = new TeachingPracticeSessionStore(() => 20_000);
    store.enterPracticeMode("conv-p1", "Graphs");

    // Teaching tools are disallowed in practice mode
    const blockedQuiz = executeTeachingPracticeTool({
      conversationId: "conv-p1",
      toolName: "quiz",
      input: {},
      store,
    });
    assert.equal(blockedQuiz.ok, false);
    assert.match(blockedQuiz.error ?? "", /disallowed in phase "practice"/i);

    // Pose problem
    const posed = executeTeachingPracticeTool({
      conversationId: "conv-p1",
      toolName: "problem",
      input: {
        statement: "Find the shortest path in an unweighted graph.",
        mode: "recall",
        target: ["bfs"],
        modelSolution: "Run BFS from the source tracking distance[v] = distance[u] + 1.",
      },
      store,
    });
    assert.equal(posed.ok, true);
    assert.equal(posed.terminateTurn, true);
    const problemCard = posed.details?.["card"] as Record<string, unknown> | undefined;
    assert.equal(problemCard?.["kind"], "problem");
    assert.equal(
      "modelSolution" in (problemCard ?? {}),
      false,
      "modelSolution must stay hidden from learner UI until conclude"
    );

    // Conclude reveals modelSolution verbatim and pauses
    const concluded = executeTeachingPracticeTool({
      conversationId: "conv-p1",
      toolName: "conclude",
      input: {
        outcome: "solved",
        verdict: "Exact BFS formulation.",
        rung: "R3",
        missClass: null,
        retest: false,
      },
      store,
    });
    assert.equal(concluded.ok, true);
    assert.equal(concluded.terminateTurn, false);
    const concludeCard = concluded.details?.["card"] as Record<string, unknown> | undefined;
    assert.equal(
      concludeCard?.["modelSolution"],
      "Run BFS from the source tracking distance[v] = distance[u] + 1."
    );
    assert.equal(concludeCard?.["paused"], true);

    // Next problem refused while paused
    const pausedBlock = executeTeachingPracticeTool({
      conversationId: "conv-p1",
      toolName: "problem",
      input: {
        statement: "Another problem",
        mode: "composition",
        modelSolution: "Solution 2",
      },
      store,
    });
    assert.equal(pausedBlock.ok, false);
  });
  it("exposes the posed question to the learner without its answer or explanation", () => {
    const store = new TeachingPracticeSessionStore(() => 1000);
    store.enterTeachingMode("conv-open-q", "derivatives");
    const posed = executeTeachingPracticeTool({
      conversationId: "conv-open-q",
      toolName: "probe",
      input: {
        question: "What is the derivative of x^2?",
        options: [{ label: "2x" }, { label: "x" }],
        explanation: "Power rule: bring the exponent down.",
        correctAnswer: "2x",
      },
      store,
    });
    assert.equal(posed.ok, true);

    const state = store.get("conv-open-q");
    assert.equal(state?.openQuestion?.correctAnswer, "2x", "server keeps the answer for grading");

    const metadata = toTeachingPracticeMetadata(state!);
    assert.equal(metadata.openQuestion?.kind, "probe");
    assert.equal(metadata.openQuestion?.question, "What is the derivative of x^2?");
    const serialized = JSON.stringify(metadata);
    assert.doesNotMatch(serialized, /correctAnswer|Power rule/);
    assert.equal(TeachingPracticeMetadataSchema.safeParse(metadata).success, true);

    store.markQuestionAnswered("conv-open-q");
    assert.equal(store.get("conv-open-q")?.openQuestion, undefined);
    assert.equal(toTeachingPracticeMetadata(store.get("conv-open-q")!).openQuestion, undefined);
  });

  it("exposes activeProblem without modelSolution and reveals it in lastConcludedProblem after conclude", () => {
    const store = new TeachingPracticeSessionStore(() => 2000);
    store.enterPracticeMode("conv-practice-meta", "Dynamic Programming");

    const secretSolution = "Use bottom-up DP where dp[i] = min(dp[i-c] + 1) for each coin c.";
    const posed = executeTeachingPracticeTool({
      conversationId: "conv-practice-meta",
      toolName: "problem",
      input: {
        statement: "Compute the minimum number of coins to make amount A.",
        mode: "composition",
        target: ["dp", "coin-change"],
        modelSolution: secretSolution,
      },
      store,
    });
    assert.equal(posed.ok, true);

    const activeState = store.get("conv-practice-meta")!;
    assert.equal(activeState.activeProblem?.modelSolution, secretSolution);

    const activeMetadata = toTeachingPracticeMetadata(activeState);
    assert.equal(activeMetadata.activeProblem?.id, activeState.activeProblem?.id);
    assert.equal(
      activeMetadata.activeProblem?.statement,
      "Compute the minimum number of coins to make amount A."
    );
    assert.equal(activeMetadata.activeProblem?.mode, "composition");
    assert.deepEqual(activeMetadata.activeProblem?.target, ["dp", "coin-change"]);
    assert.equal(activeMetadata.lastConcludedProblem, undefined);
    const activeSerialized = JSON.stringify(activeMetadata);
    assert.doesNotMatch(activeSerialized, /modelSolution|bottom-up DP/);
    assert.equal(TeachingPracticeMetadataSchema.safeParse(activeMetadata).success, true);

    // Strict schema rejects any leaked modelSolution on activeProblem
    const leaked = {
      ...activeMetadata,
      activeProblem: {
        ...activeMetadata.activeProblem!,
        modelSolution: secretSolution,
      },
    };
    assert.equal(TeachingPracticeMetadataSchema.safeParse(leaked).success, false);

    // Conclude moves the problem to lastConcludedProblem with modelSolution revealed
    const concluded = executeTeachingPracticeTool({
      conversationId: "conv-practice-meta",
      toolName: "conclude",
      input: {
        outcome: "solvedWithHints",
        verdict: "Right recurrence after a hint on base case.",
        rung: "R2",
        missClass: "cue",
        retest: true,
      },
      store,
    });
    assert.equal(concluded.ok, true);

    const concludedMetadata = toTeachingPracticeMetadata(store.get("conv-practice-meta")!);
    assert.equal(concludedMetadata.activeProblem, undefined);
    assert.equal(concludedMetadata.concludePaused, true);
    assert.equal(concludedMetadata.lastConcludedProblem?.modelSolution, secretSolution);
    assert.equal(concludedMetadata.lastConcludedProblem?.outcome, "solvedWithHints");
    assert.equal(TeachingPracticeMetadataSchema.safeParse(concludedMetadata).success, true);
  });

  it("keeps the answer key out of the live tool activity row", () => {
    const store = new TeachingPracticeSessionStore(() => 1000);
    store.enterTeachingMode("conv-activity", "derivatives");
    const input = {
      question: "What is the derivative of x^2?",
      options: [{ label: "2x" }, { label: "x" }],
      explanation: "Power rule",
      correctAnswer: "2x",
    };
    const result = executeTeachingPracticeTool({
      conversationId: "conv-activity",
      toolName: "probe",
      input,
      store,
    });
    assert.equal(result.ok, true);
    // The event as the provider tool loop emits it: input and result previews attached.
    const emitted = {
      id: "call-1",
      agentId: "lead",
      toolName: "probe",
      status: "completed" as const,
      summary: "Completed probe",
      input: JSON.stringify(input, null, 2).slice(0, 400),
      output: JSON.stringify(result).slice(0, 800),
    };
    assert.ok(emitted.input.includes("Power rule"), "fixture must carry the key to prove the fix");

    const shown = JSON.stringify(withoutAnswerKeyPayload(emitted));
    assert.ok(!shown.includes("Power rule"));
    assert.ok(!shown.includes("correctAnswer"));
    assert.ok(shown.includes("Completed probe"));

    const otherTool = { ...emitted, toolName: "web_search", input: "{}", output: "results" };
    assert.deepEqual(withoutAnswerKeyPayload(otherTool), otherTool);
  });
});
