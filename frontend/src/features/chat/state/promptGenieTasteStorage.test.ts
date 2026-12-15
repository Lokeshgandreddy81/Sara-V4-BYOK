import assert from "node:assert/strict";
import test from "node:test";
import {
  appendTasteRuleToTemplate,
  approvePromptGenieTasteSuggestion,
  clearPromptGenieTasteProfile,
  derivePromptGenieTasteSuggestions,
  dismissPromptGenieTasteSuggestion,
  loadPromptGenieTasteProfile,
  recordPromptGenieRevertSignal,
  recordPromptGenieSubmitSignal,
  setPromptGenieTasteEnabled,
  type TasteStorageLike,
} from "./promptGenieTasteStorage";

function createMockStorage(): TasteStorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

test("promptGenieTasteStorage enforces threshold >= 3, per-user isolation, and pause/clear controls", () => {
  const storage = createMockStorage();

  // 1 or 2 verbose reverts never surface a suggestion
  recordPromptGenieRevertSignal("user-a", "fix bug", "x".repeat(200), storage);
  recordPromptGenieRevertSignal("user-a", "fix bug", "x".repeat(200), storage);
  assert.equal(
    derivePromptGenieTasteSuggestions(loadPromptGenieTasteProfile("user-a", storage)).length,
    0
  );

  // 3rd verbose revert surfaces crisp-upgrade suggestion for user-a only
  recordPromptGenieRevertSignal("user-a", "fix bug", "x".repeat(200), storage);
  const suggestionsA = derivePromptGenieTasteSuggestions(
    loadPromptGenieTasteProfile("user-a", storage)
  );
  assert.equal(suggestionsA.length, 1);
  assert.equal(suggestionsA[0]?.id, "concise-no-preamble");

  // Strict per-user isolation: user-b sees zero suggestions
  assert.equal(
    derivePromptGenieTasteSuggestions(loadPromptGenieTasteProfile("user-b", storage)).length,
    0
  );

  // Pausing stops recording new signals
  setPromptGenieTasteEnabled("user-b", false, storage);
  for (let i = 0; i < 4; i += 1) {
    recordPromptGenieRevertSignal("user-b", "fix bug", "x".repeat(200), storage);
  }
  assert.equal(loadPromptGenieTasteProfile("user-b", storage).verboseReverts, 0);

  // Clearing wipes counters cleanly
  clearPromptGenieTasteProfile("user-a", storage);
  assert.equal(loadPromptGenieTasteProfile("user-a", storage).verboseReverts, 0);
  assert.equal(
    derivePromptGenieTasteSuggestions(loadPromptGenieTasteProfile("user-a", storage)).length,
    0
  );
});

test("promptGenieTasteStorage handles approve, dismiss, preset preference signals, and idempotent rule append", () => {
  const storage = createMockStorage();

  for (let i = 0; i < 3; i += 1) {
    recordPromptGenieSubmitSignal(
      "user-c",
      "code_spec",
      "x".repeat(160),
      "short final prompt",
      storage
    );
  }
  const suggestions = derivePromptGenieTasteSuggestions(
    loadPromptGenieTasteProfile("user-c", storage)
  );
  assert.ok(suggestions.some((s) => s.id === "concise-no-preamble"));
  assert.ok(suggestions.some((s) => s.id === "prefer-preset-code_spec"));

  approvePromptGenieTasteSuggestion("user-c", "concise-no-preamble", storage);
  dismissPromptGenieTasteSuggestion("user-c", "prefer-preset-code_spec", storage);
  assert.equal(
    derivePromptGenieTasteSuggestions(loadPromptGenieTasteProfile("user-c", storage)).length,
    0
  );

  const appended = appendTasteRuleToTemplate("Base template.", "Keep upgrades crisp.");
  assert.equal(appended, "Base template.\n- Keep upgrades crisp.");
  assert.equal(appendTasteRuleToTemplate(appended, "Keep upgrades crisp."), appended);
});
