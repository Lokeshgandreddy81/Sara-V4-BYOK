import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ChatSubagentNode } from "@charan-interiors/contracts";
import { AgentFocusHeader } from "./AgentFocusHeader";

const agents: ChatSubagentNode[] = [
  { id: "a", name: "Auth review", role: "R", objective: "o", status: "running" },
  { id: "b", name: "Schema migration", role: "W", objective: "o", status: "waiting_approval" },
  { id: "c", name: "Test runner", role: "T", objective: "o", status: "queued" },
  { id: "d", name: "Docs check", role: "D", objective: "o", status: "completed" },
];

test("the focus bar leads back to the parent chat and tabs every agent with a truthful dot", () => {
  const markup = renderToStaticMarkup(
    createElement(AgentFocusHeader, {
      parentTitle: "Harden session expiry",
      agents,
      activeAgentIds: ["b"],
      onBack: () => {},
      onSelectAgent: () => {},
    })
  );
  assert.match(markup, /aria-label="Back to Harden session expiry"/);
  assert.match(markup, /role="tablist" aria-label="Agents in this run"/);
  assert.equal((markup.match(/role="tab"/g) ?? []).length, 4);
  const tab = (id: string) =>
    new RegExp(`<button[^>]*data-agent-id="${id}"[^>]*>[\\s\\S]*?</button>`).exec(markup)?.[0] ??
    "";
  assert.match(tab("b"), /aria-selected="true"/);
  assert.match(tab("b"), /tabindex="0"/);
  assert.match(tab("a"), /aria-selected="false"/);
  assert.match(tab("a"), /tabindex="-1"/);
  assert.match(tab("a"), /bg-sky-500 animate-pulse/);
  assert.match(tab("b"), /bg-amber-500 animate-pulse/);
  // Queued is still: grey and not pulsing.
  assert.match(tab("c"), /class="h-1\.5 w-1\.5 shrink-0 rounded-full bg-neutral-400"/);
  assert.match(tab("d"), /bg-neutral-400/);
});
