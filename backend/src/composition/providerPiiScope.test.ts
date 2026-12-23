import assert from "node:assert/strict";
import test from "node:test";
import type { NextFunction, Request, Response } from "express";
import { activeProviderPiiVault } from "../platform/privacy/providerPiiBoundary.js";
import { PII_REDACTION_PURPOSE } from "../platform/privacy/accountPiiRedaction.js";
import { getPrivacyLedger } from "../platform/privacy/privacyLedgerRepository.js";
import { providerPiiScope } from "./providerPiiScope.js";

process.env["BYOK_ENCRYPTION_KEY"] ??= Buffer.alloc(32, 3).toString("base64");

function fakeRequest(headers: Record<string, string>, body: unknown = {}, uid = "user-a") {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    body,
    id: "req-1",
    principal: { uid },
    get: (name: string) => lower[name.toLowerCase()],
  } as unknown as Request;
}

function fakeResponse() {
  const sent: { status?: number; body?: unknown } = {};
  const res = {
    status(code: number) {
      sent.status = code;
      return res;
    },
    json(body: unknown) {
      sent.body = body;
      return res;
    },
  } as unknown as Response;
  return { res, sent };
}

/** Runs the middleware and returns what `next` saw: the vault's placeholder for `value`. */
async function placeholderSeenByRoute(
  req: Request,
  value: string
): Promise<string | null | "blocked"> {
  const { res, sent } = fakeResponse();
  let seen: string | null | "blocked" = "blocked";
  const next: NextFunction = () => {
    seen = activeProviderPiiVault()?.tokenize(value) ?? null;
  };
  await providerPiiScope(req, res, next);
  if (sent.status !== undefined) return "blocked";
  return seen;
}

test("without the redaction header the request runs with no vault", async () => {
  assert.equal(await placeholderSeenByRoute(fakeRequest({}), "a@b.in"), null);
});

test("with the header every route runs inside a vault whose placeholders are stable per user", async () => {
  const on = { "X-Sara-Redact-Pii": "1" };
  const first = await placeholderSeenByRoute(fakeRequest(on), "priya@example.in");
  const second = await placeholderSeenByRoute(fakeRequest(on), "priya@example.in");
  const otherUser = await placeholderSeenByRoute(fakeRequest(on, {}, "user-b"), "priya@example.in");

  assert.match(String(first), /^⟦SARA_PII:EMAIL_[a-p]+⟧$/);
  assert.equal(first, second, "same user, new request: same placeholder");
  assert.notEqual(first, otherUser);
});

test("images under redaction need explicit consent, because pixels cannot be redacted", async () => {
  const on = { "X-Sara-Redact-Pii": "1" };
  for (const body of [
    { images: [{ base64Data: "x" }] },
    { imagePages: [{ pageNumber: 1 }] },
    { photos: [{ storagePath: "p" }] },
  ]) {
    const { res, sent } = fakeResponse();
    await providerPiiScope(fakeRequest(on, body), res, () =>
      assert.fail("must not reach the route")
    );
    assert.equal(sent.status, 409);
    assert.equal((sent.body as { code: string }).code, "PII_IMAGES_NEED_CONSENT");
  }

  const consented = fakeRequest(
    { ...on, "X-Sara-Allow-Unredacted-Images": "1" },
    { images: [{ base64Data: "x" }] }
  );
  assert.notEqual(await placeholderSeenByRoute(consented, "a@b.in"), "blocked");
  assert.equal(await placeholderSeenByRoute(fakeRequest({}, { images: [{}] }), "a@b.in"), null);
});

