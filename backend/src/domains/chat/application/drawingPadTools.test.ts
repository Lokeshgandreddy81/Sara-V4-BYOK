import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DrawingPadStore,
  acceptedPoseKeys,
  executeDrawingPadTool,
  getDrawingPadToolDefinitions,
  isDrawingPadToolName,
  parsePoseResponse,
} from "./drawingPadTools.js";

describe("drawingPadTools", () => {
  it("exposes pose_drawing_exercise and submit_drawing tool definitions", () => {
    const defs = getDrawingPadToolDefinitions();
    assert.deepEqual(
      defs.map((d) => d.name),
      ["pose_drawing_exercise", "submit_drawing"]
    );
    assert.equal(isDrawingPadToolName("pose_drawing_exercise"), true);
    assert.equal(isDrawingPadToolName("submit_drawing"), true);
    assert.equal(isDrawingPadToolName("unknown_tool"), false);
  });

  it("creates poses and tracks metadata in DrawingPadStore", async () => {
    const store = new DrawingPadStore();
    const res = await executeDrawingPadTool(
      "pose_drawing_exercise",
      {
        prompt: "Sketch a request flow from browser to API to database.",
        title: "Web Request Flow",
        topic: "system design",
        expectedConcepts: ["client", "HTTP API", "database"],
      },
      { conversationId: "conv-42", store, now: 1_000 }
    );
    assert.equal(res.isError, undefined);
    assert.ok(res.pose);
    assert.equal(res.pose.status, "open");
    assert.equal(res.pose.title, "Web Request Flow");

    const meta = store.getActiveMetadataForConversation("conv-42");
    assert.equal(meta.mode, "draw");
    assert.equal(meta.poseId, res.pose.id);
    assert.equal(meta.status, "open");
    assert.equal(meta.submissionCount, undefined);
  });

  it("validates and records drawing submissions and updates pose status", async () => {
    const store = new DrawingPadStore();
    const posed = await executeDrawingPadTool(
      "pose_drawing_exercise",
      { prompt: "Draw a binary tree with root 10." },
      { conversationId: "conv-7", store, now: 1_000 }
    );
    assert.ok(posed.pose);

    const submitted = await executeDrawingPadTool(
      "submit_drawing",
      {
        poseId: posed.pose.id,
        mimeType: "image/svg+xml",
        data: '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
        width: 300,
        height: 200,
        strokeCount: 4,
        signature: "1:#000000:1,2,3,4",
        caption: "Root 10 with children 5 and 15",
      },
      { conversationId: "conv-7", store, now: 2_000 }
    );
    assert.equal(submitted.isError, undefined);
    assert.ok(submitted.submission);
    assert.equal(submitted.pose?.status, "submitted");
    assert.equal(store.getSubmissionsForPose(posed.pose.id).length, 1);

    const meta = store.getActiveMetadataForConversation("conv-7");
    assert.equal(meta.status, "submitted");
    assert.equal(meta.submissionCount, 1);
  });

  it("rejects invalid pose or submission inputs and unknown poseIds", async () => {
    const store = new DrawingPadStore();
    const badPose = await executeDrawingPadTool(
      "pose_drawing_exercise",
      { prompt: "   " },
      { store }
    );
    assert.equal(badPose.isError, true);

    const missingPose = await executeDrawingPadTool(
      "submit_drawing",
      {
        poseId: "does-not-exist",
        mimeType: "image/png",
        data: "iVBORw0KGgo=",
        width: 100,
        height: 100,
        strokeCount: 1,
        signature: "1:#000000:1",
      },
      { store }
    );
    assert.equal(missingPose.isError, true);
  });

  it("extracts acceptedPoseKeys and validates parsePoseResponse matching learnharness", () => {
    const messages = [
      {
        role: "assistant",
        id: "msg-1",
        content: [{ type: "toolCall", id: "tc-1", name: "pose_drawing_exercise" }],
      },
      {
        role: "toolResult",
        toolCallId: "tc-1",
        toolName: "pose_drawing_exercise",
        isError: false,
      },
      {
        role: "assistant",
        id: "msg-2",
        content: [{ type: "toolCall", id: "tc-2", name: "problem" }],
      },
      {
        role: "toolResult",
        toolCallId: "tc-2",
        toolName: "problem",
        isError: true, // errored toolResult must NOT be counted
      },
    ];
    const keys = acceptedPoseKeys(messages);
    assert.equal(keys.length, 1);
    assert.equal(keys[0], JSON.stringify(["msg-1", 0, "tc-1", "pose_drawing_exercise"]));

    assert.deepEqual(parsePoseResponse({ sessionId: "s-1", poses: keys }, "s-1"), keys);
    assert.throws(() => parsePoseResponse({ sessionId: "other", poses: keys }, "s-1"));
  });
});
