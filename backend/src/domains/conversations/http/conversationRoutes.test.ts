import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { after, type TestContext } from "node:test";
import { resetDatabaseClientForTests } from "../../../platform/database/databaseClient.js";

const origChatDbPath = process.env["CHAT_DB_PATH"];
const origSupabaseUrl = process.env["SUPABASE_URL"];
const origSupabasePubKey = process.env["SUPABASE_PUBLISHABLE_KEY"];
const origSupabaseSecKey = process.env["SUPABASE_SECRET_KEY"];

const testDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "openedup-conversation-routes-"));
process.env["CHAT_DB_PATH"] = path.join(testDirectory, "conversations.sqlite");
process.env["SUPABASE_URL"] = "https://openedup-conversation-routes-test.supabase.co";
process.env["SUPABASE_PUBLISHABLE_KEY"] = "test-supabase-publishable-key";
process.env["SUPABASE_SECRET_KEY"] = "test-supabase-secret-key";

resetDatabaseClientForTests();
const [{ createApp }, { closeChatDatabase }] = await Promise.all([
  import("../../../app.js"),
  import("../../../platform/database/chatDatabase.js"),
]);

const supabaseUserUrl = `${process.env["SUPABASE_URL"]}/auth/v1/user`;
const nativeFetch = globalThis.fetch.bind(globalThis);

after(() => {
  closeChatDatabase();
  resetDatabaseClientForTests();
  fs.rmSync(testDirectory, { recursive: true, force: true });
  if (origChatDbPath === undefined) delete process.env["CHAT_DB_PATH"];
  else process.env["CHAT_DB_PATH"] = origChatDbPath;
  if (origSupabaseUrl === undefined) delete process.env["SUPABASE_URL"];
  else process.env["SUPABASE_URL"] = origSupabaseUrl;
  if (origSupabasePubKey === undefined) delete process.env["SUPABASE_PUBLISHABLE_KEY"];
  else process.env["SUPABASE_PUBLISHABLE_KEY"] = origSupabasePubKey;
  if (origSupabaseSecKey === undefined) delete process.env["SUPABASE_SECRET_KEY"];
  else process.env["SUPABASE_SECRET_KEY"] = origSupabaseSecKey;
});

function tokenFor(uid: string): string {
  return `test-access-token:${uid}`;
}

function mockSupabaseUserLookup(t: TestContext): void {
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === supabaseUserUrl) {
      const authorization = new Headers(init?.headers).get("Authorization") ?? "";
      const uid = authorization.match(/^Bearer test-access-token:(.+)$/)?.[1];
      if (!uid) return new Response(JSON.stringify({ message: "Invalid token" }), { status: 401 });
      return new Response(
        JSON.stringify({
          id: uid,
          email: `${uid}@example.test`,
          email_confirmed_at: "2026-01-01T00:00:00Z",
          app_metadata: {},
        }),
        { headers: { "Content-Type": "application/json" } }
      );
    }

    return nativeFetch(input, init);
  });
}

