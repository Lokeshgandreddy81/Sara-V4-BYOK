import assert from "node:assert/strict";
import test from "node:test";
import type { PersistedSubagentRun } from "../../../app/api/chatApi.js";
import type { ChatMessage } from "../components/chatTypes.js";
import { readAgentTranscript } from "./agentTranscript.js";

const REPORT = `Rafts carry 400 kg. ${"More detail. ".repeat(300)}`;
const agent = {
  name: "Raft Expert",
  objective: "What do rafts carry?",
  status: "completed" as const,
  summary: REPORT.slice(0, 2_000),
};

const savedRun = (...messages: Array<["user" | "assistant", string]>): PersistedSubagentRun => ({
  id: "sub-1",
  conversationId: "conv-1",
  parentRunId: null,
  parentAgentId: null,
  role: agent.name,
  typeName: "research",
  objective: agent.objective,
  status: "completed",
  toolEvents: [],
  messages: messages.map(([role, content], index) => ({ role, content, createdAt: index })),
  startedAt: 1,
  updatedAt: 1,
});
const inChat = (id: string, role: "user" | "assistant", content: string): ChatMessage => ({
  id,
  role,
  content,
});
const contents = (items: ReadonlyArray<{ content: string }>) => items.map(({ content }) => content);

test("the whole report takes the place of its beginning, and the task is not repeated", () => {
  const { report, followUps } = readAgentTranscript(
    agent,
    savedRun(
      ["user", `${agent.objective} Take the big ones.`],
      ["assistant", REPORT],
      ["user", "And in winter?"],
      ["assistant", "300 kg."]
    ),
    []
  );
  assert.equal(report, REPORT);
  assert.deepEqual(contents(followUps), ["And in winter?", "300 kg."]);
});

test("a report that was saved only as the summary is not replaced by a remark", () => {
  const { report, followUps } = readAgentTranscript(
    agent,
    savedRun(["user", agent.objective], ["assistant", "Started."]),
    []
  );
  assert.equal(report, undefined);
  assert.deepEqual(contents(followUps), ["Started."]);
});

test("an agent at work keeps its earlier report in view beside what it writes now", () => {
  const { report, followUps } = readAgentTranscript(
    { ...agent, status: "running", summary: "Looking at" },
    savedRun(["user", agent.objective], ["assistant", REPORT], ["user", "Go on."]),
    []
  );
  assert.equal(report, undefined);
  assert.deepEqual(contents(followUps), [REPORT, "Go on."]);
});

test("follow-ups that went through the chat are shown once", () => {
  const chat = [
    inChat("m1", "user", "Hello"),
    inChat("m2", "assistant", "Hi."),
    inChat("m3", "user", "@[Raft Expert] And in winter?"),
    inChat("m4", "assistant", "300 kg."),
  ];
  assert.deepEqual(contents(readAgentTranscript(agent, undefined, chat).followUps), [
    "@[Raft Expert] And in winter?",
    "300 kg.",
  ]);
  const saved = savedRun(
    ["user", agent.objective],
    ["assistant", REPORT],
    ["user", "And in winter?"],
    ["assistant", "300 kg."]
  );
  assert.deepEqual(contents(readAgentTranscript(agent, saved, chat).followUps), [
    "And in winter?",
    "300 kg.",
  ]);
});
