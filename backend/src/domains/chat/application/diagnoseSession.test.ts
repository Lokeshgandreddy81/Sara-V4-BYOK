import assert from "node:assert/strict";
import { describe, it } from "node:test";
import Database from "better-sqlite3";
import { adaptSqliteDatabase } from "../../../platform/database/sqliteDatabaseClient.js";
import { RoadmapNodeProgressRepository } from "../repositories/roadmapNodeProgressRepository.js";
import { TeachingPracticeMetadataSchema } from "@charan-interiors/contracts";
import { composeTeachingPracticePrompt } from "../prompts/teaching-practice/index.js";
import {
  buildDiagnoseHandoffText,
  executeDiagnoseRoadmapLookup,
  extractRoadmapAnchor,
  recordDiagnoseVerdictOnNode,
} from "./diagnoseSession.js";
import { executeLookupRoadmapNode } from "./knowledgeGroundingTools.js";
import {
  parseReadinessCheckIntent,
  parseTeachingPracticeSlashCommand,
  releaseUnavailableTeachingPracticeTurn,
  resolveTeachingPracticeTurn,
  teachingPracticeUnavailableReason,
} from "./slashCommands.js";
import {
  TeachingPracticeSessionStore,
  getActivePromptAgent,
  toTeachingPracticeMetadata,
} from "./teachingPracticeState.js";
import { executeTeachingPracticeTool } from "./teachingPracticeTools.js";

const CONV = "conv-diagnose";

const PROBE_INPUT = {
  question: "What does a React effect with an empty dependency array do?",
  options: [
    { label: "Runs after every render", value: "every" },
    { label: "Runs once after the first render", value: "once" },
    { label: "Never runs", value: "never" },
  ],
  explanation: "An empty array has nothing to change, so the effect runs after mount only.",
  correctAnswer: "once",
};

const RECALL_INPUT = {
  question: "Why must hooks be called in the same order on every render?",
  correctAnswer: "React matches hook state to call order.",
};

const VERDICT_INPUT = {
  verified: ["JavaScript closures"],
  gap: "Effect dependency arrays",
  nextStep: "Start with how React compares dependencies between renders.",
};

function startDiagnose(store: TeachingPracticeSessionStore, topic = "React hooks") {
  return resolveTeachingPracticeTurn({
    conversationId: CONV,
    latestUserMessage: `/diagnose ${topic}`,
    store,
  });
}

function runTool(store: TeachingPracticeSessionStore, toolName: string, input: unknown) {
  return executeTeachingPracticeTool({
    conversationId: CONV,
    toolName: toolName as Parameters<typeof executeTeachingPracticeTool>[0]["toolName"],
    input,
    store,
  });
}

function openQuestionId(store: TeachingPracticeSessionStore): string {
  const id = store.get(CONV)?.openQuestion?.id;
  assert.ok(id, "expected an open question");
  return id;
}

