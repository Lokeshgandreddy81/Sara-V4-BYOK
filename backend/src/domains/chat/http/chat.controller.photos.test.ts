import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { NextFunction, Request, Response } from "express";

const testDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "chat-photos-"));
process.env["CHAT_DB_PATH"] = path.join(testDirectory, "chat.sqlite");
process.env["SANDBOX_BASE_DIR"] = path.join(testDirectory, "sandboxes");
process.env["KEY_STORAGE_DIR"] = path.join(testDirectory, "keys");
process.env["SUPABASE_URL"] = "https://chat-photos-test.supabase.co";
process.env["SUPABASE_SECRET_KEY"] = "test-supabase-secret-key";
test.after(() => fs.rmSync(testDirectory, { recursive: true, force: true }));

const { RecordedResponse } = await import("../../../testSupport/recordedResponse.js");
const { scriptedClaudeResponse } = await import("../../../testSupport/scriptedChat.js");
const { ConversationRepository } =
  await import("../../conversations/repositories/conversationRepository.js");
const { handleChat } = await import("./chat.controller.js");

const USER = "user-photos";
const MODEL = "claude-sonnet-5.5";
const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

test("an earlier photo is seen again, and only a photo that no message has is deleted", async (t) => {
  const pathOf = (n: number) => `${USER}/image/${n}0000000-0000-4000-8000-000000000000.png`;
  const conversations = new ConversationRepository();
  const { id: conversationId } = await conversations.create(USER, "Board", MODEL);
  const saved = { name: "board.png", size: 8, mimeType: "image/png", storagePath: pathOf(1) };
  await conversations.appendMessage(USER, conversationId, {
    role: "user",
    content: "What is on the board?",
    status: "complete",
    metadata: { attachments: [saved] },
  });

  const removed: string[] = [];
  const asked: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: unknown, init?: RequestInit) => {
    const body = String(init?.body ?? "{}");
    if (!String(url).includes("/storage/v1/object/")) {
      asked.push(body);
      return scriptedClaudeResponse(0, { text: "The area." }, { stream: false });
    }
    if (init?.method !== "DELETE") {
      return String(url).includes(pathOf(3))
        ? new Response("{}", { status: 404 })
        : new Response(PNG);
    }
    removed.push(...(JSON.parse(body) as { prefixes: string[] }).prefixes);
    return Response.json([]);
  });

  const res = new RecordedResponse();
  const req = {
    id: "req-photos",
    headers: { "x-provider-key": "test-provider-key" },
    get: () => undefined,
    on: () => undefined,
    principal: { uid: USER },
    body: {
      model: MODEL,
      conversationId,
      messages: [
        { role: "user", content: "What is on the board?", attachments: [{ name: "board.png" }] },
        { role: "assistant", content: "A formula." },
        { role: "user", content: "And on this one?", attachments: [{ name: "new.png" }] },
      ],
      images: [
        { name: "new.png", mimeType: "image/png", storagePath: pathOf(2) },
        { name: "board.png", mimeType: "image/png", storagePath: pathOf(1), isEarlier: true },
        { name: "gone.png", mimeType: "image/png", storagePath: pathOf(3), isEarlier: true },
      ],
    },
  };
  await handleChat(
    req as unknown as Request,
    res as unknown as Response,
    (() => undefined) as NextFunction
  );
  res.emit("finish");
  await new Promise((resolve) => setTimeout(resolve, 20));

  assert.equal(asked[0]!.match(/"type":"image"/g)?.length, 2);
  assert.match(asked[0]!, /\[Shown again from earlier: board\.png\]/);
  assert.deepEqual(removed, [pathOf(2), pathOf(3)]);
});
