import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ERASER_CONTACT_RADIUS,
  addStroke,
  canClear,
  captureDrawing,
  clear,
  createDrawingState,
  drawingSignature,
  endsInClear,
  exportBounds,
  exportRaster,
  exportToSvg,
  inkBounds,
  inkSignature,
  isDrawingPending,
  liveBounds,
  markSubmissionAccepted,
  redo,
  referenceBounds,
  setColor,
  setPan,
  setTool,
  strokeBounds,
  strokeWidth,
  touchesStroke,
  undo,
  viewOrigin,
  visibleStrokes,
  visibleUnderEraser,
  type Stroke,
} from "./drawingState.ts";

describe("drawingState geometry and strokes", () => {
  it("computes pressure-dependent strokeWidth matching learnharness", () => {
    assert.equal(strokeWidth({ x: 0, y: 0, pressure: 0 }, { x: 1, y: 1, pressure: 0 }), 1.5);
    assert.equal(strokeWidth({ x: 0, y: 0, pressure: 1 }, { x: 1, y: 1, pressure: 1 }), 4.5);
    assert.equal(strokeWidth({ x: 0, y: 0, pressure: 0.2 }, { x: 1, y: 1, pressure: 0.8 }), 3);
  });

  it("computes strokeBounds with half-width and liveBounds without caching", () => {
    const stroke: Stroke = {
      tool: "pen",
      points: [
        { x: 10, y: 20, pressure: 1 }, // width 4.5 => half 2.25
        { x: 30, y: 40, pressure: 1 },
      ],
    };
    const b1 = strokeBounds(stroke);
    assert.deepEqual(b1, { left: 7.75, top: 17.75, right: 32.25, bottom: 42.25 });
    assert.equal(strokeBounds(stroke), b1); // cached identity

    const growing: Stroke = { tool: "pen", points: [{ x: 0, y: 0, pressure: 0 }] };
    const before = liveBounds(growing);
    growing.points.push({ x: 100, y: 50, pressure: 0 });
    const after = liveBounds(growing);
    assert.ok(after.right > before.right);
  });

  it("detects eraser contact accurately inside and outside contact radius", () => {
    const pen: Stroke = {
      tool: "pen",
      points: [
        { x: 0, y: 0, pressure: 0 }, // width 1.5 => radius 0.75
        { x: 100, y: 0, pressure: 0 },
      ],
    };
    const penBounds = strokeBounds(pen);
    const maxTouchDist = ERASER_CONTACT_RADIUS + 0.75;

    const hitEraser: Stroke = {
      tool: "eraser",
      points: [{ x: 50, y: maxTouchDist - 0.1, pressure: 0 }],
    };
    assert.equal(
      touchesStroke(pen, hitEraser, penBounds, {
        left: 50,
        top: maxTouchDist - 0.1,
        right: 50,
        bottom: maxTouchDist - 0.1,
      }),
      true
    );

    const missEraser: Stroke = {
      tool: "eraser",
      points: [{ x: 50, y: maxTouchDist + 0.2, pressure: 0 }],
    };
    assert.equal(
      touchesStroke(pen, missEraser, penBounds, {
        left: 50,
        top: maxTouchDist + 0.2,
        right: 50,
        bottom: maxTouchDist + 0.2,
      }),
      false
    );
  });

  it("erases full touched strokes and restores them completely on undo", () => {
    const s1: Stroke = {
      tool: "pen",
      points: [
        { x: 0, y: 0, pressure: 0.5 },
        { x: 50, y: 0, pressure: 0.5 },
      ],
    };
    const s2: Stroke = {
      tool: "pen",
      points: [
        { x: 0, y: 100, pressure: 0.5 },
        { x: 50, y: 100, pressure: 0.5 },
      ],
    };
    const eraser: Stroke = {
      tool: "eraser",
      points: [{ x: 25, y: 2, pressure: 0.5 }],
    };

    const h1 = [s1];
    assert.equal(visibleStrokes(h1).length, 1);
    const h2 = [s1, s2];
    assert.equal(visibleStrokes(h2).length, 2);

    // Live preview before committing eraser
    assert.deepEqual(visibleUnderEraser(visibleStrokes(h2), eraser), [s2]);

    const h3 = [s1, s2, eraser];
    assert.deepEqual(visibleStrokes(h3), [s2]);
    // Undo eraser restores complete s1
    assert.deepEqual(visibleStrokes(h3.slice(0, -1)), [s1, s2]);
  });

  it("uses object identity for inkSignature so redrawn identical coordinates differ", () => {
    const a: Stroke = { tool: "pen", points: [{ x: 1, y: 2, pressure: 0.5 }] };
    const b: Stroke = { tool: "pen", points: [{ x: 1, y: 2, pressure: 0.5 }] };
    assert.notEqual(inkSignature([a], "#000000"), inkSignature([b], "#000000"));
    assert.equal(inkSignature([a, { tool: "clear", points: [] }], "#000000"), "");
  });

  it("clamps exportRaster to 2000px and validates bounds", () => {
    assert.deepEqual(exportRaster({ x: 0, y: 0, width: 400, height: 200 }, 2, 50), {
      width: 400,
      height: 200,
    });
    assert.deepEqual(exportRaster({ x: 0, y: 0, width: 4000, height: 2000 }, 2, 100), {
      width: 2000,
      height: 1000,
    });
    assert.throws(() => exportRaster({ x: 0, y: 0, width: 0, height: 100 }, 1, 50));
    assert.throws(() => exportRaster({ x: 0, y: 0, width: 100, height: 100 }, 1, 101));
    assert.throws(() => exportRaster({ x: 0, y: 0, width: 100, height: 100 }, 1, 0));
  });

  it("computes viewOrigin, referenceBounds, inkBounds, and exportBounds", () => {
    assert.deepEqual(viewOrigin(800, 600, { x: 10, y: -20 }, 0), { x: 410, y: 280 });
    assert.deepEqual(viewOrigin(800, 600, { x: 0, y: 0 }, 200), { x: 400, y: 476 });
    assert.deepEqual(referenceBounds(200, 100), { x: -100, y: -50, width: 200, height: 100 });

    const stroke: Stroke = { tool: "pen", points: [{ x: 10, y: 10, pressure: 0 }] };
    assert.ok(inkBounds([stroke]));
    assert.equal(inkBounds([]), undefined);

    const eb = exportBounds(0, 0, [stroke], 24);
    assert.deepEqual(eb, { x: -15, y: -15, width: 50, height: 50 });
  });
});