describe("/diagnose parsing", () => {
  it("parses /diagnose with and without a topic", () => {
    assert.deepEqual(parseTeachingPracticeSlashCommand("/diagnose  Kubernetes "), {
      command: "diagnose",
      mode: "diagnose",
      topic: "Kubernetes",
      rawInput: "/diagnose  Kubernetes ",
    });
    assert.equal(parseTeachingPracticeSlashCommand("/DIAGNOSE")?.mode, "diagnose");
    assert.equal(parseTeachingPracticeSlashCommand("/diagnosed x"), null);
  });

  it("treats only start-anchored readiness questions as /diagnose", () => {
    assert.equal(parseReadinessCheckIntent("Am I ready for Kubernetes?")?.topic, "Kubernetes");
    assert.equal(
      parseReadinessCheckIntent("check my readiness for system design")?.topic,
      "system design"
    );
    assert.equal(
      parseReadinessCheckIntent("Diagnose my level in React hooks.")?.topic,
      "React hooks"
    );
    assert.equal(parseReadinessCheckIntent("I think I am ready for lunch"), null);
    assert.equal(parseReadinessCheckIntent("What is Kubernetes?"), null);
  });

  it("enters /diagnose from a readiness question only in plain chat", () => {
    const store = new TeachingPracticeSessionStore();
    const fromChat = resolveTeachingPracticeTurn({
      conversationId: CONV,
      latestUserMessage: "Am I ready for Docker?",
      store,
    });
    assert.equal(fromChat.activeAgent, "diagnoser");
    assert.equal(fromChat.state.topic, "Docker");

    store.enterTeachingMode(CONV, "Rust");
    const midLesson = resolveTeachingPracticeTurn({
      conversationId: CONV,
      latestUserMessage: "Am I ready for lifetimes?",
      store,
    });
    assert.equal(midLesson.activeAgent, "prober");
    assert.equal(midLesson.state.mode, "teaching");
  });

  it("answers a readiness question as plain chat when the turn cannot run tools", () => {
    const store = new TeachingPracticeSessionStore();
    const readiness = resolveTeachingPracticeTurn({
      conversationId: "ephemeral",
      latestUserMessage: "Am I ready for Kubernetes?",
      toolsAvailable: false,
      store,
    });
    assert.equal(readiness.active, false);
    assert.equal(readiness.state.mode, "default");

    // The next plain message is not trapped in a diagnostic it could never run.
    const followUp = resolveTeachingPracticeTurn({
      conversationId: "ephemeral",
      latestUserMessage: "What is a closure in JS?",
      toolsAvailable: false,
      store,
    });
    assert.equal(followUp.active, false);
    assert.equal(followUp.state.mode, "default");

    // An explicit /diagnose still enters, so the learner is told why it cannot run; the turn
    // then releases the mode it entered, and the next message is plain chat again.
    const explicit = resolveTeachingPracticeTurn({
      conversationId: "ephemeral",
      latestUserMessage: "/diagnose Kubernetes",
      toolsAvailable: false,
      store,
    });
    assert.equal(explicit.activeAgent, "diagnoser");
    releaseUnavailableTeachingPracticeTurn(explicit, "ephemeral", store);
    const afterRelease = resolveTeachingPracticeTurn({
      conversationId: "ephemeral",
      latestUserMessage: "What is a closure in JS?",
      toolsAvailable: false,
      store,
    });
    assert.equal(afterRelease.active, false);
    assert.equal(afterRelease.state.mode, "default");
  });

  it("keeps a mode that was already active when a turn cannot run it", () => {
    const store = new TeachingPracticeSessionStore();
    store.enterTeachingMode(CONV, "Rust");
    const turn = resolveTeachingPracticeTurn({
      conversationId: CONV,
      latestUserMessage: "lifetimes next please",
      requestedMode: "teaching",
      toolsAvailable: false,
      store,
    });
    assert.equal(turn.active, true);
    releaseUnavailableTeachingPracticeTurn(turn, CONV, store);
    assert.equal(store.getOrCreate(CONV).mode, "teaching");
    assert.equal(store.getOrCreate(CONV).topic, "Rust");
  });

  it("names Diagnose when the request cannot run tools", () => {
    assert.match(
      teachingPracticeUnavailableReason({
        mode: "diagnose",
        hasConversation: true,
        hasApiKey: false,
        modelSupportsTools: true,
      }) ?? "",
      /^Diagnose mode needs your own API key/
    );
  });
});

