import assert from "node:assert/strict";
import { describe, it } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CodingWorkspacePaneControls } from "./CodingWorkspacePaneControls";

describe("CodingWorkspacePaneControls", () => {
  it("exposes all three named panes as keyboard-operable pressed buttons", () => {
    const html = renderToStaticMarkup(
      React.createElement(CodingWorkspacePaneControls, {
        activePane: "code",
        onSelectPane: () => undefined,
        onClose: () => undefined,
      })
    );

    assert.match(html, /aria-label="Coding workspace panes"/);
    assert.match(html, /data-testid="coding-workspace-select-problem"/);
    assert.match(html, /data-testid="coding-workspace-select-code"/);
    assert.match(html, /data-testid="coding-workspace-select-sara"/);
    assert.match(html, /aria-pressed="true"[^>]*aria-controls="coding-workspace-code"/);
    assert.match(html, /Show Problem pane/);
    assert.match(html, /Show Code pane/);
    assert.match(html, /Show Sara pane/);
    assert.match(html, /aria-label="Close coding workspace"/);
  });

  it("keeps Sara out of the medium-width problem/code selector", () => {
    const html = renderToStaticMarkup(
      React.createElement(CodingWorkspacePaneControls, {
        activePane: "problem",
        onSelectPane: () => undefined,
        showSara: false,
      })
    );

    assert.match(html, /data-show-sara="false"/);
    assert.match(html, /Show Problem pane/);
    assert.match(html, /Show Code pane/);
    assert.doesNotMatch(html, /Show Sara pane/);
  });
});
