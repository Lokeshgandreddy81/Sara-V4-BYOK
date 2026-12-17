import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  SIDE_CHAT_BASE_PROMPT,
  SIDE_CHAT_SHARED_ACCURACY_PROMPT,
  SIDE_CHAT_SHARED_FORMATTING_PROMPT,
  SIDE_CHAT_SHARED_VOICE_PROMPT,
  SIDE_CHAT_STYLE_PROMPT,
  buildSideChatSystemPrompt,
  projectSideChatContext,
  redactHiddenSolutions,
  resolveSideChatTurn,
  sideChatModelTurns,
  type SideChatHistoryInputMessage,
} from "./sideChat.js";

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const entry of Object.values(value as Record<string, unknown>)) {
      deepFreeze(entry);
    }
  }
  return value;
}

describe("sideChat prompt composition", () => {
  it("composes base + shared voice/accuracy/formatting + style in exact order", () => {
    const prompt = buildSideChatSystemPrompt();
    const parts = prompt.split("\n\n---\n\n");

    assert.equal(parts.length, 5);
    assert.equal(parts[0], SIDE_CHAT_BASE_PROMPT.trim());
    assert.equal(parts[1], SIDE_CHAT_SHARED_VOICE_PROMPT.trim());
    assert.equal(parts[2], SIDE_CHAT_SHARED_ACCURACY_PROMPT.trim());
    assert.equal(parts[3], SIDE_CHAT_SHARED_FORMATTING_PROMPT.trim());
    assert.equal(parts[4], SIDE_CHAT_STYLE_PROMPT.trim());
  });

  it("applies enabled shared fragment overrides while preserving base and style", () => {
    const prompt = buildSideChatSystemPrompt(
      { "shared/10-voice.md": "## Custom Voice\nKeep it concise." },
      { "shared/10-voice.md": true }
    );
    assert.ok(prompt.includes("## Side questions"));
    assert.ok(prompt.includes("## Custom Voice"));
    assert.ok(!prompt.includes("Everything in this section deletes a default."));
    assert.ok(prompt.includes("## Side-answer brevity"));
  });
});

describe("sideChat hidden-solution redaction", () => {
  it("redacts modelSolution and referenceSolution from nested objects and arrays", () => {
    const source = deepFreeze({
      title: "Two Sum",
      prompt: "Return indices of two numbers that add up to target.",
      modelSolution: "function solve() { return [0, 1]; }",
      nested: {
        difficulty: "easy",
        referenceSolution: "def two_sum(nums, target): ...",
        items: [{ hint: "Use a map", model_solution: "secret" }],
      },
    });

    const result = redactHiddenSolutions(source);

    assert.equal(result.redacted, true);
    assert.ok(result.redactedFields.includes("modelSolution"));
    assert.ok(result.redactedFields.includes("referenceSolution"));
    assert.ok(result.redactedFields.includes("model_solution"));
    const serialized = JSON.stringify(result.value);
    assert.ok(!serialized.includes("function solve()"));
    assert.ok(!serialized.includes("def two_sum"));
    assert.ok(!serialized.includes("secret"));
    assert.ok(serialized.includes("Two Sum"));
    assert.ok(serialized.includes("Use a map"));
  });

  it("redacts JSON-encoded and labelled hidden solutions inside text", () => {
    const text = [
      "Problem: Derive the derivative of x^2.",
      '{"prompt":"x^2","modelSolution":"2x","referenceSolution":"d/dx(x^2)=2x"}',
      "modelSolution: 2x",
      "referenceSolution: d/dx(x^2)=2x",
    ].join("\n");

    const result = redactHiddenSolutions(text);
    assert.equal(result.redacted, true);
    assert.ok(!result.value.includes('"2x"'));
    assert.ok(!result.value.includes("d/dx(x^2)=2x"));
    assert.ok(result.value.includes("[REDACTED_HIDDEN_SOLUTION]"));
    assert.ok(result.value.includes("Problem: Derive the derivative of x^2."));
  });
});

