import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { CodingChallengeStore, executeCodingChallengeTool } from "./codingChallengesTools.js";
import { FlashcardsStore } from "./flashcardsStore.js";
import { executeFlashcardsTool } from "./flashcardsTools.js";
import { SessionNotesStore } from "./sessionNotesStore.js";
import { formatSideExchangesForTeacher } from "./sideChat.js";
import {
  resolveCodingTurn,
  resolveFlashcardsTurn,
  resolveSideTurn,
  resolveTeachingPracticeTurn,
} from "./slashCommands.js";
import { TeachingPracticeSessionStore } from "./teachingPracticeState.js";
import { executeTeachingPracticeTool } from "./teachingPracticeTools.js";

describe("LearnHarness backend E2E integration across all learning modes", () => {
  it("runs /teaching end-to-end: prober -> probe_done -> plan_init -> quiz -> graded answer -> explain", () => {
    const store = new TeachingPracticeSessionStore(() => 1_700_000_000_000);
    const convId = "e2e-teaching-1";

    const t1 = resolveTeachingPracticeTurn({
      conversationId: convId,
      latestUserMessage: "/teaching B-Trees",
      store,
    });
    assert.equal(t1.active, true);
    assert.equal(t1.activeAgent, "prober");
    assert.deepEqual(
      t1.tools.map((tool) => tool.name),
      ["probe", "recall", "probe_done"]
    );

    const probed = executeTeachingPracticeTool({
      conversationId: convId,
      toolName: "probe",
      input: {
        question: "Why do databases prefer B-Trees over binary search trees on disk?",
        options: [
          { label: "Fewer disk I/O seeks via high branching factor" },
          { label: "Smaller memory footprint per key" },
        ],
        explanation: "High fanout keeps tree height shallow so each node matches a disk page.",
        correctAnswer: "Fewer disk I/O seeks via high branching factor",
      },
      store,
    });
    assert.equal(probed.ok, true);
    const probedState = store.get(convId);
    assert.equal(probedState?.hasOpenQuestion, true);
    assert.ok(probedState?.openQuestion);
    const probeQId = probedState.openQuestion.id;

    const firstOptionValue =
      probedState.openQuestion.kind === "probe" ? probedState.openQuestion.options[0]!.value : "";
    // Learner submits structured answer through card
    const t2 = resolveTeachingPracticeTurn({
      conversationId: convId,
      latestUserMessage: "Fewer disk I/O seeks via high branching factor",
      questionAnswer: {
        questionId: probeQId,
        kind: "probe",
        values: [firstOptionValue],
      },
      store,
    });
    assert.equal(t2.answeredQuestion?.correct, true);
    assert.ok(t2.answerForModel?.includes("disk I/O"));

    // Transition prober -> teacher
    const done = executeTeachingPracticeTool({
      conversationId: convId,
      toolName: "probe_done",
      input: {
        assessment: { strands: [{ strand: "disk-pages", assessment: "solid" }] },
      },
      store,
    });
    assert.equal(done.ok, true);

    const t3 = resolveTeachingPracticeTurn({
      conversationId: convId,
      latestUserMessage: "Let's walk through node splitting",
      store,
    });
    assert.equal(t3.activeAgent, "teacher");
    assert.deepEqual(
      t3.tools.map((tool) => tool.name),
      ["plan_init", "quiz", "explain"]
    );

    const planned = executeTeachingPracticeTool({
      conversationId: convId,
      toolName: "plan_init",
      input: {
        mermaid: "graph TD\n  pages[Disk Pages] --> split[Node Splitting]",
      },
      store,
    });
    assert.equal(planned.ok, true);

    const explained = executeTeachingPracticeTool({
      conversationId: convId,
      toolName: "explain",
      input: {
        role: "check",
        nodeId: "split",
        question: "Explain what happens when a B-Tree node exceeds 2t-1 keys.",
        correctAnswer: "Promote the median key to the parent and split into two halves.",
      },
      store,
    });
    assert.equal(explained.ok, true);
  });

  it("runs /practice + /side isolation end-to-end: problem -> follow-up attempt -> /side redaction -> conclude -> Next problem", () => {
    const store = new TeachingPracticeSessionStore(() => 1_700_000_100_000);
    const convId = "e2e-practice-1";

    const p1 = resolveTeachingPracticeTurn({
      conversationId: convId,
      latestUserMessage: "/practice Graph Shortest Paths",
      store,
    });
    assert.equal(p1.active, true);
    assert.equal(p1.activeAgent, "practice");

    const posed = executeTeachingPracticeTool({
      conversationId: convId,
      toolName: "problem",
      input: {
        statement: "Why does Dijkstra fail with negative edge weights?",
        mode: "recall",
        modelSolution: "Greedy relaxation assumes settled distances never decrease.",
      },
      store,
    });
    assert.equal(posed.ok, true);
    const problemId = store.get(convId)?.activeProblem?.id;
    assert.ok(problemId);

    // Structured attempt 1 (e.g. partial answer -> hint)
    const attempt1 = resolveTeachingPracticeTurn({
      conversationId: convId,
      latestUserMessage: "Because negative weights cause cycles?",
      practiceAttempt: {
        problemId,
        text: "Because negative weights cause cycles?",
      },
      store,
    });
    assert.ok(attempt1.answerForModel?.includes("Because negative weights cause cycles?"));
    assert.equal(attempt1.state.concludePaused, false);

    // Isolated /side question while problem is active: redacts modelSolution and never mutates store
    const beforeSide = structuredClone(store.get(convId));
    const sideTurn = resolveSideTurn({
      conversationId: "e2e-side-thread-1",
      latestUserMessage: "What does edge relaxation mean?",
      requestedMode: "side",
      originMode: "practice",
      history: [
        {
          role: "assistant",
          content:
            "Why does Dijkstra fail? modelSolution: Greedy relaxation assumes settled distances never decrease.",
        },
      ],
      activeSessionSnapshot: beforeSide,
      now: "2026-12-18T00:00:00.000Z",
    });
    assert.equal(sideTurn.active, true);
    assert.equal(sideTurn.mutatesActivePipelineState, false);
    assert.equal(sideTurn.metadata?.redactedHiddenSolutions, true);
    assert.ok(!sideTurn.userPrompt?.includes("Greedy relaxation assumes"));
    assert.deepEqual(store.get(convId), beforeSide);

    // Side exchange handover formatting for the teacher
    const teacherNote = formatSideExchangesForTeacher([
      {
        question: "What does edge relaxation mean?",
        answer: "Updating dist[v] if dist[u] + w(u,v) < dist[v].",
      },
    ]);
    assert.ok(teacherNote.includes("What does edge relaxation mean?"));
    assert.ok(teacherNote.includes("Updating dist[v]"));

    // Conclude reveals modelSolution and pauses until explicit advance
    const concluded = executeTeachingPracticeTool({
      conversationId: convId,
      toolName: "conclude",
      input: {
        outcome: "solved",
        verdict: "Spot on — settled vertices are never revisited.",
        rung: "R2",
        missClass: null,
        retest: false,
      },
      store,
    });
    assert.equal(concluded.ok, true);
    const concludedState = store.get(convId);
    assert.equal(concludedState?.concludePaused, true);
    assert.equal(
      concludedState?.lastConcludedProblem?.modelSolution,
      "Greedy relaxation assumes settled distances never decrease."
    );

    const followUp = resolveTeachingPracticeTurn({
      conversationId: convId,
      latestUserMessage: "Does Bellman-Ford fix this?",
      store,
    });
    assert.equal(followUp.state.concludePaused, true);

    const nextProblem = resolveTeachingPracticeTurn({
      conversationId: convId,
      latestUserMessage: "Next problem",
      store,
    });
    assert.equal(nextProblem.state.concludePaused, false);
  });

  it("runs /flashcards, /coding, and /notes store pipelines end-to-end", async () => {
    // 1. /flashcards
    const fcStore = new FlashcardsStore();
    const fcTurn = resolveFlashcardsTurn({
      conversationId: "e2e-fc-1",
      ownerId: "user-e2e",
      latestUserMessage: "/flashcards HTTP Caching",
      store: fcStore,
    });
    assert.equal(fcTurn.active, true);

    const generated = executeFlashcardsTool(
      "generate_flashcards",
      {
        deckTitle: "HTTP Caching",
        topic: "HTTP Caching",
        cards: [
          {
            front: "What header validates a cached response with a hash?",
            back: "ETag / If-None-Match",
          },
        ],
      },
      { ownerId: "user-e2e", conversationId: "e2e-fc-1", store: fcStore, now: 1_700_000_000_000 }
    );
    assert.equal(generated.ok, true);
    assert.equal(generated.error, undefined);
    const deck = fcStore.findDeckByConversation("e2e-fc-1", "user-e2e");
    assert.ok(deck);
    const cards = fcStore.listCardsByDeck(deck.id);
    assert.equal(cards.length, 1);

    const reviewed = executeFlashcardsTool(
      "review_flashcard",
      { cardId: cards[0]!.id, rating: 3 },
      { ownerId: "user-e2e", conversationId: "e2e-fc-1", store: fcStore, now: 1_700_000_001_000 }
    );
    assert.equal(reviewed.ok, true);
    assert.equal(reviewed.error, undefined);

    // 2. /coding
    const codingStore = new CodingChallengeStore();
    const codingTurn = resolveCodingTurn({
      conversationId: "e2e-coding-1",
      latestUserMessage: "/coding Two Sum",
      store: codingStore,
    });
    assert.equal(codingTurn.active, true);

    const posedCode = await executeCodingChallengeTool(
      "pose_coding_challenge",
      {
        title: "Add Two Numbers",
        prompt: "Implement `add(a, b)` returning `a + b`.",
        language: "javascript",
        starterCode: "function add(a, b) {\n  return 0;\n}",
        testCases: [{ id: "t1", name: "positive", assertionCode: "assertEqual(add(2, 3), 5);" }],
        referenceSolution: "function add(a, b) { return a + b; }",
      },
      { conversationId: "e2e-coding-1", ownerId: "user-e2e", store: codingStore }
    );
    assert.equal(posedCode.isError, undefined);
    const meta = codingStore.getActiveMetadataForConversation("e2e-coding-1");
    assert.ok(meta?.activeChallengeId);

    const gradedCode = await executeCodingChallengeTool(
      "grade_coding_submission",
      {
        challengeId: meta.activeChallengeId,
        code: "function add(a, b) { return a + b; }",
      },
      { conversationId: "e2e-coding-1", ownerId: "user-e2e", store: codingStore }
    );
    assert.equal(gradedCode.isError, undefined);
    assert.ok(gradedCode.content.includes('"passed":true'));

    // 3. /notes (direct REST-backed SessionNotesStore)
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "sara-e2e-notes-"));
    try {
      const notesStore = new SessionNotesStore(tmpDir);
      const saved = await notesStore.upsertNote("e2e-notes-1", {
        title: "Caching Notes",
        content: "# Caching\n\nETags validate freshness.",
      });
      assert.equal(saved.status, "saved");
      const highlighted = await notesStore.appendHighlight("e2e-notes-1", {
        text: "304 Not Modified saves bandwidth.",
      });
      assert.equal(highlighted.deduplicated, false);
      assert.equal(highlighted.note.highlights.length, 1);
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });
});
