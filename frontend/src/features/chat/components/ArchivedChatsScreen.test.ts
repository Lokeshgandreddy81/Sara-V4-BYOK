import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ArchivedChatsScreen } from "./ArchivedChatsScreen.js";
import type { ChatConversation } from "./chatTypes.js";

function makeConversation(overrides: Partial<ChatConversation> = {}): ChatConversation {
  return {
    id: "conv-1",
    title: "System Design Notes",
    model: "gemini-3.5-flash-lite",
    lastUpdated: new Date().toISOString(),
    isArchived: true,
    messages: [],
    ...overrides,
  };
}

test("ArchivedChatsScreen renders empty state when no chats are archived", () => {
  const html = renderToStaticMarkup(
    React.createElement(ArchivedChatsScreen, {
      conversations: [makeConversation({ isArchived: false })],
      onBack: () => undefined,
      onRestore: async () => true,
      onOpenConversation: async () => true,
    })
  );

  assert.match(html, />Archive</);
  assert.match(html, /No archived chats/);
  assert.match(html, /Back to chat/);
  assert.doesNotMatch(html, /Search archived chats/);
});

test("ArchivedChatsScreen omits fake empty preview when server summary has no hydrated messages", () => {
  const html = renderToStaticMarkup(
    React.createElement(ArchivedChatsScreen, {
      conversations: [makeConversation({ title: "DB Migrations", messages: [] })],
      onBack: () => undefined,
      onRestore: async () => true,
      onOpenConversation: async () => true,
      onDelete: async () => true,
    })
  );

  assert.match(html, /DB Migrations/);
  assert.match(html, /Archived chats · 1/);
  assert.match(html, /aria-label="Restore DB Migrations"/);
  assert.match(html, /aria-label="Delete DB Migrations"/);
  assert.match(html, /Opening a chat restores it to your sidebar\./);
  assert.doesNotMatch(html, /No messages in this chat yet/);
  assert.doesNotMatch(html, /Search archived chats/);
});

test("ArchivedChatsScreen renders title only without preview text or row icons and shows search above 5 items", () => {
  const items = Array.from({ length: 6 }, (_, index) =>
    makeConversation({
      id: `conv-${index + 1}`,
      title: `Archived Topic ${index + 1}`,
      messages:
        index === 0
          ? [
              {
                id: "m-1",
                role: "assistant",
                content: "Hybrid HNSW plus Postgres FTS summary",
                timestamp: new Date().toISOString(),
              },
            ]
          : [],
    })
  );

  const html = renderToStaticMarkup(
    React.createElement(ArchivedChatsScreen, {
      conversations: items,
      onBack: () => undefined,
      onRestore: async () => true,
      onOpenConversation: async () => true,
    })
  );

  assert.match(html, /Archived chats · 6/);
  assert.doesNotMatch(html, /Hybrid HNSW plus Postgres FTS summary/);
  assert.doesNotMatch(html, /lucide-message-square-text/);
  assert.match(html, /aria-label="Search archived chats"/);
  assert.doesNotMatch(html, /aria-label="Delete Archived Topic 1"/);
});
