import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import {
  askModeOptions,
  runScriptedChat,
  type ScriptedReply,
  type ScriptedRequest,
} from "../../../testSupport/scriptedChat.js";

/** What the owner sets to keep specialists from looking things up. */
function forbidReading(context: TestContext): void {
  process.env["SPECIALIST_READING_ENABLED"] = "false";
  context.after(() => {
    delete process.env["SPECIALIST_READING_ENABLED"];
  });
}

const GUIDE = "https://rafts.example/guide";
const FILES = { "rafts.md": "Rafts carry 400 kg." };
const WEB = {
  permissionMode: "ask" as const,
  webSearchFn: async () => [{ title: "Raft guide", url: GUIDE, snippet: "All about loads." }],
  webFetchFn: async (url: string) => ({
    url,
    title: "Raft guide",
    text: "Rafts carry 400 kg.",
    links: [],
    isCut: false,
  }),
};
/** Twenty pages, far more than an assignment quotes. The deposit is on page 17. */
const CONTRACT = {
  name: "Raft contract.pdf",
  content: Array.from({ length: 20 }, (_, index) => {
    const text = index === 16 ? "The deposit is 4,000 euros." : "Standard terms. ".repeat(60);
    return `--- Page ${index + 1} ---\n${text}`;
  }).join("\n"),
};
const READ_DEPOSIT = {
  name: "read_document_pages",
  input: { document: CONTRACT.name, startPage: 17 },
};
const LONG_REPORT = [
  `Rafts carry 400 kg (${GUIDE}).`,
  ...Array.from({ length: 200 }, (_, index) => `Finding ${index + 1}: a detail from the guide.`),
  "Last line of the report.",
].join("\n");

const historyOf = (request: ScriptedRequest) => JSON.stringify(request.body["messages"]);
const systemOf = (request: ScriptedRequest) => JSON.stringify(request.body["system"]);
/** What the specialist's calls returned. In Teamwork it reports in a turn of its own after them. */
const resultsOf = (specialist: ScriptedRequest[]) =>
  specialist.filter(({ toolResults }) => toolResults.length > 0).at(-1)?.toolResults ?? [];
const descriptionOf = (request: ScriptedRequest, tool: string) =>
  (request.body["tools"] as Array<{ name: string; description: string }>).find(
    ({ name }) => name === tool
  )!.description;

type Calls = NonNullable<ScriptedReply["calls"]>;
type ChatSetup = Pick<Parameters<typeof runScriptedChat>[1], "files" | "options"> & {
  attached?: Array<{ name: string; content: string }>;
};

/** Auto mode: a lead that starts one research specialist, which makes `calls` and then reports. */
async function runResearch(
  context: TestContext,
  calls: Calls,
  { files = FILES, options = WEB, attached = [] }: ChatSetup = {}
) {
  const isLead = (request: ScriptedRequest) => request.tools.includes("invoke_subagent");
  const { result, requests } = await runScriptedChat(context, {
    message: "How much can a raft carry?",
    payload: { swarmMode: "auto", context: { projectFiles: attached } },
    options,
    files,
    reply: (request) => {
      if (!isLead(request)) {
        const call = calls[request.toolResults.length];
        return call ? { calls: [call] } : { text: LONG_REPORT };
      }
      if (request.turn === 0) {
        const input = { TypeName: "research", Role: "Researcher", Prompt: "Look into rafts." };
        return { calls: [{ name: "invoke_subagent", input }] };
      }
      return historyOf(request).includes("Rafts carry 400 kg")
        ? { text: "A raft carries 400 kg." }
        : { text: "A specialist is looking into it." };
    },
  });
  return {
    result,
    lead: requests.filter(isLead),
    specialist: requests.filter((request) => !isLead(request)),
  };
}

test("with reading switched off, specialists work from what the lead passes on", async (context) => {
  forbidReading(context);
  const { lead, specialist } = await runResearch(context, [], { attached: [CONTRACT] });
  assert.match(
    descriptionOf(lead[0]!, "invoke_subagent"),
    /- research: .* Sees only what you pass on to it\./
  );
  assert.deepEqual(specialist[0]!.tools, [
    "send_message",
    "read_scratch",
    "list_scratch",
    "publish_artifact",
    "read_artifact",
  ]);
  assert.match(systemOf(specialist[0]!), /You have no access to files or the web/);
});

