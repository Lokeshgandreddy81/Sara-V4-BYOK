import assert from "node:assert/strict";
import test from "node:test";
import { formatGrillMeBriefMarkdown, parseGrillMeContent } from "./grillMeParser";

test("parseGrillMeContent leaves ordinary markdown untouched", () => {
  const raw = "Here is a normal answer without any grill-me block.";
  const parsed = parseGrillMeContent(raw);
  assert.equal(parsed.prose, raw);
  assert.equal(parsed.question, null);
  assert.equal(parsed.brief, null);
  assert.equal(parsed.isPartialFence, false);
});

test("parseGrillMeContent parses a valid sara-grill-question block and strips it from prose", () => {
  const raw = [
    "Let's align on auth first.",
    "```sara-grill-question",
    JSON.stringify({
      questionNumber: 2,
      estimatedTotal: 4,
      topic: "Sessions & Identity",
      question: "How should multi-workspace users switch when one org requires SAML SSO?",
      rationale: "Affects session storage and logout blast radius.",
      options: [
        { id: "1", label: "Single session + SSO step-up", description: "Smooth switching.", recommended: true },
        { id: "2", label: "Isolated sessions", description: "Strict boundary." },
        { id: "3", label: "Domain-wide SSO", description: "Zero split state." },
      ],
    }),
    "```",
  ].join("\n");

  const parsed = parseGrillMeContent(raw);
  assert.equal(parsed.prose, "Let's align on auth first.");
  assert.equal(parsed.brief, null);
  assert.equal(parsed.isPartialFence, false);
  assert.ok(parsed.question);
  assert.equal(parsed.question.questionNumber, 2);
  assert.equal(parsed.question.estimatedTotal, 4);
  assert.equal(parsed.question.options.length, 3);
  assert.equal(parsed.question.options[0]?.recommended, true);
  assert.equal(parsed.question.options[1]?.recommended, undefined);
});

test("parseGrillMeContent keeps markdown fallback when JSON is malformed", () => {
  const raw = "Intro\n```sara-grill-question\n{not valid json\n```";
  const parsed = parseGrillMeContent(raw);
  assert.equal(parsed.question, null);
  assert.equal(parsed.prose, raw);
});

test("parseGrillMeContent hides partial streaming fences cleanly", () => {
  const raw = 'One quick check:\n```sara-grill-question\n{"questionNumber":1';
  const parsed = parseGrillMeContent(raw);
  assert.equal(parsed.prose, "One quick check:");
  assert.equal(parsed.question, null);
  assert.equal(parsed.isPartialFence, true);
});

test("parseGrillMeContent enforces single recommended option and defaults to first", () => {
  const raw = [
    "```sara-grill-question",
    JSON.stringify({
      question: "Pick a storage option?",
      options: [
        { id: "1", label: "Postgres" },
        { id: "2", label: "Redis" },
      ],
    }),
    "```",
  ].join("\n");
  const parsed = parseGrillMeContent(raw);
  assert.equal(parsed.question?.options[0]?.recommended, true);
  assert.equal(parsed.question?.options[1]?.recommended, undefined);

  const dupRec = [
    "```sara-grill-question",
    JSON.stringify({
      question: "Pick a storage option?",
      options: [
        { id: "1", label: "Postgres", recommended: true },
        { id: "2", label: "Redis", recommended: true },
      ],
    }),
    "```",
  ].join("\n");
  const parsedDup = parseGrillMeContent(dupRec);
  assert.equal(parsedDup.question?.options[0]?.recommended, true);
  assert.equal(parsedDup.question?.options[1]?.recommended, undefined);
});

test("parseGrillMeContent parses sara-grill-brief and formats markdown", () => {
  const raw = [
    "All key decisions are locked.",
    "```sara-grill-brief",
    JSON.stringify({
      title: "Team Auth & SSO",
      decisions: [
        { id: "Q1", area: "Fallback", choice: "Magic link for non-SSO orgs" },
        { id: "Q2", area: "Switching", choice: "Single session + SAML step-up", rationale: "Lowest friction" },
      ],
      assumptions: ["Existing user IDs stay stable"],
      deferred: ["Biometric mobile re-auth"],
    }),
    "```",
  ].join("\n");

  const parsed = parseGrillMeContent(raw);
  assert.equal(parsed.prose, "All key decisions are locked.");
  assert.ok(parsed.brief);
  assert.equal(parsed.brief.decisions.length, 2);
  const md = formatGrillMeBriefMarkdown(parsed.brief);
  assert.match(md, /## Team Auth & SSO — Alignment Brief/);
  assert.match(md, /\*\*Q1 · Fallback:\*\* Magic link for non-SSO orgs/);
  assert.match(md, /### Assumptions/);
  assert.match(md, /### Deferred \/ Out of Scope/);
});
