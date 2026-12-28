import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, after } from "node:test";
import {
  CodingChallengeMetadataSchema,
  TeachingPracticeMetadataSchema,
} from "@charan-interiors/contracts";
import type { StudyRequest, StudyTurn } from "./studyTurn.js";

const testDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "study-turn-"));
process.env["CHAT_DB_PATH"] = path.join(testDirectory, "chat.sqlite");
after(() => fs.rmSync(testDirectory, { recursive: true, force: true }));

const { asDatabaseClient } = await import("../../../platform/database/databaseClient.js");
const { codingSessions, flashcardSessions, lessonSessions } = await import("./studySessions.js");
const { resolveStudy } = await import("./studyTurn.js");

let chats = 0;

/** Sends the messages of one learner in one new chat. */
function newChat() {
  chats += 1;
  const owner = { userId: "learner", conversationId: `chat-${chats}` };
  return {
    owner,
    send: (message: string, request: Partial<StudyRequest> = {}) =>
      resolveStudy({ owner, message, hasApiKey: true, modelSupportsTools: true, ...request }),
  };
}

async function use(turn: StudyTurn | null, tool: string, input: Record<string, unknown>) {
  const result = await turn?.run(tool, input);
  assert.ok(result, `${tool} is a tool of this mode`);
  assert.ok(!result.isError, result.content);
  return result;
}

const CODING_EXERCISE = {
  title: "Add one",
  prompt: "Return x + 1",
  language: "javascript",
  testCases: [
    { id: "p1", name: "one", assertionCode: "assertEqual(f(1), 2);" },
    { id: "h1", name: "HIDDEN-TEST", assertionCode: "assertEqual(f(9), 10);", hidden: true },
  ],
  hints: ["Look at the return value."],
  referenceSolution: "SECRET-SOLUTION",
};

const PROBE = {
  question: "Which structure is LIFO?",
  options: [{ label: "Stack" }, { label: "Queue" }],
  explanation: "Push and pop at the top.",
  correctAnswer: "Stack",
};

describe("a study turn", () => {
  it("gives each mode its own prompt and tools, each tool only once", async () => {
    for (const [command, tools] of [
      ["/coding Stacks", ["pose_coding_challenge", "grade_coding_submission"]],
      [
        "/debug Stacks",
        ["pose_debug_challenge", "grade_debug_patch", "reveal_debug_fix", "lookup_roadmap_node"],
      ],
      [
        "/sql Stacks",
        ["pose_sql_challenge", "grade_sql_query", "reveal_sql_solution", "lookup_roadmap_node"],
      ],
      [
        "/teachback Stacks",
        [
          "start_teachback_session",
          "record_teachback_probe",
          "emit_teachback_verdict",
          "lookup_roadmap_node",
        ],
      ],
      ["/flashcards Stacks", ["generate_flashcards", "review_flashcard", "lookup_roadmap_node"]],
      ["/teaching Stacks", ["probe", "recall", "probe_done"]],
      ["/practice Stacks", ["problem", "conclude"]],
      ["/diagnose Stacks", ["lookup_roadmap_node", "probe", "recall", "diagnose_verdict"]],
    ] as const) {
      const { turn, finish } = await newChat().send(command);
      assert.deepEqual(
        turn?.tools.map(({ name }) => name),
        tools
      );
      assert.ok(turn && turn.systemPrompt.length > 500, command);
      assert.match(JSON.stringify(await finish()), /Stacks/, command);
    }
  });

  it("is no study turn in an ordinary chat, and leaves nothing behind", async () => {
    const { owner, send } = newChat();
    for (const chatMode of [undefined, "default", "notes", "draw", "side"] as const) {
      const { turn, finish } = await send("What is the weather in Hyderabad?", { chatMode });
      assert.equal(turn, null);
      await finish();
    }
    const kept = await asDatabaseClient().all(
      "SELECT 1 FROM teaching_practice_sessions WHERE conversation_id = ?",
      [owner.conversationId]
    );
    assert.deepEqual(kept, []);
  });

  it("follows a typed command rather than the mode of the chat", async () => {
    const { send } = newChat();
    const coding = await send("/coding Stacks", { chatMode: "teaching" });
    assert.equal(coding.turn?.tools[0]?.name, "pose_coding_challenge");
    const teaching = await send("/teaching Stacks", { chatMode: "coding" });
    assert.equal(teaching.turn?.tools[0]?.name, "probe");
  });

  it("only runs its own tools", async () => {
    const { turn } = await newChat().send("/coding Stacks");
    assert.equal(await turn?.run("web_search", {}), null);
  });

  it("extracts requested coding language cleanly and passes it in the system prompt", async () => {
    const { send } = newChat();

    const py = await send("/coding Two Sum in Python");
    assert.match(py.turn!.systemPrompt, /Requested language: Python \(python\)/);
    assert.match(py.turn!.systemPrompt, /Requested topic \/ focus: Two Sum/);
    const pyMeta = await py.finish();
    assert.equal(pyMeta.coding?.topic, "Two Sum");

    const cpp = await send("/coding Two Sum in C++");
    assert.match(cpp.turn!.systemPrompt, /Requested language: C\+\+ \(cpp\)/);
    assert.match(cpp.turn!.systemPrompt, /Requested topic \/ focus: Two Sum/);

    const bare = await send("/coding in Python");
    assert.match(bare.turn!.systemPrompt, /Requested language: Python \(python\)/);
    assert.doesNotMatch(bare.turn!.systemPrompt, /Requested topic \/ focus:/);

    const noFalseC = await send("/coding Case conversion");
    assert.doesNotMatch(noFalseC.turn!.systemPrompt, /Requested language:/);
  });
});

