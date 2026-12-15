import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  PromptGenieReviewBanner,
  type PromptGenieReviewBannerProps,
} from "./PromptGenieReviewBanner";

function createBaseProps(
  overrides: Partial<PromptGenieReviewBannerProps> = {}
): PromptGenieReviewBannerProps {
  return {
    visible: true,
    error: null,
    presetLabel: "Balanced",
    notes: ["Clarified deliverables and test expectations."],
    improvementTags: ["Added constraints", "Clarified output", "Scoped tests"],
    clarifications: [
      { id: "target-env", label: "Target Node 22?", suggestion: "Assume Node.js 22 LTS." },
      { id: "strict-ts", label: "Strict TS?", suggestion: "Enforce strict TypeScript checks." },
    ],
    swarmStructured: false,
    usage: { inputTokens: 120, outputTokens: 240, totalTokens: 360, latencyMs: 840 },
    originalDraft: "fix auth middleware bug",
    upgradedDraft: "Investigate and fix the auth middleware bug with regression tests.",
    showingOriginalPreview: false,
    showingDiffView: false,
    isUpgrading: false,
    onToggleOriginalPreview: () => {},
    onToggleDiffView: () => {},
    onApplyClarification: () => {},
    onReroll: () => {},
    onRevertToOriginal: () => {},
    onDismiss: () => {},
    onOpenProviders: () => {},
    ...overrides,
  };
}

test("PromptGenieReviewBanner renders improvement tags, usage meta with tabular-nums, swarm badge, and clarification chips", () => {
  const html = renderToStaticMarkup(
    React.createElement(
      PromptGenieReviewBanner,
      createBaseProps({
        presetLabel: "Swarm Ready",
        swarmStructured: true,
        usage: { totalTokens: 1250, latencyMs: 1500 },
        improvementTags: ["Tag 1", "Tag 2", "Tag 3", "Tag 4 should be capped"],
        clarifications: [
          { id: "c1", label: "Chip 1", suggestion: "Add chip 1" },
          { id: "c2", label: "Chip 2", suggestion: "Add chip 2" },
          { id: "c3", label: "Chip 3", suggestion: "Add chip 3" },
          { id: "c4", label: "Chip 4 capped", suggestion: "Add chip 4" },
        ],
      })
    )
  );

  assert.match(html, /data-testid="prompt-genie-review-banner"/);
  assert.match(html, /data-testid="prompt-genie-review-swarm-badge"/);
  assert.match(html, /Swarm-structured/);
  assert.match(html, /data-testid="prompt-genie-usage-meta"/);
  assert.match(html, /tabular-nums/);
  assert.match(html, /1,250 tok · 1\.5s/);

  const tagMatches = html.match(/data-testid="prompt-genie-improvement-tag"/g) ?? [];
  assert.equal(tagMatches.length, 3);
  assert.doesNotMatch(html, /Tag 4 should be capped/);

  assert.match(html, /data-testid="prompt-genie-clarifications"/);
  assert.match(html, /data-testid="prompt-genie-clarification-chip-c1"/);
  assert.match(html, /data-testid="prompt-genie-clarification-chip-c3"/);
  assert.doesNotMatch(html, /prompt-genie-clarification-chip-c4/);
});

test("PromptGenieReviewBanner renders word-level diff segments when showingDiffView is true", () => {
  const html = renderToStaticMarkup(
    React.createElement(
      PromptGenieReviewBanner,
      createBaseProps({
        showingDiffView: true,
        originalDraft: "fix login bug",
        upgradedDraft: "fix OAuth login crash",
      })
    )
  );

  assert.match(html, /data-testid="prompt-genie-diff-view"/);
  assert.match(html, /data-diff-kind="removed"[^>]*>bug<\/span>/);
  assert.match(html, /data-diff-kind="added"[^>]*>OAuth/);
  assert.match(html, /data-diff-kind="added"[^>]*>crash<\/span>/);
  assert.doesNotMatch(html, /data-testid="prompt-genie-original-preview"/);
});

test("PromptGenieReviewBanner renders Original draft preview when showingOriginalPreview is true", () => {
  const html = renderToStaticMarkup(
    React.createElement(
      PromptGenieReviewBanner,
      createBaseProps({
        showingOriginalPreview: true,
        showingDiffView: false,
        originalDraft: "raw original draft text",
      })
    )
  );

  assert.match(html, /data-testid="prompt-genie-original-preview"/);
  assert.match(html, /raw original draft text/);
  assert.doesNotMatch(html, /data-testid="prompt-genie-diff-view"/);
});

test("PromptGenieReviewBanner renders BYOK error banner with Connect API key CTA", () => {
  const html = renderToStaticMarkup(
    React.createElement(
      PromptGenieReviewBanner,
      createBaseProps({
        visible: false,
        error: "Missing BYOK API key for OpenAI.",
      })
    )
  );

  assert.match(html, /data-testid="prompt-genie-error-banner"/);
  assert.match(html, /Connect API key/);
  assert.doesNotMatch(html, /data-testid="prompt-genie-review-banner"/);
});

test("PromptGenieReviewBanner T17 renders Bake-off pill only when original and upgraded drafts differ", () => {
  const diffHtml = renderToStaticMarkup(
    React.createElement(
      PromptGenieReviewBanner,
      createBaseProps({
        originalDraft: "fix login bug",
        upgradedDraft: "Investigate and fix login bug with tests.",
        onCompareOutputs: () => {},
      })
    )
  );
  assert.match(diffHtml, /data-testid="prompt-genie-bakeoff"/);
  assert.match(diffHtml, />Bake-off<\/button>/);

  const sameHtml = renderToStaticMarkup(
    React.createElement(
      PromptGenieReviewBanner,
      createBaseProps({
        originalDraft: "exact same text",
        upgradedDraft: "exact same text",
        onCompareOutputs: () => {},
      })
    )
  );
  assert.doesNotMatch(sameHtml, /data-testid="prompt-genie-bakeoff"/);
});
