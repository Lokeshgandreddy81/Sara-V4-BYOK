import assert from "node:assert/strict";
import test from "node:test";
import type { ChatMessage } from "../components/chatTypes";
import {
  findReusableUnansweredUserMessage,
  stripSupersededTrailingUserMessages,
} from "./chatRunExecutor";

function msg(id: string, role: "user" | "assistant", content: string): ChatMessage {
  return { id, role, content, timestamp: "2026-12-14T17:00:00.000Z" };
}

test("findReusableUnansweredUserMessage reuses identical trailing unanswered user turn", () => {
  const trailing = msg("u1", "user", "Use a multi-agent swarm");
  const result = findReusableUnansweredUserMessage({
    priorMessages: [msg("u0", "user", "hi"), msg("a0", "assistant", "hello"), trailing],
    text: "  Use a multi-agent swarm\n",
    hasOverridesOrAttachments: false,
  });
  assert.equal(result, trailing);
});

test("findReusableUnansweredUserMessage returns null when last message was answered or differs", () => {
  assert.equal(
    findReusableUnansweredUserMessage({
      priorMessages: [msg("u1", "user", "same"), msg("a1", "assistant", "done")],
      text: "same",
      hasOverridesOrAttachments: false,
    }),
    null
  );
  assert.equal(
    findReusableUnansweredUserMessage({
      priorMessages: [msg("u1", "user", "first")],
      text: "second",
      hasOverridesOrAttachments: false,
    }),
    null
  );
  assert.equal(
    findReusableUnansweredUserMessage({
      priorMessages: [msg("u1", "user", "same")],
      text: "same",
      hasOverridesOrAttachments: true,
    }),
    null
  );
});

test("stripSupersededTrailingUserMessages removes unanswered plain-text user turns while keeping answered turns and attachments", () => {
  const answered = [msg("u0", "user", "hi"), msg("a0", "assistant", "hello")];
  assert.deepEqual(
    stripSupersededTrailingUserMessages([...answered, msg("u1", "user", "failed attempt")]),
    answered
  );

  assert.deepEqual(stripSupersededTrailingUserMessages(answered), answered);

  const withAttachment: ChatMessage = {
    ...msg("u-file", "user", "review file"),
    attachments: [{ id: "f1", name: "a.txt", size: 10, type: "text/plain" }],
  };
  assert.deepEqual(stripSupersededTrailingUserMessages([...answered, withAttachment]), [
    ...answered,
    withAttachment,
  ]);
});
