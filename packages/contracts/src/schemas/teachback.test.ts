import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ChatRequestSchema,
  ConversationMessageMetadataSchema,
  LearnerTeachbackStateSchema,
  TeachbackMetadataSchema,
  TeachbackRubricSchema,
  TeachbackVerdictSchema,
} from "./index.js";

describe("teachback contract schemas", () => {
  it("validates a server-held rubric with 3-4 invariants and 1 planted misconception", () => {
    const parsed = TeachbackRubricSchema.safeParse({
      topic: "TCP congestion control",
      invariants: [
        { id: "inv-1", statement: "cwnd grows exponentially during slow start" },
        { id: "inv-2", statement: "ssthresh transitions from slow start to congestion avoidance" },
        { id: "inv-3", statement: "packet loss triggers multiplicative decrease" },
      ],
      plantedMisconception: "Slow start means sending 1 byte per second forever.",
    });
    assert.equal(parsed.success, true);

    const tooFew = TeachbackRubricSchema.safeParse({
      topic: "TCP",
      invariants: [
        { id: "inv-1", statement: "one" },
        { id: "inv-2", statement: "two" },
      ],
      plantedMisconception: "misconception",
    });
    assert.equal(tooFew.success, false);
  });

  it("strictly rejects rubric or plantedMisconception inside LearnerTeachbackState", () => {
    const valid = LearnerTeachbackStateSchema.safeParse({
      sessionId: "tb-1",
      topic: "TCP congestion control",
      turnCount: 1,
      maxTurns: 3,
      invariantCount: 3,
      concluded: false,
    });
    assert.equal(valid.success, true);

    const leaked = LearnerTeachbackStateSchema.safeParse({
      sessionId: "tb-1",
      topic: "TCP congestion control",
      turnCount: 1,
      maxTurns: 3,
      invariantCount: 3,
      concluded: false,
      plantedMisconception: "leaked!",
    });
    assert.equal(leaked.success, false);
  });

  it("validates structured TeachbackVerdict and ChatRequest/metadata wiring", () => {
    const verdict = TeachbackVerdictSchema.parse({
      sessionId: "tb-1",
      topic: "TCP congestion control",
      level: "mastered",
      score: 92,
      misconceptionCaught: true,
      misconceptionSummary: "Learner corrected the slow-start misconception clearly.",
      invariants: [
        {
          id: "inv-1",
          statement: "Slow start",
          status: "covered",
          evidence: "Explained doubling.",
        },
        { id: "inv-2", statement: "ssthresh", status: "covered", evidence: "Named threshold." },
        { id: "inv-3", statement: "Loss", status: "partial", evidence: "Mentioned halving." },
      ],
      strengths: ["Clear mental model of exponential growth"],
      gaps: ["Distinguish triple-dup ACK from timeout"],
      nextStep: "Compare Reno vs CUBIC recovery curves.",
      turnsUsed: 2,
      concludedAt: 1_700_000_000_000,
    });

    assert.equal(
      ChatRequestSchema.safeParse({
        messages: [{ role: "user", content: "/teachback TCP" }],
        model: "gemini-2.5-flash",
        chatMode: "teachback",
      }).success,
      true
    );

    assert.equal(
      ConversationMessageMetadataSchema.safeParse({
        teachback: TeachbackMetadataSchema.parse({
          mode: "teachback",
          activeSessionId: "tb-1",
          turnCount: 2,
          maxTurns: 3,
          concluded: true,
          verdict,
        }),
      }).success,
      true
    );
  });
});
