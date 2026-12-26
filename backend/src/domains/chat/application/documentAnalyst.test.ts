import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { openChatDatabase } from "../../../platform/database/chatDatabase.js";
import { splitDocumentPages } from "../../../platform/rag/documentText.js";
import { setSkillRepository } from "../../skills/application/skillRepositoryProvider.js";
import { SkillRepository } from "../../skills/repositories/skillRepository.js";
import { processChat } from "./chat.service.js";
import { createDocumentTools, verifyDocumentCitations } from "./documentTools.js";
import { createSubagentToolCoordinator } from "./subagentExecutor.js";
import { loadTurnFiles } from "./turnFiles.js";
import { alsoServingResponsesApi } from "../providers/openAiResponsesMock.js";

const REPORT = {
  name: "Annual Report 2026.pdf",
  content: [
    "--- Page 1 ---",
    "Cover page.",
    "--- Page 2 ---",
    "Revenue grew 12 percent.",
    "--- Page 3 ---",
    "Costs fell 4 percent.",
  ].join("\n"),
};
const NOTES = { name: "notes.md", content: "Plain notes without pages." };

test("documents split into their marked pages; plain text is page 1", () => {
  assert.deepEqual(
    splitDocumentPages(REPORT.content).map((page) => [page.pageNumber, page.text]),
    [
      [1, "Cover page."],
      [2, "Revenue grew 12 percent."],
      [3, "Costs fell 4 percent."],
    ]
  );
  assert.deepEqual(splitDocumentPages(NOTES.content), [
    { pageNumber: 1, text: "Plain notes without pages." },
  ]);
  assert.deepEqual(splitDocumentPages("   "), []);
});

test("a page too long for one read is read on where it was cut", async () => {
  const log = { name: "log.txt", content: Array.from({ length: 9_000 }, (_, n) => n).join(" ") };
  const { execute } = createDocumentTools([log, REPORT]);
  const read = async (input: Record<string, unknown>) =>
    JSON.parse((await execute("read_document_pages", input))!.content).pages as Array<{
      text: string;
      truncated: boolean;
      nextOffset?: number;
    }>;
  let text = "";
  let offset: number | undefined = 0;
  for (let reads = 0; offset !== undefined && reads < 10; reads += 1) {
    const [page] = await read({ document: log.name, offset });
    text += page!.text;
    assert.equal(page!.truncated, page!.nextOffset !== undefined);
    offset = page!.nextOffset;
  }
  assert.equal(text, log.content);
  // The offset is for the page that was cut, not for those after it.
  const [cut, next] = await read({ document: REPORT.name, startPage: 2, endPage: 3, offset: 8 });
  assert.equal(cut!.text, "grew 12 percent.");
  assert.equal(next!.text, "Costs fell 4 percent.");
});

test("attached files of the same name can all be read and cited", async () => {
  const draft = { name: "contract.pdf", content: "The deposit is 1,000 euros." };
  const final = { name: "contract.pdf", content: "The deposit is 4,000 euros." };
  const { documents } = await loadTurnFiles({
    payload: {
      model: "claude-sonnet-5.5",
      messages: [{ role: "user", content: "Compare them." }],
      context: {
        projectFiles: [
          { documentId: "draft", ...draft },
          { documentId: "final", ...final },
        ],
      },
    },
  });
  const { execute } = createDocumentTools(documents);
  const read = async (document: string) =>
    (await execute("read_document_pages", { document }))!.content;
  assert.match(await read("contract.pdf"), /1,000 euros/);
  assert.match(await read("contract.pdf (2)"), /4,000 euros/);
  assert.deepEqual(
    verifyDocumentCitations(documents, "See contract.pdf (2)#page=1.").map(
      ({ citation, verified }) => [citation, verified]
    ),
    [["contract.pdf (2)#page=1", true]]
  );
});

test("a search finds passages in all documents and names their pages", async () => {
  const { execute } = createDocumentTools([REPORT, NOTES]);
  const search = async (input: Record<string, unknown>) =>
    JSON.parse((await execute("search_documents", input))!.content).passages;
  assert.deepEqual(await search({ query: "How much did revenue and costs change, by percent?" }), [
    { document: REPORT.name, pageNumber: 2, text: "Revenue grew 12 percent." },
    { document: REPORT.name, pageNumber: 3, text: "Costs fell 4 percent." },
  ]);
  assert.deepEqual(await search({ query: "revenue or notes", document: NOTES.name }), [
    { document: NOTES.name, pageNumber: 1, text: NOTES.content },
  ]);
  assert.equal(
    (await execute("search_documents", { query: "x", document: "no.pdf" }))!.isError,
    true
  );
});

