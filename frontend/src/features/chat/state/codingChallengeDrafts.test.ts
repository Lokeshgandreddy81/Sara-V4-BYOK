import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CodingChallengeDraftStore,
  getCodingChallengeDraftConversationKey,
  shouldRenderInlineCodingChallenge,
} from "./codingChallengeDrafts";

describe("CodingChallengeDraftStore", () => {
  it("keeps the same challenge ID isolated between conversations", () => {
    const store = new CodingChallengeDraftStore();
    const fallback = { code: "starter", language: "javascript" };

    store.updateDraft("conversation-a", "challenge-1", fallback, {
      code: "edited in A",
      language: "python",
    });

    assert.deepEqual(store.getDraft("conversation-a", "challenge-1", fallback), {
      code: "edited in A",
      language: "python",
    });
    assert.deepEqual(store.getDraft("conversation-b", "challenge-1", fallback), fallback);
  });

  it("assigns temporary drafts to their run instead of sharing one temporary key", () => {
    const common = { isTemporaryChat: true, conversationId: null };

    assert.notEqual(
      getCodingChallengeDraftConversationKey({ ...common, temporaryRunKey: "run-a" }),
      getCodingChallengeDraftConversationKey({ ...common, temporaryRunKey: "run-b" })
    );
    assert.notEqual(
      getCodingChallengeDraftConversationKey({
        isTemporaryChat: false,
        conversationId: "run-a",
        temporaryRunKey: null,
      }),
      getCodingChallengeDraftConversationKey({ ...common, temporaryRunKey: "run-a" })
    );
  });

  it("hides only the challenge currently shown in the workspace", () => {
    assert.equal(shouldRenderInlineCodingChallenge("challenge-1", "challenge-1"), false);
    assert.equal(shouldRenderInlineCodingChallenge("challenge-2", "challenge-1"), true);
    assert.equal(shouldRenderInlineCodingChallenge("challenge-1", null), true);
  });

  it("merges partial updates and only notifies subscribers to that session key", () => {
    const store = new CodingChallengeDraftStore();
    const fallback = { code: "starter", language: "javascript" };
    let sameSessionNotifications = 0;
    let otherSessionNotifications = 0;
    const unsubscribeSame = store.subscribe("conversation-a", "challenge-1", () => {
      sameSessionNotifications += 1;
    });
    const unsubscribeOther = store.subscribe("conversation-b", "challenge-1", () => {
      otherSessionNotifications += 1;
    });

    store.updateDraft("conversation-a", "challenge-1", fallback, { code: "edited" });
    store.updateDraft("conversation-a", "challenge-1", fallback, { language: "python" });

    assert.deepEqual(store.getDraft("conversation-a", "challenge-1", fallback), {
      code: "edited",
      language: "python",
    });
    assert.equal(sameSessionNotifications, 2);
    assert.equal(otherSessionNotifications, 0);
    unsubscribeSame();
    unsubscribeOther();
  });
});
