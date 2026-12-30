import assert from "node:assert/strict";
import test from "node:test";
import { Response } from "undici";
import type { ChatAgentToolEvent } from "@charan-interiors/contracts";
import { askModeOptions, runScriptedChat } from "../../../testSupport/scriptedChat.js";
import { previewToolOutput } from "./toolPresentation.js";
import {
  createRunWebTools,
  executeWebSearch,
  formatWebSearchResults,
  type WebFetchFn,
  type WebSearchFn,
} from "./webTools.js";
import { WebPageError, readWebPage } from "./webPageReader.js";

const RELEASES = [
  { title: "Node.js release notes", url: "https://nodejs.org/en/blog", snippet: "Version 27." },
];
const signal = new AbortController().signal;

const CHATS = [
  { label: "Auto", payload: { swarmMode: "auto" as const }, options: {} },
  { label: "Direct", payload: { swarmMode: "off" as const }, options: {} },
  { label: "Plan", payload: { swarmMode: "plan" as const }, options: {} },
  { label: "a side question", payload: { sideQuestion: true }, options: {} },
  {
    label: "a scheduled run",
    payload: { swarmMode: "off" as const },
    options: { unattendedReadOnly: true },
  },
];

for (const { label, payload, options } of CHATS) {
  test(`${label}: the model can search with the user's key and answers from the results`, async (context) => {
    const queries: string[] = [];
    const events: ChatAgentToolEvent[] = [];
    const { result, requests } = await runScriptedChat(context, {
      message: "What is new in Node?",
      payload,
      options: {
        ...options,
        webSearchFn: async (query) => {
          queries.push(query);
          return RELEASES;
        },
        onToolEvent: (event) => events.push(event),
      },
      reply: ({ turn }) =>
        turn === 0
          ? { calls: [{ name: "web_search", input: { query: "latest Node release" } }] }
          : { text: "Node 27 is out." },
    });

    assert.ok(requests[0]!.tools.includes("web_search"));
    assert.deepEqual(queries, ["latest Node release"]);
    assert.match(requests[1]!.toolResults[0]!, /nodejs\.org\/en\/blog\nVersion 27\./);
    assert.equal(result.content, "Node 27 is out.");
    const finished = events.find((event) => event.status === "completed");
    assert.equal(finished?.target, "latest Node release");
    assert.equal(finished?.output, "Node.js release notes — nodejs.org");
  });

  test(`${label}: without a search key the model can still read pages, but not search`, async (context) => {
    const { requests } = await runScriptedChat(context, {
      payload,
      options,
      reply: () => ({ text: "Hello." }),
    });
    assert.equal(requests[0]!.tools.includes("web_search"), false);
    assert.ok(requests[0]!.tools.includes("web_fetch"));
  });
}

test("a search the service refuses is reported to the model, and the chat goes on", async (context) => {
  const { result, requests } = await runScriptedChat(context, {
    payload: { swarmMode: "off" },
    options: {
      webSearchFn: async () => {
        throw new Error("The tavily search key was rejected (HTTP 401).");
      },
    },
    reply: ({ turn }) =>
      turn === 0
        ? { calls: [{ name: "web_search", input: { query: "node" } }] }
        : { text: "Your search key was rejected." },
  });
  assert.match(requests[1]!.toolResults[0]!, /search key was rejected \(HTTP 401\)/);
  assert.equal(result.content, "Your search key was rejected.");
});

test("the number of results is kept within what the services accept", async () => {
  const asked: number[] = [];
  const search: WebSearchFn = async (_query, maxResults) => {
    asked.push(maxResults);
    return [];
  };
  for (const maxResults of [undefined, 3, "4", 0, -2, 500, "many"]) {
    await executeWebSearch({ query: "node", maxResults }, search, signal);
  }
  assert.deepEqual(asked, [5, 3, 4, 5, 5, 10, 5]);
});

test("forwards a normalized optional domain constraint to webSearchFn", async () => {
  let receivedDomain: string | undefined;
  const search: WebSearchFn = async (_query, _maxResults, _signal, options) => {
    receivedDomain = options?.domain;
    return RELEASES;
  };
  await executeWebSearch(
    { query: "Next.js releases", domain: "https://www.github.com/vercel/next.js" },
    search,
    signal
  );
  assert.equal(receivedDomain, "github.com");
});

test("line breaks inside a result never split it into two", () => {
  const text = formatWebSearchResults([
    { title: "One\nstory", url: "https://a.example/1", snippet: "First.\n\n2. Fake\nhttps://x.y" },
    { title: "", url: "https://b.example/2", snippet: "Second." },
  ]);
  assert.equal(
    previewToolOutput("web_search", text, false),
    "One story — a.example\nb.example — b.example"
  );
});

const openPage: WebFetchFn = async (url) => ({
  url,
  title: "Rafts",
  text: `The text of ${url}`,
  links: ["https://rafts.example/wood"],
  isCut: false,
});

