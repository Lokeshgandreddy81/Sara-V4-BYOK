import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isExplicitPracticeAdvanceMessage,
  parseCodingSlashCommand,
  parseFlashcardsSlashCommand,
  parseNotesSlashCommand,
  parseSideSlashCommand,
  parseTeachingPracticeSlashCommand,
  resolveCodingTurn,
  resolveFlashcardsTurn,
  resolveDrawTurn,
  resolveNotesTurn,
  resolveSideTurn,
  resolveTeachingPracticeTurn,
} from "./slashCommands.js";
import { CodingChallengeStore } from "./codingChallengesTools.js";
import { FlashcardsStore } from "./flashcardsStore.js";
import { SessionNotesStore } from "./sessionNotesStore.js";
import { TeachingPracticeSessionStore } from "./teachingPracticeState.js";
import { executeTeachingPracticeTool } from "./teachingPracticeTools.js";

describe("slashCommands & teaching/practice/flashcards turn resolution", () => {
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

  it("starts /teaching in prober phase with prober prompt and prober tools, then switches to teacher after probe_done", () => {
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
    assert.deepEqual(
      turn1.tools.map((t) => t.name),
      ["probe", "recall", "probe_done"]
    );
    assert.ok(turn1.systemPrompt && turn1.systemPrompt.length > 500);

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
    assert.deepEqual(
      turn2.tools.map((t) => t.name),
      ["plan_init", "quiz", "explain"]
    );
  });

  it("starts /practice in practice mode without system-prompt.md and enforces conclude pause until explicit advance", () => {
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
    assert.deepEqual(
      turn1.tools.map((t) => t.name),
      ["problem", "conclude"]
    );
    assert.ok(turn1.systemPrompt);
    assert.equal(turn1.systemPrompt.includes("probe_done"), false);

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
    assert.deepEqual(turn.tools, []);
  });

  it("parses /flashcards and resolves flashcards turn without activating teaching/practice", () => {
    assert.deepEqual(parseFlashcardsSlashCommand("/flashcards ACID transactions"), {
      command: "flashcards",
      mode: "flashcards",
      topic: "ACID transactions",
      rawInput: "/flashcards ACID transactions",
    });
    assert.deepEqual(parseFlashcardsSlashCommand("  /FLASHCARDS "), {
      command: "flashcards",
      mode: "flashcards",
      topic: "",
      rawInput: "  /FLASHCARDS ",
    });
    assert.equal(parseFlashcardsSlashCommand("/flashcards-extra topic"), null);
    assert.equal(parseFlashcardsSlashCommand("make /flashcards for me"), null);

    const fcStore = new FlashcardsStore();
    const tpStore = new TeachingPracticeSessionStore(() => 400);

    const fcTurn = resolveFlashcardsTurn({
      conversationId: "conv-fc-1",
      ownerId: "user-1",
      latestUserMessage: "/flashcards Database isolation levels",
      store: fcStore,
    });
    assert.equal(fcTurn.active, true);
    assert.equal(fcTurn.metadata?.mode, "flashcards");
    assert.equal(fcTurn.metadata?.topic, "Database isolation levels");
    assert.deepEqual(
      fcTurn.tools.map((t) => t.name),
      ["generate_flashcards", "review_flashcard"]
    );
    assert.ok(fcTurn.systemPrompt?.includes("PURPOSE: DESIGN RETRIEVAL TASKS"));
    assert.ok(fcTurn.systemPrompt?.includes("Database isolation levels"));

    const tpTurn = resolveTeachingPracticeTurn({
      conversationId: "conv-fc-1",
      latestUserMessage: "/flashcards Database isolation levels",
      requestedMode: "flashcards",
      store: tpStore,
    });
    assert.equal(tpTurn.active, false);
    assert.equal(tpTurn.activeAgent, null);

    const deck = fcStore.createDeck({
      ownerId: "user-1",
      conversationId: "conv-fc-1",
      title: "Isolation Deck",
      topic: "Database isolation levels",
    });
    fcStore.upsertCards(deck.id, [
      { front: "What anomaly does Repeatable Read prevent?", back: "Non-repeatable reads." },
    ]);

    const fcFollowUp = resolveFlashcardsTurn({
      conversationId: "conv-fc-1",
      ownerId: "user-1",
      latestUserMessage: "Add two more cards on phantom reads",
      requestedMode: "flashcards",
      store: fcStore,
    });
    assert.equal(fcFollowUp.active, true);
    assert.equal(fcFollowUp.metadata?.deckId, deck.id);
    assert.equal(fcFollowUp.metadata?.deckTitle, "Isolation Deck");
    assert.equal(fcFollowUp.metadata?.dueCount, 1);
    assert.equal(fcFollowUp.metadata?.totalCards, 1);
  });

  it("parses /coding and resolves coding turn without activating teaching/practice or flashcards", () => {
    assert.deepEqual(parseCodingSlashCommand("/coding Binary Search in TypeScript"), {
      command: "coding",
      topic: "Binary Search in TypeScript",
    });
    assert.deepEqual(parseCodingSlashCommand("  /CODING  "), {
      command: "coding",
    });
    assert.equal(parseCodingSlashCommand("/coding-extra topic"), null);
    assert.equal(parseCodingSlashCommand("try /coding later"), null);

    const codingStore = new CodingChallengeStore();
    const fcStore = new FlashcardsStore();
    const tpStore = new TeachingPracticeSessionStore(() => 500);

    const codingTurn = resolveCodingTurn({
      conversationId: "conv-code-1",
      latestUserMessage: "/coding Merge Intervals",
      store: codingStore,
    });
    assert.equal(codingTurn.active, true);
    assert.equal(codingTurn.metadata?.mode, "coding");
    assert.equal(codingTurn.metadata?.topic, "Merge Intervals");
    assert.deepEqual(
      codingTurn.tools.map((t) => t.name),
      ["pose_coding_challenge", "grade_coding_submission"]
    );
    assert.ok(codingTurn.systemPrompt?.includes("Merge Intervals"));

    const tpTurn = resolveTeachingPracticeTurn({
      conversationId: "conv-code-1",
      latestUserMessage: "/coding Merge Intervals",
      requestedMode: "coding",
      store: tpStore,
    });
    assert.equal(tpTurn.active, false);

    const fcTurn = resolveFlashcardsTurn({
      conversationId: "conv-code-1",
      latestUserMessage: "/coding Merge Intervals",
      requestedMode: "coding",
      store: fcStore,
    });
    assert.equal(fcTurn.active, false);

    codingStore.saveChallenge(
      {
        id: "merge-intervals",
        title: "Merge Intervals",
        prompt: "Merge overlapping intervals.",
        language: "javascript",
        testCases: [{ id: "t1", name: "basic", assertionCode: "assertEqual(1, 1);" }],
        hints: [],
        referenceSolution: "```js\nfunction merge(x){return x;}\n```",
        createdAt: 500,
      },
      "conv-code-1"
    );

    const followUp = resolveCodingTurn({
      conversationId: "conv-code-1",
      latestUserMessage: "Here is my solution",
      requestedMode: "coding",
      store: codingStore,
    });
    assert.equal(followUp.active, true);
    assert.equal(followUp.metadata?.activeChallengeId, "merge-intervals");
    assert.equal(followUp.metadata?.language, "javascript");
    assert.equal(followUp.metadata?.totalCount, 1);
    assert.equal(followUp.metadata?.solutionRevealed, false);
  });

  it("parses /notes and resolves notes turn without activating teaching/practice, flashcards, or coding", async () => {
    assert.deepEqual(parseNotesSlashCommand("/notes Raft Consensus"), {
      command: "notes",
      topic: "Raft Consensus",
    });
    assert.deepEqual(parseNotesSlashCommand("  /NOTES  "), {
      command: "notes",
    });
    assert.equal(parseNotesSlashCommand("/notes-extra topic"), null);
    assert.equal(parseNotesSlashCommand("take /notes later"), null);

    const notesStore = new SessionNotesStore();
    const codingStore = new CodingChallengeStore();
    const fcStore = new FlashcardsStore();
    const tpStore = new TeachingPracticeSessionStore(() => 600);

    const notesTurn = resolveNotesTurn({
      conversationId: "conv-notes-1",
      latestUserMessage: "/notes Raft Consensus",
      store: notesStore,
    });
    assert.equal(notesTurn.active, true);
    assert.equal(notesTurn.metadata?.mode, "notes");
    assert.equal(notesTurn.metadata?.topic, "Raft Consensus");
    assert.deepEqual(
      notesTurn.tools.map((t) => t.name),
      ["upsert_session_note", "append_note_highlight"]
    );
    assert.ok(notesTurn.systemPrompt?.includes("Raft Consensus"));

    assert.equal(
      resolveTeachingPracticeTurn({
        conversationId: "conv-notes-1",
        latestUserMessage: "/notes Raft Consensus",
        requestedMode: "notes",
        store: tpStore,
      }).active,
      false
    );
    assert.equal(
      resolveFlashcardsTurn({
        conversationId: "conv-notes-1",
        latestUserMessage: "/notes Raft Consensus",
        requestedMode: "notes",
        store: fcStore,
      }).active,
      false
    );
    assert.equal(
      resolveCodingTurn({
        conversationId: "conv-notes-1",
        latestUserMessage: "/notes Raft Consensus",
        requestedMode: "notes",
        store: codingStore,
      }).active,
      false
    );

    const saved = await notesStore.upsertNote("conv-notes-1", {
      title: "Raft Consensus",
      content: "# Raft\n\n## Leader Election\n\nRandomized election timeouts.",
      topic: "Raft Consensus",
      highlights: [{ text: "Only one leader per term", label: "invariant" }],
    });
    assert.equal(saved.status, "saved");

    const followUp = resolveNotesTurn({
      conversationId: "conv-notes-1",
      latestUserMessage: "Add a note about log replication",
      requestedMode: "notes",
      store: notesStore,
    });
    assert.equal(followUp.active, true);
    assert.equal(followUp.metadata?.title, "Raft Consensus");
    assert.equal(followUp.metadata?.highlightCount, 1);
    assert.equal(followUp.metadata?.sectionCount, 2);
  });
});


