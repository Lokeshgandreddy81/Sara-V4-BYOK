import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import type { Request, Response } from "express";
import {
  PROMPT_GENIE_BUILTIN_PRESET_IDS,
  PromptGenieRequestSchema,
  UpdateChatPreferencesRequestSchema,
} from "@charan-interiors/contracts";
import { resetDatabaseClientForTests } from "../../../platform/database/databaseClient.js";

const originalChatDbPath = process.env["CHAT_DB_PATH"];
const testDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "openedup-prompt-genie-controller-"));
process.env["CHAT_DB_PATH"] = path.join(testDirectory, "prompt-genie.sqlite");

resetDatabaseClientForTests();
const [
  { closeChatDatabase },
  {
    handleGetChatPreferences,
    handleGetPromptGenieDefaults,
    handlePromptGenieUpgrade,
    handleSaveChatPreferences,
  },
] = await Promise.all([
  import("../../../platform/database/chatDatabase.js"),
  import("./chat.controller.js"),
]);

after(() => {
  closeChatDatabase();
  resetDatabaseClientForTests();
  fs.rmSync(testDirectory, { recursive: true, force: true });
  if (originalChatDbPath === undefined) delete process.env["CHAT_DB_PATH"];
  else process.env["CHAT_DB_PATH"] = originalChatDbPath;
});

function createMockReqRes(options: {
  body?: unknown;
  headers?: Record<string, string>;
  principal?: { uid: string; email?: string } | undefined;
}) {
  const reqEmitter = new EventEmitter();
  const resEmitter = new EventEmitter();
  const headers: Record<string, string> = {};
  for (const [key, value] of Object.entries(options.headers ?? {})) {
    headers[key.toLowerCase()] = value;
  }

  let statusCode = 200;
  let jsonBody: unknown = undefined;
  const responseHeaders: Record<string, string> = {};

  const req = Object.assign(reqEmitter, {
    id: "req-prompt-genie-test",
    body: options.body ?? {},
    headers,
    principal: options.principal,
    get(name: string) {
      return headers[name.toLowerCase()];
    },
  }) as unknown as Request;

  const res = Object.assign(resEmitter, {
    writableEnded: false,
    setHeader(name: string, value: string) {
      responseHeaders[name.toLowerCase()] = value;
    },
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: unknown) {
      jsonBody = payload;
      (res as unknown as { writableEnded: boolean }).writableEnded = true;
      return res;
    },
  }) as unknown as Response;

  return {
    req,
    res,
    getStatus: () => statusCode,
    getJson: () => jsonBody,
    getHeader: (name: string) => responseHeaders[name.toLowerCase()],
  };
}

test("handleGetPromptGenieDefaults returns all 5 built-in presets and default template", () => {
  const { req, res, getStatus, getJson } = createMockReqRes({});
  handleGetPromptGenieDefaults(req, res);
  assert.equal(getStatus(), 200);
  const body = getJson() as {
    defaultPresetId: string;
    defaultTemplate: string;
    presets: Array<{ id: string }>;
  };
  assert.equal(body.defaultPresetId, "balanced");
  assert.ok(body.defaultTemplate.length > 20);
  assert.deepEqual(
    body.presets.map((preset) => preset.id),
    [...PROMPT_GENIE_BUILTIN_PRESET_IDS]
  );
});

test("handlePromptGenieUpgrade enforces authentication and BYOK key fail-closed", async () => {
  const unauthed = createMockReqRes({
    body: PromptGenieRequestSchema.parse({ draftPrompt: "fix tests", modelId: "gemini-3.8-flash" }),
  });
  await handlePromptGenieUpgrade(unauthed.req, unauthed.res);
  assert.equal(unauthed.getStatus(), 401);
  assert.equal(unauthed.getHeader("www-authenticate"), "Bearer");

  const noKey = createMockReqRes({
    principal: { uid: "user-no-key" },
    body: PromptGenieRequestSchema.parse({ draftPrompt: "fix tests", modelId: "gemini-3.8-flash" }),
  });
  await handlePromptGenieUpgrade(noKey.req, noKey.res);
  assert.equal(noKey.getStatus(), 401);
  const noKeyBody = noKey.getJson() as { error: string };
  assert.match(noKeyBody.error, /MISSING_API_KEY/);
});