describe("a command with a whole exercise after it", () => {
  it("reaches Sara in full, and the app can still show the card", async () => {
    const pasted = `/x ${"Given an array of numbers, return the largest one. ".repeat(20)}`;
    for (const [mode, tool, input, schema] of [
      ["coding", "pose_coding_challenge", CODING_EXERCISE, CodingChallengeMetadataSchema],
      ["teaching", "probe", PROBE, TeachingPracticeMetadataSchema],
    ] as const) {
      const { turn, finish } = await newChat().send(pasted.replace("x", mode));
      assert.ok(turn!.message.includes(pasted.slice(3).trim()));
      await use(turn, tool, input);
      const metadata = await finish();
      const shown = metadata[mode === "coding" ? "coding" : "teachingPractice"];
      assert.equal(schema.safeParse(shown).success, true, mode);
      assert.match(shown!.topic!, /^Given an array.*…$/);
    }
  });
});

describe("the next message of an exercise", () => {
  it("has the open exercise and the last result, without solution and hidden tests", async () => {
    const { owner, send } = newChat();
    const first = await send("/coding Adding");
    assert.equal(first.turn?.message, "/coding Adding");
    await use(first.turn, "pose_coding_challenge", CODING_EXERCISE);

    const hint = await send("Can I have a hint?", { chatMode: "coding" });
    assert.match(hint.turn!.message, /^Can I have a hint\?/);
    assert.match(hint.turn!.message, /Return x \+ 1/);
    assert.doesNotMatch(hint.turn!.message, /SECRET-SOLUTION|assertEqual\(f\(9\)/);

    const challengeId = (await codingSessions.read(owner)).latest!.challenge.id;
    await use(hint.turn, "grade_coding_submission", {
      challengeId,
      code: "function f(x) { return x === 1 ? 2 : 0; }",
    });
    const after = await send("Why is it wrong?", { chatMode: "coding" });
    assert.match(after.turn!.message, /Attempt 1: 1\/2 tests passed/);
    assert.doesNotMatch(after.turn!.message, /SECRET-SOLUTION|assertEqual\(f\(9\)/);
  });

  it("is about the exercise that the learner answered last, also if it is an earlier one", async () => {
    const { owner, send } = newChat();
    const { turn } = await send("/coding Adding");
    await use(turn, "pose_coding_challenge", CODING_EXERCISE);
    const challengeId = (await codingSessions.read(owner)).latest!.challenge.id;
    await use(turn, "pose_coding_challenge", { ...CODING_EXERCISE, prompt: "Return x + 2" });
    const next = () => send("And now?", { chatMode: "coding" });
    assert.match((await next()).turn!.message, /Return x \+ 2/);

    await use(turn, "grade_coding_submission", { challengeId, code: "function f() { return 0; }" });
    const { turn: afterwards, finish } = await next();
    assert.match(afterwards!.message, /Return x \+ 1[\s\S]*Attempt 1: 0\/2/);
    // The app goes on showing the newest exercise as the open one.
    assert.equal((await finish()).coding?.challenge?.prompt, "Return x + 2");
  });

  it("has the question, plan or problem of a lesson, which the learner must not see", async () => {
    const { send } = newChat();
    const first = await send("/teaching Stacks");
    await use(first.turn, "probe", PROBE);
    const { teachingPractice } = await first.finish();
    assert.equal(teachingPractice?.openQuestion?.question, PROBE.question);
    assert.doesNotMatch(JSON.stringify(teachingPractice), /correctAnswer|Push and pop/);

    const reply = await send("Hmm, the one with push and pop?", { chatMode: "teaching" });
    assert.match(reply.turn!.message, /Which structure is LIFO\?/);
    assert.match(reply.turn!.message, /"correctAnswer":"Stack"/);

    const practice = newChat();
    const { turn } = await practice.send("/practice Stacks");
    await use(turn, "problem", {
      statement: "Reverse a word with a stack.",
      mode: "recall",
      modelSolution: "Push all letters, then pop them.",
    });
    const attempt = await practice.send("I push and pop the letters", { chatMode: "practice" });
    assert.match(attempt.turn!.message, /Reverse a word with a stack\./);
    assert.match(attempt.turn!.message, /Push all letters, then pop them\./);
  });

  it("has the learner's cards, so that Sara can rate them and doesn't write them again", async () => {
    const { owner, send } = newChat();
    const first = await send("/flashcards Stacks");
    await use(first.turn, "generate_flashcards", {
      deckTitle: "Stacks",
      topic: "Stacks",
      cards: [
        { front: "What does LIFO mean?", back: "Last in, first out" },
        { front: "Which operation looks at the top?", back: "Peek" },
      ],
    });
    const next = await send("Last in, first out", { chatMode: "flashcards" });
    const cards = await flashcardSessions.read(owner);
    const deck = cards.findDeckByConversation(owner.conversationId, owner.userId)!;
    for (const card of cards.listCardsByDeck(deck.id)) {
      assert.ok(next.turn!.message.includes(card.id));
      assert.ok(next.turn!.message.includes(card.front));
    }
    const { flashcards } = await next.finish();
    assert.equal(flashcards?.dueCount, 2);
    assert.doesNotMatch(JSON.stringify(flashcards), /Last in, first out|Peek/);
  });
});

describe("a lesson", () => {
  it("goes on to the plan by itself, with what the questions showed", async () => {
    const { turn } = await newChat().send("/teaching Stacks");
    assert.equal(turn?.next?.(), null);
    await use(turn, "probe_done", {
      assessment: { strands: [{ strand: "push and pop", assessment: "solid" }] },
    });
    const teacher = turn?.next?.();
    assert.deepEqual(
      teacher?.tools.map(({ name }) => name),
      ["plan_init", "quiz", "explain"]
    );
    assert.match(teacher!.message, /call plan_init/);
    assert.match(teacher!.message, /push and pop/);
    assert.equal(teacher?.next?.(), null);
  });

  it("grades the same answer again when the turn failed before Sara said anything", async () => {
    const { owner, send } = newChat();
    const first = await send("/teaching Stacks");
    await use(first.turn, "probe", PROBE);
    const open = (await lessonSessions.read(owner)).get(owner.conversationId)!.openQuestion!;
    assert.equal(open.kind, "probe");
    const answer = {
      chatMode: "teaching" as const,
      questionAnswer: {
        questionId: open.id,
        kind: "probe" as const,
        values: [open.kind === "probe" ? open.options[0]!.value : ""],
      },
    };
    // The provider fails: neither a tool nor finish() runs.
    await send("Stack", answer);
    const retry = await send("Stack", answer);
    assert.equal((await retry.finish()).teachingPractice?.answeredQuestion?.correct, true);
    const again = await send("Stack", answer);
    assert.equal((await again.finish()).teachingPractice?.answeredQuestion, undefined);
  });

  it("isn't started by a command that can't run, and an open one stays as it was", async () => {
    const { owner, send } = newChat();
    await assert.rejects(
      send("/diagnose Kubernetes", { modelSupportsTools: false }),
      /MODE_UNAVAILABLE:Diagnose mode needs a model that can use tools/
    );
    assert.equal((await send("What is a closure in JS?")).turn, null);

    await (await send("/teaching Rust")).finish();
    await assert.rejects(
      send("lifetimes next please", { chatMode: "teaching", modelSupportsTools: false })
    );
    const session = (await lessonSessions.read(owner)).get(owner.conversationId);
    assert.equal(session?.mode, "teaching");
    assert.equal(session?.topic, "Rust");
  });
});

describe("what a study mode keeps", () => {
  it("gives back the answer even if the state can't be stored any more", async (t) => {
    const { owner, send } = newChat();
    const { finish } = await send("/flashcards Stacks");
    await asDatabaseClient().run(
      `INSERT INTO flashcards_sessions (user_id, conversation_id, state_json, updated_at)
       VALUES (?, ?, '{damaged', 1)`,
      [owner.userId, owner.conversationId]
    );
    const warned = t.mock.method(console, "warn", () => undefined);
    assert.deepEqual(await finish(), {});
    assert.equal(warned.mock.callCount(), 1);
    // The next message says so, instead of starting over and losing the cards.
    await assert.rejects(send("Next card", { chatMode: "flashcards" }), /can't be read/);
  });
});
