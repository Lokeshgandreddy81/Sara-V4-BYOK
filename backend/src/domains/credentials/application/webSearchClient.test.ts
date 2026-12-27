import test from "node:test";
import assert from "node:assert/strict";
import { createUserWebSearchFn, prepareTavilySearchPayload } from "./webSearchClient.js";

test("prepareTavilySearchPayload normalizes site: operators and explicit domain hints", () => {
  assert.deepEqual(prepareTavilySearchPayload("site:github.com/vercel/next.js/releases", 5), {
    query: "vercel next.js releases",
    max_results: 5,
    include_answer: false,
    include_domains: ["github.com"],
  });
  assert.deepEqual(
    prepareTavilySearchPayload("Vite 7 release notes site:https://vitejs.dev/blog/", 3),
    {
      query: "Vite 7 release notes blog",
      max_results: 3,
      include_answer: false,
      include_domains: ["vitejs.dev"],
    }
  );
  assert.deepEqual(
    prepareTavilySearchPayload("Next.js releases", 5, "https://www.github.com/vercel/next.js"),
    {
      query: "Next.js releases",
      max_results: 5,
      include_answer: false,
      include_domains: ["github.com"],
    }
  );
});

test("createUserWebSearchFn supports explicit domain across Tavily, Brave, and Serper", async () => {
  let tavilyBody: string | undefined;
  const tavily = createUserWebSearchFn("tavily", "tvly-test", async (_url, init) => {
    tavilyBody = typeof init?.body === "string" ? init.body : undefined;
    return new Response(JSON.stringify({ results: [] }), { status: 200 });
  });
  await tavily("Next.js 15 releases", 5, new AbortController().signal, { domain: "github.com" });
  assert.deepEqual(JSON.parse(tavilyBody ?? "{}"), {
    query: "Next.js 15 releases",
    max_results: 5,
    include_answer: false,
    include_domains: ["github.com"],
  });

  let braveUrl = "";
  const brave = createUserWebSearchFn("brave", "brave-test", async (url) => {
    braveUrl = String(url);
    return new Response(JSON.stringify({ web: { results: [] } }), { status: 200 });
  });
  await brave("Next.js 15 releases", 5, new AbortController().signal, { domain: "github.com" });
  assert.equal(new URL(braveUrl).searchParams.get("q"), "Next.js 15 releases site:github.com");

  let serperBody: string | undefined;
  const serper = createUserWebSearchFn("serper", "serper-test", async (_url, init) => {
    serperBody = typeof init?.body === "string" ? init.body : undefined;
    return new Response(JSON.stringify({ organic: [] }), { status: 200 });
  });
  await serper("Next.js 15 releases", 5, new AbortController().signal, { domain: "github.com" });
  assert.deepEqual(JSON.parse(serperBody ?? "{}"), {
    q: "Next.js 15 releases site:github.com",
    num: 5,
  });
});

test("createUserWebSearchFn retries HTTP 429 once and surfaces JSON error details", async () => {
  let calls = 0;
  const retrySearch = createUserWebSearchFn("brave", "brave-test", async () => {
    calls += 1;
    if (calls === 1) {
      return new Response("rate limited", { status: 429, headers: { "Retry-After": "0" } });
    }
    return new Response(
      JSON.stringify({
        web: { results: [{ title: "Vite", url: "https://vite.dev", description: "Fast." }] },
      }),
      { status: 200 }
    );
  });
  const results = await retrySearch("Vite", 3, new AbortController().signal);
  assert.equal(calls, 2);
  assert.equal(results.length, 1);

  const failingSearch = createUserWebSearchFn("tavily", "tvly-test", async () => {
    return new Response(JSON.stringify({ detail: { error: "Query is too short." } }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  });
  await assert.rejects(
    failingSearch("site:github.com/vercel/next.js/releases", 5, new AbortController().signal),
    /tavily search failed \(HTTP 400\): Query is too short\./
  );
});
