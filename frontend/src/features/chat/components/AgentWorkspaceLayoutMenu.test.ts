import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  AgentHandoffDagView,
  AgentWorkspaceLayoutMenu,
  resolveAgentWorkspaceGridSpec,
} from "./AgentWorkspaceLayoutMenu.js";

test("resolveAgentWorkspaceGridSpec adapts auto layout cleanly across any agent count", () => {
  assert.deepEqual(resolveAgentWorkspaceGridSpec(1, "auto"), {
    columns: 1,
    rows: 1,
    scrollableRows: false,
    scrollableColumns: false,
    heroLeftTriple: false,
  });

  assert.deepEqual(resolveAgentWorkspaceGridSpec(2, "auto"), {
    columns: 1,
    rows: 2,
    scrollableRows: false,
    scrollableColumns: false,
    heroLeftTriple: false,
  });

  assert.deepEqual(resolveAgentWorkspaceGridSpec(3, "auto"), {
    columns: 2,
    rows: 2,
    scrollableRows: false,
    scrollableColumns: false,
    heroLeftTriple: true,
  });

  assert.deepEqual(resolveAgentWorkspaceGridSpec(6, "auto"), {
    columns: 2,
    rows: 3,
    scrollableRows: true,
    scrollableColumns: false,
    heroLeftTriple: false,
  });
});

test("resolveAgentWorkspaceGridSpec supports columns, grid, and full-view modes", () => {
  assert.deepEqual(resolveAgentWorkspaceGridSpec(4, "columns"), {
    columns: 4,
    rows: 1,
    scrollableRows: false,
    scrollableColumns: true,
    heroLeftTriple: false,
  });

  assert.deepEqual(resolveAgentWorkspaceGridSpec(4, "grid"), {
    columns: 2,
    rows: 2,
    scrollableRows: false,
    scrollableColumns: false,
    heroLeftTriple: false,
  });

  assert.deepEqual(resolveAgentWorkspaceGridSpec(3, "full"), {
    columns: 2,
    rows: 2,
    scrollableRows: false,
    scrollableColumns: false,
    heroLeftTriple: true,
  });

  assert.deepEqual(resolveAgentWorkspaceGridSpec(6, "full"), {
    columns: 3,
    rows: 2,
    scrollableRows: false,
    scrollableColumns: false,
    heroLeftTriple: false,
  });
});

test("AgentWorkspaceLayoutMenu renders arrange and full-view controls cleanly", () => {
  const markup = renderToStaticMarkup(
    createElement(AgentWorkspaceLayoutMenu, {
      layout: "auto",
      onChangeLayout: () => {},
    })
  );

  assert.match(markup, /data-testid="agent-layout-menu-trigger"/);
  assert.match(markup, /aria-label="Arrange agent views"/);
  assert.doesNotMatch(markup, /data-testid="agent-layout-full-toggle"/);
});

test("AgentHandoffDagView groups agents into dependency waves and shows handoff lineage", () => {
  assert.deepEqual(resolveAgentWorkspaceGridSpec(3, "dag"), {
    columns: 1,
    rows: 1,
    scrollableRows: true,
    scrollableColumns: false,
    heroLeftTriple: false,
  });

  const markup = renderToStaticMarkup(
    createElement(AgentHandoffDagView, {
      swarm: {
        swarmId: "dag-test",
        goal: "Audit architecture",
        phase: "deliberating",
        agents: [
          {
            id: "a1",
            name: "API Auditor",
            role: "research",
            objective: "Audit SSE",
            status: "completed",
            usage: { inputTokens: 1200, outputTokens: 600, totalTokens: 1800 },
          },
          {
            id: "a2",
            name: "Chaos Reviewer",
            role: "ai-architect",
            objective: "Review gaps",
            status: "running",
            handoffFrom: ["a1"],
          },
        ],
        messages: [
          {
            id: "m1",
            from: "Sara",
            to: "Chaos Reviewer",
            round: 1,
            content: "Handed off settled findings from 1 upstream specialist.",
            kind: "handoff",
            status: "completed",
          },
        ],
        toolEvents: [],
      },
      activeAgentIds: ["a2"],
    })
  );

  assert.match(markup, /data-testid="agent-handoff-dag"/);
  assert.match(markup, /Wave 1/);
  assert.match(markup, /Wave 2/);
  assert.match(markup, /1\.8k tok/);
  assert.match(markup, /← API Auditor/);
});
