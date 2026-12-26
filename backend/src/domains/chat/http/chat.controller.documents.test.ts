import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { NextFunction, Request, Response } from "express";

const testDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "chat-documents-"));
process.env["CHAT_DB_PATH"] = path.join(testDirectory, "chat.sqlite");
process.env["SANDBOX_BASE_DIR"] = path.join(testDirectory, "sandboxes");
process.env["KEY_STORAGE_DIR"] = path.join(testDirectory, "keys");
test.after(() => fs.rmSync(testDirectory, { recursive: true, force: true }));

const { RecordedResponse } = await import("../../../testSupport/recordedResponse.js");
const { scriptedClaudeResponse } = await import("../../../testSupport/scriptedChat.js");
const { DocumentChunkRepository } =
  await import("../../../platform/rag/documentChunkRepository.js");
const { ConversationRepository } =
  await import("../../conversations/repositories/conversationRepository.js");
const { handleChat, handleChatStream } = await import("./chat.controller.js");

const USER = "user-documents";
const MODEL = "claude-sonnet-5.5";
const DEPOSIT = "The deposit is 4,000 euros.";
const NOTICE = "Either side may leave with ninety days of notice.";
/** Too long to be shown whole. */
const PAGES = Array.from({ length: 240 }, (_, index) => {
  if (index === 16) return DEPOSIT;
  return index === 89 ? NOTICE : `Clause ${index + 1}. ${"Standard terms apply. ".repeat(40)}`;
});

for (const { name, handle } of [
  { name: "a chat", handle: handleChat },
  { name: "a streamed chat", handle: handleChatStream },
]) {
  test(`in ${name}, a later question still has the PDF, and a specialist reads any page`, async (t) => {
    await new DocumentChunkRepository().upsertDocumentChunks(USER, {
      documentId: "contract-hash",
      documentTitle: "contract.pdf",
      chunks: PAGES.map((content, chunkIndex) => ({
        chunkIndex,
        pageNumber: chunkIndex + 1,
        content,
      })),
    });
    const { id: conversationId } = await new ConversationRepository().create(
      USER,
      "Contract",
      MODEL
    );
    const requests: Record<"lead" | "specialist", string[]> = { lead: [], specialist: [] };
    t.mock.method(globalThis, "fetch", async (_url: unknown, init?: RequestInit) => {
      const text = String(init?.body ?? "{}");
      const body = JSON.parse(text) as { tools?: Array<{ name: string }>; stream?: boolean };
      const has = (tool: string) => body.tools?.some(({ name }) => name === tool);
      const role = has("invoke_subagent")
        ? "lead"
        : has("read_document_pages")
          ? "specialist"
          : null;
      if (!role) return scriptedClaudeResponse(0, { text: "{}" }, { stream: Boolean(body.stream) });
      requests[role].push(text);
      const call =
        role === "lead"
          ? {
              name: "invoke_subagent",
              input: { TypeName: "research", Role: "Reader", Prompt: "How can they leave?" },
            }
          : { name: "read_document_pages", input: { document: "contract.pdf", startPage: 90 } };
      return scriptedClaudeResponse(
        requests.lead.length + requests.specialist.length,
        requests[role].length === 1
          ? { calls: [call] }
          : { text: "They pay 4,000 euros (p. 17) and may leave after 90 days." },
        { stream: Boolean(body.stream) }
      );
    });

    const res = new RecordedResponse();
    const req = {
      id: "req-documents",
      headers: { "x-provider-key": "test-provider-key" },
      get: () => undefined,
      on: () => undefined,
      principal: { uid: USER },
      body: {
        model: MODEL,
        conversationId,
        swarmMode: "auto",
        messages: [
          {
            role: "user",
            content: "What is this?",
            attachments: [{ documentId: "contract-hash", name: "contract.pdf" }],
          },
          { role: "assistant", content: "A contract." },
          { role: "user", content: "How high is the deposit?" },
        ],
      },
    };
    await handle(
      req as unknown as Request,
      res as unknown as Response,
      (() => undefined) as NextFunction
    );

    const { system, messages } = JSON.parse(requests.lead[0]!) as Record<string, unknown>;
    assert.doesNotMatch(JSON.stringify(system), /Standard terms/);
    assert.match(JSON.stringify(messages), new RegExp(DEPOSIT));
    assert.doesNotMatch(JSON.stringify(messages), new RegExp(NOTICE));
    assert.match(requests.specialist[1]!, new RegExp(NOTICE));
    assert.match(res.written, /contract\.pdf · p\. 17/);
  });
}