test("page citations are checked against the attached documents", () => {
  const citations = verifyDocumentCitations(
    [REPORT, NOTES],
    "Growth: Annual Report 2026.pdf#page=2. Range: Annual Report 2026.pdf#page=2-3. " +
      "Bad: Annual Report 2026.pdf#page=9, notes.md#page=1, other.pdf#page=1."
  );
  assert.deepEqual(
    citations.map(({ citation, verified }) => [citation, verified]),
    [
      ["Annual Report 2026.pdf#page=2", true],
      ["Annual Report 2026.pdf#page=2-3", true],
      ["Annual Report 2026.pdf#page=9", false],
      ["notes.md#page=1", true],
      ["other.pdf#page=1", false],
    ]
  );
});

async function coordinatorFixture(
  t: { after: (fn: () => Promise<void>) => void },
  documents: Array<{ name: string; content: string }>
) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "doc-analyst-"));
  const workspace = path.join(base, "workspace");
  await fs.mkdir(workspace, { recursive: true });
  await fs.writeFile(path.join(workspace, "secret.ts"), "export const x = 1;\n");
  const results: Record<string, { content: string; isError?: boolean } | undefined> = {};
  const launched: string[][] = [];
  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-5-5",
    providerId: "anthropic",
    conversationId: "conv-doc-analyst",
    apiKey: "sk-ant-test",
    sandboxBaseDir: base,
    parentWorkspaceDir: workspace,
    documents,
    baseSubagentTools: [],
    writeTools: [{ name: "Write" }],
    executeSandboxTool: async (name) => ({ content: `sandbox:${name}` }),
    runToolLoop: async ({ tools, executeCustomTool }) => {
      launched.push((tools as Array<{ name: string }>).map((tool) => tool.name));
      results["list"] = await executeCustomTool?.("list_documents", {});
      results["read"] = await executeCustomTool?.("read_document_pages", {
        document: REPORT.name,
        startPage: 2,
        endPage: 3,
      });
      results["missing"] = await executeCustomTool?.("read_document_pages", {
        document: "nope.pdf",
      });
      results["read_file"] = await executeCustomTool?.("read_file", { path: "secret.ts" });
      results["Write"] = await executeCustomTool?.("Write", { path: "x", content: "y" });
      return {
        finalText: `Revenue grew (${REPORT.name}#page=2); margins are on ${REPORT.name}#page=7.`,
      };
    },
  });
  t.after(async () => {
    await coordinator.dispose();
    await fs.rm(base, { recursive: true, force: true });
  });
  return { coordinator, results, launched };
}

