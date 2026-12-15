import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { PromptGenieCustomPreset } from "@charan-interiors/contracts";
import {
  BUILTIN_PROMPT_GENIE_PRESETS,
  PromptGenieControl,
  resolvePromptGeniePresetLabel,
  type PromptGenieControlProps,
} from "./PromptGenieControl";

function createBaseProps(
  overrides: Partial<PromptGenieControlProps> = {}
): PromptGenieControlProps {
  return {
    hasDraft: true,
    isUpgrading: false,
    activePresetId: "balanced",
    activeCustomPresetId: null,
    customPresets: [],
    oneOffInstruction: "",
    isMenuOpen: false,
    menuDirection: "up",
    menuRef: { current: null },
    onTriggerUpgrade: () => {},
    onCancelUpgrade: () => {},
    onToggleMenu: () => {},
    onCloseMenu: () => {},
    onSelectPreset: () => {},
    onChangeOneOffInstruction: () => {},
    onUpgradeWithCurrentOptions: () => {},
    onOpenSettings: () => {},
    ...overrides,
  };
}

test("resolvePromptGeniePresetLabel resolves built-in, custom, and fallback labels", () => {
  const customPresets: PromptGenieCustomPreset[] = [
    {
      id: "pr-review",
      name: "PR Review",
      description: "Strict code review",
      instruction: "Structure as a thorough PR review checklist.",
    },
  ];
  assert.equal(resolvePromptGeniePresetLabel("code_spec", null, customPresets), "Code Spec");
  assert.equal(resolvePromptGeniePresetLabel("custom", "pr-review", customPresets), "PR Review");
  assert.equal(resolvePromptGeniePresetLabel("custom", "missing-id", customPresets), "Balanced");
});

test("PromptGenieControl disables trigger when draft is empty and enables it when non-empty", () => {
  const emptyHtml = renderToStaticMarkup(
    React.createElement(PromptGenieControl, createBaseProps({ hasDraft: false }))
  );
  assert.match(emptyHtml, /data-testid="chat-prompt-genie-trigger"[^>]*disabled=""/);
  assert.doesNotMatch(emptyHtml, /data-testid="prompt-genie-menu"/);

  const activeHtml = renderToStaticMarkup(
    React.createElement(
      PromptGenieControl,
      createBaseProps({ hasDraft: true, activePresetId: "code_spec" })
    )
  );
  assert.doesNotMatch(activeHtml, /data-testid="chat-prompt-genie-trigger"[^>]*disabled=""/);
  assert.match(activeHtml, /aria-label="Refine prompt \(Code Spec, ⌘⇧U\)"/);
  assert.match(activeHtml, />Refine<\/span>/);
});

test("PromptGenieControl renders upgrading state as clickable Cancel trigger with aria-busy", () => {
  const html = renderToStaticMarkup(
    React.createElement(PromptGenieControl, createBaseProps({ hasDraft: false, isUpgrading: true }))
  );
  assert.match(html, /aria-busy="true"/);
  assert.match(html, /aria-label="Cancel prompt refine"/);
  assert.match(html, />Cancel<\/span>/);
  assert.doesNotMatch(html, /data-testid="chat-prompt-genie-trigger"[^>]*disabled=""/);
});

test("PromptGenieControl popover renders built-in & custom presets, tweak input, and zero native selects", () => {
  const customPresets: PromptGenieCustomPreset[] = [
    {
      id: "exec-brief",
      name: "Executive Brief",
      description: "Concise board summary",
      instruction: "Format as an executive brief with risks and owners.",
    },
  ];
  const html = renderToStaticMarkup(
    React.createElement(
      PromptGenieControl,
      createBaseProps({
        isMenuOpen: true,
        activePresetId: "custom",
        activeCustomPresetId: "exec-brief",
        customPresets,
        oneOffInstruction: "Keep under 5 bullets",
      })
    )
  );

  assert.match(html, /data-testid="prompt-genie-menu"/);
  assert.match(html, /rounded-\[4px\]/);
  for (const preset of BUILTIN_PROMPT_GENIE_PRESETS) {
    assert.match(html, new RegExp(`data-testid="prompt-genie-preset-${preset.id}"`));
  }
  assert.match(html, /data-testid="prompt-genie-custom-preset-exec-brief"/);
  assert.match(html, /aria-checked="true"[^>]*data-testid="prompt-genie-custom-preset-exec-brief"/);
  assert.match(html, /data-testid="prompt-genie-tweak-input"/);
  assert.match(html, /value="Keep under 5 bullets"/);
  assert.match(html, /data-testid="prompt-genie-open-settings"/);
  assert.match(html, /data-testid="prompt-genie-popover-upgrade"/);
  assert.doesNotMatch(html, /<select[\s>]/i);
});