test("POST /api/conversations/:id/fork enforces auth, validates body, isolates owners, and forks prefix messages", async (t) => {
  const app = createApp();
  const server: Server = createServer(app);
  mockSupabaseUserLookup(t);

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  });

  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const baseUrl = `http://127.0.0.1:${address.port}/api/conversations`;
  const ownerHeaders = {
    Authorization: `Bearer ${tokenFor("conv-fork-owner")}`,
    "Content-Type": "application/json",
  };
  const otherHeaders = {
    Authorization: `Bearer ${tokenFor("conv-fork-other")}`,
    "Content-Type": "application/json",
  };

  // Create source conversation and two messages via API
  const createRes = await nativeFetch(baseUrl, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({ title: "Roadmap Planning", model: "gemini-3.8-flash" }),
  });
  assert.equal(createRes.status, 201);
  const createdBody = (await createRes.json()) as { conversation: { id: string } };
  const sourceId = createdBody.conversation.id;

  const msg1Res = await nativeFetch(`${baseUrl}/${sourceId}/messages`, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({
      role: "user",
      content: "Initial prompt",
      status: "complete",
      metadata: {
        modelUsed: "gemini-3.8-flash",
        usage: { inputTokens: 10, outputTokens: 20, totalTokens: 30 },
      },
    }),
  });
  assert.equal(msg1Res.status, 201);
  const msg1 = ((await msg1Res.json()) as { message: { id: string } }).message;

  const msg2Res = await nativeFetch(`${baseUrl}/${sourceId}/messages`, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({
      role: "assistant",
      content: "Follow-up response",
      status: "complete",
      metadata: {},
    }),
  });
  assert.equal(msg2Res.status, 201);

  // 1. Unauthenticated caller gets 401
  const unauthRes = await nativeFetch(`${baseUrl}/${sourceId}/fork`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ throughMessageId: msg1.id }),
  });
  assert.equal(unauthRes.status, 401);

  // 2. Invalid request body gets 400
  const invalidBodyRes = await nativeFetch(`${baseUrl}/${sourceId}/fork`, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({ throughMessageId: "   " }),
  });
  assert.equal(invalidBodyRes.status, 400);

  // 3. Other user cannot fork owner's conversation (404)
  const crossUserRes = await nativeFetch(`${baseUrl}/${sourceId}/fork`, {
    method: "POST",
    headers: otherHeaders,
    body: JSON.stringify({ throughMessageId: msg1.id }),
  });
  assert.equal(crossUserRes.status, 404);
  const crossUserBody = (await crossUserRes.json()) as { error: string; requestId?: string };
  assert.equal(crossUserBody.error, "Conversation or message not found.");
  assert.ok(crossUserBody.requestId);

  // 4. Non-existent message returns 404
  const missingMsgRes = await nativeFetch(`${baseUrl}/${sourceId}/fork`, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({ throughMessageId: "non-existent-msg" }),
  });
  assert.equal(missingMsgRes.status, 404);

  // 5. Valid fork with default title returns 201 and copies prefix only
  const defaultForkRes = await nativeFetch(`${baseUrl}/${sourceId}/fork`, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({ throughMessageId: msg1.id }),
  });
  assert.equal(defaultForkRes.status, 201);
  const defaultForkBody = (await defaultForkRes.json()) as {
    conversation: {
      id: string;
      title: string;
      messages: Array<{ id: string; content: string; metadata: Record<string, unknown> }>;
    };
  };
  assert.notEqual(defaultForkBody.conversation.id, sourceId);
  assert.equal(defaultForkBody.conversation.title, "Initial prompt (Fork)");
  assert.equal(defaultForkBody.conversation.messages.length, 1);
  assert.notEqual(defaultForkBody.conversation.messages[0]!.id, msg1.id);
  assert.equal(defaultForkBody.conversation.messages[0]!.content, "Initial prompt");
  assert.deepEqual(defaultForkBody.conversation.messages[0]!.metadata, {
    modelUsed: "gemini-3.8-flash",
    usage: { inputTokens: 10, outputTokens: 20, totalTokens: 30 },
  });

  // 6. Valid fork with custom title returns 201 and applies trimmed title
  const customForkRes = await nativeFetch(`${baseUrl}/${sourceId}/fork`, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({ throughMessageId: msg1.id, title: "  Custom Fork Title  " }),
  });
  assert.equal(customForkRes.status, 201);
  const customForkBody = (await customForkRes.json()) as {
    conversation: { title: string };
  };
  assert.equal(customForkBody.conversation.title, "Custom Fork Title");
});