test("handlePromptGenieUpgrade validates request schema and returns upgraded prompt with BYOK header", async () => {
  assert.equal(PromptGenieRequestSchema.safeParse({ draftPrompt: "   " }).success, false);

  const valid = createMockReqRes({
    principal: { uid: "user-with-key" },
    headers: { "x-provider-key": "AIzaSyFakeControllerTestKey12345" },
    body: PromptGenieRequestSchema.parse({
      draftPrompt: "refactor checkout flow",
      presetId: "code_spec",
      customInstruction: "Keep acceptance criteria short.",
      modelId: "gemini-3.8-flash",
      composerContext: { swarmMode: "plan", sandboxPolicy: "ask" },
    }),
  });

  await handlePromptGenieUpgrade(valid.req, valid.res, {
    generateChat: async () => ({
      text: JSON.stringify({
        upgradedPrompt: "Refactor checkout flow with clear scope and unit tests.",
        notes: ["Added scope", "Added verification"],
      }),
      modelUsed: "gemini-3.8-flash",
      providerUsed: "google",
      usage: { inputTokens: 90, outputTokens: 50, totalTokens: 140 },
    }),
  });

  assert.equal(valid.getStatus(), 200);
  const body = valid.getJson() as {
    upgradedPrompt: string;
    originalPrompt: string;
    appliedPresetId: string;
    notes: string[];
  };
  assert.equal(body.originalPrompt, "refactor checkout flow");
  assert.equal(body.appliedPresetId, "code_spec");
  assert.match(body.upgradedPrompt, /Refactor checkout flow/);
  assert.deepEqual(body.notes, ["Added scope", "Added verification"]);
});

test("handlePromptGenieUpgrade aborts upstream provider call on client disconnect", async () => {
  let observedAborted = false;
  const ctx = createMockReqRes({
    principal: { uid: "user-abort" },
    headers: { "x-provider-key": "AIzaSyFakeControllerTestKey12345" },
    body: PromptGenieRequestSchema.parse({
      draftPrompt: "write migration guide",
      modelId: "gemini-3.8-flash",
    }),
  });

  const pending = handlePromptGenieUpgrade(ctx.req, ctx.res, {
    generateChat: async (params) =>
      new Promise((_resolve, reject) => {
        params.signal?.addEventListener("abort", () => {
          observedAborted = true;
          reject(new DOMException("Aborted", "AbortError"));
        });
        ctx.req.emit("aborted");
      }),
  });

  await pending;
  assert.equal(observedAborted, true);
  assert.equal(ctx.getJson(), undefined);
});

test("chat preferences round-trip persists promptGenie settings alongside customInstructions", async () => {
  const saveCustom = createMockReqRes({
    principal: { uid: "prefs-owner" },
    body: UpdateChatPreferencesRequestSchema.parse({
      customInstructions: "Use bullet points.",
    }),
  });
  await handleSaveChatPreferences(saveCustom.req, saveCustom.res);
  assert.equal(saveCustom.getStatus(), 200);

  const longMarkdownInstruction =
    `# Markdown Preset\n\n${"Ensure strict invariants and test coverage.\n".repeat(300)}`.trim();
  const longMarkdownTemplate =
    `# System Template\n\n${"Always preserve user intent cleanly.\n".repeat(300)}`.trim();

  const patchGenie = createMockReqRes({
    principal: { uid: "prefs-owner" },
    body: UpdateChatPreferencesRequestSchema.parse({
      promptGenie: {
        defaultPresetId: "structured",
        preferredModelId: "gemini-3.8-flash",
        customSystemTemplate: longMarkdownTemplate,
        customPresets: [
          {
            id: "pr-review",
            name: "PR Review",
            description: "Security + correctness checklist",
            instruction: longMarkdownInstruction,
          },
        ],
      },
    }),
  });
  await handleSaveChatPreferences(patchGenie.req, patchGenie.res);
  assert.equal(patchGenie.getStatus(), 200);

  const readBack = createMockReqRes({ principal: { uid: "prefs-owner" } });
  await handleGetChatPreferences(readBack.req, readBack.res);
  assert.equal(readBack.getStatus(), 200);
  const loaded = readBack.getJson() as {
    customInstructions: string;
    promptGenie?: {
      defaultPresetId: string;
      preferredModelId: string;
      customSystemTemplate: string;
      customPresets: Array<{ id: string; name: string; instruction: string }>;
    };
  };
  assert.equal(loaded.customInstructions, "Use bullet points.");
  assert.equal(loaded.promptGenie?.defaultPresetId, "structured");
  assert.equal(loaded.promptGenie?.preferredModelId, "gemini-3.8-flash");
  assert.equal(loaded.promptGenie?.customSystemTemplate, longMarkdownTemplate);
  assert.equal(loaded.promptGenie?.customPresets[0]?.id, "pr-review");
  assert.equal(loaded.promptGenie?.customPresets[0]?.instruction, longMarkdownInstruction);
});
