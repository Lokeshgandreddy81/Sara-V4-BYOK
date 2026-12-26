import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test, { after, before, beforeEach } from "node:test";
import express from "express";

const folder = await fs.mkdtemp(path.join(os.tmpdir(), "sara-route-limits-"));
process.env["CHAT_DB_PATH"] = path.join(folder, "chat.sqlite");
const { chatDataRateLimiter, chatRateLimiter, chatRouter } = await import("./chat.routes.js");
const { closeChatDatabase } = await import("../../../platform/database/chatDatabase.js");

let server: Server;
let origin = "";

before(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.principal = { uid: "limits-user" };
    next();
  });
  app.use("/api", chatRouter);
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});

after(async () => {
  server.close();
  closeChatDatabase();
  await fs.rm(folder, { recursive: true, force: true });
});

beforeEach(() => {
  chatRateLimiter.reset();
  chatDataRateLimiter.reset();
});

async function status(method: string, route: string, body?: unknown): Promise<number> {
  const response = await fetch(`${origin}${route}`, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  await response.arrayBuffer();
  return response.status;
}

/** Empty on purpose: a message that gets past the limit is refused as invalid, not as too many. */
const sendMessage = () => status("POST", "/chat/stream", {});

/** What the app asks for when it starts, and again for every chat that is opened. */
const OPENING_REQUESTS = [
  "/chat/usage/summary",
  "/chat/usage/conversations/some-chat",
  "/chat/workspace/sessions",
  "/chat/workspace/approvals",
  "/chat/workspace/spend",
  "/chat/workspace/teams",
  "/chat/conversations/some-chat/patches",
  "/chat/flashcards/due",
];

test("opening many chats in a minute never blocks a message", async () => {
  for (let chat = 0; chat < 12; chat += 1) {
    const answers = await Promise.all(OPENING_REQUESTS.map((route) => status("GET", route)));
    assert.ok(!answers.includes(429), `opening chat ${chat + 1} was refused`);
  }
  assert.equal(await sendMessage(), 400);
});

test("a long flashcard review is never interrupted, and never blocks a message", async () => {
  for (let card = 0; card < 60; card += 1) {
    assert.notEqual(await status("POST", `/chat/flashcards/card-${card}/reveal`, {}), 429);
    assert.notEqual(await status("POST", `/chat/flashcards/card-${card}/rate`, {}), 429);
  }
  assert.equal(await sendMessage(), 400);
});

test("messages are still limited, and so is loading", async () => {
  for (let message = 0; message < 30; message += 1) assert.equal(await sendMessage(), 400);
  assert.equal(await sendMessage(), 429);
  // Running code costs the server as much as a message, so it counts as one.
  assert.equal(await status("POST", "/chat/coding/challenge/submit", {}), 429);
  assert.equal(await status("GET", "/chat/usage/summary"), 200);

  let refused = false;
  for (let i = 0; i < 400 && !refused; i += 1) {
    refused = (await status("GET", "/chat/flashcards/due")) === 429;
  }
  assert.ok(refused, "loading has no limit at all");
});
