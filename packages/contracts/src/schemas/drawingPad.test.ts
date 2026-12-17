import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DrawingBoundsSchema,
  DrawingCanvasStateSchema,
  DrawingHexColorSchema,
  DrawingImageScaleSchema,
  DrawingPadMetadataSchema,
  DrawingPadSettingsSchema,
  DrawingPointSchema,
  DrawingPoseSchema,
  DrawingSlashCommandPayloadSchema,
  DrawingStrokeSchema,
  DrawingSubmissionSchema,
  PoseDrawingExerciseInputSchema,
  SubmitDrawingInputSchema,
} from "./drawingPad.js";

describe("drawingPad schemas", () => {
  it("validates DrawingPoint coordinates and pressure", () => {
    assert.deepEqual(DrawingPointSchema.parse({ x: -12.5, y: 42, pressure: 0.5 }), {
      x: -12.5,
      y: 42,
      pressure: 0.5,
    });
    assert.throws(() => DrawingPointSchema.parse({ x: Number.NaN, y: 0, pressure: 0.5 }));
    assert.throws(() => DrawingPointSchema.parse({ x: 0, y: 0, pressure: -0.1 }));
  });

  it("enforces empty points array on clear strokes", () => {
    assert.doesNotThrow(() => DrawingStrokeSchema.parse({ tool: "clear", points: [] }));
    assert.throws(() =>
      DrawingStrokeSchema.parse({
        tool: "clear",
        points: [{ x: 1, y: 2, pressure: 0.5 }],
      })
    );
    const pen = DrawingStrokeSchema.parse({
      tool: "pen",
      color: "#FACC15",
      points: [
        { x: 0, y: 0, pressure: 0.4 },
        { x: 10, y: 12, pressure: 0.8 },
      ],
    });
    assert.equal(pen.color, "#facc15");
  });

  it("validates hex colors, image scale bounds, and settings", () => {
    assert.equal(DrawingHexColorSchema.parse("#AABBCC"), "#aabbcc");
    assert.throws(() => DrawingHexColorSchema.parse("#abc"));
    assert.throws(() => DrawingHexColorSchema.parse("red"));

    assert.equal(DrawingImageScaleSchema.parse(50), 50);
    assert.equal(DrawingImageScaleSchema.parse(100), 100);
    assert.throws(() => DrawingImageScaleSchema.parse(0));
    assert.throws(() => DrawingImageScaleSchema.parse(-10));
    assert.throws(() => DrawingImageScaleSchema.parse(101));

    const settings = DrawingPadSettingsSchema.parse({ revision: 0 });
    assert.equal(settings.darkInkColor, "#ffffff");
    assert.equal(settings.lightInkColor, "#000000");
    assert.equal(settings.imageScale, 50);
    assert.throws(() => DrawingPadSettingsSchema.parse({ revision: 1, extra: true }));
  });

  it("validates bounds and immutable canvas state snapshots", () => {
    assert.doesNotThrow(() => DrawingBoundsSchema.parse({ x: -10, y: -5, width: 120, height: 80 }));
    assert.throws(() => DrawingBoundsSchema.parse({ x: 0, y: 0, width: 0, height: 80 }));

    const state = DrawingCanvasStateSchema.parse({
      id: 1,
      revision: 2,
      tool: "pen",
      color: "#111827",
      background: "",
      backgroundColor: "#ffffff",
      width: 640,
      height: 400,
      pixelRatio: 2,
      pan: { x: 0, y: 0 },
      strokes: [{ tool: "pen", points: [{ x: 1, y: 2, pressure: 0.5 }] }],
      redoStack: [],
      hasInk: true,
      sentSignature: "",
    });
    assert.equal(state.strokes.length, 1);
  });

  it("validates DrawingPose and PoseDrawingExerciseInputSchema strictly", () => {
    const poseInput = PoseDrawingExerciseInputSchema.parse({
      prompt: "Draw a binary search tree inserting 10, 5, 15, 7.",
      title: "BST Insertion",
      topic: "data structures",
      expectedConcepts: ["root node", "left < parent < right"],
    });
    assert.equal(poseInput.title, "BST Insertion");
    assert.throws(() =>
      PoseDrawingExerciseInputSchema.parse({ prompt: "Draw something", extra: 123 })
    );

    const pose = DrawingPoseSchema.parse({
      id: "pose-1",
      conversationId: "conv-1",
      prompt: poseInput.prompt,
      title: poseInput.title,
      status: "open",
      createdAt: 1000,
      updatedAt: 1000,
    });
    assert.equal(pose.status, "open");
  });

  it("validates DrawingSubmission and SubmitDrawingInputSchema strictly", () => {
    const input = SubmitDrawingInputSchema.parse({
      poseId: "pose-1",
      mimeType: "image/svg+xml",
      data: "<svg xmlns='http://www.w3.org/2000/svg'></svg>",
      width: 320,
      height: 200,
      strokeCount: 3,
      signature: "1:#000000:1,2,3",
      caption: "Here is my diagram",
    });
    assert.equal(input.mimeType, "image/svg+xml");
    assert.throws(() =>
      SubmitDrawingInputSchema.parse({
        ...input,
        unknown: true,
      })
    );

    const submission = DrawingSubmissionSchema.parse({
      id: "sub-1",
      conversationId: "conv-1",
      ...input,
      submittedAt: 2000,
    });
    assert.equal(submission.strokeCount, 3);
  });

  it("validates slash command payload and metadata", () => {
    const payload = DrawingSlashCommandPayloadSchema.parse({
      command: "draw",
      mode: "draw",
      prompt: "  architecture diagram  ",
      rawInput: "/draw architecture diagram",
    });
    assert.equal(payload.prompt, "architecture diagram");

    const metadata = DrawingPadMetadataSchema.parse({
      mode: "draw",
      poseId: "pose-1",
      status: "submitted",
      submissionCount: 1,
    });
    assert.equal(metadata.submissionCount, 1);
  });
});
