import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CodingChallengeMetadata } from "@charan-interiors/contracts";
import type { ChatMessage } from "../components/chatTypes";
import { introducesCodingChallenge, parseCodingChallengeMetadata } from "./codingChallengeMessage";

const now = 1_760_000_000_000;

function makeCodingMeta(overrides: Partial<CodingChallengeMetadata> = {}): CodingChallengeMetadata {
  return {
    mode: "coding",
    activeChallengeId: "c1",
    language: "javascript",
    passedCount: 0,
    totalCount: 1,
    solutionRevealed: false,
    challenge: {
      id: "c1",
      title: "Sum Array",
      prompt: "Sum all numbers in an array.",
      language: "javascript",
      testCases: [{ id: "t1", name: "basic" }],
      hiddenTestCount: 1,
      hints: ["Use reduce"],
      solutionRevealed: false,
      createdAt: now,
    },
    ...overrides,
  };
}

function makeAssistantMessage(id: string, coding?: CodingChallengeMetadata): ChatMessage {
  return {
    id,
    role: "assistant",
    content: "ok",
    timestamp: new Date(now).toISOString(),
    ...(coding ? { coding } : {}),
  } as ChatMessage;
}

describe("codingChallengeMessage helpers", () => {
  it("rejects leaked tests recipe via strict CodingChallengeMetadataSchema", () => {
    const clean = makeCodingMeta();
    assert.ok(parseCodingChallengeMetadata(clean));

    const leaked = {
      ...clean,
      challenge: {
        ...clean.challenge!,
        tests: { program: "node", args: ["-"], code: "process.exit(0)" },
      },
    };
    assert.equal(parseCodingChallengeMetadata(leaked), undefined);
  });

  it("introducesCodingChallenge returns true only when challenge id changes", () => {
    const m1 = makeAssistantMessage("a1", makeCodingMeta());
    const m2 = makeAssistantMessage("a2", makeCodingMeta());
    const m3 = makeAssistantMessage(
      "a3",
      makeCodingMeta({
        activeChallengeId: "c2",
        challenge: { ...makeCodingMeta().challenge!, id: "c2", title: "Reverse String" },
      })
    );
    const messages = [m1, m2, m3];
    assert.equal(introducesCodingChallenge(messages, 0), true);
    assert.equal(introducesCodingChallenge(messages, 1), false);
    assert.equal(introducesCodingChallenge(messages, 2), true);
  });
});
