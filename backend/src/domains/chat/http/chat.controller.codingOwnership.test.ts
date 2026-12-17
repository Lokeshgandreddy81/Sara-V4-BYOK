import assert from "node:assert/strict";
import test from "node:test";
import type { Request, Response } from "express";
import {
  codingChallengeStore,
  executeCodingChallengeTool,
} from "../application/codingChallengesTools.js";
import { handleRevealCodingSolution, handleSubmitCodingChallenge } from "./chat.controller.js";

function request(userId: string, conversationId: string): Request {
  return {
    id: "req-1",
    params: { challengeId: "chal-own" },
    principal: { uid: userId },
    body: { conversationId, code: "function f(x) { return x + 1; }" },
  } as unknown as Request;
}

function response() {
  const result: { statusCode: number; body?: unknown } = { statusCode: 200 };
  const res = {
    status(code: number) {
      result.statusCode = code;
      return res;
    },
    json(body: unknown) {
      result.body = body;
      return res;
    },
  } as unknown as Response;
  return { res, result };
}

test("only the owner, in the challenge's own conversation, can submit or reveal", async () => {
  await executeCodingChallengeTool(
    "pose_coding_challenge",
    {
      id: "chal-own",
      title: "Add one",
      prompt: "Return x + 1",
      language: "javascript",
      testCases: [
        { id: "h1", name: "hidden", assertionCode: "assertEqual(f(9), 10);", hidden: true },
      ],
      hints: [],
      referenceSolution: "SECRET-SOLUTION",
    },
    { store: codingChallengeStore, conversationId: "conv-own", ownerId: "owner-a" }
  );

  for (const handler of [handleRevealCodingSolution, handleSubmitCodingChallenge]) {
    const otherUser = response();
    await handler(request("owner-b", "conv-own"), otherUser.res);
    assert.equal(otherUser.result.statusCode, 404);
    assert.doesNotMatch(JSON.stringify(otherUser.result.body), /SECRET-SOLUTION/);

    const otherConversation = response();
    await handler(request("owner-a", "conv-elsewhere"), otherConversation.res);
    assert.equal(otherConversation.result.statusCode, 404);
  }

  const owner = response();
  await handleRevealCodingSolution(request("owner-a", "conv-own"), owner.res);
  assert.equal(owner.result.statusCode, 200);
});
