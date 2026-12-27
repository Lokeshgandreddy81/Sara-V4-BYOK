import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CodingChallengeMetadata } from "@charan-interiors/contracts";
import type { ChatMessage } from "../components/chatTypes";
import {
  resolveCodingWorkspaceChallenge,
  sameCodingWorkspaceConversation,
  type CodingWorkspaceConversationIdentity,
} from "./codingChallengeWorkspace";

const now = 1_760_000_000_000;

function makeCodingMeta(id: string, title: string): CodingChallengeMetadata {
  return {
    mode: "coding",
    activeChallengeId: id,
    challenge: {
      id,
      title,
      prompt: `${title} prompt`,
      language: "javascript",
      starterCode: `function ${id}() {}`,
      testCases: [{ id: `${id}-case`, name: "basic" }],
      hiddenTestCount: 0,
      hints: [],
      solutionRevealed: false,
      createdAt: now,
    },
  };
}

function makeAssistant(id: string, coding: CodingChallengeMetadata): ChatMessage {
  return {
    id,
    role: "assistant",
    content: "Challenge",
    timestamp: new Date(now).toISOString(),
    coding,
  };
}

describe("codingChallengeWorkspace", () => {
  it("resolves the exact requested challenge when the conversation has several", () => {
    const older = makeAssistant("message-older", makeCodingMeta("challenge-older", "Older"));
    const newer = makeAssistant("message-newer", makeCodingMeta("challenge-newer", "Newer"));

    assert.deepEqual(resolveCodingWorkspaceChallenge([older, newer], "challenge-older"), {
      messageId: "message-older",
      challenge: older.coding?.challenge,
      grade: null,
    });
  });

  it("returns null for a missing target instead of falling back to the newest challenge", () => {
    const message = makeAssistant("message-newer", makeCodingMeta("challenge-newer", "Newer"));

    assert.equal(resolveCodingWorkspaceChallenge([message], "missing-challenge"), null);
  });

  it("uses the latest exact challenge record and its matching grade", () => {
    const first = makeAssistant("message-first", makeCodingMeta("challenge-one", "One"));
    const latestCoding = makeCodingMeta("challenge-one", "One updated");
    const grade = {
      challengeId: "challenge-one",
      passed: true,
      passedCount: 1,
      totalCount: 1,
      testResult: {
        status: "passed" as const,
        exitCode: 0,
        stdout: "",
        stderr: "",
        stdoutTruncated: false,
        stderrTruncated: false,
      },
      caseResults: [],
      diagnostics: [],
      solutionRevealed: true,
      attemptNumber: 1,
    };
    const latest = makeAssistant("message-latest", { ...latestCoding, lastGrade: grade });

    assert.deepEqual(resolveCodingWorkspaceChallenge([first, latest], "challenge-one"), {
      messageId: "message-latest",
      challenge: latestCoding.challenge,
      grade,
    });
  });

  it("compares workspace ownership by saved conversation or temporary run identity", () => {
    const savedA: CodingWorkspaceConversationIdentity = {
      isTemporaryChat: false,
      conversationId: "conversation-a",
      temporaryRunKey: null,
    };
    const savedB = { ...savedA, conversationId: "conversation-b" };
    const temporaryA: CodingWorkspaceConversationIdentity = {
      isTemporaryChat: true,
      conversationId: null,
      temporaryRunKey: "run-a",
    };
    const temporaryB = { ...temporaryA, temporaryRunKey: "run-b" };

    assert.equal(sameCodingWorkspaceConversation(savedA, { ...savedA }), true);
    assert.equal(sameCodingWorkspaceConversation(savedA, savedB), false);
    assert.equal(sameCodingWorkspaceConversation(temporaryA, { ...temporaryA }), true);
    assert.equal(sameCodingWorkspaceConversation(temporaryA, temporaryB), false);
    assert.equal(sameCodingWorkspaceConversation(savedA, temporaryA), false);
  });
});
