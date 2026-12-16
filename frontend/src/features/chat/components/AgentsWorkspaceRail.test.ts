import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AgentsWorkspaceRail } from "./AgentsWorkspaceRail";
import type { AgentRailItem } from "../state/workspaceNavigation";

const NOW = 1_800_000_000_000;
const item = (
  id: string,
  status: AgentRailItem["status"],
  statusBucket: AgentRailItem["statusBucket"],
  updatedAt: number | null
): AgentRailItem => ({
  id,
  name: `Agent ${id}`,
  status,
  statusBucket,
  runId: "run-1",
  updatedAt,
  objective: `Objective ${id}`,
  currentAction: null,
});

const agents = [
  item("a", "waiting_approval", "awaiting_approval", null),
  { ...item("b", "running", "active", null), currentAction: "Running npm test…" },
  item("c", "queued", "active", null),
  item("d", "completed", "finished", NOW - 4 * 3_600_000),
];

function render(selectedAgentId: string | null, isOpenOnMobile = false) {
  return renderToStaticMarkup(
    createElement(AgentsWorkspaceRail, {
      conversationTitle: "Coordinate 6 parallel specialists",
      agents,
      selectedAgentId,
      onSelectAgent: () => {},
      onBack: () => {},
      isOpenOnMobile,
      onCloseOnMobile: () => {},
      now: NOW,
    })
  );
}

test("the agents column lists every agent with a dot, a back button and a live summary", () => {
  const markup = render("b");
  assert.match(markup, /aria-label="Agents in Coordinate 6 parallel specialists"/);
  assert.match(markup, /aria-label="Back to Coordinate 6 parallel specialists"/);
  assert.match(markup, /Agents <span class="tabular-nums">\(4\)<\/span>/);
  // Queued is not counted as working.
  assert.match(markup, /data-testid="agents-workspace-summary"[^>]*>1 working · 1 needs approval</);
  assert.equal((markup.match(/data-testid="agents-workspace-row"/g) ?? []).length, 4);
  assert.match(markup, /data-agent-id="b"[^>]*aria-current="true"/);
  assert.doesNotMatch(markup, /data-agent-id="a"[^>]*aria-current/);
  const row = (id: string) =>
    new RegExp(`data-agent-id="${id}"[\\s\\S]*?</button>`).exec(markup)?.[0] ?? "";
  assert.match(row("a"), /bg-amber-500 animate-pulse/);
  assert.match(row("b"), /bg-sky-500 animate-pulse/);
  assert.match(row("c"), /rounded-full bg-neutral-400"/);
  assert.match(row("d"), />4h</);
  assert.doesNotMatch(row("a"), /<time/);
  // Live rows carry a second line: the working agent's step, or that one needs the user.
  assert.match(row("a"), /data-testid="agents-workspace-row-live"[^>]*>Needs your approval</);
  assert.match(row("b"), /data-testid="agents-workspace-row-live"[^>]*>Running npm test…</);
  assert.doesNotMatch(row("c"), /agents-workspace-row-live/);
  assert.doesNotMatch(row("d"), /agents-workspace-row-live/);
});

test("on phones the column is a drawer that only shows when opened", () => {
  assert.match(render(null), /class="hidden absolute[^"]*md:flex/);
  assert.doesNotMatch(render(null), /aria-label="Close agents list"/);
  const open = render(null, true);
  assert.match(open, /class="flex absolute/);
  assert.match(open, /aria-label="Close agents list"/);
});
