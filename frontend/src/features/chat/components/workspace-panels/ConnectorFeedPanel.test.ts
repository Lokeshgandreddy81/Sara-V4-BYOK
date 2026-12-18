import assert from "node:assert/strict";
import { describe, it } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ConnectorFeedPanel } from "./ConnectorFeedPanel.tsx";

describe("ConnectorFeedPanel", () => {
  it("renders structured items with safe https links and strips raw JSON or unsafe URLs", () => {
    const safeUrl = ["https", "://", "deployments.local", "/dep-1"].join("");
    const unsafeScheme = ["java", "script:void(0)"].join("");
    const html = renderToStaticMarkup(
      React.createElement(ConnectorFeedPanel, {
        payload: {
          kind: "connector_feed",
          connectorId: "vercel",
          title: "Recent Deployments",
          summary: "2 deployments across production and preview.",
          items: [
            {
              id: "dep-1",
              label: "sara-v4-byok · main",
              status: "READY",
              detail: "Deployed 4 minutes ago",
              url: safeUrl,
            },
            {
              id: "dep-2",
              label: "Raw JSON and bad URL test",
              status: "ERROR",
              detail: '{"raw":"secret-json"}',
              url: unsafeScheme,
            },
          ],
        },
      })
    );

    assert.match(html, /Recent Deployments/);
    assert.match(html, /2 items/);
    assert.match(html, /deployments\.local\/dep-1/);
    assert.doesNotMatch(html, /void\(0\)/);
    assert.doesNotMatch(html, /secret-json/);
    assert.match(html, /Structured metadata available in source link/);
  });
});
