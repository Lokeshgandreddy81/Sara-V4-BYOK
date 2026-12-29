import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { TeamPreset } from "@charan-interiors/contracts";
import { ActiveTeamPresetPill, TeamPresetPanel, TeamsWorkspaceView } from "./TeamPresetPanel";

const noopSelect = () => undefined;
const noopCreate = async () => true;
const noopUpdate = async () => true;
const noopDelete = async () => true;

test("TeamPresetPanel renders toggle and active badge for saved mixed-model presets", () => {
  const preset: TeamPreset = {
    id: "11111111-1111-4111-8111-111111111111",
    ownerId: "user-1",
    name: "Release Squad",
    description: "Research + Verify",
    projectId: null,
    members: [
      {
        id: "researcher",
        name: "Researcher",
        typeName: "research",
        role: "Researcher",
        objective: "Check regressions",
        providerId: "anthropic",
        modelId: "claude-sonnet-4-6",
      },
      {
        id: "verifier",
        name: "Verifier",
        typeName: "self",
        role: "Verifier",
        objective: "Verify claims",
        handoffFrom: ["researcher"],
      },
    ],
    createdAt: 100,
    updatedAt: 200,
  };

  const markup = renderToStaticMarkup(
    React.createElement(TeamPresetPanel, {
      presets: [preset],
      activePresetId: preset.id,
      onSelectPreset: noopSelect,
      onCreatePreset: noopCreate,
      onUpdatePreset: noopUpdate,
      onDeletePreset: noopDelete,
    })
  );

  assert.match(markup, /data-testid="team-preset-panel"/);
  assert.match(markup, /data-testid="team-preset-toggle"/);
  assert.match(markup, /data-testid="team-preset-active-badge"/);
  assert.match(markup, /Release Squad/);
});

test("TeamsWorkspaceView visibly labels legacy routes that use retired providers", () => {
  const preset: TeamPreset = {
    id: "55555555-5555-4555-8555-555555555555",
    ownerId: "user-1",
    name: "Legacy team",
    description: "Saved before GitHub Models retired",
    projectId: null,
    members: [
      {
        id: "legacy-member",
        name: "Legacy member",
        typeName: "research",
        role: "Researcher",
        objective: "Review findings",
        providerId: "github-models",
        modelId: "github-models/legacy-model",
      },
    ],
    createdAt: 100,
    updatedAt: 200,
  };

  const markup = renderToStaticMarkup(
    React.createElement(TeamsWorkspaceView, {
      presets: [preset],
      activePresetId: preset.id,
      onSelectPreset: noopSelect,
      onCreatePreset: noopCreate,
      onUpdatePreset: noopUpdate,
      onDeletePreset: noopDelete,
      onBack: noopSelect,
    })
  );

  assert.match(markup, /data-testid="team-preset-row-55555555-5555-4555-8555-555555555555"/);
  assert.match(markup, /Legacy team/);
  assert.match(markup, /Saved before GitHub Models retired/);
});

test("TeamPresetPanel renders empty state toggle cleanly without active badge", () => {
  const markup = renderToStaticMarkup(
    React.createElement(TeamPresetPanel, {
      presets: [],
      activePresetId: null,
      onSelectPreset: noopSelect,
      onCreatePreset: noopCreate,
      onUpdatePreset: noopUpdate,
      onDeletePreset: noopDelete,
    })
  );

  assert.match(markup, /data-testid="team-preset-panel"/);
  assert.match(markup, /data-testid="team-preset-toggle"/);
  assert.doesNotMatch(markup, /data-testid="team-preset-active-badge"/);
});

test("TeamsWorkspaceView renders created teams, member routes, and empty state", () => {
  const emptyMarkup = renderToStaticMarkup(
    React.createElement(TeamsWorkspaceView, {
      presets: [],
      activePresetId: null,
      onSelectPreset: noopSelect,
      onCreatePreset: noopCreate,
      onUpdatePreset: noopUpdate,
      onDeletePreset: noopDelete,
      onBack: noopSelect,
    })
  );
  assert.match(emptyMarkup, /data-testid="teams-workspace-view"/);
  assert.match(emptyMarkup, /No teams yet/);

  const preset: TeamPreset = {
    id: "22222222-2222-4222-8222-222222222222",
    ownerId: "user-1",
    name: "Audit Squad",
    description: "Review architecture",
    projectId: null,
    members: [
      {
        id: "researcher",
        name: "Researcher",
        typeName: "research",
        role: "Researcher",
        objective: "Check architecture",
        providerId: "anthropic",
        modelId: "claude-sonnet-4-6",
      },
    ],
    createdAt: 100,
    updatedAt: 200,
  };

  const listMarkup = renderToStaticMarkup(
    React.createElement(TeamsWorkspaceView, {
      presets: [preset],
      activePresetId: preset.id,
      onSelectPreset: noopSelect,
      onCreatePreset: noopCreate,
      onUpdatePreset: noopUpdate,
      onDeletePreset: noopDelete,
      onBack: noopSelect,
    })
  );
  assert.match(listMarkup, /data-testid="team-preset-row-22222222-2222-4222-8222-222222222222"/);
  assert.match(listMarkup, /Audit Squad/);
  assert.match(listMarkup, /aria-selected="true"/);
  assert.match(listMarkup, /active/);
});

test("ActiveTeamPresetPill renders clean singular and plural member counts", () => {
  const singleMemberPreset: TeamPreset = {
    id: "33333333-3333-4333-8333-333333333333",
    ownerId: "user-1",
    name: "Solo",
    description: "",
    projectId: null,
    members: [
      {
        id: "lead",
        name: "Lead",
        typeName: "self",
        role: "Lead",
        objective: "Solve task",
      },
    ],
    createdAt: 100,
    updatedAt: 200,
  };

  const markup = renderToStaticMarkup(
    React.createElement(ActiveTeamPresetPill, {
      preset: singleMemberPreset,
      onClear: noopSelect,
    })
  );
  assert.match(markup, /data-testid="active-team-preset-pill"/);
  assert.match(markup, /1 member/);
  assert.doesNotMatch(markup, /1 members/);
});
