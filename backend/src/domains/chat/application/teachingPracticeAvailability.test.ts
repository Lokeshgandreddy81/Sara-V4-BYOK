import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { actionableProviderError } from "../providers/providerErrors.js";
import { MODE_UNAVAILABLE_PREFIX, teachingPracticeUnavailableReason } from "./slashCommands.js";

const ready = {
  mode: "teaching" as const,
  hasConversation: true,
  hasApiKey: true,
  modelSupportsTools: true,
};

describe("teaching/practice availability", () => {
  it("allows a request that can run the tool loop", () => {
    assert.equal(teachingPracticeUnavailableReason(ready), null);
  });

  it("explains each missing requirement in the learner's terms", () => {
    assert.match(
      teachingPracticeUnavailableReason({ ...ready, hasApiKey: false }) ?? "",
      /API key/
    );
    assert.match(
      teachingPracticeUnavailableReason({ ...ready, modelSupportsTools: false }) ?? "",
      /model that can use tools/
    );
    assert.match(
      teachingPracticeUnavailableReason({ ...ready, mode: "practice", hasConversation: false }) ??
        "",
      /^Practice mode needs a saved conversation/
    );
  });

  it("shows the reason without the internal prefix", () => {
    const reason = teachingPracticeUnavailableReason({ ...ready, modelSupportsTools: false })!;
    assert.equal(actionableProviderError(`${MODE_UNAVAILABLE_PREFIX}${reason}`), reason);
  });
});