test("a specialist looks things up, and the lead gets its whole report", async (context) => {
  const { lead, specialist, result } = await runResearch(context, [
    { name: "read_file", input: { path: "rafts.md" } },
    { name: "web_search", input: { query: "raft load" } },
    { name: "web_fetch", input: { url: GUIDE } },
  ]);
  assert.match(
    descriptionOf(lead[0]!, "invoke_subagent"),
    /- research: .* Reads the workspace, attached documents and the web\./
  );
  // No documents are attached to this message, and nothing here writes or runs.
  assert.deepEqual(specialist[0]!.tools, [
    "list_files",
    "read_file",
    "search_files",
    "web_search",
    "web_fetch",
    "send_message",
    "read_scratch",
    "list_scratch",
    "publish_artifact",
    "read_artifact",
  ]);
  const [file, found, page] = resultsOf(specialist);
  assert.match(file!, /Rafts carry 400 kg/);
  assert.match(found!, /Raft guide/);
  assert.match(page!, /Rafts carry 400 kg/);

  const read = historyOf(lead.at(-1)!);
  assert.ok(read.includes(JSON.stringify(LONG_REPORT).slice(1, -1)), "the report arrived whole");
  assert.equal(result.content, "A raft carries 400 kg.");
  // The app shows and stores a summary.
  assert.ok(result.swarmState!.agents[0]!.summary!.length <= 2_000);
});

test("a specialist reads attached documents and workspace files without asking the user", async (context) => {
  const { asked, options } = askModeOptions("run-reading", { approved: false });
  const { specialist } = await runResearch(
    context,
    [
      { name: "list_documents", input: {} },
      READ_DEPOSIT,
      { name: "read_file", input: { path: "rafts.md" } },
    ],
    { options, attached: [CONTRACT] }
  );
  const [documents, page, file] = resultsOf(specialist);
  assert.match(documents!, /Raft contract\.pdf/);
  assert.match(page!, /The deposit is 4,000 euros/);
  assert.match(file!, /Rafts carry 400 kg/);
  assert.deepEqual(asked, []);
});

test("a specialist reads the pages of a long document that the chat doesn't show", async (context) => {
  const pages = CONTRACT.content.split(/(?=--- Page )/);
  const filler = (from: number) =>
    Array.from({ length: 40 }, (_, i) => `--- Page ${from + i} ---\n${"Clause. ".repeat(400)}\n`);
  const long = { name: CONTRACT.name, content: [...pages, ...filler(pages.length + 1)].join("") };
  const { lead, specialist } = await runResearch(context, [READ_DEPOSIT], { attached: [long] });
  assert.doesNotMatch(historyOf(lead[0]!), /The deposit is 4,000 euros/);
  assert.match(resultsOf(specialist)[0]!, /The deposit is 4,000 euros/);
});

test("a specialist gets the whole report of the one it builds on", async (context) => {
  const isLead = (request: ScriptedRequest) => request.tools.includes("invoke_subagent");
  const isReviewer = (request: ScriptedRequest) =>
    historyOf(request).includes("Check the report.") && !historyOf(request).includes("HandoffFrom");
  const start = (input: Record<string, unknown>) => ({
    calls: [{ name: "invoke_subagent", input }],
  });
  const { requests } = await runScriptedChat(context, {
    payload: { swarmMode: "auto" },
    reply: (request) => {
      if (isReviewer(request)) return { text: "The report holds up." };
      if (!isLead(request)) return { text: LONG_REPORT };
      const history = historyOf(request);
      if (history.includes("The report holds up.")) return { text: "Checked." };
      const researcher = /Subagent Message from (sub-1-\w+)/.exec(history)?.[1];
      if (request.turn === 0) {
        return start({ TypeName: "research", Role: "Researcher", Prompt: "Look into rafts." });
      }
      return researcher && !history.includes('"Role":"Reviewer"')
        ? start({
            TypeName: "self",
            Role: "Reviewer",
            Prompt: "Check the report.",
            HandoffFrom: [researcher],
          })
        : { text: "Waiting." };
    },
  });
  const reviewer = requests.find(isReviewer)!;
  assert.ok(historyOf(reviewer).includes("Last line of the report."));
});

/**
 * Teamwork: a lead that hands one specialist an assignment and the user's connectors. The
 * specialist makes the `calls` it has the tools for and then reports.
 */
