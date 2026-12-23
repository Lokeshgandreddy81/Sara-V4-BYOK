import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { after, type TestContext } from "node:test";
import { resetDatabaseClientForTests } from "../platform/database/databaseClient.js";

const saved = Object.fromEntries(
  ["CHAT_DB_PATH", "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY"].map((key) => [
    key,
    process.env[key],
  ])
);
const testDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "sara-pii-scope-app-"));
process.env["CHAT_DB_PATH"] = path.join(testDirectory, "chat.sqlite");
process.env["SUPABASE_URL"] = "https://sara-pii-scope-test.supabase.co";
process.env["SUPABASE_PUBLISHABLE_KEY"] = "test-supabase-publishable-key";
process.env["SUPABASE_SECRET_KEY"] = "test-supabase-secret-key";

resetDatabaseClientForTests();
const [{ createApp }, { closeChatDatabase }] = await Promise.all([
  import("../app.js"),
  import("../platform/database/chatDatabase.js"),
]);
const nativeFetch = globalThis.fetch.bind(globalThis);

after(() => {
  closeChatDatabase();
  resetDatabaseClientForTests();
  fs.rmSync(testDirectory, { recursive: true, force: true });
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

function mockSupabaseUserLookup(t: TestContext): void {
  const userUrl = `${process.env["SUPABASE_URL"]}/auth/v1/user`;
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url !== userUrl) return nativeFetch(input, init);
    return Response.json({
      id: "pii-scope-user",
      email: "pii-scope-user@example.test",
      email_confirmed_at: "2026-01-01T00:00:00Z",
      app_metadata: {},
    });
  });
}

test("every signed-in API route is behind the redaction scope, including its image consent rule", async (t) => {
  mockSupabaseUserLookup(t);
  const server: Server = createServer(createApp());
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(
    () => new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())))
  );
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const post = (route: string, headers: Record<string, string>) =>
    nativeFetch(`http://127.0.0.1:${address.port}${route}`, {
      method: "POST",
      headers: {
        Authorization: "Bearer test-access-token",
        "Content-Type": "application/json",
        ...headers,
      },
      body: JSON.stringify({
        model: "gemini-3.5-flash",
        messages: [{ role: "user", content: "What is in this picture?" }],
        images: [{ mimeType: "image/png", base64Data: "iVBORw0KGgo=" }],
      }),
    });

  for (const route of ["/api/chat/stream", "/api/chat/chapter/stream", "/api/read-receipts"]) {
    const blocked = await post(route, { "X-Sara-Redact-Pii": "1" });
    assert.equal(blocked.status, 409, route);
    assert.equal(((await blocked.json()) as { code: string }).code, "PII_IMAGES_NEED_CONSENT");

    const consented = await post(route, {
      "X-Sara-Redact-Pii": "1",
      "X-Sara-Allow-Unredacted-Images": "1",
    });
    assert.notEqual(consented.status, 409, `${route} with consent`);
    await consented.body?.cancel();
  }
});
