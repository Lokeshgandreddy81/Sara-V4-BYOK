import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { WorkspaceChildSession } from "@charan-interiors/contracts";
import { SidebarAgentCount, SidebarAgentList } from "./SidebarAgentNest";
import { groupWorkspaceSessionsByConversation } from "../state/workspaceNavigation";

const NOW = 10_000_000;

function session(
  id: string,
  status: WorkspaceChildSession["status"],
  statusBucket: WorkspaceChildSession["statusBucket"],
  minutesAgo: number
): WorkspaceChildSession {
  return {
    id,
    conversationId: "conv-1",
    conversationTitle: "Harden session expiry",
    projectId: null,
    ownerId: "owner",
    parentRunId: "run-1",
    parentAgentId: null,
    role: `Role ${id}`,
    typeName: "self",
    objective: `Objective ${id}`,
    status,
    statusBucket,
    toolEventsCount: 0,
    startedAt: 1,
    updatedAt: NOW - minutesAgo * 60_000,
    finishedAt: null,
    deepLink: `/chat?conversation=conv-1&run=run-1&child=${id}`,
  };
}

const sessions = [
  session("a", "running", "active", 1),
  session("b", "waiting_approval", "awaiting_approval", 2),
  session("c", "queued", "active", 3),
  session("d", "completed", "finished", 4),
  session("e", "failed", "interrupted", 5),
  session("f", "completed", "finished", 6),
  session("g", "completed", "finished", 7),
];
const group = groupWorkspaceSessionsByConversation(sessions).get("conv-1")!;

test("the chat row pill shows one urgent dot and the agent count, and opens the agents workspace", () => {
  const markup = renderToStaticMarkup(
    createElement(SidebarAgentCount, { group, onOpen: () => {} })
  );
  assert.match(markup, /data-status-bucket="awaiting_approval"/);
  assert.doesNotMatch(markup, /aria-expanded/);
  assert.match(
    markup,
    /aria-label="Open agents workspace · 7 agents · 2 working · 1 need approval"/
  );
  assert.match(markup, /bg-amber-500/);
  assert.match(markup, /rounded-full/);
  assert.match(markup, />7</);
});

test("nested agent rows drop the repeated chat title and open the child in the agents workspace", () => {
  const markup = renderToStaticMarkup(
    createElement(SidebarAgentList, {
      conversationTitle: "Harden session expiry",
      group,
      activeChildId: "g",
      onOpenSession: () => {},
      now: NOW,
    })
  );
  assert.match(markup, /aria-label="Agents in Harden session expiry"/);
  assert.doesNotMatch(markup, /· Harden session expiry/);
  // Five rows, plus the open child even though it sits past the limit.
  assert.equal((markup.match(/data-testid="workspace-session-row"/g) ?? []).length, 6);
  assert.match(markup, /data-child-id="g"[^>]*aria-current="true"/);
  assert.match(markup, /Show 2 more/);
  assert.match(
    markup,
    /href="\/chat\?conversation=conv-1&amp;run=run-1&amp;child=a&amp;pane=agents"/
  );
  const row = (id: string) =>
    new RegExp(`<a[^>]*data-child-id="${id}"[\\s\\S]*?</a>`).exec(markup)?.[0] ?? "";
  assert.match(row("a"), /bg-sky-500 animate-pulse/);
  assert.match(row("b"), /bg-amber-500 animate-pulse/);
  assert.match(row("c"), /rounded-full bg-neutral-400"/);
  assert.match(row("e"), /bg-rose-500/);
  assert.match(row("a"), />1m</);
});