test("PromptGenieControl V2 renders attached context toggle and Swarm-structured badge", () => {
  const html = renderToStaticMarkup(
    React.createElement(
      PromptGenieControl,
      createBaseProps({
        isMenuOpen: true,
        includeAttachedContext: true,
        attachedContextCount: 3,
        swarmContextActive: true,
        activeTeamLabel: "Core Architecture",
        onToggleIncludeAttachedContext: () => {},
      })
    )
  );

  assert.match(html, /data-testid="prompt-genie-context-toggle"/);
  assert.match(
    html,
    /aria-checked="true"[^>]*data-testid="prompt-genie-context-toggle"|data-testid="prompt-genie-context-toggle"[^>]*aria-checked="true"/
  );
  assert.match(html, /data-testid="prompt-genie-swarm-badge"/);
  assert.match(html, /Swarm-structured/);
  assert.match(html, /Core Architecture/);

  const disabledContextHtml = renderToStaticMarkup(
    React.createElement(
      PromptGenieControl,
      createBaseProps({
        isMenuOpen: true,
        includeAttachedContext: false,
        attachedContextCount: 0,
        swarmContextActive: false,
        onToggleIncludeAttachedContext: () => {},
      })
    )
  );
  assert.match(disabledContextHtml, /data-testid="prompt-genie-context-toggle"/);
  assert.match(
    disabledContextHtml,
    /aria-checked="false"[^>]*data-testid="prompt-genie-context-toggle"|data-testid="prompt-genie-context-toggle"[^>]*aria-checked="false"/
  );
  assert.doesNotMatch(disabledContextHtml, /data-testid="prompt-genie-swarm-badge"/);
});

test("PromptGenieControl V3 renders pre-flight lint dot, quick-fix chips, and hides them when dismissed", () => {
  const lintResult = {
    status: "needs_clarity" as const,
    issues: [
      {
        code: "conflicting_directives" as const,
        message: "Draft asks for both a brief summary and an exhaustive deep dive.",
      },
    ],
    quickFixes: [
      {
        id: "resolve-length-conflict",
        code: "conflicting_directives" as const,
        label: "Resolve length conflict",
        summary: "Ask for a short summary first, then structured details.",
        appendText: "Lead with a 3-bullet executive summary.",
      },
    ],
  };

  const activeHtml = renderToStaticMarkup(
    React.createElement(
      PromptGenieControl,
      createBaseProps({
        isMenuOpen: true,
        lintResult,
        lintDismissed: false,
        onApplyLintFix: () => {},
        onDismissLint: () => {},
      })
    )
  );
  assert.match(activeHtml, /data-testid="prompt-genie-lint-dot"/);
  assert.match(activeHtml, /data-testid="prompt-genie-lint-panel"/);
  assert.match(activeHtml, /data-testid="prompt-genie-lint-fix-resolve-length-conflict"/);
  assert.match(activeHtml, /data-testid="prompt-genie-lint-dismiss"/);

  const dismissedHtml = renderToStaticMarkup(
    React.createElement(
      PromptGenieControl,
      createBaseProps({
        isMenuOpen: true,
        lintResult,
        lintDismissed: true,
        onApplyLintFix: () => {},
        onDismissLint: () => {},
      })
    )
  );
  assert.doesNotMatch(dismissedHtml, /data-testid="prompt-genie-lint-dot"/);
  assert.doesNotMatch(dismissedHtml, /data-testid="prompt-genie-lint-panel"/);
});