describe("/diagnose turn and tool gating", () => {
  it("offers the diagnoser prompt with roadmap lookup, questions, and the verdict only", () => {
    const store = new TeachingPracticeSessionStore();
    const turn = startDiagnose(store);
    assert.equal(turn.active, true);
    assert.equal(turn.activeAgent, "diagnoser");
    assert.deepEqual(
      turn.tools.map((tool) => tool.name),
      ["lookup_roadmap_node", "probe", "recall", "diagnose_verdict"]
    );
    assert.match(turn.systemPrompt ?? "", /call `lookup_roadmap_node`/);
    assert.match(turn.systemPrompt ?? "", /`diagnose_verdict`/);
    assert.deepEqual(turn.metadata?.diagnostic, { asked: 0, answered: 0, maxQuestions: 3 });
    assert.equal(TeachingPracticeMetadataSchema.safeParse(turn.metadata).success, true);
  });

  it("refuses questions until lookup_roadmap_node ran, and anchors the first matched node", () => {
    const store = new TeachingPracticeSessionStore();
    startDiagnose(store);

    const early = runTool(store, "probe", PROBE_INPUT);
    assert.equal(early.ok, false);
    assert.match(early.text, /lookup_roadmap_node/);
    assert.equal(store.get(CONV)?.hasOpenQuestion, false);

    executeDiagnoseRoadmapLookup(CONV, { topic: "React hooks" }, store);
    const anchor = store.get(CONV)?.diagnostic?.anchor;
    assert.ok(anchor, "expected a roadmap anchor");
    executeDiagnoseRoadmapLookup(CONV, { topic: "JavaScript closures" }, store);
    assert.deepEqual(store.get(CONV)?.diagnostic?.anchor, anchor);

    assert.equal(runTool(store, "probe", PROBE_INPUT).ok, true);
  });

  it("shows the learner the question card without its answer key while it is open", () => {
    const store = new TeachingPracticeSessionStore();
    startDiagnose(store);
    executeDiagnoseRoadmapLookup(CONV, { topic: "React hooks" }, store);
    runTool(store, "probe", PROBE_INPUT);

    const metadata = toTeachingPracticeMetadata(store.get(CONV)!);
    assert.equal(metadata.mode, "diagnose");
    assert.equal(metadata.openQuestion?.question, PROBE_INPUT.question);
    assert.equal(metadata.diagnostic?.asked, 1);
    assert.equal(metadata.diagnostic?.answered, 0);
    assert.doesNotMatch(JSON.stringify(metadata), /correctAnswer|explanation|empty array has/);
    assert.equal(TeachingPracticeMetadataSchema.safeParse(metadata).success, true);
  });

  it("runs a full diagnostic: graded card answer, typed answer, verdict, handoff to teaching", () => {
    const store = new TeachingPracticeSessionStore();
    startDiagnose(store);
    executeDiagnoseRoadmapLookup(CONV, { topic: "React hooks" }, store);

    // Question 1: multiple choice, answered wrong through the card.
    assert.equal(runTool(store, "probe", PROBE_INPUT).ok, true);
    const firstId = openQuestionId(store);
    const verdictWhileOpen = runTool(store, "diagnose_verdict", VERDICT_INPUT);
    assert.equal(verdictWhileOpen.ok, false);
    assert.match(verdictWhileOpen.text, /still open/);

    const answered = resolveTeachingPracticeTurn({
      conversationId: CONV,
      latestUserMessage: "My answer: Runs after every render",
      requestedMode: "diagnose",
      questionAnswer: { questionId: firstId, kind: "probe", values: ["every"] },
      store,
    });
    assert.equal(answered.answeredQuestion?.correct, false);
    assert.equal(answered.answeredQuestion?.correctAnswer, "once");
    assert.match(answered.answerForModel ?? "", /"correct":false/);
    assert.match(answered.answerForModel ?? "", /1 of at most 3 questions answered/);
    assert.deepEqual(store.get(CONV)?.diagnostic?.checks, [
      { questionId: firstId, question: PROBE_INPUT.question, correct: false, dontKnow: false },
    ]);

    const tooEarly = runTool(store, "diagnose_verdict", VERDICT_INPUT);
    assert.equal(tooEarly.ok, false);
    assert.match(tooEarly.text, /Only 1 of at least 2/);

    // Question 2: free recall, answered by typing instead of the card.
    assert.equal(runTool(store, "recall", RECALL_INPUT).ok, true);
    const secondId = openQuestionId(store);
    const typed = resolveTeachingPracticeTurn({
      conversationId: CONV,
      latestUserMessage: "Because React tracks hooks by call order",
      requestedMode: "diagnose",
      store,
    });
    assert.match(typed.answerForModel ?? "", /^Because React tracks hooks by call order/);
    assert.match(typed.answerForModel ?? "", /2 of at most 3/);
    assert.equal(store.get(CONV)?.diagnostic?.checks[1]?.questionId, secondId);
    assert.equal(store.get(CONV)?.diagnostic?.checks[1]?.correct, null);

    // Verdict: hands off to the /teaching teacher phase with the gap as the assessment.
    const verdict = runTool(store, "diagnose_verdict", VERDICT_INPUT);
    assert.equal(verdict.ok, true);
    assert.equal(verdict.terminateTurn, true);
    const state = store.get(CONV)!;
    assert.equal(state.mode, "teaching");
    assert.equal(state.teachingPhase, "teacher");
    assert.equal(state.probeDone, true);
    assert.equal(getActivePromptAgent(state), "teacher");
    assert.deepEqual(state.probeAssessment?.strands.at(-1), {
      strand: "Effect dependency arrays",
      assessment: "Exact gap found by the diagnostic: teaching starts here.",
    });
    assert.equal(runTool(store, "diagnose_verdict", VERDICT_INPUT).ok, false);

    const teacherTurn = resolveTeachingPracticeTurn({
      conversationId: CONV,
      latestUserMessage: "ok",
      requestedMode: "teaching",
      store,
    });
    // requestedMode matches the new mode, so the session (and its verdict) is kept.
    assert.equal(teacherTurn.activeAgent, "teacher");
    assert.deepEqual(teacherTurn.metadata?.diagnostic?.verdict, VERDICT_INPUT);
    assert.equal(TeachingPracticeMetadataSchema.safeParse(teacherTurn.metadata).success, true);

    const handoff = buildDiagnoseHandoffText(state);
    assert.match(handoff, /Exact gap \(start here\): Effect dependency arrays/);
    assert.match(handoff, /Verified \(skip\): JavaScript closures/);
    assert.match(handoff, /Roadmap anchor: /);
    assert.match(handoff, /plan_init/);
  });

  it("refuses a second question while one is open, so a batched call cannot burn the budget", () => {
    const store = new TeachingPracticeSessionStore();
    startDiagnose(store);
    executeDiagnoseRoadmapLookup(CONV, { topic: "React hooks" }, store);
    assert.equal(runTool(store, "probe", PROBE_INPUT).ok, true);
    const second = runTool(store, "recall", RECALL_INPUT);
    assert.equal(second.ok, false);
    assert.match(second.text, /already open/);
    assert.equal(store.get(CONV)?.diagnostic?.posedCount, 1);
  });

  it("keeps the post-verdict teaching session when a stale client still sends diagnose", () => {
    const store = new TeachingPracticeSessionStore();
    startDiagnose(store);
    executeDiagnoseRoadmapLookup(CONV, { topic: "React hooks" }, store);
    for (let i = 0; i < 2; i += 1) {
      runTool(store, "probe", PROBE_INPUT);
      resolveTeachingPracticeTurn({
        conversationId: CONV,
        latestUserMessage: "x",
        requestedMode: "diagnose",
        questionAnswer: { questionId: openQuestionId(store), kind: "probe", values: ["once"] },
        store,
      });
    }
    assert.equal(runTool(store, "diagnose_verdict", VERDICT_INPUT).ok, true);
    const stale = resolveTeachingPracticeTurn({
      conversationId: CONV,
      latestUserMessage: "continue",
      requestedMode: "diagnose",
      store,
    });
    assert.equal(stale.activeAgent, "teacher");
    assert.deepEqual(stale.state.diagnostic?.verdict, VERDICT_INPUT);
    // An explicit /diagnose still starts a fresh diagnostic.
    startDiagnose(store);
    assert.equal(store.get(CONV)?.diagnostic?.verdict, undefined);
  });

  it("caps the diagnostic at 3 questions", () => {
    const store = new TeachingPracticeSessionStore();
    startDiagnose(store);
    executeDiagnoseRoadmapLookup(CONV, { topic: "React hooks" }, store);
    for (let i = 0; i < 3; i += 1) {
      assert.equal(runTool(store, "probe", PROBE_INPUT).ok, true);
      resolveTeachingPracticeTurn({
        conversationId: CONV,
        latestUserMessage: "I don't know.",
        requestedMode: "diagnose",
        questionAnswer: { questionId: openQuestionId(store), kind: "probe", dontKnow: true },
        store,
      });
    }
    const fourth = runTool(store, "probe", PROBE_INPUT);
    assert.equal(fourth.ok, false);
    assert.match(fourth.text, /already asked 3 questions/);
    assert.equal(runTool(store, "recall", RECALL_INPUT).ok, false);
    assert.equal(runTool(store, "diagnose_verdict", VERDICT_INPUT).ok, true);
  });

  it("never offers or runs diagnose_verdict outside /diagnose, and drops diagnostic state on mode entry", () => {
    const store = new TeachingPracticeSessionStore();
    store.enterTeachingMode(CONV, "React");
    const refused = runTool(store, "diagnose_verdict", VERDICT_INPUT);
    assert.equal(refused.ok, false);
    assert.match(refused.text, /not available in the "prober" phase/);

    startDiagnose(store);
    assert.ok(store.get(CONV)?.diagnostic);
    resolveTeachingPracticeTurn({ conversationId: CONV, latestUserMessage: "/teaching", store });
    assert.equal(store.get(CONV)?.diagnostic, undefined);
    startDiagnose(store);
    resolveTeachingPracticeTurn({
      conversationId: CONV,
      latestUserMessage: "bye",
      requestedMode: "default",
      store,
    });
    assert.equal(store.get(CONV)?.diagnostic, undefined);
  });
});

