import assert from "node:assert/strict";
import test from "node:test";
import { buildPluginInstructions } from "./connectorVault.js";

const nothing = { connectedIds: [], webSearch: false };

/** The text of one plugin's section in the built prompt. */
function section(text: string | undefined, name: string): string {
  const start = text?.indexOf(`### ${name} plugin`) ?? -1;
  assert.ok(start >= 0, `missing section ${name}`);
  const rest = text!.slice(start + 1);
  const end = rest.indexOf("\n### ");
  return end === -1 ? rest : rest.slice(0, end);
}

test("each missing connector is named with its id so Sara can offer it in the chat", () => {
  const text = buildPluginInstructions(["incident-responder"], nothing);
  assert.match(
    section(text, "Incident Responder"),
    /Not connected: Sentry \(sentry\), GitHub \(github\)\./
  );
  assert.match(text ?? "", /suggest_connector/);
});

test("a workflow whose connectors are all connected carries no gap line", () => {
  const text = buildPluginInstructions(["incident-responder"], {
    connectedIds: ["sentry", "github"],
    webSearch: false,
  });
  assert.doesNotMatch(section(text, "Incident Responder"), /Not connected/);
});

test("alternatives: one connected tool is enough, none connected asks for any one", () => {
  const none = buildPluginInstructions(["product-analytics"], nothing);
  assert.match(section(none, "Product Analyst"), /any one of PostHog \(posthog\), Amplitude/);
  const one = buildPluginInstructions(["product-analytics"], {
    connectedIds: ["amplitude"],
    webSearch: false,
  });
  assert.doesNotMatch(section(one, "Product Analyst"), /Not connected/);
});

test("blocked connectors are not exposed through active catalog plugins", () => {
  const text = buildPluginInstructions(["design-handoff"], nothing);
  assert.equal(text, undefined);
});

test("a web search workflow says when search isn't set up", () => {
  assert.match(
    section(buildPluginInstructions(["deep-researcher"], nothing), "Deep Researcher"),
    /Web search isn't set up/
  );
  assert.doesNotMatch(
    section(
      buildPluginInstructions(["deep-researcher"], { connectedIds: [], webSearch: true }),
      "Deep Researcher"
    ),
    /Web search/
  );
});

test("without connection state (scheduled runs) there are no gap lines or offers", () => {
  const text = buildPluginInstructions(["incident-responder"]);
  assert.doesNotMatch(text ?? "", /Not connected|suggest_connector/);
});
