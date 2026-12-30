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

test("createUserWebSearchFn retries two HTTP 429s and paces concurrent bursts on the same key", async () => {
  const attemptsAt: number[] = [];
  let inFlight = 0;
  let retryCalls = 0;
  const search = createUserWebSearchFn("brave", "brave-test", async () => {
    attemptsAt.push(Date.now());
    inFlight += 1;
    try {
      retryCalls += 1;
      // Fail the first 2 calls with 429, then succeed once paced.
      if (retryCalls <= 2) {
        return new Response("rate limited", { status: 429, headers: { "Retry-After": "0" } });
      }
      return new Response(
        JSON.stringify({
          web: { results: [{ title: "OK", url: "https://ok.example", description: "Done." }] },
        }),
        { status: 200 }
      );
    } finally {
      inFlight -= 1;
    }
  });
  const [a, b] = await Promise.all([
    search("one", 1, new AbortController().signal),
    search("two", 1, new AbortController().signal),
  ]);
  assert.equal(a.length, 1);
  assert.equal(b.length, 1);
  assert.equal(retryCalls, 4);
  assert.equal(inFlight, 0);
  // Retries after the initial concurrent 429s must be staggered apart instead of firing together.
  const retryTimes = attemptsAt.slice(2);
  assert.ok(retryTimes.length === 2);
  assert.ok(
    retryTimes[1]! - retryTimes[0]! >= 250,
    `expected staggered retries, got ${retryTimes[1]! - retryTimes[0]!}ms`
  );

  // Aborted calls must fail immediately without calling fetchImpl or stalling subsequent waiters.
  const callsBeforeAbort = retryCalls;
  const abortedController = new AbortController();
  abortedController.abort();
  await assert.rejects(search("aborted", 1, abortedController.signal));
  assert.equal(retryCalls, callsBeforeAbort);
  const afterAbortStart = Date.now();
  const afterAbort = await search("after-abort", 1, new AbortController().signal);
  assert.equal(afterAbort.length, 1);
  assert.ok(Date.now() - afterAbortStart < 2_500);
});
