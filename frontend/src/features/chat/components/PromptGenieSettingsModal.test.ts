import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { PromptGeniePreferences } from "@charan-interiors/contracts";
import { PromptGenieSettingsModal } from "./PromptGenieSettingsModal";

function createPrefs(overrides: Partial<PromptGeniePreferences> = {}): PromptGeniePreferences {
  return {
    defaultPresetId: "balanced",
    defaultCustomPresetId: null,
    preferredModelId: null,
    preferredProviderId: null,
    customSystemTemplate: null,
    customPresets: [],
    ...overrides,
  };
}

test("PromptGenieSettingsModal returns empty markup when closed", () => {
  const html = renderToStaticMarkup(
    React.createElement(PromptGenieSettingsModal, {
      isOpen: false,
      onClose: () => {},
      preferences: createPrefs(),
      onSavePreferences: () => {},
    })
  );
  assert.equal(html, "");
});

test("PromptGenieSettingsModal renders default presets, SharpSelectDropdown model picker, borderless close button, and zero native selects", () => {
  const html = renderToStaticMarkup(
    React.createElement(PromptGenieSettingsModal, {
      isOpen: true,
      onClose: () => {},
      preferences: createPrefs({ defaultPresetId: "code_spec" }),
      onSavePreferences: () => {},
    })
  );

  assert.match(html, /data-testid="prompt-genie-settings-modal"/);
  assert.match(html, /role="dialog"/);
  assert.match(html, /aria-label="Close Prompt Refine settings"[^>]*border-0 bg-transparent/);
  assert.match(html, /aria-checked="true"[^>]*data-testid="prompt-genie-default-preset-code_spec"/);
  assert.match(html, /data-testid="prompt-genie-model-trigger"/);
  assert.match(html, /Use active chat model \(default\)/);
  assert.match(html, /data-testid="prompt-genie-open-template-editor"/);
  assert.match(html, />Default<\/span>/);
  assert.match(html, /tabular-nums/);
  assert.match(html, /No custom presets yet/);
  assert.match(html, /data-testid="prompt-genie-save-settings"/);
  assert.doesNotMatch(html, /<select[\s>]/i);
});

test("PromptGenieSettingsModal reflects customized template badge, default custom preset, and edit/delete actions", () => {
  const html = renderToStaticMarkup(
    React.createElement(PromptGenieSettingsModal, {
      isOpen: true,
      onClose: () => {},
      preferences: createPrefs({
        defaultPresetId: "custom",
        defaultCustomPresetId: "pr-checklist",
        customSystemTemplate: "Always output numbered engineering criteria.",
        customPresets: [
          {
            id: "pr-checklist",
            name: "PR Checklist",
            description: "Review format",
            instruction: "Turn draft into a strict PR review checklist.",
          },
        ],
      }),
      onSavePreferences: () => {},
    })
  );

  assert.match(html, />Customized<\/span>/);
  assert.match(
    html,
    /aria-checked="true"[^>]*data-testid="prompt-genie-default-custom-pr-checklist"[^>]*>Default<\/button>/
  );
  assert.match(html, /Always output numbered engineering criteria\./);
  assert.match(html, /data-testid="prompt-genie-saved-preset-pr-checklist"/);
  assert.match(html, /data-testid="prompt-genie-edit-preset-pr-checklist"/);
  assert.match(html, /data-testid="prompt-genie-delete-preset-pr-checklist"/);
  assert.match(html, /PR Checklist/);
});

test("PromptGenieSettingsModal T18 renders Learned Rules controls and candidate suggestions", () => {
  const html = renderToStaticMarkup(
    React.createElement(PromptGenieSettingsModal, {
      isOpen: true,
      onClose: () => {},
      preferences: {
        defaultPresetId: "balanced",
        defaultCustomPresetId: null,
        preferredModelId: null,
        preferredProviderId: null,
        customSystemTemplate: null,
        customPresets: [],
      },
      onSavePreferences: () => {},
      userId: "user-taste-1",
      initialTasteProfile: {
        enabled: true,
        verboseReverts: 3,
        shorteningEdits: 0,
        presetUsage: {},
        dismissedSuggestionIds: [],
        approvedSuggestionIds: [],
      },
    })
  );

  assert.match(html, /data-testid="prompt-genie-taste-section"/);
  assert.match(html, /data-testid="prompt-genie-taste-toggle"/);
  assert.match(html, /data-testid="prompt-genie-taste-clear"/);
  assert.match(html, /data-testid="prompt-genie-taste-suggestion-concise-no-preamble"/);
  assert.match(html, /data-testid="prompt-genie-taste-approve-concise-no-preamble"/);
  assert.match(html, /data-testid="prompt-genie-taste-edit-concise-no-preamble"/);
  assert.match(html, /data-testid="prompt-genie-taste-dismiss-concise-no-preamble"/);
});
