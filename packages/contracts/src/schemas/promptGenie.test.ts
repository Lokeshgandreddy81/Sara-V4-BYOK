import test from "node:test";
import assert from "node:assert/strict";
import {
  ChatPreferencesSchema,
  PROMPT_GENIE_MAX_CUSTOM_INSTRUCTION_LENGTH,
  PROMPT_GENIE_MAX_DRAFT_LENGTH,
  PROMPT_GENIE_MAX_TEMPLATE_OVERRIDE_LENGTH,
  PromptGenieDefaultsResponseSchema,
  PromptGeniePreferencesSchema,
  PromptGenieRequestSchema,
  PromptGenieResponseSchema,
  UpdateChatPreferencesRequestSchema,
} from "./index.js";

test("PromptGenieRequestSchema validates built-in presets, composer context, and defaults", () => {
  const parsed = PromptGenieRequestSchema.parse({
    draftPrompt: "fix login bug",
    composerContext: {
      swarmMode: "swarm",
      sandboxPolicy: "auto",
      hasAttachments: true,
      quoteCount: 2,
    },
  });

  assert.equal(parsed.presetId, "balanced");
  assert.equal(parsed.draftPrompt, "fix login bug");
  assert.equal(parsed.composerContext?.swarmMode, "swarm");
  assert.equal(parsed.composerContext?.sandboxPolicy, "auto");
});

test("PromptGenieRequestSchema rejects empty/whitespace drafts, oversized inputs, and invalid custom-model combos", () => {
  assert.equal(PromptGenieRequestSchema.safeParse({ draftPrompt: "   \n\t  " }).success, false);
  assert.equal(
    PromptGenieRequestSchema.safeParse({
      draftPrompt: "a".repeat(PROMPT_GENIE_MAX_DRAFT_LENGTH + 1),
    }).success,
    false
  );
  assert.equal(
    PromptGenieRequestSchema.safeParse({
      draftPrompt: "refactor auth",
      customInstruction: "x".repeat(PROMPT_GENIE_MAX_CUSTOM_INSTRUCTION_LENGTH),
      userTemplateOverride: "y".repeat(PROMPT_GENIE_MAX_TEMPLATE_OVERRIDE_LENGTH),
    }).success,
    true
  );
  assert.equal(
    PromptGenieRequestSchema.safeParse({
      draftPrompt: "refactor auth",
      customInstruction: "x".repeat(PROMPT_GENIE_MAX_CUSTOM_INSTRUCTION_LENGTH + 1),
    }).success,
    false
  );
  assert.equal(
    PromptGenieRequestSchema.safeParse({
      draftPrompt: "refactor auth",
      userTemplateOverride: "x".repeat(PROMPT_GENIE_MAX_TEMPLATE_OVERRIDE_LENGTH + 1),
    }).success,
    false
  );
  assert.equal(
    PromptGenieRequestSchema.safeParse({
      draftPrompt: "refactor auth",
      modelId: "custom-model",
      customModel: "my-fast-model",
    }).success,
    false
  );
  assert.equal(
    PromptGenieRequestSchema.safeParse({
      draftPrompt: "refactor auth",
      providerId: "openai",
      modelId: "custom-model",
      customModel: "my-fast-model",
    }).success,
    true
  );
});

test("PromptGenieResponseSchema validates upgraded response and bounded notes", () => {
  const ok = PromptGenieResponseSchema.safeParse({
    upgradedPrompt: "Diagnose and fix the login bug with reproduction steps.",
    originalPrompt: "fix login bug",
    appliedPresetId: "code_spec",
    notes: ["Added acceptance criteria", "Clarified scope"],
    providerId: "google",
    modelId: "gemini-2.5-flash",
    usage: { inputTokens: 120, outputTokens: 85, totalTokens: 205 },
  });
  assert.equal(ok.success, true);

  const tooManyNotes = PromptGenieResponseSchema.safeParse({
    upgradedPrompt: "Upgraded",
    originalPrompt: "draft",
    appliedPresetId: "balanced",
    notes: ["1", "2", "3", "4"],
    providerId: "google",
    modelId: "gemini-2.5-flash",
  });
  assert.equal(tooManyNotes.success, false);
});

test("PromptGeniePreferencesSchema enforces defaults, unique custom preset IDs, and chat preferences compatibility", () => {
  const defaults = PromptGeniePreferencesSchema.parse({});
  assert.equal(defaults.defaultPresetId, "balanced");
  assert.equal(defaults.customSystemTemplate, null);
  assert.deepEqual(defaults.customPresets, []);

  const duplicateIds = PromptGeniePreferencesSchema.safeParse({
    customPresets: [
      { id: "pr-review", name: "PR Review", instruction: "Format as PR review." },
      { id: "pr-review", name: "Duplicate", instruction: "Format as table." },
    ],
  });
  assert.equal(duplicateIds.success, false);

  assert.equal(
    ChatPreferencesSchema.safeParse({
      customInstructions: "Be concise.",
      updatedAt: 123,
      promptGenie: {
        defaultPresetId: "structured",
        preferredModelId: "gemini-2.5-flash",
        customSystemTemplate: "Keep prompts short.",
        customPresets: [
          { id: "study-guide", name: "Study Guide", instruction: "Add quiz checkpoints." },
        ],
      },
    }).success,
    true
  );

  assert.equal(
    UpdateChatPreferencesRequestSchema.safeParse({
      customInstructions: "Be concise.",
      promptGenie: { defaultPresetId: "concise" },
    }).success,
    true
  );
  assert.equal(UpdateChatPreferencesRequestSchema.safeParse({}).success, false);
});

test("PromptGenieDefaultsResponseSchema validates defaults payload", () => {
  const parsed = PromptGenieDefaultsResponseSchema.safeParse({
    defaultPresetId: "balanced",
    defaultTemplate: "Upgrade the user prompt cleanly.",
    presets: [
      {
        id: "balanced",
        label: "Balanced",
        description: "Clear goal, constraints, and output format.",
        template: "Upgrade the user prompt cleanly.",
      },
    ],
  });
  assert.equal(parsed.success, true);
});
