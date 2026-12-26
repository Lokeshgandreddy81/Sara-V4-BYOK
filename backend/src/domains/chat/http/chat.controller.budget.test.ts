import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { NextFunction, Request, Response } from "express";

const testDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "chat-budget-"));
process.env["CHAT_DB_PATH"] = path.join(testDirectory, "chat.sqlite");
process.env["SANDBOX_BASE_DIR"] = path.join(testDirectory, "sandboxes");
process.env["KEY_STORAGE_DIR"] = path.join(testDirectory, "keys");
test.after(() => fs.rmSync(testDirectory, { recursive: true, force: true }));

const { RecordedResponse } = await import("../../../testSupport/recordedResponse.js");
const { scriptedClaudeResponse } = await import("../../../testSupport/scriptedChat.js");
const { UsageBudgetRepository } = await import("../repositories/usageBudgetRepository.js");
const { handleChatStream } = await import("./chat.controller.js");

const USER = "user-budget";

async function send(content: string) {
  const res = new RecordedResponse();
  const req = {
    id: "req-budget",
    headers: { "x-provider-key": "test-provider-key" },
    get: () => undefined,
    on: () => undefined,
    principal: { uid: USER },
    body: {
      model: "claude-sonnet-5.5",
      swarmMode: "off",
      messages: [{ role: "user", content }],
    },
  };
  await handleChatStream(
    req as unknown as Request,
    res as unknown as Response,
    (() => undefined) as NextFunction
  );
  return res.written;
}

test("only the budget that someone set themselves stops them", async (t) => {
  let answers = 0;
  t.mock.method(globalThis, "fetch", async () => {
    answers += 1;
    return scriptedClaudeResponse(answers, { text: "Here you are." }, { stream: true });
  });
  const longQuestion = "Tides. ".repeat(50_000);
  for (let message = 1; message <= 25; message += 1) {
    assert.match(await send(longQuestion), /event: done/, `message ${message}`);
  }

  const budget = new UsageBudgetRepository();
  await budget.setBudget(USER, {
    monthlyBudgetUsd: 1,
    alertThresholdPct: 80,
    hardCapEnabled: true,
  });
  await budget.recordUsageEvent(USER, {
    source: "chat",
    modelId: "claude-sonnet-5.5",
    providerId: "anthropic",
    inputTokens: 1,
    outputTokens: 1,
    estimatedCostUsd: 2,
  });
  const stopped = await send("And one more?");
  assert.equal(answers, 25);
  assert.match(stopped, /You've reached the monthly budget that you set/);
  assert.match(stopped, /under Usage in the account menu/);
});
