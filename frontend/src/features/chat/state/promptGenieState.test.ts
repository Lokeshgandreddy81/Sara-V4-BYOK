import assert from "node:assert/strict";
import test from "node:test";
import {
  PROMPT_GENIE_MAX_ATTACHMENTS,
  PROMPT_GENIE_MAX_QUOTES,
  PROMPT_GENIE_MAX_QUOTE_PREVIEW_LENGTH,
} from "@charan-interiors/contracts";
import {
  canUndoPromptGenie,
  createInitialPromptGenieState,
  getActivePromptGenieDraft,
  getOriginalPromptDraft,
  hasActivePromptGenieReview,
  loadLocalPromptGeniePreferences,
  promptGenieReducer,
  saveLocalPromptGeniePreferences,
} from "./promptGenieState";
import {
  buildPromptGenieComposerContext,
  fetchPromptGenieDefaults,
  isAbortError,
  savePromptGeniePreferences,
  upgradePromptWithGenieApi,
} from "../services/promptGenieApi";

test("promptGenieReducer handles multi-round upgrades, stepBack, and 1-click revert to original", () => {
  const customDefaultState = createInitialPromptGenieState(
    "saved:conv-custom",
    "custom",
    "pr-review"
  );
  assert.equal(customDefaultState.activePresetId, "custom");
  assert.equal(customDefaultState.activeCustomPresetId, "pr-review");

  let state = createInitialPromptGenieState("saved:conv-1");
  assert.equal(canUndoPromptGenie(state), false);
  assert.equal(hasActivePromptGenieReview(state), false);

  state = promptGenieReducer(state, { type: "START_UPGRADE", originalDraft: "fix login bug" });
  assert.equal(state.isUpgrading, true);
  assert.equal(getOriginalPromptDraft(state), "fix login bug");

  state = promptGenieReducer(state, {
    type: "UPGRADE_SUCCEEDED",
    upgradedPrompt: "Investigate and fix the login bug with regression tests.",
    notes: ["Added scope", "Added test criteria"],
    appliedPresetId: "balanced",
    appliedPresetLabel: "Balanced",
  });
  assert.equal(state.isUpgrading, false);
  assert.equal(canUndoPromptGenie(state), true);
  assert.equal(hasActivePromptGenieReview(state), true);
  assert.equal(
    getActivePromptGenieDraft(state),
    "Investigate and fix the login bug with regression tests."
  );

  // Second upgrade (re-roll / refine)
  state = promptGenieReducer(state, {
    type: "START_UPGRADE",
    originalDraft: "Investigate and fix the login bug with regression tests.",
  });
  state = promptGenieReducer(state, {
    type: "UPGRADE_SUCCEEDED",
    upgradedPrompt: "1. Reproduce login bug\n2. Patch root cause\n3. Add unit test",
    notes: ["Structured into numbered steps"],
    appliedPresetId: "structured",
    appliedPresetLabel: "Structured",
  });
  assert.equal(state.history.length, 3);
  assert.equal(getOriginalPromptDraft(state), "fix login bug");

  // Step back goes to v1
  state = promptGenieReducer(state, { type: "STEP_BACK" });
  assert.equal(state.activeIndex, 1);
  assert.equal(
    getActivePromptGenieDraft(state),
    "Investigate and fix the login bug with regression tests."
  );

  // Revert to original preserves raw draft in history[0] until reset
  const originalBeforeRevert = getOriginalPromptDraft(state);
  assert.equal(originalBeforeRevert, "fix login bug");
  state = promptGenieReducer(state, { type: "REVERT_TO_ORIGINAL" });
  assert.equal(canUndoPromptGenie(state), false);
  assert.equal(hasActivePromptGenieReview(state), false);
});

