import assert from "node:assert/strict";
import test from "node:test";
import {
  buildCustomTopicPrompt,
  buildExplainPrompt,
  buildFullChatHandoffPrompt,
  buildMasteryCheckPrompt,
  DEFAULT_ROADMAP_TUTOR_MODEL,
  parseMasteryQuizResponse,
  resolveRoadmapTutorModel,
} from "./roadmapTutorService.js";

const SAMPLE_TOPIC = {
  id: "http-caching",
  title: "HTTP Caching",
  sectionTitle: "Foundations",
  stageTitle: "Networking",
  kind: "topic" as const,
};

test("prompt builders include roadmap title, topic, and learner notes", () => {
  const explain = buildExplainPrompt("Backend", SAMPLE_TOPIC, "Check Cache-Control max-age");
  assert.match(explain, /Backend/);
  assert.match(explain, /HTTP Caching/);
  assert.match(explain, /Cache-Control max-age/);

  const custom = buildCustomTopicPrompt("Backend", SAMPLE_TOPIC, "When should I use ETag?");
  assert.match(custom, /When should I use ETag\?/);
  assert.match(custom, /Networking/);

  const handoff = buildFullChatHandoffPrompt(
    "Backend",
    SAMPLE_TOPIC,
    undefined,
    "ETag validates stale responses."
  );
  assert.match(handoff, /ETag validates stale responses/);
});

test("buildMasteryCheckPrompt requests roadmap-quiz fence", () => {
  const prompt = buildMasteryCheckPrompt("Backend", SAMPLE_TOPIC);
  assert.match(prompt, /```roadmap-quiz/);
  assert.match(prompt, /"correctIndex"/);
});

test("parseMasteryQuizResponse extracts valid structured quiz questions", () => {
  const raw = [
    "```roadmap-quiz",
    JSON.stringify({
      questions: [
        {
          question: "Which header prevents shared caches from storing a response?",
          options: ["Cache-Control: private", "ETag", "Accept-Encoding", "Vary"],
          correctIndex: 0,
          explanation: "private restricts storage to the end user's browser.",
        },
      ],
    }),
    "```",
  ].join("\n");

  const parsed = parseMasteryQuizResponse(raw);
  assert.equal(parsed.questions.length, 1);
  assert.equal(parsed.questions[0]?.correctIndex, 0);
  assert.equal(parsed.markdown, "");
});

test("parseMasteryQuizResponse falls back to markdown on incomplete or invalid JSON", () => {
  const partial = '```roadmap-quiz\n{"questions": [';
  const parsed = parseMasteryQuizResponse(partial);
  assert.equal(parsed.questions.length, 0);
  assert.equal(parsed.markdown, partial);
});

test("roadmap tutor uses the configured custom model only once its provider key is connected", () => {
  assert.equal(resolveRoadmapTutorModel("deepseek/deepseek-v4", true), "custom-model");
  assert.equal(
    resolveRoadmapTutorModel("deepseek/deepseek-v4", false),
    DEFAULT_ROADMAP_TUTOR_MODEL
  );
  assert.equal(resolveRoadmapTutorModel("   ", true), DEFAULT_ROADMAP_TUTOR_MODEL);
});