test("GET /api/conversations/search enforces auth, validates query params, searches titles/messages, and isolates users", async (t) => {
  const app = createApp();
  const server: Server = createServer(app);
  mockSupabaseUserLookup(t);

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  });

  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const baseUrl = `http://127.0.0.1:${address.port}/api/conversations`;
  const ownerHeaders = {
    Authorization: `Bearer ${tokenFor("conv-search-owner")}`,
    "Content-Type": "application/json",
  };
  const otherHeaders = {
    Authorization: `Bearer ${tokenFor("conv-search-other")}`,
    "Content-Type": "application/json",
  };

  // Seed owner conversations: one message hit, one title-only hit, one archived hit
  const msgConvRes = await nativeFetch(baseUrl, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({ title: "General Notes", model: "gemini-3.8-flash" }),
  });
  assert.equal(msgConvRes.status, 201);
  const msgConvId = ((await msgConvRes.json()) as { conversation: { id: string } }).conversation.id;

  const seededMsgRes = await nativeFetch(`${baseUrl}/${msgConvId}/messages`, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({
      role: "assistant",
      content: "We finalized the Nimbus telemetry rollout plan for Q4.",
      status: "complete",
      metadata: {},
    }),
  });
  assert.equal(seededMsgRes.status, 201);
  const seededMsgId = ((await seededMsgRes.json()) as { message: { id: string } }).message.id;

  const titleConvRes = await nativeFetch(baseUrl, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({ title: "Nimbus Design Review", model: "gemini-3.8-flash" }),
  });
  assert.equal(titleConvRes.status, 201);
  const titleConvId = ((await titleConvRes.json()) as { conversation: { id: string } }).conversation
    .id;

  const archivedConvRes = await nativeFetch(baseUrl, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({ title: "Archived Nimbus Notes", model: "gemini-3.8-flash" }),
  });
  assert.equal(archivedConvRes.status, 201);
  const archivedConvId = ((await archivedConvRes.json()) as { conversation: { id: string } })
    .conversation.id;
  await nativeFetch(`${baseUrl}/${archivedConvId}`, {
    method: "PATCH",
    headers: ownerHeaders,
    body: JSON.stringify({ isArchived: true }),
  });

  // Seed other user conversation with matching keyword
  const otherConvRes = await nativeFetch(baseUrl, {
    method: "POST",
    headers: otherHeaders,
    body: JSON.stringify({ title: "Other Tenant Nimbus", model: "gemini-3.8-flash" }),
  });
  assert.equal(otherConvRes.status, 201);
  const otherConvId = ((await otherConvRes.json()) as { conversation: { id: string } }).conversation
    .id;

  // 1. Unauthenticated request gets 401
  const unauthRes = await nativeFetch(`${baseUrl}/search?q=nimbus`);
  assert.equal(unauthRes.status, 401);

  // 2. Missing or empty q gets 400
  const missingQRes = await nativeFetch(`${baseUrl}/search`, { headers: ownerHeaders });
  assert.equal(missingQRes.status, 400);
  const missingQBody = (await missingQRes.json()) as { error: string; requestId?: string };
  assert.equal(missingQBody.error, "Search query must be between 1 and 200 characters.");
  assert.ok(missingQBody.requestId);

  const emptyQRes = await nativeFetch(`${baseUrl}/search?q=%20%20%20`, { headers: ownerHeaders });
  assert.equal(emptyQRes.status, 400);

  const invalidLimitRes = await nativeFetch(`${baseUrl}/search?q=nimbus&limit=100`, {
    headers: ownerHeaders,
  });
  assert.equal(invalidLimitRes.status, 400);

  // 3. Valid search returns message hit + title hit, excludes archived & other user's conversations
  const searchRes = await nativeFetch(`${baseUrl}/search?q=nimbus`, { headers: ownerHeaders });
  assert.equal(searchRes.status, 200);
  const searchBody = (await searchRes.json()) as {
    results: Array<{
      conversationId: string;
      title: string;
      matchType: "title" | "message";
      messageId?: string;
      messageRole?: "user" | "assistant";
      snippet: string;
      isArchived: boolean;
    }>;
  };
  assert.equal(searchBody.results.length, 2);

  const msgHit = searchBody.results.find((hit) => hit.conversationId === msgConvId);
  assert.ok(msgHit);
  assert.equal(msgHit.matchType, "message");
  assert.equal(msgHit.messageId, seededMsgId);
  assert.equal(msgHit.messageRole, "assistant");
  assert.equal(msgHit.snippet.includes("Nimbus telemetry rollout"), true);
  assert.equal(msgHit.isArchived, false);

  const titleHit = searchBody.results.find((hit) => hit.conversationId === titleConvId);
  assert.ok(titleHit);
  assert.equal(titleHit.matchType, "title");
  assert.equal(titleHit.messageId, undefined);
  assert.equal(titleHit.title, "Nimbus Design Review");
  assert.equal(titleHit.snippet, "Nimbus Design Review");

  // 4. Cross-user isolation: other user only sees their own conversation
  const otherSearchRes = await nativeFetch(`${baseUrl}/search?q=nimbus`, { headers: otherHeaders });
  assert.equal(otherSearchRes.status, 200);
  const otherSearchBody = (await otherSearchRes.json()) as {
    results: Array<{ conversationId: string }>;
  };
  assert.deepEqual(
    otherSearchBody.results.map((hit) => hit.conversationId),
    [otherConvId]
  );

  // 5. Limit parameter works
  const limitedRes = await nativeFetch(`${baseUrl}/search?q=nimbus&limit=1`, {
    headers: ownerHeaders,
  });
  assert.equal(limitedRes.status, 200);
  const limitedBody = (await limitedRes.json()) as { results: unknown[] };
  assert.equal(limitedBody.results.length, 1);
});

