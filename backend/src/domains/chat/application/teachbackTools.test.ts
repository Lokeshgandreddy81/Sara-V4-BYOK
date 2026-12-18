import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  TeachbackSessionStore,
  executeTeachbackTool,
  getTeachbackToolDefinitions,
  isTeachbackToolName,
  toLearnerTeachbackState,
  toTeachbackMetadata,
} from "./teachbackTools.js";

describe("teachbackTools", () => {
  it("registers start, probe, verdict, and lookup_roadmap_node tools", () => {
    const names = getTeachbackToolDefinitions().map((t) => t.name);
    assert.deepEqual(names, [
      "start_teachback_session",
      "record_teachback_probe",
      "emit_teachback_verdict",
      "lookup_roadmap_node",
    ]);
    assert.equal(isTeachbackToolName("start_teachback_session"), true);
    assert.equal(isTeachbackToolName("record_teachback_probe"), true);
    assert.equal(isTeachbackToolName("emit_teachback_verdict"), true);
    assert.equal(isTeachbackToolName("nope"), false);
  });

  it("keeps server-held rubric and planted misconception strictly isolated from learner payloads", () => {
    const store = new TeachbackSessionStore();
    const started = executeTeachbackTool(
      "start_teachback_session",
      {
        topic: "Database Indexing (B-Tree)",
        invariants: [
          { id: "inv-1", statement: "SECRET_INVARIANT_BALANCED_HEIGHT" },
          { id: "inv-2", statement: "SECRET_INVARIANT_LEFTMOST_PREFIX" },
          { id: "inv-3", statement: "SECRET_INVARIANT_WRITE_AMPLIFICATION" },
        ],
        plantedMisconception: "SECRET_MISCONCEPTION_HASH_SUPPORTS_RANGE_SCANS",
      },
      { conversationId: "conv-tb-1", store }
    );

    assert.equal(started.isError, undefined);
    assert.ok(started.metadata?.session);
    assert.equal(started.metadata.session.invariantCount, 3);
    assert.equal(started.metadata.session.turnCount, 0);
    assert.equal(started.metadata.session.maxTurns, 3);
    assert.equal(started.metadata.verdict, undefined);

    const serialized = JSON.stringify(started.metadata);
    assert.equal(serialized.includes("SECRET_INVARIANT_BALANCED_HEIGHT"), false);
    assert.equal(serialized.includes("SECRET_MISCONCEPTION_HASH_SUPPORTS_RANGE_SCANS"), false);

    const internal = store.getByConversation("conv-tb-1");
    assert.ok(internal);
    const learnerState = toLearnerTeachbackState(internal);
    assert.equal("rubric" in learnerState, false);
    assert.equal("plantedMisconception" in learnerState, false);
  });

  it("enforces the 3-turn probe cap and validates rubric alignment on verdict", () => {
    const store = new TeachbackSessionStore();
    const started = executeTeachbackTool(
      "start_teachback_session",
      {
        topic: "React Reconciliation",
        invariants: [
          { id: "inv-a", statement: "Element type changes unmount the subtree" },
          { id: "inv-b", statement: "Keys match list children across renders" },
          { id: "inv-c", statement: "State is tied to tree position" },
        ],
        plantedMisconception: "Array index keys are always safe when reordering lists.",
      },
      { conversationId: "conv-tb-2", store }
    );
    const sessionId = started.metadata?.activeSessionId;
    assert.ok(sessionId);

    for (let turn = 1; turn <= 3; turn += 1) {
      const probe = executeTeachbackTool(
        "record_teachback_probe",
        { sessionId, probeQuestion: `Follow-up question ${turn}` },
        { conversationId: "conv-tb-2", store }
      );
      assert.equal(probe.isError, undefined);
      assert.equal(probe.metadata?.turnCount, turn);
    }

    const fourthProbe = executeTeachbackTool(
      "record_teachback_probe",
      { sessionId, probeQuestion: "Too many probes" },
      { conversationId: "conv-tb-2", store }
    );
    assert.equal(fourthProbe.isError, true);
    assert.ok(fourthProbe.content.includes("emit_teachback_verdict"));

    const badVerdict = executeTeachbackTool(
      "emit_teachback_verdict",
      {
        sessionId,
        level: "mastered",
        score: 90,
        misconceptionCaught: true,
        misconceptionSummary: "Caught index key bug.",
        invariants: [
          { id: "inv-a", statement: "Type changes", status: "covered", evidence: "Good" },
          { id: "inv-b", statement: "Keys", status: "covered", evidence: "Good" },
          { id: "wrong-id", statement: "State", status: "covered", evidence: "Good" },
        ],
        strengths: ["Clear"],
        gaps: [],
        nextStep: "Explore Fiber lanes.",
      },
      { conversationId: "conv-tb-2", store }
    );
    assert.equal(badVerdict.isError, true);

    const goodVerdict = executeTeachbackTool(
      "emit_teachback_verdict",
      {
        sessionId,
        level: "mastered",
        score: 94,
        misconceptionCaught: true,
        misconceptionSummary: "Learner explained why array indices shift state on reorder.",
        invariants: [
          {
            id: "inv-a",
            statement: "Element type changes",
            status: "covered",
            evidence: "Explained remount.",
          },
          {
            id: "inv-b",
            statement: "Stable keys",
            status: "covered",
            evidence: "Used entity IDs.",
          },
          {
            id: "inv-c",
            statement: "Tree position state",
            status: "partial",
            evidence: "Touched briefly.",
          },
        ],
        strengths: ["Caught the index-key misconception immediately"],
        gaps: ["Could expand on preserving state across sibling moves"],
        nextStep: "Practice debugging stale controlled inputs during list sorting.",
      },
      { conversationId: "conv-tb-2", store }
    );
    assert.equal(goodVerdict.isError, undefined);
    assert.equal(goodVerdict.verdict?.level, "mastered");
    assert.equal(goodVerdict.verdict?.turnsUsed, 3);
    assert.equal(toTeachbackMetadata(store.getByConversation("conv-tb-2")).concluded, true);
  });
});
