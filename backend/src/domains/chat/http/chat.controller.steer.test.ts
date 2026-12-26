import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { NextFunction, Request, Response } from "express";
import { RecordedResponse } from "../../../testSupport/recordedResponse.js";
import { openTestWorkspace, scriptedClaudeResponse } from "../../../testSupport/scriptedChat.js";
import { handleChatStream, handleSteerActiveRun } from "./chat.controller.js";

async function steer(runId: string, token: string, message: string) {
  const res = new RecordedResponse();
  const req = {
    params: { runId },
    headers: {},
    body: { message },
    get: (name: string) => (name === "x-chat-run-token" ? token : undefined),
  };
  await handleSteerActiveRun(req as unknown as Request, res as unknown as Response);
  return { status: res.statusCode, body: JSON.parse(res.written) as { status: string } };
}

test("a message posted to a streaming chat is answered in the same response", async (t) => {
  const runId = `run-${randomUUID()}`;
  t.after((await openTestWorkspace()).dispose);
  let turn = 0;
  t.mock.method(globalThis, "fetch", async () => {
    turn += 1;
    if (turn > 1) {
      return scriptedClaudeResponse(turn, { text: "Yes, by post." }, { stream: true });
    }
    assert.equal((await steer(runId, "wrong", "Does it ship?")).status, 403);
    assert.deepEqual(await steer(runId, "token-1", "Does it ship?"), {
      status: 200,
      body: { ok: true, status: "injected" },
    });
    return scriptedClaudeResponse(turn, { text: "It costs 49 euros." }, { stream: true });
  });

  const res = new RecordedResponse();
  const req = {
    id: "req-steer",
    headers: {
      "x-provider-key": "test-provider-key",
      "x-chat-run-id": runId,
      "x-chat-run-token": "token-1",
    },
    body: {
      model: "claude-sonnet-5.5",
      conversationId: "conv-steer-http",
      swarmMode: "off",
      messages: [{ role: "user", content: "What does it cost?" }],
    },
  };
  await handleChatStream(
    req as unknown as Request,
    res as unknown as Response,
    (() => {}) as NextFunction
  );

  const note = res.written.indexOf('"kind":"note"');
  assert.ok(res.written.indexOf("49 euros") < note, "the first answer comes before the message");
  assert.ok(note < res.written.indexOf("by post"), "the second answer comes after it");
  assert.match(
    res.written,
    /event: done\ndata: \{"content":"It costs 49 euros\.\\n\\nYes, by post\."/
  );
  assert.equal((await steer(runId, "token-1", "Anything else?")).status, 404);
});
