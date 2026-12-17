import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ChatConversation, ChatMessage } from "../components/chatTypes";
import {
  collectSideExchanges,
  lessonMessagesForSideThread,
  parseSideCommand,
} from "./sideQuestions";

const msg = (id: string, role: "user" | "assistant", content: string, extra = {}): ChatMessage =>
  ({ id, role, content, ...extra }) as ChatMessage;

describe("sideQuestions", () => {
  it("parses /side with or without a question", () => {
    assert.deepEqual(parseSideCommand("/side what is a midpoint?"), {
      question: "what is a midpoint?",
    });
    assert.deepEqual(parseSideCommand("/side"), { question: "" });
    assert.equal(parseSideCommand("/sidebar"), null);
    assert.equal(parseSideCommand("side note"), null);
  });

  it("copies the lesson without its live cards", () => {
    const copied = lessonMessagesForSideThread([
      msg("a1", "assistant", "Quick check:", {
        teachingPractice: {
          mode: "teaching",
          openQuestion: { kind: "explain", id: "q", question: "Why?" },
        },
      }),
    ]);
    assert.equal(copied[0]?.content, "Quick check:");
    assert.equal("teachingPractice" in (copied[0] ?? {}), false);
  });

  it("hands over each finished side exchange once", () => {
    const thread = {
      id: "side-1",
      messages: [
        msg("l1", "assistant", "lesson"),
        msg("u1", "user", "What is a midpoint?"),
        msg("a1", "assistant", "The middle index."),
        msg("u2", "user", "Why floor?"),
        msg("a2", "assistant", "", { isStreaming: true }),
      ],
      sideParentMessageCount: 1,
    } as ChatConversation;

    const first = collectSideExchanges([thread], {});
    assert.deepEqual(first.exchanges, [
      { question: "What is a midpoint?", answer: "The middle index." },
    ]);
    assert.equal(first.delivered["side-1"], 2, "the still-streaming answer waits");

    const again = collectSideExchanges([thread], first.delivered);
    assert.deepEqual(again.exchanges, [], "nothing is sent twice");

    const finished = {
      ...thread,
      messages: [...thread.messages.slice(0, 4), msg("a2", "assistant", "To stay in range.")],
    };
    assert.deepEqual(collectSideExchanges([finished], first.delivered).exchanges, [
      { question: "Why floor?", answer: "To stay in range." },
    ]);
  });
});
