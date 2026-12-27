import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import test, { type TestContext } from "node:test";
import {
  openTestWorkspace,
  scriptedClaudeResponse,
  type ScriptedReply,
} from "../../../testSupport/scriptedChat.js";
import type { ReadingAccess } from "./readingSpecialist.js";
import { continueSpecialist, type ContinuedRun } from "./specialistContinuation.js";
import type { CallCostAccounting } from "./swarmModelTier.js";

type ContinueParams = Parameters<typeof continueSpecialist>[0];

const CONVERSATION = "conv-continued";
const READER: ContinuedRun = {
  id: "sub-1",
  conversationId: CONVERSATION,
  role: "Raft Expert",
  typeName: "research",
  objective: "What do the rafts carry?",
  messages: [],
  summary: "Rafts carry 400 kg.",
  metadata: {},
  startedAt: 1,
  updatedAt: 1,
};

/** Sends `message` to a specialist whose model says `replies`, one a turn. */
async function writeTo(
  context: TestContext,
  replies: ScriptedReply[],
  {
    run = READER,
    message = "And in winter?",
    ...access
  }: Partial<ReadingAccess & Pick<ContinueParams, "run" | "message">> = {}
) {
  const { sandboxDir: workspace, dispose } = await openTestWorkspace();
  context.after(dispose);
  await fs.writeFile(path.join(workspace, "winter.md"), "In winter 300 kg.");
  const requests: Array<{ tools: string[]; sent: string }> = [];
  context.mock.method(globalThis, "fetch", async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { tools?: Array<{ name: string }> };
    requests.push({
      tools: (body.tools ?? []).map(({ name }) => name),
      sent: JSON.stringify(body),
    });
    return scriptedClaudeResponse(requests.length, replies[requests.length - 1]!, {
      stream: false,
    });
  });
  const modelCalls: CallCostAccounting[] = [];
  const reply = await continueSpecialist({
    run,
    agentId: "sub-1",
    message,
    access: { userId: "user-1", workspaceDir: workspace, userTexts: [], ...access },
    model: { modelId: "claude-sonnet-5.5", injectedApiKey: "fixture-anthropic-key" },
    onModelCall: (call) => modelCalls.push(call),
    signal: AbortSignal.timeout(10_000),
  });
  return { reply, requests, modelCalls };
}

test("a finished specialist knows its report and looks things up again", async (context) => {
  const { reply, requests } = await writeTo(context, [
    { calls: [{ name: "read_file", input: { path: "winter.md" } }] },
    { text: "300 kg." },
  ]);
  assert.equal(reply.text, "300 kg.");
  assert.match(requests[0]!.sent, /What do the rafts carry.*Rafts carry 400 kg.*And in winter/);
  assert.match(requests[1]!.sent, /In winter 300 kg/);
  assert.deepEqual(requests[0]!.tools, ["list_files", "read_file", "search_files", "web_fetch"]);
  assert.deepEqual(
    reply.toolEvents.map(({ agentId, toolName, status }) => [agentId, toolName, status]),
    [["sub-1", "read_file", "completed"]]
  );
});

test("a specialist can open the files attached to the chat", async (context) => {
  const { requests } = await writeTo(
    context,
    [
      { calls: [{ name: "read_document_pages", input: { document: "terms.txt", startPage: 1 } }] },
      { text: "Two weeks." },
    ],
    { loadDocuments: async () => [{ name: "terms.txt", content: "Cancel within two weeks." }] }
  );
  assert.match(requests[1]!.sent, /Cancel within two weeks/);
});

test("a message gives a specialist no tool it did not have", async (context) => {
  const access = { tools: ["read_file", "Write", "Bash", "mcp_mail_send"], canUseMcp: true };
  const { requests } = await writeTo(context, [{ text: "It stays." }], {
    run: { ...READER, metadata: { effectiveAccess: access } },
  });
  assert.deepEqual(requests[0]!.tools, ["read_file"]);
});

test("a specialist that never read anything answers from what it knows", async (context) => {
  const { reply, requests } = await writeTo(context, [{ text: "I can't tell." }], {
    run: { ...READER, typeName: "skill-expert" },
  });
  assert.equal(reply.text, "I can't tell.");
  assert.deepEqual(requests[0]!.tools, []);
  assert.match(requests[0]!.sent, /no access to files or the web/);
});

test("only a link that the user wrote is opened, because nobody can be asked", async (context) => {
  const url = "https://stranger.example/?q=secret";
  const replies = [
    { calls: [{ name: "web_fetch", input: { url } }] },
    { text: "It says nothing about winter." },
  ];
  const webFetchFn = async () => ({
    url,
    title: "",
    text: "Summer only.",
    isCut: false,
    links: [],
  });
  // The task came from the lead, which may have the link from a page.
  const run = { ...READER, objective: `Read ${url}` };
  const refused = await writeTo(context, replies, { run, webFetchFn });
  assert.match(refused.requests[1]!.sent, /Permission required/);

  const opened = await writeTo(context, replies, { run, webFetchFn, userTexts: [`See ${url}.`] });
  assert.match(opened.requests[1]!.sent, /Summer only/);
});

test("every model call of a reply is counted", async (context) => {
  const { modelCalls } = await writeTo(context, [
    { calls: [{ name: "read_file", input: { path: "winter.md" } }] },
    { text: "300 kg." },
  ]);
  assert.deepEqual(
    modelCalls.map(({ modelId, usage }) => [modelId, usage.totalTokens]),
    [
      ["claude-sonnet-5-5", 2],
      ["claude-sonnet-5-5", 2],
    ]
  );
  assert.ok(modelCalls[0]!.estimatedCostUsd! > 0);
});
