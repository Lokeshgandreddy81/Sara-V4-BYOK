import assert from "node:assert/strict";
import test from "node:test";
import {
  PLAN_MODE_TEMPLATE,
  SLASH_DIRECTIVE_IDS,
  buildSlashDirectivePrompt,
  parseDirectSubmitSlashCommand,
  type SlashDirectiveId,
} from "./slashCommandDirectives";

test("SLASH_DIRECTIVE_IDS lists all Antigravity and Codex prompt-priming directives", () => {
  assert.deepEqual(SLASH_DIRECTIVE_IDS, [
    "btw",
    "goal",
    "browser",
    "grill-me",
    "teamwork",
    "learn",
    "boost",
    "review",
    "diff",
  ]);
});

test("buildSlashDirectivePrompt handles empty and whitespace-only drafts with cursor at end", () => {
  for (const id of SLASH_DIRECTIVE_IDS) {
    const emptyResult = buildSlashDirectivePrompt(id, "");
    const whitespaceResult = buildSlashDirectivePrompt(id, "   \n\t  ");

    assert.equal(emptyResult.text.length > 0, true, `${id} should return non-empty prompt`);
    assert.equal(emptyResult.cursor, emptyResult.text.length, `${id} cursor should be at end`);
    assert.deepEqual(
      whitespaceResult,
      emptyResult,
      `${id} should treat whitespace-only draft as empty`
    );
  }

  assert.equal(
    buildSlashDirectivePrompt("goal", "").text,
    "Run autonomously and verify each step until this goal is completely finished:\n"
  );
  assert.equal(
    buildSlashDirectivePrompt("browser", "").text,
    "Use web/browser tools to complete this task:\n"
  );
  assert.equal(
    buildSlashDirectivePrompt("grill-me", "").text,
    "Interview me with focused questions to align on requirements and edge cases before planning:\n"
  );
  assert.equal(
    buildSlashDirectivePrompt("learn", "").text,
    "Save this correction or setup as reusable guidance for future tasks:\n"
  );
});

test("buildSlashDirectivePrompt preserves non-empty user drafts cleanly and places cursor at end", () => {
  const userDraft = "  Refactor auth middleware and add regression tests  ";
  const expectedDraft = "Refactor auth middleware and add regression tests";

  for (const id of SLASH_DIRECTIVE_IDS) {
    const result = buildSlashDirectivePrompt(id, userDraft);
    assert.ok(
      result.text.endsWith(expectedDraft),
      `${id} should preserve trimmed user draft at the end`
    );
    assert.equal(result.cursor, result.text.length, `${id} cursor should point to text end`);

    // Idempotency: calling again on the generated output should not double-prefix
    const secondPass = buildSlashDirectivePrompt(id, result.text);
    assert.equal(secondPass.text, result.text, `${id} should not double-prefix existing directive`);
  }
});

test("buildSlashDirectivePrompt sets recommendedSwarmMode, reasoningBoost, and autoApprove accurately", () => {
  const expectedModes: Record<
    SlashDirectiveId,
    { swarmMode?: "auto" | "plan" | "swarm"; reasoningBoost?: boolean; autoApprove?: boolean }
  > = {
    btw: {},
    goal: { swarmMode: "auto", reasoningBoost: true, autoApprove: true },
    browser: { swarmMode: "auto" },
    "grill-me": { swarmMode: "plan" },
    teamwork: { swarmMode: "swarm" },
    learn: {},
    boost: { swarmMode: "auto", reasoningBoost: true },
    review: { swarmMode: "plan" },
    diff: { swarmMode: "plan" },
  };

  for (const id of SLASH_DIRECTIVE_IDS) {
    const result = buildSlashDirectivePrompt(id, "Check deployment pipeline");
    assert.equal(result.recommendedSwarmMode, expectedModes[id].swarmMode);
    assert.equal(result.recommendedReasoningBoost, expectedModes[id].reasoningBoost);
    assert.equal(result.recommendedAutoApprove, expectedModes[id].autoApprove);
  }
});

