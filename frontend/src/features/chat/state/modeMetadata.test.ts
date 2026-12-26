import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ChatMessage } from "../components/chatTypes";
import {
  latestStickyChatMode,
  parseChatModeMetadata,
  resolveOutgoingChatMode,
  textBesideCard,
  textToSave,
} from "./modeMetadata";

const assistant = (id: string, extra: Partial<ChatMessage>): ChatMessage => ({
  id,
  role: "assistant",
  content: "reply",
  ...extra,
});

describe("modeMetadata", () => {
  it("keeps valid mode metadata from a done event and drops the rest", () => {
    const parsed = parseChatModeMetadata({
      flashcards: { mode: "flashcards", topic: "biology", dueCount: 3 },
      coding: { mode: "not-coding" },
      content: "ignored",
    });
    assert.deepEqual(parsed, { flashcards: { mode: "flashcards", topic: "biology", dueCount: 3 } });
  });

  it("saves an answer that is only a card, and doesn't show its text twice", () => {
    const question = "Which structure is LIFO?";
    const card = {
      teachingPractice: {
        mode: "teaching" as const,
        openQuestion: { kind: "recall" as const, id: "q1", question },
      },
    };
    const onlyCard = assistant("a1", { ...card, content: "" });
    assert.equal(textToSave(onlyCard), question);
    assert.equal(textBesideCard({ ...onlyCard, content: textToSave(onlyCard) }), "");

    const withText = assistant("a2", { ...card, content: "Let's start." });
    assert.equal(textToSave(withText), "Let's start.");
    assert.equal(textBesideCard(withText), "Let's start.");
    assert.equal(textToSave(assistant("a3", { content: "" })), "");
  });

  it("finds the current sticky mode from the latest reply that reported one", () => {
    const messages: ChatMessage[] = [
      assistant("a1", { teachingPractice: { mode: "teaching", phase: "prober" } }),
      { id: "u1", role: "user", content: "/flashcards cells" },
      assistant("a2", { flashcards: { mode: "flashcards", topic: "cells" } }),
      assistant("a3", {}),
    ];
    assert.equal(latestStickyChatMode(messages).mode, "flashcards");
    assert.equal(latestStickyChatMode(messages.slice(0, 1)).mode, "teaching");
    assert.equal(
      latestStickyChatMode([assistant("a", { teachingPractice: { mode: "default" } })]).mode,
      "default"
    );
    assert.equal(latestStickyChatMode([]).mode, "default");
  });

  it("repeats the mode on follow-ups, lets slash commands choose, and sends default on exit", () => {
    assert.equal(
      resolveOutgoingChatMode({ text: "next card", currentMode: "flashcards", leaving: false }),
      "flashcards"
    );
    assert.equal(
      resolveOutgoingChatMode({
        text: "/teaching sets",
        currentMode: "flashcards",
        leaving: false,
      }),
      undefined
    );
    assert.equal(
      resolveOutgoingChatMode({ text: "bye", currentMode: "coding", leaving: true }),
      "default"
    );
    assert.equal(
      resolveOutgoingChatMode({ text: "hi", currentMode: "default", leaving: false }),
      undefined
    );
  });
});
