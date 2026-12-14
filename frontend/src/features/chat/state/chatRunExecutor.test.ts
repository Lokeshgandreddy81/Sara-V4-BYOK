import assert from "node:assert/strict";
import test from "node:test";
import type { ChatMessage } from "../components/chatTypes";
import { findReusableUnansweredUserMessage } from "./chatRunExecutor";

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