test("conversations persist projectId across create, update, get, list, and fork", async (t) => {
  const app = createApp();
  const server: Server = createServer(app);
  mockSupabaseUserLookup(t);

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  });

  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const baseUrl = `http://127.0.0.1:${address.port}/api/conversations`;
  const headers = {
    Authorization: `Bearer ${tokenFor("conv-project-owner")}`,
    "Content-Type": "application/json",
  };

  const createdRes = await nativeFetch(baseUrl, {
    method: "POST",
    headers,
    body: JSON.stringify({
      title: "Project Conversation",
      model: "claude-sonnet-5.5",
      projectId: "proj-workspace-1",
    }),
  });
  assert.equal(createdRes.status, 201);
  const created = (await createdRes.json()) as {
    conversation: { id: string; projectId: string | null };
  };
  assert.equal(created.conversation.projectId, "proj-workspace-1");

  const msgRes = await nativeFetch(`${baseUrl}/${created.conversation.id}/messages`, {
    method: "POST",
    headers,
    body: JSON.stringify({ role: "user", content: "Seed message", status: "complete" }),
  });
  assert.equal(msgRes.status, 201);
  const { message } = (await msgRes.json()) as { message: { id: string } };

  // Fork inherits source conversation's projectId.
  const forkRes = await nativeFetch(`${baseUrl}/${created.conversation.id}/fork`, {
    method: "POST",
    headers,
    body: JSON.stringify({ throughMessageId: message.id }),
  });
  assert.equal(forkRes.status, 201);
  const forked = (await forkRes.json()) as {
    conversation: { id: string; projectId: string | null };
  };
  assert.equal(forked.conversation.projectId, "proj-workspace-1");

  // PATCH updates and clears projectId cleanly.
  const patchRes = await nativeFetch(`${baseUrl}/${created.conversation.id}`, {
    method: "PATCH",
    headers,
    body: JSON.stringify({ projectId: null }),
  });
  assert.equal(patchRes.status, 200);
  const patched = (await patchRes.json()) as { conversation: { projectId: string | null } };
  assert.equal(patched.conversation.projectId, null);

  const listRes = await nativeFetch(baseUrl, { headers });
  assert.equal(listRes.status, 200);
  const listed = (await listRes.json()) as {
    conversations: Array<{ id: string; projectId: string | null }>;
  };
  assert.equal(listed.conversations.find((c) => c.id === created.conversation.id)?.projectId, null);
  assert.equal(
    listed.conversations.find((c) => c.id === forked.conversation.id)?.projectId,
    "proj-workspace-1"
  );
});