describe("drawingState immutable undo/redo engine and SVG export", () => {
  it("supports addStroke, undo, redo, clear as undoable entry, and pan/tool isolation", () => {
    let state = createDrawingState({ color: "#111827", backgroundColor: "#ffffff" });
    assert.equal(state.hasInk, false);
    assert.equal(canClear(state), false);
    assert.equal(exportToSvg(state), null);

    state = addStroke(state, {
      tool: "pen",
      points: [
        { x: 10, y: 10, pressure: 0.5 },
        { x: 40, y: 40, pressure: 0.5 },
      ],
    });
    assert.equal(state.hasInk, true);
    assert.equal(state.strokes.length, 1);
    assert.equal(canClear(state), true);
    assert.equal(isDrawingPending(state), true);

    const revBeforePan = state.revision;
    const sigBeforePan = drawingSignature(state);
    state = setPan(state, { x: 25, y: -15 });
    state = setTool(state, "hand");
    assert.equal(state.revision, revBeforePan);
    assert.equal(drawingSignature(state), sigBeforePan);

    const captured = captureDrawing(state, 50);
    state = markSubmissionAccepted(state, captured);
    assert.equal(isDrawingPending(state), false);

    // Clear is an undoable entry
    state = clear(state);
    assert.equal(endsInClear(state.strokes), true);
    assert.equal(state.hasInk, false);
    assert.equal(canClear(state), false);
    assert.equal(exportToSvg(state), null);

    // Undo clear restores ink
    state = undo(state);
    assert.equal(state.hasInk, true);
    assert.equal(state.redoStack.length, 1);

    // Redo re-applies clear
    state = redo(state);
    assert.equal(state.hasInk, false);

    // Undo clear and undo stroke
    state = undo(undo(state));
    assert.equal(state.strokes.length, 0);
    assert.equal(state.redoStack.length, 2);

    // Adding a new stroke clears redoStack
    state = setColor(state, "#2563EB");
    state = addStroke(state, {
      tool: "pen",
      points: [{ x: 5, y: 5, pressure: 0.5 }],
    });
    assert.equal(state.redoStack.length, 0);
    assert.equal(state.color, "#2563eb");

    const svg = exportToSvg(state);
    assert.ok(svg && svg.startsWith("<svg ") && svg.endsWith("</svg>"));
    assert.ok(svg.includes("#2563eb"));
    assert.ok(svg.includes("<circle "));
  });

  it("rejects non-empty clear strokes", () => {
    const state = createDrawingState();
    assert.throws(() =>
      addStroke(state, { tool: "clear", points: [{ x: 0, y: 0, pressure: 0.5 }] })
    );
  });
});
