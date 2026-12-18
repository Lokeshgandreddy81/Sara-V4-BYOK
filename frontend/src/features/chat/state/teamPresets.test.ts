import assert from "node:assert/strict";
import test from "node:test";
import {
  ACTIVE_PROVIDER_IDS,
  type TeamPreset,
  type TeamPresetMember,
} from "@charan-interiors/contracts";
import {
  buildTeamPresetRequestFromDraft,
  computeSelectiveRerunPreview,
  createEmptyTeamPresetDraft,
  formatMemberRouteLabel,
  getCuratedModelsForProvider,
  ROUTABLE_PROVIDERS,
  teamPresetToDraft,
} from "./teamPresets";

test("createEmptyTeamPresetDraft and teamPresetToDraft round-trip mixed-model members", () => {
  const empty = createEmptyTeamPresetDraft();
  assert.equal(empty.name, "");
  assert.equal(empty.members.length, 1);

  const preset: TeamPreset = {
    id: "11111111-1111-4111-8111-111111111111",
    ownerId: "user-1",
    name: "Architecture & Code",
    description: "Mixed-model review team",
    projectId: null,
    members: [
      {
        id: "researcher",
        name: "Researcher",
        typeName: "research",
        role: "Researcher",
        objective: "Gather facts and constraints",
        providerId: "anthropic",
        modelId: "claude-sonnet-4-6",
      },
      {
        id: "implementer",
        name: "Implementer",
        typeName: "implementer",
        role: "Implementer",
        objective: "Write the fix in an isolated worktree",
        workspaceMode: "worktree",
        providerId: "openai",
        modelId: "custom-model",
        customModel: "gpt-5.4-custom",
        handoffFrom: ["researcher"],
      },
    ],
    createdAt: 1000,
    updatedAt: 2000,
  };

  const draft = teamPresetToDraft(preset);
  assert.equal(draft.name, preset.name);
  assert.equal(draft.members.length, 2);
  assert.deepEqual(draft.members[1]?.handoffFrom, ["researcher"]);

  const built = buildTeamPresetRequestFromDraft(draft);
  assert.equal(built.ok, true);
  if (built.ok) {
    assert.equal(built.payload.members[0]?.providerId, "anthropic");
    assert.equal(built.payload.members[1]?.customModel, "gpt-5.4-custom");
    assert.deepEqual(built.payload.members[1]?.handoffFrom, ["researcher"]);
  }
});

test("buildTeamPresetRequestFromDraft rejects handoff cycles, unknown handoffs, and invalid custom routes", () => {
  const cyclic = buildTeamPresetRequestFromDraft({
    editingId: null,
    projectId: null,
    name: "Cyclic team",
    description: "",
    members: [
      {
        id: "a",
        name: "A",
        typeName: "research",
        role: "Researcher",
        objective: "Step A",
        workspaceMode: "",
        providerId: "",
        modelId: "",
        customModel: "",
        handoffFrom: ["b"],
      },
      {
        id: "b",
        name: "B",
        typeName: "planner",
        role: "Planner",
        objective: "Step B",
        workspaceMode: "",
        providerId: "",
        modelId: "",
        customModel: "",
        handoffFrom: ["a"],
      },
    ],
  });
  assert.equal(cyclic.ok, false);
  if (!cyclic.ok) {
    assert.match(cyclic.error, /cycle/i);
  }

  const missingCustom = buildTeamPresetRequestFromDraft({
    editingId: null,
    projectId: null,
    name: "Broken custom",
    description: "",
    members: [
      {
        id: "a",
        name: "A",
        typeName: "self",
        role: "Lead",
        objective: "Work",
        workspaceMode: "",
        providerId: "openai",
        modelId: "custom-model",
        customModel: "",
        handoffFrom: [],
      },
    ],
  });
  assert.equal(missingCustom.ok, false);

  const badImplementer = buildTeamPresetRequestFromDraft({
    editingId: null,
    projectId: null,
    name: "Bad implementer",
    description: "",
    members: [
      {
        id: "impl",
        name: "Impl",
        typeName: "implementer",
        role: "Implementer",
        objective: "Edit files",
        workspaceMode: "inherit",
        providerId: "",
        modelId: "",
        customModel: "",
        handoffFrom: [],
      },
    ],
  });
  assert.equal(badImplementer.ok, false);
});

test("formatMemberRouteLabel and getCuratedModelsForProvider summarize routes cleanly", () => {
  assert.equal(formatMemberRouteLabel({}), "Inherit run model");
  assert.equal(
    formatMemberRouteLabel({ providerId: "anthropic", modelId: "claude-sonnet-4-6" }),
    "Anthropic · claude-sonnet-4-6"
  );
  assert.equal(
    formatMemberRouteLabel({
      providerId: "openai",
      modelId: "custom-model",
      customModel: "my-ft-model",
    }),
    "OpenAI · my-ft-model (custom)"
  );
  assert.ok(getCuratedModelsForProvider("anthropic").length > 0);
});

test("team preset provider choices exclude retired providers", () => {
  assert.deepEqual(ROUTABLE_PROVIDERS, ACTIVE_PROVIDER_IDS);
  assert.equal(ROUTABLE_PROVIDERS.includes("github-models"), false);
  assert.deepEqual(getCuratedModelsForProvider("github-models"), []);
});

test("team preset request builder rejects a legacy retired provider route", () => {
  const legacyPreset: TeamPreset = {
    id: "44444444-4444-4444-8444-444444444444",
    ownerId: "user-1",
    name: "Legacy GitHub team",
    description: "Previously routed through GitHub Models",
    projectId: null,
    members: [
      {
        id: "legacy-member",
        name: "Legacy member",
        typeName: "self",
        role: "Researcher",
        objective: "Review existing findings",
        providerId: "github-models",
        modelId: "custom-model",
        customModel: "openai/gpt-4o",
      },
    ],
    createdAt: 100,
    updatedAt: 200,
  };

  const result = buildTeamPresetRequestFromDraft(teamPresetToDraft(legacyPreset));
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.match(result.error, /GitHub Models is retired/i);
    assert.match(result.error, /active provider or inherit/i);
  }
});

test("computeSelectiveRerunPreview computes transitive downstream closure and preserves independent siblings", () => {
  const members: TeamPresetMember[] = [
    {
      id: "research",
      name: "Research",
      typeName: "research",
      role: "Researcher",
      objective: "Investigate",
    },
    {
      id: "independent",
      name: "Independent",
      typeName: "doc-analyst",
      role: "Analyst",
      objective: "Audit docs",
    },
    {
      id: "planner",
      name: "Planner",
      typeName: "planner",
      role: "Planner",
      objective: "Plan",
      handoffFrom: ["research"],
    },
    {
      id: "verifier",
      name: "Verifier",
      typeName: "self",
      role: "Verifier",
      objective: "Verify",
      handoffFrom: ["planner"],
    },
  ];

  const preview = computeSelectiveRerunPreview(members, ["research"]);
  assert.deepEqual(preview.seedIds, ["research"]);
  assert.deepEqual(preview.downstreamIds, ["planner", "verifier"]);
  assert.deepEqual(preview.preservedIds, ["independent"]);
});
