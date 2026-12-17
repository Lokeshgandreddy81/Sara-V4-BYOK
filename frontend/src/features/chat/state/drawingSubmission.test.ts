import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  addStroke,
  createDrawingState,
  isDrawingPending,
} from "../components/drawing-pad/drawingState";
import {
  afterDrawingSent,
  captureDrawing,
  drawingReference,
  isOpenDrawCommand,
  toDrawingAttachment,
} from "./drawingSubmission";

const stroke = (x: number) => ({
  tool: "pen" as const,
  points: [
    { x, y: 0, pressure: 0.5 },
    { x: x + 10, y: 10, pressure: 0.5 },
  ],
});

describe("drawingSubmission", () => {
  it("opens the pad on /draw only", () => {
    assert.equal(isOpenDrawCommand("/draw"), true);
    assert.equal(isOpenDrawCommand(" /draw a tree "), true);
    assert.equal(isOpenDrawCommand("/drawing"), false);
    assert.equal(isOpenDrawCommand("draw me"), false);
  });

  it("references the open question, else the active problem, never an answer", () => {
    const fromQuestion = drawingReference({
      mode: "teaching",
      openQuestion: {
        kind: "quiz",
        id: "q1",
        question: "Which half do we keep?",
        options: [
          { label: "Left", value: "left" },
          { label: "Right", value: "right" },
        ],
      },
    } as never);
    assert.deepEqual(fromQuestion, {
      key: "question:q1",
      heading: "Question",
      text: "Which half do we keep?",
      options: ["Left", "Right"],
    });
    const fromProblem = drawingReference({
      mode: "practice",
      activeProblem: { id: "p1", statement: "Sketch a BST.", mode: "solve" },
    } as never);
    assert.equal(fromProblem?.key, "problem:p1");
    assert.equal(drawingReference(undefined), null);
  });

  it("builds a PNG image attachment", () => {
    const attachment = toDrawingAttachment(
      { base64: "data:image/png;base64,AAAA", width: 2, height: 2 },
      7
    );
    assert.equal(attachment.base64Data, "AAAA");
    assert.equal(attachment.mimeType, "image/png");
    assert.equal(attachment.name, "drawing.png");
  });

  it("practice keeps the board and does not resend unchanged ink", () => {
    const drawn = addStroke(createDrawingState(), stroke(0));
    const captured = captureDrawing(drawn);
    const after = afterDrawingSent(drawn, captured, "practice");
    assert.equal(after.strokes.length, 1, "board kept");
    assert.equal(isDrawingPending(after), false, "unchanged ink is not resent");
    assert.equal(isDrawingPending(addStroke(after, stroke(40))), true, "new ink is sent next time");
  });

  it("teaching clears the sent sheet but keeps ink drawn while sending", () => {
    const drawn = addStroke(createDrawingState(), stroke(0));
    const captured = captureDrawing(drawn);
    assert.equal(afterDrawingSent(drawn, captured, "other").strokes.length, 0);
    const kept = afterDrawingSent(addStroke(drawn, stroke(40)), captured, "other");
    assert.equal(kept.strokes.length, 2);
    assert.equal(isDrawingPending(kept), true);
  });
});
