import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseCustomInstructions, serializeCustomInstructions } from "./CustomInstructionsModal";

describe("CustomInstructionsModal parse/serialize", () => {
  it("keeps legacy plain-text instructions intact under responseStyle", () => {
    const parsed = parseCustomInstructions("Always reply in bullet points.");
    assert.equal(parsed.enabled, true);
    assert.equal(parsed.nickname, "");
    assert.equal(parsed.occupation, "");
    assert.equal(parsed.traitsText, "");
    assert.equal(parsed.about, "");
    assert.equal(parsed.responseStyle, "Always reply in bullet points.");
    assert.equal(serializeCustomInstructions(parsed), "Always reply in bullet points.");
  });

  it("round-trips structured ChatGPT-style fields including free-text traits", () => {
    const input = {
      enabled: true,
      nickname: "Lokesh",
      occupation: "Software Engineer",
      traitsText: "Concise, Use diagrams, Think like a principal engineer",
      about: "Building AI study apps with TypeScript.",
      responseStyle: "Lead with the key takeaway, then show code.",
    };
    const serialized = serializeCustomInstructions(input);
    const parsed = parseCustomInstructions(serialized);
    assert.deepEqual(parsed, input);
  });

  it("round-trips paused state without losing saved fields", () => {
    const input = {
      enabled: false,
      nickname: "Lokesh",
      occupation: "Founder",
      traitsText: "Concise",
      about: "Building Sara V4.",
      responseStyle: "Be direct.",
    };
    const serialized = serializeCustomInstructions(input);
    assert.ok(serialized.startsWith("[[SARA_CI_OFF]]\n"));
    assert.deepEqual(parseCustomInstructions(serialized), input);
  });

  it("serializes empty enabled fields to empty string and disabled empty to marker", () => {
    assert.equal(
      serializeCustomInstructions({
        enabled: true,
        nickname: "   ",
        occupation: "",
        traitsText: "  ",
        about: "",
        responseStyle: "",
      }),
      ""
    );
    assert.equal(
      serializeCustomInstructions({
        enabled: false,
        nickname: "",
        occupation: "",
        traitsText: "",
        about: "",
        responseStyle: "",
      }),
      "[[SARA_CI_OFF]]"
    );
  });

  it("does not mis-parse header-like lines inside multi-line section bodies", () => {
    const input = {
      enabled: true,
      nickname: "Sam",
      occupation: "Student",
      traitsText: "Socratic",
      about: "Previously worked on:\nOccupation: Intern",
      responseStyle: "Use clean headings.",
    };
    assert.deepEqual(parseCustomInstructions(serializeCustomInstructions(input)), input);
  });

  it("caps serialized output at 4,000 characters", () => {
    const serialized = serializeCustomInstructions({
      enabled: true,
      nickname: "Sam",
      occupation: "Engineer",
      traitsText: "Concise",
      about: "a".repeat(1_500),
      responseStyle: "b".repeat(4_000),
    });
    assert.equal(serialized.length, 4_000);
  });
});
