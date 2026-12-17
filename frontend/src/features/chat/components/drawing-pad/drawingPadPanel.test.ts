import assert from "node:assert/strict";
import { describe, it } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DrawingPadPanel } from "./DrawingPadPanel.tsx";
import { addStroke, createDrawingState } from "./drawingState.ts";

const noop = () => undefined;

describe("DrawingPadPanel", () => {
  it("shows the question being worked on, and no send button of its own", () => {
    const html = renderToStaticMarkup(
      React.createElement(DrawingPadPanel, {
        state: createDrawingState(),
        onStateChange: noop,
        reference: {
          key: "question:q1",
          heading: "Question",
          text: "Which half?",
          options: ["Left", "Right"],
        },
        onClose: noop,
      })
    );
    assert.ok(html.includes('data-testid="drawing-pad-reference"'));
    assert.ok(html.includes("Which half?") && html.includes("Right"));
    assert.ok(!html.includes('data-testid="drawing-submit"'), "ink is sent with the next message");
    assert.ok(html.includes("Nothing to send"));
  });

  it("renders the caller's sheet and says unsent ink goes with the next message", () => {
    const drawn = addStroke(createDrawingState(), {
      tool: "pen",
      points: [
        { x: 0, y: 0, pressure: 0.5 },
        { x: 10, y: 10, pressure: 0.5 },
      ],
    });
    const html = renderToStaticMarkup(
      React.createElement(DrawingPadPanel, {
        state: drawn,
        onStateChange: noop,
        reference: null,
        onClose: noop,
      })
    );
    assert.ok(html.includes("<line"), "controlled strokes are drawn");
    assert.ok(html.includes("Sent with your next message"));
  });
});
