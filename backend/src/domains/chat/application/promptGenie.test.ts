import test from "node:test";
import assert from "node:assert/strict";
import {
  PROMPT_GENIE_BUILTIN_PRESET_IDS,
  PromptGenieRequestSchema,
} from "@charan-interiors/contracts";
import {
  PROMPT_GENIE_DEFAULT_PRESET_ID,
  PROMPT_GENIE_DEFAULT_TEMPLATE,
  PromptGenieError,
  buildPromptGenieSystemInstruction,
  getPromptGenieDefaults,
  upgradePromptWithGenie,
} from "./promptGenie.service.js";
import type { LlmGenerateParams, LlmGenerateResult } from "../providers/llm.service.js";

test("getPromptGenieDefaults exposes all 5 built-in presets and balanced default", () => {
  const defaults = getPromptGenieDefaults();
  assert.equal(defaults.defaultPresetId, PROMPT_GENIE_DEFAULT_PRESET_ID);
  assert.equal(defaults.defaultTemplate, PROMPT_GENIE_DEFAULT_TEMPLATE);
  assert.deepEqual(
    defaults.presets.map((preset) => preset.id),
    [...PROMPT_GENIE_BUILTIN_PRESET_IDS]
  );
  for (const preset of defaults.presets) {
    assert.ok(preset.label.length > 0);
    assert.ok(preset.description.length > 0);
    assert.ok(preset.template.length > 20);
  }
});

test("upgradePromptWithGenie supports all 5 built-in presets and preserves original draft verbatim", async () => {
  for (const presetId of PROMPT_GENIE_BUILTIN_PRESET_IDS) {
    let capturedParams: LlmGenerateParams | undefined;
    const mockGenerate = async (params: LlmGenerateParams): Promise<LlmGenerateResult> => {
      capturedParams = params;
      return {
        text: JSON.stringify({
          upgradedPrompt: `[${presetId}] Upgraded: Fix auth token refresh without breaking SSO`,
          notes: ["Clarified constraints", "Added output format"],
        }),
        modelUsed: "gemini-3.8-flash",
        providerUsed: "google",
        usage: { inputTokens: 80, outputTokens: 45, totalTokens: 125 },
      };
    };

    const request = PromptGenieRequestSchema.parse({
      draftPrompt: "  fix auth token refresh without breaking SSO  ",
      presetId,
      modelId: "gemini-3.8-flash",
      composerContext: {
        swarmMode: presetId === "swarm_ready" ? "swarm" : "auto",
        sandboxPolicy: "ask",
        hasAttachments: true,
        quoteCount: 1,
      },
    });

    const response = await upgradePromptWithGenie(request, {
      apiKey: "AIzaSyFakeTestKey1234567890",
      generateChat: mockGenerate,
    });

    assert.equal(response.appliedPresetId, presetId);
    assert.equal(response.originalPrompt, "  fix auth token refresh without breaking SSO  ");
    assert.match(response.upgradedPrompt, /Fix auth token refresh without breaking SSO/);
    assert.deepEqual(response.notes, ["Clarified constraints", "Added output format"]);
    assert.equal(response.providerId, "google");
    assert.equal(response.modelId, "gemini-3.8-flash");
    assert.equal(response.usage?.totalTokens, 125);
    assert.ok(capturedParams?.systemInstruction.includes("STRICT PRESERVATION INVARIANTS"));
    assert.ok(capturedParams?.messages[0]?.content.includes("<user_draft>"));
  }
});

test("upgradePromptWithGenie honors userTemplateOverride and customInstruction", async () => {
  let capturedSystem = "";
  const request = PromptGenieRequestSchema.parse({
    draftPrompt: "review this PR for SQL injection",
    presetId: "custom",
    userTemplateOverride: "Always format as a 3-bullet security checklist.",
    customInstruction: "Keep under 5 lines.",
    modelId: "gemini-3.8-flash",
  });

  const response = await upgradePromptWithGenie(request, {
    apiKey: "AIzaSyFakeTestKey1234567890",
    generateChat: async (params) => {
      capturedSystem = params.systemInstruction;
      return {
        text: '```json\n{"upgradedPrompt":"- Check SQL parameterization\\n- Verify input bounds\\n- Confirm auth checks","notes":["Applied custom checklist"]}\n```',
        modelUsed: "gemini-3.8-flash",
        providerUsed: "google",
      };
    },
  });

  assert.ok(capturedSystem.includes("Always format as a 3-bullet security checklist."));
  assert.ok(capturedSystem.includes("Keep under 5 lines."));
  assert.equal(response.appliedPresetId, "custom");
  assert.equal(response.notes?.[0], "Applied custom checklist");
});

test("upgradePromptWithGenie fails closed when BYOK API key is missing (zero hidden fallbacks)", async () => {
  let calledProvider = false;
  const request = PromptGenieRequestSchema.parse({
    draftPrompt: "write unit tests for billing",
    presetId: "code_spec",
    modelId: "gemini-3.8-flash",
  });

  await assert.rejects(
    () =>
      upgradePromptWithGenie(request, {
        apiKey: undefined,
        generateChat: async () => {
          calledProvider = true;
          return { text: "{}", modelUsed: "gemini-3.8-flash", providerUsed: "google" };
        },
      }),
    (error: unknown) => {
      assert.ok(error instanceof PromptGenieError);
      assert.equal(error.statusCode, 401);
      assert.equal(error.code, "MISSING_API_KEY");
      return true;
    }
  );
  assert.equal(calledProvider, false);
});

test("upgradePromptWithGenie rejects empty model outputs and respects abort signal", async () => {
  const request = PromptGenieRequestSchema.parse({
    draftPrompt: "summarize quarterly metrics",
    presetId: "concise",
    modelId: "gemini-3.8-flash",
  });

  await assert.rejects(
    () =>
      upgradePromptWithGenie(request, {
        apiKey: "AIzaSyFakeTestKey1234567890",
        generateChat: async () => ({
          text: JSON.stringify({ upgradedPrompt: "   " }),
          modelUsed: "gemini-3.8-flash",
          providerUsed: "google",
        }),
      }),
    (error: unknown) => {
      assert.ok(error instanceof PromptGenieError);
      assert.equal(error.code, "EMPTY_UPGRADE");
      return true;
    }
  );

  const controller = new AbortController();
  controller.abort(new DOMException("User cancelled", "AbortError"));
  await assert.rejects(
    () =>
      upgradePromptWithGenie(request, {
        apiKey: "AIzaSyFakeTestKey1234567890",
        signal: controller.signal,
      }),
    (error: unknown) => error instanceof Error && error.name === "AbortError"
  );
});

test("buildPromptGenieSystemInstruction includes plan/swarm and sandboxPolicy composer hints", () => {
  const planSystem = buildPromptGenieSystemInstruction(
    PromptGenieRequestSchema.parse({
      draftPrompt: "audit database indexes",
      presetId: "balanced",
      composerContext: { swarmMode: "plan", sandboxPolicy: "ask", hasAttachments: true },
    })
  );
  assert.ok(planSystem.includes("Active mode is Plan (read-only)"));
  assert.ok(planSystem.includes("Edit policy is Ask edits"));
  assert.ok(planSystem.includes("attached files"));
});
