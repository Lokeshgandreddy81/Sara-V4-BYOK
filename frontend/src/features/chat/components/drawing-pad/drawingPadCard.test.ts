import assert from "node:assert/strict";
import { describe, it } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  DARK_CANVAS_BACKGROUND,
  DARK_DRAWING_COLOR_SWATCHES,
  DrawingPadCard,
  DRAWING_COLOR_SWATCHES,
} from "./DrawingPadCard.tsx";
import { createDrawingState, setCanvasSurface } from "./drawingState.ts";

describe("DrawingPadCard", () => {
  it("renders title, prompt, tool toolbar, color swatches, undo/redo/clear, and submit controls", () => {
    const html = renderToStaticMarkup(
      React.createElement(DrawingPadCard, {
        poseId: "pose-1",
        title: "BST Sketch",
        prompt: "Draw the tree after inserting 10, 5, 15.",
      })
    );

    assert.ok(html.includes('data-testid="drawing-pad-card"'));
    assert.ok(html.includes('data-tool="pen"'));
    assert.ok(html.includes('data-canvas-theme="light"'));
    assert.ok(html.includes('data-testid="drawing-canvas-theme-toggle"'));
    assert.ok(html.includes("BST Sketch"));
    assert.ok(html.includes("Draw the tree after inserting 10, 5, 15."));
    assert.ok(html.includes('data-testid="drawing-tool-pen"'));
    assert.ok(html.includes('data-testid="drawing-tool-eraser"'));
    assert.ok(html.includes('data-testid="drawing-tool-hand"'));
    assert.ok(html.includes('data-testid="drawing-undo"'));
    assert.ok(html.includes('data-testid="drawing-redo"'));
    assert.ok(html.includes('data-testid="drawing-clear"'));
    assert.ok(html.includes('data-testid="drawing-submit"'));
    assert.ok(html.includes('data-testid="drawing-canvas"'));
    assert.ok(html.includes("0 strokes"));

    for (const swatch of DRAWING_COLOR_SWATCHES) {
      assert.ok(html.includes(`data-testid="drawing-color-${swatch.slice(1)}"`));
    }
  });

  it("renders dark canvas surface with high-contrast light ink swatches when canvasTheme is dark", () => {
    const html = renderToStaticMarkup(
      React.createElement(DrawingPadCard, {
        canvasTheme: "dark",
      })
    );
    assert.ok(html.includes('data-canvas-theme="dark"'));
    assert.ok(html.includes(`background-color:${DARK_CANVAS_BACKGROUND}`));
    for (const swatch of DARK_DRAWING_COLOR_SWATCHES) {
      assert.ok(html.includes(`data-testid="drawing-color-${swatch.slice(1)}"`));
    }
  });

  it("respects controlled dark canvas backgroundColor and swaps surface cleanly via setCanvasSurface", () => {
    const darkState = setCanvasSurface(
      createDrawingState(),
      DARK_CANVAS_BACKGROUND,
      DARK_DRAWING_COLOR_SWATCHES[0]
    );
    const html = renderToStaticMarkup(
      React.createElement(DrawingPadCard, {
        state: darkState,
      })
    );
    assert.ok(html.includes('data-canvas-theme="dark"'));
    assert.ok(html.includes(`background-color:${DARK_CANVAS_BACKGROUND}`));
    assert.ok(html.includes('data-testid="drawing-color-f8fafc"'));
  });

  it("disables undo, redo, clear, and submit on an empty canvas", () => {
    const html = renderToStaticMarkup(React.createElement(DrawingPadCard, {}));
    assert.match(html, /data-testid="drawing-undo"[^>]*disabled=""/);
    assert.match(html, /data-testid="drawing-redo"[^>]*disabled=""/);
    assert.match(html, /data-testid="drawing-clear"[^>]*disabled=""/);
    assert.match(html, /data-testid="drawing-submit"[^>]*disabled=""/);
  });

  it("renders optional referenceSvg when supplied", () => {
    const html = renderToStaticMarkup(
      React.createElement(DrawingPadCard, {
        referenceSvg: '<svg data-ref="grid"></svg>',
      })
    );
    assert.ok(html.includes('data-ref="grid"'));
  });
});