describe("sideChat context projection & isolation", () => {
  it("never mutates frozen input history or active session snapshot", () => {
    const history: readonly SideChatHistoryInputMessage[] = deepFreeze([
      {
        id: "m1",
        role: "assistant",
        content: "Solve this problem: reverse a linked list.",
        metadata: {
          coding: {
            challengeId: "c1",
            referenceSolution: "prev = None; while curr: ...",
          },
        },
      },
      {
        id: "m2",
        role: "user",
        content: "Can I use recursion?",
      },
    ]);

    const snapshot = deepFreeze({
      mode: "practice",
      problemId: "p1",
      modelSolution: "top-secret-solution",
    });

    const projection = projectSideChatContext(history, {
      activeSessionSnapshot: snapshot,
    });

    assert.equal(projection.redactedHiddenSolutions, true);
    assert.ok(projection.redactedFields.includes("referenceSolution"));
    assert.ok(projection.redactedFields.includes("modelSolution"));
    assert.ok(!projection.lessonDocument.includes("prev = None"));
    assert.ok(!projection.lessonDocument.includes("top-secret-solution"));
    assert.equal(projection.projectedMessageCount, 2);
  });

  it("enforces message and character bounds while preserving chronological order", () => {
    const history: SideChatHistoryInputMessage[] = [
      { id: "m1", role: "user", content: "Old message 1" },
      { id: "m2", role: "assistant", content: "Old message 2" },
      { id: "m3", role: "user", content: "Recent message 3" },
      { id: "m4", role: "assistant", content: "Recent message 4" },
    ];

    const projection = projectSideChatContext(history, { maxMessages: 2 });
    assert.deepEqual(
      projection.projectedMessages.map((m) => m.messageId),
      ["m3", "m4"]
    );
    assert.ok(
      projection.lessonDocument.indexOf("Recent message 3") <
        projection.lessonDocument.indexOf("Recent message 4")
    );
  });

  it("resolves a tool-less isolated side turn with quoted lesson context", () => {
    const resolved = resolveSideChatTurn({
      conversationId: "conv_1",
      originMode: "teaching",
      question: "Why is this linear?",
      quotes: ["T(n) = T(n-1) + O(1)"],
      anchorMessageId: "msg_9",
      anchorPassage: "The recurrence unwinds in n steps.",
      history: deepFreeze([
        { id: "msg_9", role: "assistant", content: "The recurrence unwinds in n steps." },
      ]),
      activeSessionSnapshot: deepFreeze({
        mode: "teaching",
        modelSolution: "should-never-leak",
      }),
      now: "2026-12-17T14:00:00.000Z",
    });

    assert.equal(resolved.mode, "side");
    assert.equal(resolved.threadId, "side_msg_9");
    assert.equal(resolved.mutatesActivePipelineState, false);
    assert.deepEqual(resolved.tools, []);
    assert.equal(resolved.metadata.redactedHiddenSolutions, true);
    assert.ok(resolved.userPrompt.includes("<lesson>"));
    assert.ok(resolved.userPrompt.includes("<passage>"));
    assert.ok(resolved.userPrompt.includes("<quote>"));
    assert.ok(resolved.userPrompt.includes("Side question: Why is this linear?"));
    assert.ok(!resolved.userPrompt.includes("should-never-leak"));
  });

  it("keeps lesson context only on the first user turn across follow-ups", () => {
    const turns = sideChatModelTurns(
      [
        { id: "u1", role: "user", text: "What is u?", at: "2026-12-17T14:00:00.000Z" },
        {
          id: "a1",
          role: "assistant",
          text: "The inner function.",
          at: "2026-12-17T14:00:01.000Z",
        },
        { id: "u2", role: "user", text: "And its derivative?", at: "2026-12-17T14:00:02.000Z" },
      ],
      "Chain rule lesson text",
      "Let u = g(x)."
    );

    assert.equal(turns.length, 3);
    assert.ok(turns[0]?.text.includes("<lesson>"));
    assert.ok(turns[0]?.text.includes("<passage>"));
    assert.ok(!turns[2]?.text.includes("<lesson>"));
    assert.equal(turns[2]?.text, "Side question: And its derivative?");
  });
});