test("PATCH /api/conversations/:id/messages/:messageId/attachments allows owned PDFs and rejects MIME/purpose mismatches", async (t) => {
  const app = createApp();
  const server: Server = createServer(app);
  mockSupabaseUserLookup(t);

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  });

  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const baseUrl = `http://127.0.0.1:${address.port}/api/conversations`;
  const uid = "conv-pdf-owner";
  const headers = {
    Authorization: `Bearer ${tokenFor(uid)}`,
    "Content-Type": "application/json",
  };

  const createdRes = await nativeFetch(baseUrl, {
    method: "POST",
    headers,
    body: JSON.stringify({ title: "PDF Thread", model: "gemini-2.5-flash-lite" }),
  });
  assert.equal(createdRes.status, 201);
  const { conversation } = (await createdRes.json()) as { conversation: { id: string } };

  const msgRes = await nativeFetch(`${baseUrl}/${conversation.id}/messages`, {
    method: "POST",
    headers,
    body: JSON.stringify({ role: "user", content: "Study this PDF", status: "complete" }),
  });
  assert.equal(msgRes.status, 201);
  const { message } = (await msgRes.json()) as { message: { id: string } };

  const pdfPath = `${uid}/pdf/11111111-1111-4111-8111-111111111111.pdf`;
  const imgPath = `${uid}/image/22222222-2222-4222-8222-222222222222.png`;

  const okPdfRes = await nativeFetch(
    `${baseUrl}/${conversation.id}/messages/${message.id}/attachments`,
    {
      method: "PATCH",
      headers,
      body: JSON.stringify({
        attachments: [
          {
            name: "masterclass.pdf",
            size: 311400,
            mimeType: "application/pdf",
            storagePath: pdfPath,
          },
        ],
      }),
    }
  );
  assert.equal(okPdfRes.status, 204);

  const mismatchPdfOnImage = await nativeFetch(
    `${baseUrl}/${conversation.id}/messages/${message.id}/attachments`,
    {
      method: "PATCH",
      headers,
      body: JSON.stringify({
        attachments: [
          { name: "spoof.pdf", size: 100, mimeType: "application/pdf", storagePath: imgPath },
        ],
      }),
    }
  );
  assert.equal(mismatchPdfOnImage.status, 400);

  const mismatchImageOnPdf = await nativeFetch(
    `${baseUrl}/${conversation.id}/messages/${message.id}/attachments`,
    {
      method: "PATCH",
      headers,
      body: JSON.stringify({
        attachments: [
          { name: "spoof.png", size: 100, mimeType: "image/png", storagePath: pdfPath },
        ],
      }),
    }
  );
  assert.equal(mismatchImageOnPdf.status, 400);

  const otherUserPdf = await nativeFetch(
    `${baseUrl}/${conversation.id}/messages/${message.id}/attachments`,
    {
      method: "PATCH",
      headers,
      body: JSON.stringify({
        attachments: [
          {
            name: "other.pdf",
            size: 100,
            mimeType: "application/pdf",
            storagePath: `someone-else/pdf/33333333-3333-4333-8333-333333333333.pdf`,
          },
        ],
      }),
    }
  );
  assert.equal(otherUserPdf.status, 400);
});