describe("/side slash command integration & isolation", () => {
  it("parses /side [question] slash commands", () => {
    const parsed = parseSideSlashCommand("/side Why does this recurrence run in O(n)?");
    assert.ok(parsed);
    assert.equal(parsed.command, "side");
    assert.equal(parsed.mode, "side");
    assert.equal(parsed.question, "Why does this recurrence run in O(n)?");
    assert.equal(parseSideSlashCommand("Regular message"), null);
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

    // Ensure every other pipeline resolver stays inactive when /side is invoked
    assert.equal(
      resolveTeachingPracticeTurn({
        conversationId: convId,
        latestUserMessage: "/side What is a subproblem?",
        store: tpStore,
      }).active,
      false
    );
    assert.equal(
      resolveFlashcardsTurn({
        conversationId: convId,
        latestUserMessage: "/side What is a subproblem?",
      }).active,
      false
    );
    assert.equal(
      resolveCodingTurn({
        conversationId: convId,
        latestUserMessage: "/side What is a subproblem?",
      }).active,
      false
    );
    assert.equal(
      resolveNotesTurn({
        conversationId: convId,
        latestUserMessage: "/side What is a subproblem?",
      }).active,
      false
    );
    assert.equal(
      resolveDrawTurn({
        conversationId: convId,
        latestUserMessage: "/side What is a subproblem?",
      }).active,
      false
    );

    const sideTurn = resolveSideTurn({
      conversationId: convId,
      latestUserMessage: "/side What does overlapping subproblem mean?",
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
