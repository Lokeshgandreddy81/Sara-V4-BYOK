import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProviderSignInRow } from "./ProviderSignIn";

type RowProps = React.ComponentProps<typeof ProviderSignInRow>;

function render(props: Partial<RowProps> = {}) {
  return renderToStaticMarkup(
    React.createElement(ProviderSignInRow, {
      provider: "openrouter",
      userId: "u1",
      connection: undefined,
      hasSavedKey: false,
      onSignIn: () => undefined,
      ...props,
    })
  );
}

test("an unconnected provider offers sign-in beside the API-key field", () => {
  const html = render();
  assert.match(html, />Connect with OpenRouter</);
  assert.match(html, /Or paste an API key below/);
  assert.match(render({ hasSavedKey: true }), /Signing in replaces your saved key/);
});

test("a signed-in provider shows when it connected, how to reconnect and how to revoke", () => {
  const connectedAt = Date.UTC(2026, 11, 1, 12);
  const html = render({ connection: { method: "oauth_pkce", connectedAt } });
  const day = new Date(connectedAt).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  assert.match(html, />Reconnect OpenRouter</);
  assert.ok(html.includes(`Signed in · ${day}`));
  assert.match(html, /delete the &ldquo;Sara&rdquo; key|delete the “Sara” key/);
  assert.match(html, /tabular-nums/);
});

test("sign-in progress and results are announced", () => {
  assert.match(render({ busy: true }), /Finishing sign-in/);
  assert.match(
    render({ notice: { tone: "error", text: "This sign-in took too long." } }),
    /role="alert"[^>]*>This sign-in took too long\./
  );
  assert.match(
    render({ notice: { tone: "success", text: "Connected with your OpenRouter account." } }),
    /role="status"/
  );
});
