import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

test("scheduled task HTTP lifecycle validates, persists, runs safely, and deletes", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "scheduled-task-api-"));
  const originalKeyDir = process.env["KEY_STORAGE_DIR"];
  process.env["KEY_STORAGE_DIR"] = directory;
  const originalDatabasePath = process.env["CHAT_DB_PATH"];
  const originalSupabaseUrl = process.env["SUPABASE_URL"];
  const originalSupabaseKey = process.env["SUPABASE_PUBLISHABLE_KEY"];
  process.env["CHAT_DB_PATH"] = path.join(directory, "chat.sqlite");
  process.env["SUPABASE_URL"] = "https://mock-scheduled-api.supabase.co";
  process.env["SUPABASE_PUBLISHABLE_KEY"] = "mock-publishable-key-for-scheduled-api-test";

  // Scheduled routes require a verified principal; stub Supabase's user lookup for one user.
  const nativeFetch = globalThis.fetch;
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.startsWith("https://mock-scheduled-api.supabase.co/auth/v1/user")) {
      return new Response(
        JSON.stringify({ id: "scheduled-api-user", email_confirmed_at: "2026-01-01T00:00:00Z" }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return nativeFetch(input, init);
  };
  const authed = (url: string, init: RequestInit = {}) =>
    fetch(url, {
      ...init,
      headers: { ...(init.headers as Record<string, string>), Authorization: "Bearer api-test" },
    });

  let closeDatabase: (() => void) | undefined;
  let server: ReturnType<(typeof import("node:http"))["createServer"]> | undefined;
  try {
    const [{ createApp }, database] = await Promise.all([
      import("../../../app.js"),
      import("../../../platform/database/chatDatabase.js"),
    ]);
    closeDatabase = database.closeChatDatabase;
    const app = createApp();
    server = app.listen(0);
    await new Promise<void>((resolve, reject) => {
      server!.once("listening", resolve);
      server!.once("error", reject);
    });
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const baseUrl = `http://127.0.0.1:${address.port}/api/scheduled-tasks`;
    const input = {
      title: "API lifecycle check",
      prompt: "Return a short status report.",
      icon: "🧪",
      frequency: "daily",
      time: "23:59",
      timezone: "UTC",
      isActive: true,
      model: "gpt-6-astra",
      effort: "Medium",
      notifications: "Failed runs only",
      startInNewChat: false,
    };

    const anonymous = await fetch(baseUrl);
    assert.equal(anonymous.status, 401);
    const anonymousCreate = await fetch(baseUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    assert.equal(anonymousCreate.status, 401);

    const invalid = await authed(baseUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...input, time: "25:99" }),
    });
    assert.equal(invalid.status, 400);

    const invalidBaseUrl = await authed(baseUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-provider-base-url": "http://insecure.example.com/v1",
      },
      body: JSON.stringify(input),
    });
    assert.equal(invalidBaseUrl.status, 400);
    assert.match((await invalidBaseUrl.json()).error, /HTTPS/);

    const vaultRows = () =>
      database.getChatDatabase().prepare("SELECT COUNT(*) AS n FROM provider_credentials").get();
    // A signed-in session holding only a temporary header key cannot activate a task,
    // and that key is never written to the vault.
    const headerOnlyKey = {
      "Content-Type": "application/json",
      "x-provider-key": "sk-session-only-key",
    };
    const headerOnly = await authed(baseUrl, {
      method: "POST",
      headers: headerOnlyKey,
      body: JSON.stringify(input),
    });
    assert.equal(headerOnly.status, 409);
    assert.match((await headerOnly.json()).error, /Save your OpenAI key in Customize → Providers/);
    assert.deepEqual(vaultRows(), { n: 0 });
    assert.deepEqual((await (await authed(baseUrl)).json()).tasks, []);

    const createdResponse = await authed(baseUrl, {
      method: "POST",
      headers: headerOnlyKey,
      body: JSON.stringify({ ...input, isActive: false }),
    });
    assert.equal(createdResponse.status, 201);
    const { task: created } = (await createdResponse.json()) as {
      task: { id: string; title: string; isActive: boolean; nextRunAt: number | null };
    };
    assert.equal(created.title, input.title);
    assert.equal(created.isActive, false);
    assert.equal(created.nextRunAt, null);
    assert.deepEqual(vaultRows(), { n: 0 });
    const blockedResume = await authed(`${baseUrl}/${created.id}`, {
      method: "PUT",
      headers: headerOnlyKey,
      body: JSON.stringify(input),
    });
    assert.equal(blockedResume.status, 409);
    assert.deepEqual(vaultRows(), { n: 0 });

    const listResponse = await authed(baseUrl);
    assert.equal(listResponse.status, 200);
    const { tasks: listed } = (await listResponse.json()) as { tasks: Array<{ id: string }> };
    assert.equal(listed.length, 1);
    assert.equal(listed[0]?.id, created.id);

    const pausedResponse = await authed(`${baseUrl}/${created.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...input, isActive: false }),
    });
    assert.equal(pausedResponse.status, 200);
    const { task: paused } = (await pausedResponse.json()) as {
      task: { isActive: boolean; nextRunAt: number | null };
    };
    assert.equal(paused.isActive, false);
    assert.equal(paused.nextRunAt, null);

    const noCredentialRun = await authed(`${baseUrl}/${created.id}/run`, { method: "POST" });
    assert.equal(noCredentialRun.status, 401);
    assert.match((await noCredentialRun.json()).error, /Connect your OpenAI key/);

    const historyResponse = await authed(`${baseUrl}/${created.id}/runs`);
    assert.equal(historyResponse.status, 200);
    assert.deepEqual((await historyResponse.json()).runs, []);

    const { saveProviderCredential, getProviderCredential } =
      await import("../../credentials/application/credentialVault.js");
    const userId = "scheduled-api-user";
    const saved = { apiKey: "test-saved-provider-key", baseUrl: "https://saved.example.com/v1" };
    await saveProviderCredential(userId, "openai", saved);
    const vaultRow = () =>
      database
        .getChatDatabase()
        .prepare(
          "SELECT nonce, auth_tag, ciphertext, updated_at FROM provider_credentials WHERE user_id = ? AND provider_id = ?"
        )
        .get(userId, "openai");
    const before = vaultRow();
    assert.ok(before);
    const edit = (apiKey: string, url: string) =>
      authed(`${baseUrl}/${created.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", "x-provider-base-url": url },
        body: JSON.stringify({ ...input, apiKey, isActive: false }),
      });
    const replacement = "test-replacement-provider-key";
    const otherEndpoint = "https://other.example.com/v1";
    const post = (url: string, body: unknown) =>
      authed(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    assert.equal((await post(baseUrl, { ...input, apiKey: replacement })).status, 400);
    const rejectedImport = await post(`${baseUrl}/import`, {
      tasks: [
        { ...input, legacyId: "1", createdAt: 1, apiKey: saved.apiKey },
        { ...input, legacyId: "2", createdAt: 2, apiKey: replacement },
      ],
    });
    assert.equal(rejectedImport.status, 400);
    const rejectedRun = await authed(`${baseUrl}/${created.id}/run`, {
      method: "POST",
      headers: { "x-provider-key": replacement },
    });
    assert.equal(rejectedRun.status, 400);
    assert.equal((await edit(replacement, saved.baseUrl)).status, 400);
    assert.equal((await edit(saved.apiKey, otherEndpoint)).status, 400);
    const matched = await edit(saved.apiKey, saved.baseUrl + "/");
    assert.equal(matched.status, 200);
    assert.equal("apiKey" in (await matched.json()).task, false);
    assert.deepEqual(vaultRow(), before);

    // With a saved key the task can be turned on.
    const resumed = await authed(`${baseUrl}/${created.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    assert.equal(resumed.status, 200);
    const { task: active } = (await resumed.json()) as {
      task: { isActive: boolean; nextRunAt: number | null };
    };
    assert.equal(active.isActive, true);
    assert.ok(active.nextRunAt && active.nextRunAt > Date.now());
    assert.deepEqual(vaultRow(), before);

    const deletedResponse = await authed(`${baseUrl}/${created.id}`, { method: "DELETE" });
    assert.equal(deletedResponse.status, 204);
    assert.equal((await edit(replacement, otherEndpoint)).status, 404);
    assert.deepEqual(vaultRow(), before);
    assert.deepEqual(await getProviderCredential(userId, "openai"), saved);
    assert.deepEqual((await (await authed(baseUrl)).json()).tasks, []);
    assert.equal((await authed(`${baseUrl}/${created.id}`)).status, 404);
  } finally {
    if (server?.listening) {
      await new Promise<void>((resolve, reject) => {
        server!.close((error) => (error ? reject(error) : resolve()));
      });
    }
    closeDatabase?.();
    globalThis.fetch = nativeFetch;
    if (originalKeyDir === undefined) delete process.env["KEY_STORAGE_DIR"];
    else process.env["KEY_STORAGE_DIR"] = originalKeyDir;
    if (originalDatabasePath === undefined) delete process.env["CHAT_DB_PATH"];
    else process.env["CHAT_DB_PATH"] = originalDatabasePath;
    if (originalSupabaseUrl === undefined) delete process.env["SUPABASE_URL"];
    else process.env["SUPABASE_URL"] = originalSupabaseUrl;
    if (originalSupabaseKey === undefined) delete process.env["SUPABASE_PUBLISHABLE_KEY"];
    else process.env["SUPABASE_PUBLISHABLE_KEY"] = originalSupabaseKey;
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
