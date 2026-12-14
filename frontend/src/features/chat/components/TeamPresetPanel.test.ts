import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { TeamPreset } from "@charan-interiors/contracts";
import { TeamPresetPanel } from "./TeamPresetPanel";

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
