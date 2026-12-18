import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ConnectorCard } from "./ConnectorCard";

function render(id: string, reason = "") {
  return renderToStaticMarkup(React.createElement(ConnectorCard, { payload: { id, reason } }));
}

test("the card shows the connector, why Sara needs it, and how to connect", () => {
  const vercel = render("vercel", "Read your latest deployments");
  assert.match(vercel, /data-testid="connector-card"/);
  assert.match(vercel, /aria-label="Connect Vercel"/);
  assert.match(vercel, />Read your latest deployments</);
  // Signed out (no auth context here): the button asks to sign in first.
  assert.match(vercel, />Sign in to connect</);
});

test("without a reason the card falls back to the connector's description", () => {
  assert.match(render("deepwiki"), /public GitHub repository/);
});

test("an id outside the catalog renders nothing", () => {
  assert.equal(render("not-a-connector"), "");
});