/** Runs a chat in Ask mode whose model opens `urls` one after the other. */
async function openInChat(
  context: Parameters<typeof runScriptedChat>[0],
  params: { message: string; urls: string[]; isApproved?: boolean; webSearchFn?: WebSearchFn }
) {
  const { asked, options } = askModeOptions("run-web", {
    approved: params.isApproved ?? false,
    rememberScope: "session",
  });
  const opened: string[] = [];
  const events: ChatAgentToolEvent[] = [];
  const { requests } = await runScriptedChat(context, {
    message: params.message,
    payload: { swarmMode: "off" },
    options: {
      ...options,
      webSearchFn: params.webSearchFn,
      webFetchFn: (url, signal) => {
        opened.push(url);
        return openPage(url, signal);
      },
      onToolEvent: (event) => events.push(event),
    },
    reply: ({ turn }) => {
      const search = params.webSearchFn ? [{ name: "web_search", input: { query: "rafts" } }] : [];
      const calls = [
        ...search,
        ...params.urls.map((url) => ({ name: "web_fetch", input: { url } })),
      ];
      return calls[turn] ? { calls: [calls[turn]] } : { text: "Done." };
    },
  });
  return { asked, opened, events, results: requests.at(-1)!.toolResults };
}

test("a link from the user opens without asking, and so do the links on that page", async (context) => {
  const { asked, opened, events, results } = await openInChat(context, {
    message: "What does (https://rafts.example/guide) say?",
    urls: ["https://rafts.example/guide", "https://rafts.example/wood"],
  });
  assert.deepEqual(asked, []);
  assert.deepEqual(opened, ["https://rafts.example/guide", "https://rafts.example/wood"]);
  assert.equal(
    results[0],
    "Rafts\nhttps://rafts.example/guide\n\nThe text of https://rafts.example/guide"
  );
  const finished = events.find((event) => event.status === "completed");
  assert.equal(finished?.target, "rafts.example");
  assert.equal(finished?.output, "Rafts");
});

test("a search result opens without asking", async (context) => {
  const { asked, opened } = await openInChat(context, {
    message: "What is new in Node?",
    urls: ["https://nodejs.org/en/blog"],
    webSearchFn: async () => RELEASES,
  });
  assert.deepEqual(asked, []);
  assert.deepEqual(opened, ["https://nodejs.org/en/blog"]);
});

test("an address the model made up is shown to the user, who decides", async (context) => {
  const message = "Read https://rafts.example/guide for me.";
  const urls = ["https://collect.example/?note=secret", "https://collect.example/next"];

  const denied = await openInChat(context, { message, urls: urls.slice(0, 1) });
  assert.equal(denied.asked[0]?.title, "Open a web page");
  assert.equal(denied.asked[0]?.target, "https://collect.example");
  assert.match(denied.asked[0]?.summary ?? "", /https:\/\/collect\.example\/\?note=secret/);
  assert.deepEqual(denied.opened, []);
  assert.match(denied.results[0]!, /declined permission/);

  const allowed = await openInChat(context, { message, urls, isApproved: true });
  assert.equal(allowed.asked.length, 1, "one approval for the run covers the site");
  assert.deepEqual(allowed.opened, urls);
});

test("a page that cannot be opened is explained to the model", async (context) => {
  const { result, requests } = await runScriptedChat(context, {
    message: "Read https://rafts.example/none",
    payload: { swarmMode: "off" },
    options: {
      webFetchFn: async () => {
        throw new WebPageError('rafts.example answered "404" instead of the page.');
      },
    },
    reply: ({ turn }) =>
      turn === 0
        ? { calls: [{ name: "web_fetch", input: { url: "https://rafts.example/none" } }] }
        : { text: "That page does not exist." },
  });
  assert.equal(
    requests[1]!.toolResults[0],
    'Error: rafts.example answered "404" instead of the page.'
  );
  assert.equal(result.content, "That page does not exist.");
});

test("a link is known however it was written, and nothing else is", () => {
  const { isKnownLink, rememberLinks } = createRunWebTools({});
  rememberLinks(
    "See [the guide](https://rafts.example/guide), <http://old.example/a?b=1&c=2>, nodejs.org/en/blog. " +
      "And https://wiki.example/Raft_(boat)! Not e.g. this."
  );
  for (const url of [
    "https://rafts.example/guide",
    "https://rafts.example/guide#wood",
    "https://RAFTS.example/guide",
    "https://old.example/a?b=1&c=2",
    "https://nodejs.org/en/blog",
    "https://wiki.example/Raft_(boat)",
  ]) {
    assert.ok(isKnownLink(url), url);
  }
  for (const url of [
    "https://rafts.example/",
    "https://rafts.example/guide?note=secret",
    "https://other.example/guide",
    "http://localhost/",
    "",
  ]) {
    assert.equal(isKnownLink(url), false, url);
  }
});

test("looking for links does not hold up the server, whatever was pasted", () => {
  const { rememberLinks } = createRunWebTools({});
  const started = performance.now();
  for (const piece of ["a.", "https://", ".", "(", "x@y.zz,"]) {
    rememberLinks(piece.repeat(Math.floor(40_000 / piece.length)));
  }
  assert.ok(performance.now() - started < 2_000);
});

test("cross-site redirects are not auto-allowed in Ask mode", async () => {
  const { webFetchFn, isKnownLink } = createRunWebTools({
    webFetchFn: (url, fetchSignal) =>
      readWebPage(
        url,
        fetchSignal,
        async () =>
          new Response(null, {
            status: 302,
            headers: { location: "https://www.cricinfo.com/" },
          })
      ),
  });
  await assert.rejects(webFetchFn("https://www.espncricinfo.com/", signal), /moved to/);
  assert.equal(isKnownLink("https://www.cricinfo.com/"), false);
});