test("manual user edits after upgrade preserve original draft for 1-click revert", () => {
  let state = createInitialPromptGenieState("saved:conv-2");
  state = promptGenieReducer(state, { type: "START_UPGRADE", originalDraft: "rough idea" });
  state = promptGenieReducer(state, {
    type: "UPGRADE_SUCCEEDED",
    upgradedPrompt: "Clear structured prompt for rough idea.",
    appliedPresetId: "balanced",
  });

  state = promptGenieReducer(state, {
    type: "USER_EDITED_TEXT",
    nextText: "Clear structured prompt for rough idea + my manual tweak.",
  });
  assert.equal(
    getActivePromptGenieDraft(state),
    "Clear structured prompt for rough idea + my manual tweak."
  );
  assert.equal(getOriginalPromptDraft(state), "rough idea");
  assert.equal(canUndoPromptGenie(state), true);

  // Toggle original preview
  state = promptGenieReducer(state, { type: "TOGGLE_ORIGINAL_PREVIEW" });
  assert.equal(state.showingOriginalPreview, true);
});

test("switching conversation scope resets upgrade history cleanly without bleeding drafts", () => {
  let state = createInitialPromptGenieState("saved:conv-a");
  state = promptGenieReducer(state, { type: "SET_PRESET", presetId: "code_spec" });
  state = promptGenieReducer(state, { type: "START_UPGRADE", originalDraft: "draft a" });
  state = promptGenieReducer(state, {
    type: "UPGRADE_SUCCEEDED",
    upgradedPrompt: "upgraded draft a",
    appliedPresetId: "code_spec",
  });

  state = promptGenieReducer(state, { type: "SWITCH_SCOPE", scopeId: "saved:conv-b" });
  assert.equal(state.scopeId, "saved:conv-b");
  assert.equal(state.history.length, 0);
  assert.equal(hasActivePromptGenieReview(state), false);
  // Active preset preference remains intact across conversations
  assert.equal(state.activePresetId, "code_spec");
});

test("canceling an in-flight first upgrade clears phantom history and does not set error", () => {
  let state = createInitialPromptGenieState("saved:conv-cancel");
  state = promptGenieReducer(state, { type: "START_UPGRADE", originalDraft: "keep me intact" });
  assert.equal(state.isUpgrading, true);

  state = promptGenieReducer(state, { type: "UPGRADE_CANCELLED" });
  assert.equal(state.isUpgrading, false);
  assert.equal(state.error, null);
  assert.equal(state.history.length, 0);
  assert.equal(hasActivePromptGenieReview(state), false);
});

test("local Prompt Genie preferences round-trip cleanly per user", () => {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };

  saveLocalPromptGeniePreferences(
    "user-1",
    {
      defaultPresetId: "concise",
      preferredModelId: "gemini-3.8-flash",
      preferredProviderId: "google",
      customSystemTemplate: "Be ultra concise.",
      customPresets: [
        {
          id: "pr-review",
          name: "PR Review",
          description: "Review checklist",
          instruction: "Format as a code review request.",
        },
      ],
    },
    mockStorage
  );

  const loaded = loadLocalPromptGeniePreferences("user-1", mockStorage);
  assert.equal(loaded.defaultPresetId, "concise");
  assert.equal(loaded.preferredModelId, "gemini-3.8-flash");
  assert.equal(loaded.customPresets[0]?.id, "pr-review");

  const guest = loadLocalPromptGeniePreferences("user-2", mockStorage);
  assert.equal(guest.defaultPresetId, "balanced");
  assert.equal(guest.customPresets.length, 0);
});