test("document indexing and later questions embed the same placeholder, never the raw value", async () => {
  const { createServer } = await import("node:http");
  const { embedTexts } = await import("../platform/rag/embeddingClient.js");
  const { fetchProvider } = await import("../domains/chat/providers/llm.service.js");
  const bodies: string[] = [];
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const body = Buffer.concat(chunks).toString("utf8");
    bodies.push(body);
    const count = (JSON.parse(body) as { requests: unknown[] }).requests.length;
    response.setHeader("content-type", "application/json");
    response.end(
      JSON.stringify({ embeddings: Array.from({ length: count }, () => ({ values: [0.1, 0.2] })) })
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const embedInRequest = (text: string) => {
    const req = fakeRequest({ "X-Sara-Redact-Pii": "1" });
    const { res } = fakeResponse();
    return new Promise<void>((resolve, reject) => {
      void providerPiiScope(req, res, () => {
        embedTexts([text], {
          provider: "google",
          apiKey: "fixture-key",
          baseUrl: `http://127.0.0.1:${address.port}/v1beta`,
          allowLocalHttpForTests: true,
          dimensions: 2,
          fetchImpl: fetchProvider,
        }).then(() => resolve(), reject);
      });
    });
  };
  try {
    await embedInRequest("Invoice contact: billing@acme.in, PAN ABCDE1234F.");
    await embedInRequest("Who is billing@acme.in?");
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  const sent = bodies.join("\n");
  assert.ok(!sent.includes("billing@acme.in") && !sent.includes("ABCDE1234F"), sent);
  const placeholders = bodies.map((body) => body.match(/⟦SARA_PII:EMAIL_[a-p]+⟧/)?.[0]);
  assert.ok(placeholders[0]);
  assert.equal(placeholders[0], placeholders[1], "index and query must agree for dense retrieval");
});

test("images Sara sends on its own (scanned PDF pages) still need consent, on every provider", async (context) => {
  const { generateMultiProviderChat } = await import("../domains/chat/providers/llm.service.js");
  const { createEphemeralPiiVault } =
    await import("../platform/privacy/streamingPiiDetokenizer.js");
  const { runWithProviderPiiVault } = await import("../platform/privacy/providerPiiBoundary.js");
  let providerCalls = 0;
  context.mock.method(globalThis, "fetch", async () => {
    providerCalls += 1;
    return Response.json({
      candidates: [{ content: { role: "model", parts: [{ text: "{}" }] } }],
      choices: [{ message: { content: "{}" }, finish_reason: "stop" }],
      content: [{ type: "text", text: "{}" }],
      stop_reason: "end_turn",
    });
  });
  const page = { mimeType: "image/jpeg", base64Data: "/9j/4AAQSkZJRg==" };
  const ask = (modelId: string, allowUnredactedImages: boolean) =>
    runWithProviderPiiVault(
      createEphemeralPiiVault(),
      () =>
        generateMultiProviderChat({
          modelId: modelId as Parameters<typeof generateMultiProviderChat>[0]["modelId"],
          injectedApiKey: "fixture-key-1234567890",
          messages: [{ role: "user", content: "Read these pages." }],
          systemInstruction: "Extract chapters.",
          images: [page],
        }),
      { allowUnredactedImages }
    );

  for (const modelId of ["gemini-3.8-flash", "claude-sonnet-5.5", "gpt-6.2-sol"]) {
    const before = providerCalls;
    await assert.rejects(ask(modelId, false), (error: unknown) => {
      assert.equal((error as { code?: string }).code, "PII_IMAGES_NEED_CONSENT", modelId);
      assert.equal((error as { statusCode?: number }).statusCode, 409);
      return true;
    });
    assert.equal(providerCalls, before, `${modelId}: nothing may reach the provider`);
    await ask(modelId, true).catch(() => undefined);
    assert.ok(providerCalls > before, `${modelId}: with consent the request goes out`);
  }
});

test("the account's saved setting redacts requests from any device, with or without the header", async () => {
  const userId = "user-account-setting";
  let at = Date.now();
  const setRedaction = (status: "granted" | "withdrawn") =>
    getPrivacyLedger().recordConsent({
      userId,
      purpose: PII_REDACTION_PURPOSE,
      policyVersion: "test",
      status,
      nowMs: (at += 1),
    });
  const noHeader = () => fakeRequest({}, {}, userId);

  assert.equal(await placeholderSeenByRoute(noHeader(), "a@b.in"), null, "nothing saved: off");
  await setRedaction("granted");
  assert.match(String(await placeholderSeenByRoute(noHeader(), "a@b.in")), /^⟦SARA_PII:EMAIL_/);
  const { res, sent } = fakeResponse();
  await providerPiiScope(fakeRequest({}, { images: [{}] }, userId), res, () =>
    assert.fail("images need consent under the account setting too")
  );
  assert.equal(sent.status, 409);
  assert.equal((sent.body as { resendable?: boolean }).resendable, true);

  await setRedaction("withdrawn");
  assert.equal(await placeholderSeenByRoute(noHeader(), "a@b.in"), null, "off on the next request");
});

test("if the setting can't be read, text is redacted and images are held back", async (t) => {
  const ledger = getPrivacyLedger();
  const original = ledger.latestConsentStatus;
  ledger.latestConsentStatus = async () => {
    throw new Error("database down");
  };
  t.after(() => {
    ledger.latestConsentStatus = original;
  });
  const userId = "user-ledger-down";
  assert.match(
    String(await placeholderSeenByRoute(fakeRequest({}, {}, userId), "a@b.in")),
    /^⟦SARA_PII:EMAIL_/
  );
  const { res, sent } = fakeResponse();
  await providerPiiScope(fakeRequest({}, { images: [{}] }, userId), res, () =>
    assert.fail("must not send images while the setting is unknown")
  );
  assert.equal(sent.status, 503);
  assert.equal((sent.body as { code: string }).code, "PII_SETTING_UNAVAILABLE");

  const deviceSaysOff = { "X-Sara-Redact-Pii": "0" };
  assert.equal(
    await placeholderSeenByRoute(fakeRequest(deviceSaysOff, { images: [{}] }, userId), "a@b.in"),
    null,
    "the device's own copy of the setting decides while the account's can't be read"
  );
});

test("a device that says off does not override the account's setting when it can be read", async () => {
  const userId = "user-device-stale";
  await getPrivacyLedger().recordConsent({
    userId,
    purpose: PII_REDACTION_PURPOSE,
    policyVersion: "test",
    status: "granted",
  });
  assert.match(
    String(
      await placeholderSeenByRoute(fakeRequest({ "X-Sara-Redact-Pii": "0" }, {}, userId), "a@b.in")
    ),
    /^⟦SARA_PII:EMAIL_/
  );
});