async function runTeam(
  context: TestContext,
  calls: Calls,
  { files = {}, options = WEB, attached = [] }: ChatSetup = {}
) {
  const isLead = (request: ScriptedRequest) => request.tools.includes("spawn_agent");
  // Before the lead starts, Sara asks the model whether the request needs a team.
  const isPlanning = (request: ScriptedRequest) => request.tools.includes("return_json");
  const { requests } = await runScriptedChat(context, {
    message: "How much can a raft carry?",
    payload: { swarmMode: "swarm", context: { projectFiles: attached } },
    options,
    files,
    reply: (request) => {
      if (isLead(request)) {
        const history = historyOf(request);
        const input = { title: "Raft checker", objective: "Check rafts.", useConnectors: true };
        if (!history.includes("spawn_agent")) return { calls: [{ name: "spawn_agent", input }] };
        return history.includes("They carry 400 kg")
          ? { text: "A raft carries 400 kg." }
          : { calls: [{ name: "wait_agent", input: { mode: "all" } }] };
      }
      const call = calls[request.toolResults.length];
      return call && request.tools.includes(call.name)
        ? { calls: [call] }
        : {
            text: '{"confidence":"high","hasBlockingGap":false,"headline":"400 kg","conclusion":"They carry 400 kg.","keyPoints":[],"assumptions":[],"gaps":[]}',
          };
    },
  });
  return {
    lead: requests.filter(isLead),
    specialist: requests.filter((request) => !isLead(request) && !isPlanning(request)),
  };
}

const READ_RAFTS = { name: "read_file", input: { path: "rafts.md" } };
const READING_TOOLS = ["read_file", "read_document_pages", "web_fetch"];

test("in Teamwork, a specialist opens files and pages", async (context) => {
  const { lead, specialist } = await runTeam(context, [READ_RAFTS], { files: FILES });
  assert.ok(lead[0]!.tools.includes("read_file"));
  assert.match(systemOf(lead[0]!), /Workspace file tools available: yes, to you and to every/);
  assert.ok(specialist[0]!.tools.includes("web_fetch"));
  assert.match(resultsOf(specialist)[0]!, /Rafts carry 400 kg/);
});

test("in Teamwork, a specialist reads past the quoted start of an attached document", async (context) => {
  const { asked, options } = askModeOptions("run-team-reading", { approved: false });
  const { lead, specialist } = await runTeam(context, [READ_DEPOSIT], {
    options,
    attached: [CONTRACT],
  });
  assert.match(systemOf(lead[0]!), /Every specialist can read all of the attached documents/);
  // The lead has the text already, and this workspace has no files.
  assert.equal(lead[0]!.tools.includes("read_document_pages"), false);
  assert.equal(specialist[0]!.tools.includes("read_file"), false);
  assert.doesNotMatch(JSON.stringify(specialist[0]!.body), /The deposit is/);
  assert.match(systemOf(specialist[0]!), /Standard terms.*Read on with read_document_pages/);

  const page = JSON.parse(resultsOf(specialist)[0]!) as Record<string, string>;
  assert.equal(page["sourceLabel"], "Raft contract.pdf#page=17");
  assert.equal(page["excerpt"], "[Page 17]\nThe deposit is 4,000 euros.");
  assert.deepEqual(asked, []);
});

test("in Teamwork with files and documents, a specialist reads both", async (context) => {
  const { specialist } = await runTeam(context, [READ_RAFTS, READ_DEPOSIT], {
    files: FILES,
    attached: [CONTRACT],
  });
  const [file, page] = resultsOf(specialist);
  assert.match(file!, /Rafts carry 400 kg/);
  assert.match(page!, /The deposit is 4,000 euros/);
});

test("with reading switched off, a Teamwork specialist opens nothing by itself", async (context) => {
  forbidReading(context);
  const { lead, specialist } = await runTeam(context, [READ_RAFTS], {
    files: FILES,
    attached: [CONTRACT],
  });
  assert.ok(lead[0]!.tools.includes("web_fetch"), "Sara herself can open pages");
  assert.equal(lead[0]!.tools.includes("read_file"), false);
  // Web search is part of the connectors that the lead handed over.
  assert.ok(specialist[0]!.tools.includes("web_search"));
  assert.deepEqual(
    specialist[0]!.tools.filter((name) => READING_TOOLS.includes(name)),
    []
  );
  assert.doesNotMatch(systemOf(lead[0]!), /Every specialist can read/);
  assert.doesNotMatch(systemOf(specialist[0]!), /read_document_pages/);
});