test("promptGenieApi forwards BYOK headers, validates responses, and propagates AbortSignal", async () => {
  let capturedHeaders: Headers | undefined;
  let capturedSignal: AbortSignal | null | undefined;
  const controller = new AbortController();

  const response = await upgradePromptWithGenieApi(
    {
      request: {
        draftPrompt: "refactor auth",
        presetId: "code_spec",
      },
      extraHeaders: { "x-provider-key": "test-key-1234567890" },
      expectedUserId: "user-api",
      signal: controller.signal,
    },
    {
      getAccessToken: async () => "token-xyz",
      fetcher: async (_input, init) => {
        capturedHeaders = new Headers(init?.headers);
        capturedSignal = init?.signal;
        return new Response(
          JSON.stringify({
            upgradedPrompt: "Refactor auth module with explicit unit tests.",
            originalPrompt: "refactor auth",
            appliedPresetId: "code_spec",
            notes: ["Added test criteria"],
            providerId: "google",
            modelId: "gemini-3.8-flash",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      },
    }
  );

  assert.equal(capturedHeaders?.get("authorization"), "Bearer token-xyz");
  assert.equal(capturedHeaders?.get("x-provider-key"), "test-key-1234567890");
  assert.equal(capturedSignal, controller.signal);
  assert.equal(response.appliedPresetId, "code_spec");

  // Abort test
  const abortController = new AbortController();
  abortController.abort();
  await assert.rejects(
    () =>
      upgradePromptWithGenieApi(
        {
          request: { draftPrompt: "cancel me", presetId: "balanced" },
          signal: abortController.signal,
        },
        {
          getAccessToken: async () => "token-xyz",
          fetcher: async (_input, init) => {
            if (init?.signal?.aborted) {
              throw new DOMException("Aborted", "AbortError");
            }
            return new Response("{}");
          },
        }
      ),
    (err: unknown) => isAbortError(err)
  );

  // Defaults + preferences PATCH test
  const defaults = await fetchPromptGenieDefaults(
    {},
    {
      fetcher: async () =>
        new Response(
          JSON.stringify({
            defaultPresetId: "balanced",
            defaultTemplate: "Default template text",
            presets: [
              {
                id: "balanced",
                label: "Balanced",
                description: "Clear and structured.",
                template: "Upgrade clearly.",
              },
            ],
          }),
          { status: 200 }
        ),
    }
  );
  assert.equal(defaults.defaultPresetId, "balanced");

  const saved = await savePromptGeniePreferences(
    {
      defaultPresetId: "structured",
      preferredModelId: null,
      preferredProviderId: null,
      customSystemTemplate: null,
      customPresets: [],
    },
    "user-api",
    {
      getAccessToken: async () => "token-xyz",
      fetcher: async () =>
        new Response(
          JSON.stringify({
            customInstructions: "",
            updatedAt: Date.now(),
            promptGenie: {
              defaultPresetId: "structured",
              preferredModelId: null,
              preferredProviderId: null,
              customSystemTemplate: null,
              customPresets: [],
            },
          }),
          { status: 200 }
        ),
    }
  );
  assert.equal(saved.promptGenie?.defaultPresetId, "structured");
});

test("promptGenieReducer V2 handles diff/original mutual exclusion, clarifications, quality signals, and context toggle", () => {
  let state = createInitialPromptGenieState("saved:conv-v2");
  assert.equal(state.includeAttachedContext, true);

  state = promptGenieReducer(state, { type: "SET_INCLUDE_ATTACHED_CONTEXT", include: false });
  assert.equal(state.includeAttachedContext, false);

  state = promptGenieReducer(state, { type: "START_UPGRADE", originalDraft: "plan migration" });
  state = promptGenieReducer(state, {
    type: "UPGRADE_SUCCEEDED",
    upgradedPrompt: "1. Audit schema\n2. Run migration\n3. Verify rollback",
    notes: ["Added rollback verification"],
    improvementTags: ["Added constraints", "Structured phases", "Rollback safety"],
    clarifications: [
      { id: "downtime", label: "Zero downtime?", suggestion: "Require zero-downtime migration." },
      { id: "db-engine", label: "Postgres 16?", suggestion: "Target PostgreSQL 16." },
    ],
    swarmStructured: true,
    usage: { inputTokens: 80, outputTokens: 160, totalTokens: 240, latencyMs: 620 },
    appliedPresetId: "swarm_ready",
    appliedPresetLabel: "Swarm Ready",
  });

  assert.equal(state.lastSwarmStructured, true);
  assert.deepEqual(state.lastImprovementTags, [
    "Added constraints",
    "Structured phases",
    "Rollback safety",
  ]);
  assert.equal(state.lastClarifications.length, 2);
  assert.equal(state.lastUsage?.totalTokens, 240);

  // Toggling diff view opens diff and closes original preview
  state = promptGenieReducer(state, { type: "TOGGLE_ORIGINAL_PREVIEW" });
  assert.equal(state.showingOriginalPreview, true);
  assert.equal(state.showingDiffView, false);

  state = promptGenieReducer(state, { type: "TOGGLE_DIFF_VIEW" });
  assert.equal(state.showingDiffView, true);
  assert.equal(state.showingOriginalPreview, false);

  state = promptGenieReducer(state, { type: "TOGGLE_ORIGINAL_PREVIEW" });
  assert.equal(state.showingOriginalPreview, true);
  assert.equal(state.showingDiffView, false);

  // Dismissing a clarification chip removes only that chip
  state = promptGenieReducer(state, { type: "DISMISS_CLARIFICATION", clarificationId: "downtime" });
  assert.deepEqual(
    state.lastClarifications.map((chip) => chip.id),
    ["db-engine"]
  );
});

test("buildPromptGenieComposerContext omits attached metadata when includeAttachedContext is false and caps oversized inputs", () => {
  const excluded = buildPromptGenieComposerContext({
    swarmMode: "plan",
    sandboxPolicy: "ask",
    includeAttachedContext: false,
    attachments: [{ name: "spec.pdf", mimeType: "application/pdf", size: 4096 }],
    quotes: [{ text: "Quoted requirement", sourceLabel: "Chat #1" }],
    projectName: "Sara V4",
    chapterTitle: "Chapter 2",
    activeTeamName: "Core Team",
    activeTeamRoles: ["Architect (System design)", "QA (Verification)"],
  });

  assert.equal(excluded.includeAttachedContext, false);
  assert.equal(excluded.hasAttachments, true);
  assert.equal(excluded.quoteCount, 1);
  assert.equal(excluded.attachments, undefined);
  assert.equal(excluded.quotes, undefined);
  assert.equal(excluded.workspaceContext, undefined);

  const included = buildPromptGenieComposerContext({
    swarmMode: "auto",
    includeAttachedContext: true,
    attachments: Array.from({ length: PROMPT_GENIE_MAX_ATTACHMENTS + 3 }, (_, idx) => ({
      name: `/Users/secret/path/file-${idx}.ts`,
      mimeType: "text/typescript",
      size: 100 + idx,
    })),
    quotes: Array.from({ length: PROMPT_GENIE_MAX_QUOTES + 3 }, (_, idx) => ({
      text: `Quote ${idx}: ` + "x".repeat(PROMPT_GENIE_MAX_QUOTE_PREVIEW_LENGTH + 100),
      sourceLabel: `Source ${idx}`,
    })),
    projectName: "Sara V4",
    activeTeamName: "Core Team",
    activeTeamRoles: Array.from({ length: 15 }, (_, idx) => `Role ${idx}`),
  });

  assert.equal(included.includeAttachedContext, true);
  assert.equal(included.hasAttachments, true);
  assert.equal(included.quoteCount, PROMPT_GENIE_MAX_QUOTES + 3);
  assert.equal(included.attachments?.length, PROMPT_GENIE_MAX_ATTACHMENTS);
  assert.equal(included.attachments?.[0]?.name, "file-0.ts");
  assert.equal(included.quotes?.length, PROMPT_GENIE_MAX_QUOTES);
  assert.ok(
    (included.quotes?.[0]?.textPreview.length ?? 0) <= PROMPT_GENIE_MAX_QUOTE_PREVIEW_LENGTH
  );
  assert.equal(included.workspaceContext?.projectName, "Sara V4");
  assert.equal(included.workspaceContext?.activeTeamName, "Core Team");
  assert.equal(included.workspaceContext?.activeTeamRoles?.length, 12);
});
