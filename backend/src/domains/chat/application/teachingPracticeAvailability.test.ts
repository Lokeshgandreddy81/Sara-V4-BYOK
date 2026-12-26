import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { actionableProviderError } from "../providers/providerErrors.js";
import { assertStudyModeCanRun } from "./studyTurn.js";

const ready = {
  owner: { userId: "user", conversationId: "chat" },
  hasApiKey: true,
  modelSupportsTools: true,
};

function reasonShown(
  mode: Parameters<typeof assertStudyModeCanRun>[0],
  request: Parameters<typeof assertStudyModeCanRun>[1]
): string {
  try {
    assertStudyModeCanRun(mode, request);
  } catch (error) {
    return actionableProviderError((error as Error).message);
  }
  return "";
}

describe("study mode availability", () => {
  it("allows a request that can run the tool loop", () => {
    assert.equal(reasonShown("teaching", ready), "");
  });

  it("explains each missing requirement in the learner's terms, for every mode", () => {
    for (const [mode, name] of [
      ["teaching", "Teaching"],
      ["practice", "Practice"],
      ["diagnose", "Diagnose"],
      ["flashcards", "Flashcards"],
      ["coding", "Coding"],
      ["debug", "Debug"],
      ["teachback", "Teach-back"],
      ["sql", "SQL"],
    ] as const) {
      const needs = `${name} mode needs`;
      assert.ok(
        reasonShown(mode, { ...ready, hasApiKey: false }).startsWith(`${needs} your own API key`)
      );
      assert.ok(
        reasonShown(mode, { ...ready, modelSupportsTools: false }).startsWith(
          `${needs} a model that can use tools`
        )
      );
      assert.ok(
        reasonShown(mode, { ...ready, owner: null }).startsWith(`${needs} a saved conversation`)
      );
    }
  });
});
