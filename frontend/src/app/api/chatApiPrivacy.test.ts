import assert from "node:assert/strict";
import test from "node:test";
import { authenticatedChatFetch } from "./chatApi";
import { PRIVACY_PREFERENCES_STORAGE_KEY } from "../../features/customize/services/privacyPreferences";

test("every signed-in request carries the redaction choice, so the server can redact all of them", async (t) => {
  const stored = new Map<string, string>();
  const previousWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => void stored.set(key, value),
    },
  };
  t.after(() => {
    (globalThis as { window?: unknown }).window = previousWindow;
  });
  const sent: Headers[] = [];
  const fetcher = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    sent.push(new Headers(init?.headers));
    return new Response("{}");
  }) as typeof fetch;
  const call = () =>
    authenticatedChatFetch(
      "/api/documents/doc-1/index-chapters",
      { method: "POST" },
      "u1",
      async () => "token",
      fetcher
    );

  await call();
  stored.set(PRIVACY_PREFERENCES_STORAGE_KEY, JSON.stringify({ redactPiiBeforeProvider: true }));
  await call();

  assert.equal(sent[0]!.get("X-Sara-Redact-Pii"), "0");
  assert.equal(sent[1]!.get("X-Sara-Redact-Pii"), "1");
  assert.equal(sent[1]!.get("Authorization"), "Bearer token");
});

test("when the server asks for consent to send images, the user is asked and the same request is sent again", async (t) => {
  const stored = new Map<string, string>();
  const asked: string[] = [];
  let answer = true;
  const previousWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => void stored.set(key, value),
    },
    confirm: (message: string) => {
      asked.push(message);
      return answer;
    },
  };
  t.after(() => {
    (globalThis as { window?: unknown }).window = previousWindow;
  });
  const sent: Array<{ consent: string | null; body: unknown }> = [];
  const fetcher = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    const consent = new Headers(init?.headers).get("X-Sara-Allow-Unredacted-Images");
    sent.push({ consent, body: init?.body });
    return consent
      ? new Response("{}")
      : Response.json(
          { error: "Not sent", code: "PII_IMAGES_NEED_CONSENT", resendable: true },
          { status: 409 }
        );
  }) as typeof fetch;
  const call = () =>
    authenticatedChatFetch(
      "/api/chat/stream",
      { method: "POST", body: '{"images":[{}]}' },
      "u1",
      async () => "token",
      fetcher
    );

  const accepted = await call();
  assert.equal(accepted.status, 200);
  assert.deepEqual(
    sent.map((request) => request.consent),
    [null, "1"]
  );
  assert.equal(sent[1]!.body, '{"images":[{}]}', "the same request is sent again");
  assert.equal(asked.length, 1);
  assert.equal(
    JSON.parse(stored.get(PRIVACY_PREFERENCES_STORAGE_KEY) ?? "{}").redactPiiBeforeProvider,
    true,
    "this device learns redaction is on, so the composer asks next time"
  );

  answer = false;
  sent.length = 0;
  stored.clear();
  const declined = await call();
  assert.equal(declined.status, 409, "declining returns the server's answer for the caller");
  assert.equal(sent.length, 1, "nothing is sent again");
});