const PRIMING_DIRECTIVE_IDS = SLASH_DIRECTIVE_IDS.filter((id) => id !== "btw");

test("parseDirectSubmitSlashCommand sends the stripped task for /plan and switches to plan mode", () => {
  assert.deepEqual(parseDirectSubmitSlashCommand("  /plan  Migrate the auth service\nto JWT  "), {
    id: "plan",
    action: "send",
    text: "Migrate the auth service\nto JWT",
    cursor: "Migrate the auth service\nto JWT".length,
    recommendedSwarmMode: "plan",
  });
  assert.equal(parseDirectSubmitSlashCommand("/PLAN ship it")?.text, "ship it");
});

test("parseDirectSubmitSlashCommand prefills the plan template for a bare /plan", () => {
  for (const draft of ["/plan", "/plan   ", "/Plan\n"]) {
    assert.deepEqual(parseDirectSubmitSlashCommand(draft), {
      id: "plan",
      action: "prefill",
      text: PLAN_MODE_TEMPLATE,
      cursor: PLAN_MODE_TEMPLATE.length,
      recommendedSwarmMode: "plan",
    });
  }
});

test("parseDirectSubmitSlashCommand expands every priming directive with a task into a sendable prompt", () => {
  assert.deepEqual(PRIMING_DIRECTIVE_IDS, [
    "goal",
    "browser",
    "grill-me",
    "teamwork",
    "learn",
    "boost",
    "review",
    "diff",
  ]);
  for (const id of PRIMING_DIRECTIVE_IDS) {
    const expected = buildSlashDirectivePrompt(id, "Harden the upload flow");
    const parsed = parseDirectSubmitSlashCommand(`/${id}   Harden the upload flow  `);
    assert.deepEqual(parsed, { id, action: "send", ...expected }, `/${id} should expand on submit`);
    assert.ok(!parsed?.text.startsWith("/"), `/${id} must not send the raw slash command`);
  }
});

test("parseDirectSubmitSlashCommand prefills the directive prefix when no task follows", () => {
  for (const id of PRIMING_DIRECTIVE_IDS) {
    const expected = buildSlashDirectivePrompt(id, "");
    assert.deepEqual(
      parseDirectSubmitSlashCommand(`/${id}`),
      { id, action: "prefill", ...expected },
      `/${id} without a task should prefill instead of sending`
    );
  }
});

test("parseDirectSubmitSlashCommand carries each directive's mode, boost, and auto-approve side effects", () => {
  const goal = parseDirectSubmitSlashCommand("/GOAL finish the migration");
  assert.equal(goal?.id, "goal");
  assert.equal(goal?.recommendedSwarmMode, "auto");
  assert.equal(goal?.recommendedReasoningBoost, true);
  assert.equal(goal?.recommendedAutoApprove, true);

  assert.equal(parseDirectSubmitSlashCommand("/teamwork split it")?.recommendedSwarmMode, "swarm");
  assert.equal(parseDirectSubmitSlashCommand("/grill-me")?.recommendedSwarmMode, "plan");
  assert.equal(parseDirectSubmitSlashCommand("/boost x")?.recommendedReasoningBoost, true);
  assert.equal(parseDirectSubmitSlashCommand("/learn x")?.recommendedSwarmMode, undefined);
});

test("parseDirectSubmitSlashCommand ignores ordinary text, /btw, and look-alike commands", () => {
  for (const draft of [
    "Plan the sprint",
    "please /plan this",
    "/planning session",
    "/goals for Q3",
    "/reviewer notes",
    "/grill me",
    "/btw what is this?",
    "/side quick one",
    "/compact",
    "",
  ]) {
    assert.equal(
      parseDirectSubmitSlashCommand(draft),
      null,
      `${JSON.stringify(draft)} is not a directive`
    );
  }
});
