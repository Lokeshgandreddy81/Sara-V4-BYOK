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

test("PromptGenieRequestSchema validates V2 bounded attachment, quote, and workspace context", () => {
  const parsed = PromptGenieRequestSchema.parse({
    draftPrompt: "review this schema",
    composerContext: {
      swarmMode: "swarm",
      sandboxPolicy: "ask",
      hasAttachments: true,
      quoteCount: 1,
      includeAttachedContext: true,
      attachments: [{ name: "schema.sql", mimeType: "text/plain", size: 2048 }],
      quotes: [{ textPreview: "CREATE TABLE users (id uuid primary key);", sourceLabel: "msg-1" }],
      workspaceContext: {
        projectName: "Sara Core",
        chapterTitle: "Auth Migration",
        activeTeamName: "Backend Squad",
        activeTeamRoles: ["Architect", "Security Reviewer"],
      },
    },
  });

  assert.equal(parsed.composerContext?.attachments?.length, 1);
  assert.equal(parsed.composerContext?.quotes?.length, 1);
  assert.equal(parsed.composerContext?.workspaceContext?.activeTeamRoles?.length, 2);

  const tooManyAttachments = PromptGenieRequestSchema.safeParse({
    draftPrompt: "review",
    composerContext: {
      attachments: Array.from({ length: 11 }, (_, i) => ({ name: `f${i}.txt` })),
    },
  });
  assert.equal(tooManyAttachments.success, false);

  const tooLongQuote = PromptGenieRequestSchema.safeParse({
    draftPrompt: "review",
    composerContext: {
      quotes: [{ textPreview: "q".repeat(241) }],
    },
  });
  assert.equal(tooLongQuote.success, false);
});

test("PromptGenieResponseSchema validates V2 clarifications, improvementTags, swarmStructured, and latencyMs", () => {
  const ok = PromptGenieResponseSchema.safeParse({
    upgradedPrompt: "Objective: Review schema.sql...",
    originalPrompt: "review this schema",
    appliedPresetId: "swarm_ready",
    notes: ["Scoped to attached schema.sql"],
    improvementTags: ["Clarity", "Constraints", "Swarm roles"],
    clarifications: [
      { id: "target-db", label: "Target DB?", suggestion: "Specify PostgreSQL 16 compatibility." },
    ],
    swarmStructured: true,
    providerId: "openai",
    modelId: "gpt-4o-mini",
    usage: { inputTokens: 90, outputTokens: 110, totalTokens: 200, latencyMs: 740 },
  });
  assert.equal(ok.success, true);

  const tooManyClarifications = PromptGenieResponseSchema.safeParse({
    upgradedPrompt: "Upgraded",
    originalPrompt: "draft",
    appliedPresetId: "balanced",
    clarifications: Array.from({ length: 4 }, (_, i) => ({
      id: `c-${i}`,
      label: `Clarify ${i}?`,
      suggestion: `Add detail ${i}.`,
    })),
    providerId: "openai",
    modelId: "gpt-4o-mini",
  });
  assert.equal(tooManyClarifications.success, false);

  const tooManyTags = PromptGenieResponseSchema.safeParse({
    upgradedPrompt: "Upgraded",
    originalPrompt: "draft",
    appliedPresetId: "balanced",
    improvementTags: ["Clarity", "Constraints", "Format", "Extra"],
    providerId: "openai",
    modelId: "gpt-4o-mini",
  });
  assert.equal(tooManyTags.success, false);
});

test("PromptGenieRequestSchema validates T16 lockedSegments byte-for-byte and enforces max-8 cap", () => {
  const valid = PromptGenieRequestSchema.parse({
    draftPrompt: "Rewrite this prompt keeping [[lock]]const TOKEN_LIMIT = 4096;[[/lock]] intact.",
    lockedSegments: ["  const TOKEN_LIMIT = 4096;  "],
  });
  // Preserve exact leading/trailing spaces byte-for-byte
  assert.equal(valid.lockedSegments?.[0], "  const TOKEN_LIMIT = 4096;  ");

  const tooMany = PromptGenieRequestSchema.safeParse({
    draftPrompt: "draft",
    lockedSegments: Array.from({ length: 9 }, (_, i) => `seg-${i}`),
  });
  assert.equal(tooMany.success, false);

  const blankSegment = PromptGenieRequestSchema.safeParse({
    draftPrompt: "draft",
    lockedSegments: ["   "],
  });
  assert.equal(blankSegment.success, false);
});

test("PromptGenieRequestSchema validates T19 missFeedback reasons and bounded note", () => {
  const valid = PromptGenieRequestSchema.parse({
    draftPrompt: "Summarize the API diff.",
    missFeedback: {
      reason: "missed_constraint",
      note: "Keep response under 5 bullet points.",
    },
  });
  assert.equal(valid.missFeedback?.reason, "missed_constraint");
  assert.equal(valid.missFeedback?.note, "Keep response under 5 bullet points.");

  const invalidReason = PromptGenieRequestSchema.safeParse({
    draftPrompt: "Summarize the API diff.",
    missFeedback: { reason: "unknown_reason" },
  });
  assert.equal(invalidReason.success, false);

  const oversizedNote = PromptGenieRequestSchema.safeParse({
    draftPrompt: "Summarize the API diff.",
    missFeedback: { reason: "too_verbose", note: "n".repeat(301) },
  });
  assert.equal(oversizedNote.success, false);
});
