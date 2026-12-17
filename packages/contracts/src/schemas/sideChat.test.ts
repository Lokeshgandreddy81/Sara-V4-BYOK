import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ChatRequestSchema,
  ConversationMessageMetadataSchema,
  SideChatMetadataSchema,
  SideChatOriginModeSchema,
  SideChatSlashCommandPayloadSchema,
  SideChatTurnSchema,
} from "./index.js";

describe("sideChat contracts", () => {
  it("validates a well-formed SideChatTurn with quotes and anchor", () => {
    const parsed = SideChatTurnSchema.parse({
      id: "side_turn_1",
      role: "user",
      text: "Why does the chain rule multiply here?",
      quotes: ["dy/dx = (dy/du)(du/dx)"],
      anchorMessageId: "msg_12",
      anchorPassage: "We differentiate the outer function first.",
      status: "complete",
      at: "2026-12-17T14:00:00.000Z",
    });

    assert.equal(parsed.role, "user");
    assert.equal(parsed.quotes?.length, 1);
    assert.equal(parsed.anchorMessageId, "msg_12");
  });

  it("rejects unknown fields and invalid roles on SideChatTurn", () => {
    assert.throws(() =>
      SideChatTurnSchema.parse({
        id: "side_turn_bad",
        role: "system",
        text: "nope",
        at: "2026-12-17T14:00:00.000Z",
      })
    );

    assert.throws(() =>
      SideChatTurnSchema.parse({
        id: "side_turn_extra",
        role: "assistant",
        text: "ok",
        at: "2026-12-17T14:00:00.000Z",
        unexpected: true,
      })
    );
  });

  it("validates SideChatSlashCommandPayload", () => {
    const payload = SideChatSlashCommandPayloadSchema.parse({
      command: "side",
      mode: "side",
      question: "What does O(n log n) mean in this context?",
      rawInput: "/side What does O(n log n) mean in this context?",
    });

    assert.equal(payload.command, "side");
    assert.equal(payload.mode, "side");
  });

  it("validates all SideChatOriginMode values", () => {
    for (const mode of [
      "default",
      "teaching",
      "practice",
      "coding",
      "flashcards",
      "notes",
      "draw",
    ]) {
      assert.equal(SideChatOriginModeSchema.parse(mode), mode);
    }
    assert.throws(() => SideChatOriginModeSchema.parse("unknown"));
  });

  it("validates SideChatMetadata with redaction flags and turns", () => {
    const meta = SideChatMetadataSchema.parse({
      mode: "side",
      threadId: "side_msg_42",
      originMode: "practice",
      question: "Clarify what the recurrence relation means.",
      redactedHiddenSolutions: true,
      projectedMessageCount: 6,
      redactedFields: ["modelSolution", "referenceSolution"],
      turns: [
        {
          id: "t1",
          role: "user",
          text: "Clarify what the recurrence relation means.",
          at: "2026-12-17T14:00:00.000Z",
        },
        {
          id: "t2",
          role: "assistant",
          text: "It expresses the term in terms of earlier terms.",
          status: "complete",
          at: "2026-12-17T14:00:01.000Z",
        },
      ],
    });

    assert.equal(meta.originMode, "practice");
    assert.equal(meta.redactedHiddenSolutions, true);
    assert.deepEqual(meta.redactedFields, ["modelSolution", "referenceSolution"]);
  });

  it("accepts side in ConversationMessageMetadataSchema", () => {
    const metadata = ConversationMessageMetadataSchema.parse({
      modelUsed: "gpt-4o",
      side: {
        mode: "side",
        threadId: "side_thread_1",
        originMode: "coding",
        question: "Why is a hashmap used here?",
        redactedHiddenSolutions: true,
        projectedMessageCount: 4,
      },
    });

    assert.equal(metadata.side?.mode, "side");
    assert.equal(metadata.side?.originMode, "coding");
  });

  it("accepts 'side' as chatMode in ChatRequestSchema", () => {
    const result = ChatRequestSchema.shape.chatMode.safeParse("side");
    assert.equal(result.success, true);
  });
});
