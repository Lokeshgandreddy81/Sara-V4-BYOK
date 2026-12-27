import assert from "node:assert/strict";
import test from "node:test";
import type { StoredSubagentRun } from "../repositories/subagentRunRepository.js";
import {
  describeConversation,
  findEarlierAgents,
  keepThread,
  resumeThread,
  threadToSave,
  withUnfinished,
  type AgentThreadMessage,
} from "./agentThread.js";

const says = (role: "user" | "assistant", content: string): AgentThreadMessage => ({
  role,
  content,
});
const calls = (id: string, name = "read_file", input = {}): AgentThreadMessage => ({
  role: "assistant",
  content: [{ type: "tool_use", id, name, input }],
});
const returns = (id: string, content: string): AgentThreadMessage => ({
  role: "user",
  content: [{ type: "tool_result", tool_use_id: id, content }],
});

test("a kept conversation never holds a call without its result", () => {
  const work = [says("user", "Read both."), calls("a"), returns("a", "A"), calls("b")];
  assert.deepEqual(keepThread(work), work.slice(0, 3));

  const long = [says("user", "Start.")];
  for (let i = 0; i < 200; i += 1) {
    long.push(calls(`c${i}`), returns(`c${i}`, "text"));
    if (i % 10 === 9) long.push(says("assistant", "Report."), says("user", "Go on."));
  }
  const kept = keepThread(long);
  assert.ok(kept.length < long.length);
  assert.deepEqual(kept[0], says("user", "Go on."));
  assert.deepEqual(kept.at(-1), long.at(-1));
});

const resultsIn = (thread: AgentThreadMessage[]) =>
  thread.flatMap(({ content }) =>
    Array.isArray(content) ? content.flatMap(({ content }) => (content ? [content] : [])) : []
  );

test("a saved conversation holds what was read, and nothing of a connected service", () => {
  const thinking = { type: "thinking", thinking: "Hm.", signature: "of-one-model" };
  const work = [
    says("user", "Compare the file with my mail."),
    calls("a", "read_file", { path: "rafts.md" }),
    returns("a", "Rafts carry 400 kg. sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789"),
    calls("b", "mcp_mail_search", { query: "PRIVATE QUESTION" }),
    returns("b", "PRIVATE MAIL"),
    { role: "assistant", content: [thinking, { type: "text", text: "They differ." }] },
  ] satisfies AgentThreadMessage[];
  const saved = threadToSave(work);
  assert.deepEqual(saved[1], work[1]);
  assert.match(String(resultsIn(saved)[0]), /^Rafts carry 400 kg\. (?!sk-ant)/);
  assert.doesNotMatch(JSON.stringify(saved), /PRIVATE|of-one-model/);
  assert.deepEqual(saved[3], calls("b", "mcp_mail_search"));
  assert.deepEqual(saved.at(-1)!.content, [{ type: "text", text: "They differ." }]);
});

test("a saved conversation that is too long loses what was read first", () => {
  const work = [says("user", "Read all."), calls("a"), returns("a", "A".repeat(60))];
  work.push(calls("b"), returns("b", "B".repeat(60)));
  const [first, second] = resultsIn(threadToSave(work, 100));
  assert.doesNotMatch(String(first), /A{60}/);
  assert.equal(second, "B".repeat(60));
});

test("a continued agent knows what was said after its work was saved", () => {
  const thread = [says("user", "Read it."), calls("a"), returns("a", "A")];
  const transcript = [
    { ...says("user", "Read it."), content: "Read it.", createdAt: 1 },
    { ...says("user", "And in winter?"), content: "And in winter?", createdAt: 3 },
  ];
  const resumed = resumeThread({ messages: thread, savedAt: 2 }, transcript);
  assert.deepEqual(resumed.slice(0, -1), [...thread, says("user", "And in winter?")]);
  assert.match(String(resumed.at(-1)!.content), /may have changed/);

  const without = resumeThread(null, transcript);
  assert.equal(without.length, 3);
  assert.match(String(without.at(-1)!.content), /no longer shown/);
});

test("what an agent wrote before it was cut off is added once", () => {
  const thread = [says("user", "Read all."), says("assistant", "Raft 1: 400 kg.")];
  assert.deepEqual(withUnfinished(thread, "Raft 1: 400 kg."), thread);
  const more = withUnfinished(thread, "Raft 1: 400 kg. Raft 2: 3").at(-1)!;
  assert.match(String(more.content), /Cut off.*\n\nRaft 2: 3$/);
});

test("a shared conversation holds what was said, and no tool results", () => {
  const shared = describeConversation([
    says("user", "Is <b>this</b> safe?"),
    calls("a"),
    returns("a", "SECRET MAIL"),
    says("assistant", "Yes."),
  ]);
  assert.match(shared, /user: Is &lt;b&gt;this&lt;\/b&gt; safe\?\n\nassistant: Yes\./);
  assert.doesNotMatch(shared, /SECRET MAIL/);
  assert.equal(describeConversation([]), "");

  const long = describeConversation([says("user", "old"), says("assistant", "x".repeat(70_000))]);
  assert.match(long, /Earlier messages are left out/);
  assert.ok(long.length < 61_000);
});

test("only settled agents of the lead can be continued, with the user's own follow-ups", () => {
  const run = (id: string, more: Partial<StoredSubagentRun> = {}): StoredSubagentRun => ({
    id,
    userId: "u",
    conversationId: "c",
    parentRunId: "run",
    parentAgentId: null,
    role: id,
    typeName: "research",
    objective: `Task of ${id}`,
    status: "completed",
    cancelRequested: false,
    toolEvents: [],
    messages: [],
    metadata: {},
    summary: `Summary of ${id}`,
    error: null,
    startedAt: 1,
    updatedAt: 1,
    finishedAt: 1,
    ...more,
  });
  const agents = findEarlierAgents([
    run("done"),
    run("stopped", { status: "cancelled" }),
    run("working", { status: "running" }),
    run("helper", { parentAgentId: "done" }),
    run("disputed"),
    run("rerun-1", { parentAgentId: "disputed", summary: "Checked again." }),
    run("disputed again"),
    run("rerun-2", { parentAgentId: "disputed again", status: "failed", summary: null }),
    run("asked", { updatedAt: 2 }),
    run("followup-1", {
      parentAgentId: "asked",
      updatedAt: 3,
      summary: "300 kg.",
      messages: [
        { role: "user", content: "And in winter?", createdAt: 3 },
        { role: "assistant", content: "300 kg.", createdAt: 3 },
      ],
    }),
  ]);
  assert.deepEqual(
    agents.map(({ run: { id }, transcript }) => [id, transcript.map(({ content }) => content)]),
    [
      ["asked", ["And in winter?", "300 kg."]],
      // Saved before whole reports were kept.
      ["done", ["Task of done", "Summary of done"]],
      ["rerun-1", ["Task of rerun-1", "Checked again."]],
      // The second attempt came to nothing.
      ["disputed again", ["Task of disputed again", "Summary of disputed again"]],
    ]
  );
});