test("doc-analyst reads attached pages only and its citations are checked", async (t) => {
  const { coordinator, results, launched } = await coordinatorFixture(t, [REPORT, NOTES]);
  const { types } = JSON.parse(
    (await coordinator.executeTool("manage_subagents", { Action: "types" })).content
  ) as { types: Array<{ typeName: string; capabilities: Record<string, unknown> }> };
  const analyst = types.find((type) => type.typeName === "doc-analyst")!.capabilities;
  assert.equal(analyst["documents"], "read-only");
  assert.equal(analyst["workspace"], "none");
  assert.equal(analyst["canWriteFiles"], false);
  assert.equal(
    types.find((type) => type.typeName === "repo-reader")!.capabilities["documents"],
    "none"
  );

  const started = JSON.parse(
    (
      await coordinator.executeTool("invoke_subagent", {
        TypeName: "doc-analyst",
        Role: "Report reader",
        Prompt: "Summarize revenue.",
      })
    ).content
  ) as { conversationId: string };
  await coordinator.waitForPendingWakeup();

  assert.ok(launched[0]!.includes("read_document_pages"));
  assert.equal(launched[0]!.includes("read_file"), false);
  assert.deepEqual(JSON.parse(results["list"]!.content).documents, [
    { name: REPORT.name, pages: 3, firstPage: 1, lastPage: 3 },
    { name: NOTES.name, pages: 1, firstPage: 1, lastPage: 1 },
  ]);
  assert.deepEqual(
    JSON.parse(results["read"]!.content).pages.map(
      (page: { pageNumber: number }) => page.pageNumber
    ),
    [2, 3]
  );
  assert.equal(results["missing"]?.isError, true);
  assert.equal(results["read_file"]?.isError, true);
  assert.equal(results["Write"]?.isError, true);

  const listed = JSON.parse(
    (await coordinator.executeTool("manage_subagents", { Action: "list" })).content
  ) as {
    subagents: Array<{
      conversationId: string;
      summary: string;
      documentEvidence: Array<{ citation: string; verified: boolean }>;
    }>;
  };
  const record = listed.subagents.find((agent) => agent.conversationId === started.conversationId)!;
  assert.deepEqual(
    record.documentEvidence.map(({ citation, verified }) => [citation, verified]),
    [
      [`${REPORT.name}#page=2`, true],
      [`${REPORT.name}#page=7`, false],
    ]
  );
  assert.match(
    record.summary,
    /\[Citation check: 1\/2 page citations verified; not found in the attached documents: Annual Report 2026\.pdf#page=7\.\]/
  );
});

test("the lead is offered the doc-analyst only when there are documents", async (t) => {
  const offered = async (documents: Array<{ name: string; content: string }>) => {
    const { coordinator } = await coordinatorFixture(t, documents);
    const invoke = coordinator
      .getToolDefinitions()
      .find((tool) => tool.name === "invoke_subagent") as { description: string };
    return [...invoke.description.matchAll(/^- ([\w-]+):/gm)].map((match) => match[1]);
  };
  const general = ["ai-architect", "deployment-expert", "performance-optimizer", "planner"];
  const withDocuments = await offered([REPORT]);
  assert.ok(withDocuments.includes("doc-analyst"));
  const without = await offered([]);
  assert.equal(without.includes("doc-analyst"), false);
  for (const typeName of [...general, "repo-reader", "research", "self"]) {
    assert.ok(without.includes(typeName), typeName);
  }
  // Nobody could approve a site here.
  assert.equal(without.includes("browser"), false);
});

test("doc-analyst refuses to start when no documents are attached", async (t) => {
  const { coordinator, launched } = await coordinatorFixture(t, []);
  const refused = await coordinator.executeTool("invoke_subagent", {
    TypeName: "doc-analyst",
    Role: "Report reader",
    Prompt: "Summarize.",
  });
  assert.equal(refused.isError, true);
  assert.match(refused.content, /none are attached to this turn/);
  assert.equal(launched.length, 0);
});

test("documents attached to a chat turn reach the doc-analyst", async (context) => {
  const db = openChatDatabase(":memory:");
  setSkillRepository(new SkillRepository(db));
  const previousBaseDir = process.env["SANDBOX_BASE_DIR"];
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "doc-analyst-chat-"));
  process.env["SANDBOX_BASE_DIR"] = base;
  let leadCalls = 0;
  const analystTools: string[][] = [];
  context.mock.method(
    globalThis,
    "fetch",
    alsoServingResponsesApi(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        messages?: Array<{ role?: string; content?: unknown }>;
        tools?: Array<{ function?: { name?: string } }>;
      };
      const system = JSON.stringify(body.messages?.find((m) => m.role === "system") ?? "");
      const reply = (message: Record<string, unknown>, finish = "stop") =>
        Response.json({ choices: [{ message, finish_reason: finish }] });
      if (system.includes("read-only document analyst")) {
        analystTools.push((body.tools ?? []).map((tool) => tool.function?.name ?? ""));
        return reply({ content: `Revenue grew (${REPORT.name}#page=2).` });
      }
      leadCalls += 1;
      if (leadCalls === 1) {
        return reply(
          {
            content: "",
            tool_calls: [
              {
                id: "call_doc",
                type: "function",
                function: {
                  name: "invoke_subagent",
                  arguments: JSON.stringify({
                    TypeName: "doc-analyst",
                    Role: "Report reader",
                    Prompt: "What happened to revenue?",
                  }),
                },
              },
            ],
          },
          "tool_calls"
        );
      }
      return reply({ content: leadCalls === 2 ? "Waiting..." : "Revenue grew 12 percent." });
    })
  );
  try {
    const result = await processChat(
      {
        model: "gpt-6.2-sol",
        conversationId: "conv-doc-chat",
        swarmMode: "auto",
        messages: [{ role: "user", content: "Read the attached report." }],
        context: { projectFiles: [REPORT] },
      },
      { userId: "user-doc", injectedApiKey: "fixture-openai-key" }
    );
    assert.equal(analystTools.length, 1);
    assert.ok(analystTools[0]!.includes("read_document_pages"));
    assert.equal(result.swarmState?.agents[0]?.name, "Report reader");
  } finally {
    setSkillRepository(null);
    db.close();
    await fs.rm(base, { recursive: true, force: true });
    if (previousBaseDir === undefined) delete process.env["SANDBOX_BASE_DIR"];
    else process.env["SANDBOX_BASE_DIR"] = previousBaseDir;
  }
});
