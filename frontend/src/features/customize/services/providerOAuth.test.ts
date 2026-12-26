import assert from "node:assert/strict";
import test from "node:test";
import {
  completeProviderOAuth,
  providerOAuthRedirectUri,
  readProviderOAuthReturn,
  returnHereAfterSignIn,
  startProviderOAuth,
  stripProviderOAuthReturn,
  takeReturnAfterSignIn,
} from "./providerOAuth";

type Call = { input: string; init: RequestInit; userId: string | undefined };

function recorder(response: () => Response) {
  const calls: Call[] = [];
  const fetcher = (async (input: RequestInfo | URL, init: RequestInit = {}, userId?: string) => {
    calls.push({ input: String(input), init, userId });
    return response();
  }) as typeof import("../../../app/api/chatApi").authenticatedChatFetch;
  return { calls, fetcher };
}

test("provider sign-in returns to the Providers page and only follows an https sign-in URL", async () => {
  const redirectUri = providerOAuthRedirectUri("https://sara.example.com");
  assert.equal(redirectUri, "https://sara.example.com/chat?view=customize&category=Providers");

  const start = recorder(() =>
    Response.json({ authorizeUrl: "https://openrouter.ai/auth?state=s" })
  );
  const url = await startProviderOAuth("u1", "openrouter", redirectUri, start.fetcher);
  assert.equal(url, "https://openrouter.ai/auth?state=s");
  assert.equal(start.calls[0]?.input, "/api/credentials/openrouter/oauth/start");
  assert.equal(start.calls[0]?.userId, "u1");
  assert.deepEqual(JSON.parse(String(start.calls[0]?.init.body)), { redirectUri });

  const hostile = recorder(() => Response.json({ authorizeUrl: "javascript:alert(1)" }));
  await assert.rejects(
    startProviderOAuth("u1", "openrouter", redirectUri, hostile.fetcher),
    /invalid sign-in address/
  );

  const refused = recorder(() =>
    Response.json({ error: "Sign-in must return to Sara's Providers page." }, { status: 400 })
  );
  await assert.rejects(
    startProviderOAuth("u1", "openrouter", redirectUri, refused.fetcher),
    /Providers page/
  );
});

test("completing sign-in posts only the code and state, and surfaces Sara's error", async () => {
  const done = recorder(() => Response.json({ connected: true, provider: "openrouter" }));
  await completeProviderOAuth("u1", "openrouter", "code-1", "state-1", done.fetcher);
  assert.equal(done.calls[0]?.input, "/api/credentials/openrouter/oauth/complete");
  assert.deepEqual(JSON.parse(String(done.calls[0]?.init.body)), {
    code: "code-1",
    state: "state-1",
  });

  const failed = recorder(() =>
    Response.json({ error: "This sign-in took too long. Start it again." }, { status: 400 })
  );
  await assert.rejects(
    completeProviderOAuth("u1", "openrouter", "c", "s", failed.fetcher),
    /took too long/
  );
});

test("only a Providers-page return with a code or error counts as a sign-in return", () => {
  assert.deepEqual(
    readProviderOAuthReturn("?view=customize&category=Providers&code=abc&state=xyz"),
    { code: "abc", state: "xyz" }
  );
  assert.deepEqual(readProviderOAuthReturn("?view=customize&category=Providers&error=denied"), {
    error: "denied",
  });
  assert.equal(
    readProviderOAuthReturn("?view=customize&category=Connectors&code=abc&state=x"),
    null
  );
  assert.equal(readProviderOAuthReturn("?view=customize&category=Providers"), null);

  assert.equal(
    stripProviderOAuthReturn(
      "https://sara.example.com/chat?view=customize&category=Providers&code=abc&state=xyz#top"
    ),
    "/chat?view=customize&category=Providers#top"
  );
});

test("signing in goes back to the chat it was started from, once and never to another site", (t) => {
  const stored = new Map<string, string>();
  const setGlobal = (name: string, value: unknown) => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() =>
      previous
        ? Object.defineProperty(globalThis, name, previous)
        : Reflect.deleteProperty(globalThis, name)
    );
  };
  setGlobal("sessionStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  });
  setGlobal("window", { location: { pathname: "/chat", search: "?conversation=c1" } });

  returnHereAfterSignIn();
  assert.equal(takeReturnAfterSignIn(), "/chat?conversation=c1");
  assert.equal(takeReturnAfterSignIn(), null);

  for (const elsewhere of ["//evil.example", "/\\evil.example", "https://evil.example"]) {
    setGlobal("window", { location: { pathname: elsewhere, search: "" } });
    returnHereAfterSignIn();
    assert.equal(takeReturnAfterSignIn(), null, elsewhere);
  }
});