describe("/diagnose roadmap grounding and prompt", () => {
  it("anchors on the catalog's own top match, with stage and next unlocks", () => {
    const result = executeLookupRoadmapNode({ topic: "React hooks" });
    const parsed = JSON.parse(result.content) as {
      matchedNodes: Array<{ roadmapId: string; nodeId: string; nodeTitle: string }>;
    };
    const anchor = extractRoadmapAnchor(result.content);
    assert.ok(anchor);
    assert.equal(anchor.roadmapId, parsed.matchedNodes[0]?.roadmapId);
    assert.equal(anchor.nodeId, parsed.matchedNodes[0]?.nodeId);
    assert.equal(anchor.nodeTitle, parsed.matchedNodes[0]?.nodeTitle);

    assert.equal(extractRoadmapAnchor("not json"), undefined);
    assert.equal(
      extractRoadmapAnchor(JSON.stringify({ found: false, matchedNodes: [] })),
      undefined
    );
  });

  it("composes the diagnoser prompt from the teaching base, its doctrine, and shared fragments", () => {
    const prompt = composeTeachingPracticePrompt("diagnoser");
    assert.match(prompt, /^# The agent/);
    assert.match(prompt, /# The diagnostic/);
    assert.match(prompt, /Never put the correct answer/);
    assert.match(prompt, /## The question tools/);
    assert.doesNotMatch(prompt, /# The probe\n/);
  });
});

describe("/diagnose from a roadmap node action", () => {
  // "Git" is a node title in several roadmaps; a title search ranks another roadmap first.
  const FRONTEND_GIT = { roadmapId: "frontend", nodeId: "git" };

  it("a title search alone anchors to a different roadmap than the one clicked", () => {
    const store = new TeachingPracticeSessionStore();
    resolveTeachingPracticeTurn({
      conversationId: CONV,
      latestUserMessage: "/diagnose Git",
      store,
    });
    executeDiagnoseRoadmapLookup(CONV, { topic: "Git" }, store);
    assert.notEqual(store.getOrCreate(CONV).diagnostic?.anchor?.roadmapId, "frontend");
  });

  it("anchors on the clicked node and tells the model its exact ids", () => {
    const store = new TeachingPracticeSessionStore();
    const turn = resolveTeachingPracticeTurn({
      conversationId: CONV,
      latestUserMessage: "/diagnose Git",
      roadmapAnchor: FRONTEND_GIT,
      store,
    });
    assert.equal(turn.activeAgent, "diagnoser");
    const diagnostic = turn.state.diagnostic;
    assert.equal(diagnostic?.anchor?.roadmapId, "frontend");
    assert.equal(diagnostic?.anchor?.nodeId, "git");
    assert.equal(diagnostic?.roadmapLookedUp, true);
    assert.equal(turn.metadata?.diagnostic?.anchor?.roadmapId, "frontend");
    assert.ok(turn.answerForModel?.startsWith("/diagnose Git"));
    assert.ok(turn.answerForModel?.includes('roadmapId "frontend"'));
    assert.ok(turn.answerForModel?.includes('nodeId "git"'));

    // A later title lookup by the model does not move the anchor.
    executeDiagnoseRoadmapLookup(CONV, { topic: "Git" }, store);
    assert.equal(store.getOrCreate(CONV).diagnostic?.anchor?.roadmapId, "frontend");
  });

  it("ignores ids that are not an exact catalog node and falls back to the lookup", () => {
    for (const roadmapAnchor of [
      { roadmapId: "frontend", nodeId: "not-a-real-node" },
      { roadmapId: "front", nodeId: "git" },
    ]) {
      const store = new TeachingPracticeSessionStore();
      const turn = resolveTeachingPracticeTurn({
        conversationId: CONV,
        latestUserMessage: "/diagnose Git",
        roadmapAnchor,
        store,
      });
      assert.equal(turn.activeAgent, "diagnoser");
      assert.equal(turn.state.diagnostic?.anchor, undefined);
      assert.equal(turn.state.diagnostic?.roadmapLookedUp, false);
      assert.equal(turn.answerForModel, undefined);
    }
  });

  it("only seeds on the turn that enters /diagnose", () => {
    const store = new TeachingPracticeSessionStore();
    store.enterTeachingMode(CONV, "Rust");
    const turn = resolveTeachingPracticeTurn({
      conversationId: CONV,
      latestUserMessage: "go on",
      requestedMode: "teaching",
      roadmapAnchor: FRONTEND_GIT,
      store,
    });
    assert.equal(turn.state.mode, "teaching");
    assert.equal(turn.state.diagnostic, undefined);
  });
});

describe("/diagnose verdict on the roadmap node (T5)", () => {
  function verdictOnClickedNode(store: TeachingPracticeSessionStore) {
    resolveTeachingPracticeTurn({
      conversationId: CONV,
      latestUserMessage: "/diagnose Git",
      roadmapAnchor: { roadmapId: "frontend", nodeId: "git" },
      store,
    });
    for (let i = 0; i < 2; i += 1) {
      runTool(store, "probe", PROBE_INPUT);
      resolveTeachingPracticeTurn({
        conversationId: CONV,
        latestUserMessage: "x",
        requestedMode: "diagnose",
        questionAnswer: { questionId: openQuestionId(store), kind: "probe", values: ["once"] },
        store,
      });
    }
    assert.equal(runTool(store, "diagnose_verdict", VERDICT_INPUT).ok, true);
  }

  function makeRepo() {
    return new RoadmapNodeProgressRepository(
      adaptSqliteDatabase(new Database(":memory:")),
      "sqlite"
    );
  }

  it("records a provisional diagnosis on the anchor node only and leaves status alone", async () => {
    const store = new TeachingPracticeSessionStore();
    const repo = makeRepo();
    await repo.setStatus("u1", "frontend", "git", "in_progress", { nowMs: 1_000 });
    verdictOnClickedNode(store);

    assert.equal(await recordDiagnoseVerdictOnNode("u1", CONV, store, repo), true);
    const rows = await repo.list("u1", "frontend");
    assert.equal(rows.length, 1, "no neighbour or verified node is touched");
    assert.equal(rows[0]?.nodeId, "git");
    assert.equal(rows[0]?.status, "in_progress", "status is learner-declared and unchanged");
    assert.equal(rows[0]?.diagnosisGap, VERDICT_INPUT.gap);
    assert.equal(rows[0]?.diagnosisNextStep, VERDICT_INPUT.nextStep);
    assert.ok(rows[0]?.diagnosedAt);
  });

  function verdictAfterLookup(
    store: TeachingPracticeSessionStore,
    lookup: Record<string, unknown>
  ) {
    startDiagnose(store, "Git");
    executeDiagnoseRoadmapLookup(CONV, lookup, store);
    for (let i = 0; i < 2; i += 1) {
      runTool(store, "probe", PROBE_INPUT);
      resolveTeachingPracticeTurn({
        conversationId: CONV,
        latestUserMessage: "x",
        requestedMode: "diagnose",
        questionAnswer: { questionId: openQuestionId(store), kind: "probe", values: ["once"] },
        store,
      });
    }
    assert.equal(runTool(store, "diagnose_verdict", VERDICT_INPUT).ok, true);
  }

  it("does not save a typed /diagnose whose anchor is only a title search's top hit", async () => {
    const store = new TeachingPracticeSessionStore();
    const repo = makeRepo();
    verdictAfterLookup(store, { query: "Git" });
    const anchor = store.get(CONV)?.diagnostic?.anchor;
    assert.ok(anchor, "the title search still anchors the diagnostic");
    assert.notEqual(store.get(CONV)?.diagnostic?.anchorConfirmed, true);

    assert.equal(await recordDiagnoseVerdictOnNode("u1", CONV, store, repo), false);
    assert.deepEqual(await repo.list("u1", anchor.roadmapId), [], "no record on a guessed node");
  });

  it("saves when the model looked the node up by its exact ids", async () => {
    const store = new TeachingPracticeSessionStore();
    const repo = makeRepo();
    verdictAfterLookup(store, { roadmapId: "frontend", nodeId: "git" });
    assert.equal(store.get(CONV)?.diagnostic?.anchorConfirmed, true);

    assert.equal(await recordDiagnoseVerdictOnNode("u1", CONV, store, repo), true);
    assert.equal((await repo.get("u1", "frontend", "git"))?.diagnosisGap, VERDICT_INPUT.gap);
  });

  it("writes nothing without a signed-in user, an anchor, or a verdict", async () => {
    const repo = makeRepo();
    const noVerdict = new TeachingPracticeSessionStore();
    resolveTeachingPracticeTurn({
      conversationId: CONV,
      latestUserMessage: "/diagnose Git",
      roadmapAnchor: { roadmapId: "frontend", nodeId: "git" },
      store: noVerdict,
    });
    assert.equal(await recordDiagnoseVerdictOnNode("u1", CONV, noVerdict, repo), false);
    assert.equal(
      await recordDiagnoseVerdictOnNode("u1", CONV, new TeachingPracticeSessionStore(), repo),
      false
    );

    const withVerdict = new TeachingPracticeSessionStore();
    verdictOnClickedNode(withVerdict);
    assert.equal(await recordDiagnoseVerdictOnNode(undefined, CONV, withVerdict, repo), false);
    assert.deepEqual(await repo.list("u1", "frontend"), []);
  });
});
