import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { WorkspaceChildSession } from "@charan-interiors/contracts";
import { WorkspaceActivitySection } from "./WorkspaceActivitySection";
import { formatActivityAge } from "../state/workspaceNavigation";

const NOW = 10_000_000;

function session(id: string, overrides: Partial<WorkspaceChildSession>): WorkspaceChildSession {
  return {
    id,
    conversationId: `conv-${id}`,
    conversationTitle: `Chat ${id}`,
    projectId: null,
    ownerId: "owner",
    parentRunId: "run-1",
    parentAgentId: null,
    role: `Role ${id}`,
    typeName: "self",
    objective: "",
    status: "completed",
    statusBucket: "finished",
    toolEventsCount: 0,
    startedAt: 1,
    updatedAt: NOW,
    finishedAt: NOW,
    deepLink: `/chat?conversation=conv-${id}&run=run-1&child=${id}`,
    ...overrides,
  };
}

const sessions = [
  session("a", {
    statusBucket: "active",
    status: "running",
    projectId: "p1",
    updatedAt: NOW - 90_000,
  }),
  session("b", { statusBucket: "awaiting_approval", projectId: "p1" }),
  session("c", { statusBucket: "interrupted", status: "failed", projectId: "p2" }),
];

function render(props: Partial<Parameters<typeof WorkspaceActivitySection>[0]> = {}) {
  return renderToStaticMarkup(
    createElement(WorkspaceActivitySection, {
      sessions,
      projects: [
        { id: "p1", name: "Alpha" },
        { id: "p2", name: "Beta" },
      ],
      onOpenSession: () => undefined,
      now: NOW,
      ...props,
    })
  );
}

test("child sessions list deep-links each row with status, project and age", () => {
  const markup = render({ activeChildId: "b" });
  assert.match(markup, /aria-label="Child sessions"/);
  assert.match(markup, /Child sessions <span class="tabular-nums">\(3\)/);
  assert.match(markup, /href="\/chat\?conversation=conv-a&amp;run=run-1&amp;child=a"/);
  assert.match(markup, /data-child-id="b"[^>]*aria-current="true"/);
  assert.match(markup, />Awaiting approval</);
  assert.match(markup, /title="Role a · Alpha · Chat a"/);
  assert.match(markup, />1m</);
  assert.match(markup, /title="Child sessions are only ever your own"/);
  assert.match(markup, /data-testid="workspace-status-filter"/);
  assert.match(markup, /All \(3\)/);
  assert.match(markup, /aria-label="Status filter"/);
  assert.match(markup, /aria-label="Workspace activity"/);
});

test("initial status and project filters narrow the list", () => {
  const ids = (markup: string) =>
    [...markup.matchAll(/data-child-id="([a-z])"/g)].map((match) => match[1]);
  assert.deepEqual(ids(render({ initialStatus: "interrupted" })), ["c"]);
  assert.deepEqual(ids(render({ initialProjectId: "p1" })), ["b", "a"]);
  assert.deepEqual(ids(render({ initialProjectId: "unassigned" })), []);
  assert.match(render({ initialProjectId: "unassigned" }), /No child sessions match these filters/);
  assert.equal(render({ sessions: [] }), "");
});

test("collapses quietly when idle and expands when active or awaiting approval", () => {
  const idleOnly = [
    session("x", { statusBucket: "interrupted", status: "failed" }),
    session("y", { statusBucket: "finished", status: "completed" }),
  ];
  const idleMarkup = render({ sessions: idleOnly });
  assert.match(idleMarkup, /aria-expanded="false"/);
  assert.doesNotMatch(idleMarkup, /data-testid="workspace-session-row"/);

  const liveMarkup = render();
  assert.match(liveMarkup, /aria-expanded="true"/);
  assert.match(liveMarkup, /data-testid="workspace-session-row"/);
});

test("activity age is compact", () => {
  assert.equal(formatActivityAge(NOW, NOW), "now");
  assert.equal(formatActivityAge(NOW - 5 * 60_000, NOW), "5m");
  assert.equal(formatActivityAge(NOW - 3 * 3_600_000, NOW), "3h");
  assert.equal(formatActivityAge(NOW - 2 * 86_400_000, NOW), "2d");
});
