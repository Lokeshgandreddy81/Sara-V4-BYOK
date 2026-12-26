import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isExplicitPracticeAdvanceMessage,
  parseExerciseCommand,
  parseTeachingPracticeSlashCommand,
  resolveSideTurn,
  resolveTeachingPracticeTurn,
} from "./slashCommands.js";
import { TeachingPracticeSessionStore } from "./teachingPracticeState.js";
import { executeTeachingPracticeTool } from "./teachingPracticeTools.js";

describe("slash commands and lesson turns", () => {
  it("parses /teaching and /practice with optional topics and ignores unrelated commands", () => {
    assert.deepEqual(parseTeachingPracticeSlashCommand("/teaching Backpropagation"), {
      command: "teaching",
      mode: "teaching",
      topic: "Backpropagation",
      rawInput: "/teaching Backpropagation",
    });

    assert.deepEqual(parseTeachingPracticeSlashCommand("  /PRACTICE   SQL window functions  "), {
      command: "practice",
      mode: "practice",
      topic: "SQL window functions",
      rawInput: "  /PRACTICE   SQL window functions  ",
    });

    assert.deepEqual(parseTeachingPracticeSlashCommand("/teaching"), {
      command: "teaching",
      mode: "teaching",
      topic: "",
      rawInput: "/teaching",
    });

    assert.equal(parseTeachingPracticeSlashCommand("/teaching-extra topic"), null);
    assert.equal(parseTeachingPracticeSlashCommand("/plan build an API"), null);
    assert.equal(parseTeachingPracticeSlashCommand("Explain /teaching to me"), null);
  });

  it("starts /teaching in prober phase, then switches to teacher after probe_done", () => {
    const store = new TeachingPracticeSessionStore(() => 100);

    const turn1 = resolveTeachingPracticeTurn({
      conversationId: "conv-s1",
      latestUserMessage: "/teaching Transformer attention",
      store,
    });
    assert.equal(turn1.active, true);
    assert.equal(turn1.activeAgent, "prober");
    assert.equal(turn1.metadata?.mode, "teaching");
    assert.equal(turn1.metadata?.phase, "prober");
    assert.equal(turn1.metadata?.topic, "Transformer attention");

    const doneRes = executeTeachingPracticeTool({
      conversationId: "conv-s1",
      toolName: "probe_done",
      input: { assessment: { strands: [{ strand: "dot-product", assessment: "solid" }] } },
      store,
    });
    assert.equal(doneRes.ok, true);

    const turn2 = resolveTeachingPracticeTurn({
      conversationId: "conv-s1",
      latestUserMessage: "Ready to learn scaled dot-product attention",
      store,
    });
    assert.equal(turn2.active, true);
    assert.equal(turn2.activeAgent, "teacher");
    assert.equal(turn2.metadata?.mode, "teaching");
    assert.equal(turn2.metadata?.phase, "teacher");
  });

  it("starts /practice in practice mode and enforces conclude pause until explicit advance", () => {
    const store = new TeachingPracticeSessionStore(() => 200);

    const turn1 = resolveTeachingPracticeTurn({
      conversationId: "conv-s2",
      latestUserMessage: "/practice Dynamic programming",
      store,
    });
    assert.equal(turn1.active, true);
    assert.equal(turn1.activeAgent, "practice");
    assert.equal(turn1.metadata?.mode, "practice");
    assert.equal(turn1.metadata?.phase, undefined);
    assert.equal(turn1.metadata?.concludePaused, false);

    executeTeachingPracticeTool({
      conversationId: "conv-s2",
      toolName: "problem",
      input: {
        statement: "Write the recurrence for Fibonacci.",
        mode: "recall",
        modelSolution: "F(n) = F(n-1) + F(n-2), F(0)=0, F(1)=1.",
      },
      store,
    });
    executeTeachingPracticeTool({
      conversationId: "conv-s2",
      toolName: "conclude",
      input: {
        outcome: "solved",
        verdict: "Correct recurrence.",
        rung: "R2",
        missClass: null,
        retest: false,
      },
      store,
    });

    const followUp = resolveTeachingPracticeTurn({
      conversationId: "conv-s2",
      latestUserMessage: "Why is F(0) = 0 instead of 1?",
      store,
    });
    assert.equal(followUp.state.concludePaused, true);
    assert.equal(followUp.metadata?.concludePaused, true);

    assert.equal(isExplicitPracticeAdvanceMessage("Next problem"), true);
    assert.equal(isExplicitPracticeAdvanceMessage("Continue"), true);
    assert.equal(isExplicitPracticeAdvanceMessage("Why is F(0) = 0?"), false);

    const advanceTurn = resolveTeachingPracticeTurn({
      conversationId: "conv-s2",
      latestUserMessage: "Next problem",
      store,
    });
    assert.equal(advanceTurn.state.concludePaused, false);
    assert.equal(advanceTurn.metadata?.concludePaused, false);
  });

  it("leaves default conversations untouched when no slash command or mode is active", () => {
    const store = new TeachingPracticeSessionStore(() => 300);
    const turn = resolveTeachingPracticeTurn({
      conversationId: "conv-default",
      latestUserMessage: "What is the weather in Hyderabad?",
      store,
    });
    assert.equal(turn.active, false);
    assert.equal(turn.activeAgent, null);
    assert.equal(turn.metadata, undefined);
  });

  it("confirms an explicit exit with default-mode metadata", () => {
    const store = new TeachingPracticeSessionStore();
    const conversationId = "conv-exit";
    resolveTeachingPracticeTurn({ conversationId, latestUserMessage: "/teaching stacks", store });
    const exited = resolveTeachingPracticeTurn({
      conversationId,
      latestUserMessage: "thanks",
      requestedMode: "default",
      store,
    });
    assert.equal(exited.active, false);
    assert.equal(exited.metadata?.mode, "default");
  });

  it("parses the exercise commands with an optional topic and ignores everything else", () => {
    for (const mode of ["flashcards", "coding", "debug", "teachback", "sql"] as const) {
      assert.deepEqual(parseExerciseCommand(`/${mode} Merge Intervals`), {
        mode,
        topic: "Merge Intervals",
      });
      assert.deepEqual(parseExerciseCommand(`  /${mode.toUpperCase()}  `), {
        mode,
        topic: undefined,
      });
      assert.equal(parseExerciseCommand(`/${mode}-extra topic`), null);
      assert.equal(parseExerciseCommand(`try /${mode} later`), null);
    }
    assert.equal(parseExerciseCommand("/teaching stacks"), null);
  });
});

