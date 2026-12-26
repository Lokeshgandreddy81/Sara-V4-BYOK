import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { readComposerDraft, saveComposerDraft } from "./composerDrafts";

const stored = new Map<string, string>();
beforeEach(() => {
  stored.clear();
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
      removeItem: (key: string) => stored.delete(key),
    },
  });
});

test("each person and chat has its own draft", () => {
  saveComposerDraft("ada", "saved:1", "Half a question");
  assert.equal(readComposerDraft("ada", "saved:1"), "Half a question");
  assert.equal(readComposerDraft("ada", "saved:2"), "");
  assert.equal(readComposerDraft("bob", "saved:1"), "");
  saveComposerDraft("ada", "saved:1", "");
  assert.equal(stored.size, 0);
});

test("a new chat finds its draft again, whatever ID it has by then", () => {
  saveComposerDraft("ada", "saved:chat-17", "Half a question");
  assert.equal(readComposerDraft("ada", "saved:chat-18"), "Half a question");
  assert.equal(readComposerDraft("ada", "saved:new"), "Half a question");
});

test("nothing of a temporary chat is stored", () => {
  saveComposerDraft("ada", "temporary:1", "Between us");
  assert.equal(stored.size, 0);
  assert.equal(readComposerDraft("ada", "temporary:1"), "");
});

test("a side question neither shows nor replaces the draft of the chat", () => {
  saveComposerDraft("ada", "saved:chat-17", "Half a question");
  assert.equal(readComposerDraft("ada", "draft:side"), "");
  saveComposerDraft("ada", "draft:side", "An aside");
  assert.equal(readComposerDraft("ada", "saved:chat-17"), "Half a question");
  assert.equal(stored.size, 1);
});

test("typing goes on when the browser doesn't store anything", () => {
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    get: () => {
      throw new Error("Denied");
    },
  });
  saveComposerDraft("ada", "saved:1", "Half a question");
  assert.equal(readComposerDraft("ada", "saved:1"), "");
});
