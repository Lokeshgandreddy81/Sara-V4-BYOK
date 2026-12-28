import assert from "node:assert/strict";
import test from "node:test";
import {
  estimateRuleTokens,
  formatLearnSkillMarkdown,
  parseLearnContent,
  toSkillSlug,
} from "./learnParser";

test("parseLearnContent leaves normal markdown untouched", () => {
  const raw = "Standard reply without any learn block.";
  const parsed = parseLearnContent(raw);
  assert.equal(parsed.prose, raw);
  assert.equal(parsed.draft, null);
  assert.equal(parsed.isPartialFence, false);
});

test("parseLearnContent extracts a valid sara-learn-draft block cleanly", () => {
  const raw = [
    "Captured this preference as a reusable rule.",
    "```sara-learn-draft",
    JSON.stringify({
      title: "Use Vitest instead of Jest",
      summary: "Apply when adding or editing tests in TypeScript repos.",
      recommendedTarget: "instructions",
      rule: "Write unit tests with Vitest, not Jest. Keep tests next to source files.",
    }),
    "```",
  ].join("\n");

  const parsed = parseLearnContent(raw);
  assert.equal(parsed.prose, "Captured this preference as a reusable rule.");
  assert.ok(parsed.draft);
  assert.equal(parsed.draft.title, "Use Vitest instead of Jest");
  assert.equal(parsed.draft.recommendedTarget, "instructions");
  assert.equal(parsed.isPartialFence, false);
});

test("parseLearnContent keeps malformed closed fences as fallback markdown", () => {
  const raw = "Draft:\n```sara-learn-draft\n{invalid\n```";
  const parsed = parseLearnContent(raw);
  assert.equal(parsed.draft, null);
  assert.equal(parsed.prose, raw);
  assert.equal(parsed.isPartialFence, false);
});

test("parseLearnContent hides partial streaming fences cleanly", () => {
  const raw = 'One sec:\n```sara-learn-draft\n{"title":"Rule';
  const parsed = parseLearnContent(raw);
  assert.equal(parsed.prose, "One sec:");
  assert.equal(parsed.draft, null);
  assert.equal(parsed.isPartialFence, true);
});

test("estimateRuleTokens, toSkillSlug, and formatLearnSkillMarkdown behave predictably", () => {
  assert.equal(estimateRuleTokens(""), 0);
  assert.equal(estimateRuleTokens("Always run typecheck before merging."), 9);
  assert.equal(toSkillSlug("Use Vitest, Not Jest!"), "use-vitest-not-jest");
  const md = formatLearnSkillMarkdown(
    {
      title: "Release Checklist",
      summary: "Run before shipping",
      recommendedTarget: "skill",
      rule: "1. Run typecheck.\n2. Run build.",
    },
    "1. Run typecheck.\n2. Run build."
  );
  assert.match(md, /name: release-checklist/);
  assert.match(md, /description: "Run before shipping"/);
  assert.match(md, /1\. Run typecheck\./);
});
