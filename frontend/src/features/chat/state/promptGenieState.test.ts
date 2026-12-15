import assert from "node:assert/strict";
import test from "node:test";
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