describe("/side pane integration & isolation", () => {
  it("activates only on explicit requestedMode === 'side' (not inline /side text)", () => {
    const inlineAttempt = resolveSideTurn({
      conversationId: "conv-inline-side",
      latestUserMessage: "/side Why does this recurrence run in O(n)?",
    });
    assert.equal(inlineAttempt.active, false);
    assert.deepEqual(inlineAttempt.modelTurns, []);
  });

  it("preserves active /teaching and /practice state without mutating store", () => {
    const tpStore = new TeachingPracticeSessionStore();
    const convId = "conv-side-isolation-1";

    const practiceStart = resolveTeachingPracticeTurn({
      conversationId: convId,
      latestUserMessage: "/practice Dynamic Programming",
      store: tpStore,
    });
    assert.equal(practiceStart.active, true);
    assert.equal(practiceStart.state.mode, "practice");

    const beforeSnapshot = structuredClone(tpStore.get(convId));
    assert.ok(beforeSnapshot);

    const sideTurn = resolveSideTurn({
      conversationId: convId,
      latestUserMessage: "What does overlapping subproblem mean?",
      requestedMode: "side",
      originMode: "practice",
      history: [
        { role: "assistant", content: "Solve coin change. modelSolution: dp[i] = min(...)" },
      ],
      activeSessionSnapshot: {
        mode: "practice",
        topic: "Dynamic Programming",
        referenceSolution: "secret-dp-code",
      },
      now: "2026-12-17T14:00:00.000Z",
    });

    assert.equal(sideTurn.active, true);
    assert.equal(sideTurn.mutatesActivePipelineState, false);
    assert.deepEqual(sideTurn.tools, []);
    assert.equal(sideTurn.metadata?.mode, "side");
    assert.equal(sideTurn.metadata?.originMode, "practice");
    assert.equal(sideTurn.metadata?.redactedHiddenSolutions, true);
    assert.ok(!sideTurn.userPrompt?.includes("dp[i] = min(...)"));
    assert.ok(!sideTurn.userPrompt?.includes("secret-dp-code"));

    // Verify TeachingPracticeSessionStore was NOT mutated
    const afterSnapshot = tpStore.get(convId);
    assert.deepEqual(afterSnapshot, beforeSnapshot);
  });
});