test("files go with the last message that uses them, and stay for a message sent again", async (t) => {
  const uid = `file-owner-${crypto.randomUUID()}`;
  const server: Server = createServer(createApp());
  const removed: string[] = [];
  mockSupabaseUserLookup(t);
  const signIn = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!String(input).includes("/storage/v1/object/")) return signIn(input, init);
    removed.push(...(JSON.parse(String(init?.body)) as { prefixes: string[] }).prefixes);
    return Response.json([]);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const { port } = server.address() as { port: number };
  const request = async (method: string, route: string, body?: unknown) => {
    const response = await nativeFetch(`http://127.0.0.1:${port}/api${route}`, {
      method,
      headers: { Authorization: `Bearer ${tokenFor(uid)}`, "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    assert.ok(response.ok, `${method} ${route}: ${response.status}`);
    return response.status === 204 ? null : ((await response.json()) as Record<string, any>);
  };
  const hashOf = (name: string) => Buffer.from(name.padEnd(32, ".")).toString("hex");
  const photoOf = (n: number) => `${uid}/image/${n}0000000-0000-4000-8000-000000000000.png`;
  const store = (name: string) =>
    request("PUT", `/documents/${hashOf(name)}/text`, { title: name, content: `Text of ${name}.` });
  const isStored = async (name: string) =>
    (await request("GET", `/documents/${hashOf(name)}/index-status`))!["indexed"];
  const newChat = async () =>
    (await request("POST", "/conversations", { title: "Files", model: "gemini-3.8-flash" }))![
      "conversation"
    ].id as string;
  const send = async (chat: string, file: string, photo?: number) => {
    const attachments = [
      { name: file, size: 9, documentHash: hashOf(file) },
      ...(photo
        ? [{ name: "a.png", size: 9, mimeType: "image/png", storagePath: photoOf(photo) }]
        : []),
    ];
    const message = {
      role: "user",
      content: "Look.",
      status: "complete",
      metadata: { attachments },
    };
    return (await request("POST", `/conversations/${chat}/messages`, message))!["message"]
      .id as string;
  };

  for (const name of ["shared.pdf", "first.pdf", "second.pdf", "project.pdf"]) await store(name);
  const [chat, otherChat] = [await newChat(), await newChat()];
  await send(otherChat, "shared.pdf");
  await send(chat, "shared.pdf");
  await send(chat, "project.pdf");
  const first = await send(chat, "first.pdf", 1);
  await send(chat, "second.pdf", 2);
  const times = { createdAt: 1, updatedAt: 1 };
  const inProject = {
    id: "m1",
    role: "user",
    content: "Look.",
    timestamp: "",
    attachments: [{ name: "project.pdf", size: 9, documentHash: hashOf("project.pdf") }],
  };
  const session = { id: "s1", projectId: "p1", title: "Files", messages: [inProject], ...times };
  const project = { id: "p1", name: "Thesis", colorTag: "stone", sessionCount: 1, ...times };
  await request("PUT", "/projects", { projects: [{ ...project, sessions: [session] }] });

  await request("DELETE", `/conversations/${chat}/messages/${first}?resend=1`);
  assert.deepEqual(removed, [photoOf(2)]);
  assert.deepEqual([await isStored("first.pdf"), await isStored("second.pdf")], [true, false]);

  await send(chat, "first.pdf", 1);
  await request("DELETE", `/conversations/${chat}`);
  assert.deepEqual(removed, [photoOf(2), photoOf(1)]);
  assert.deepEqual(
    [await isStored("first.pdf"), await isStored("shared.pdf"), await isStored("project.pdf")],
    [false, true, true]
  );

  // A project's own files go the same way, once nothing else has them.
  const files = ["shared.pdf", "project.pdf"].map((name) => ({
    id: name,
    name,
    size: 9,
    uploadedAt: 1,
    documentHash: hashOf(name),
  }));
  await request("PUT", "/projects", { projects: [{ ...project, files }] });
  assert.equal(await isStored("project.pdf"), true);
  await request("PUT", "/projects", { projects: [project] });
  assert.deepEqual([await isStored("project.pdf"), await isStored("shared.pdf")], [false, true]);
});
