import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import { createServer, type Server } from "node:http";
import os from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import type { SubagentPatchPreviewRecord } from "@charan-interiors/contracts";
import { resetDatabaseClientForTests } from "../../../platform/database/databaseClient.js";

const originalChatDbPath = process.env["CHAT_DB_PATH"];
const originalSandboxBaseDir = process.env["SANDBOX_BASE_DIR"];
const originalSupabaseUrl = process.env["SUPABASE_URL"];
const originalSupabasePublishableKey = process.env["SUPABASE_PUBLISHABLE_KEY"];
const originalSupabaseSecretKey = process.env["SUPABASE_SECRET_KEY"];

// Isolated SQLite database and sandbox root: tests never touch ~/.local/share/openedup/chat.sqlite.
const testDirectory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "sara-patch-e2e-")));
const testDbPath = path.join(testDirectory, "e2e.sqlite");
const testSandboxDir = path.join(testDirectory, "sandboxes");
fs.mkdirSync(testSandboxDir, { recursive: true });

process.env["CHAT_DB_PATH"] = testDbPath;
process.env["SANDBOX_BASE_DIR"] = testSandboxDir;
process.env["SUPABASE_URL"] = "https://sara-patch-e2e-test.supabase.co";
process.env["SUPABASE_PUBLISHABLE_KEY"] = "test-supabase-publishable-key";
process.env["SUPABASE_SECRET_KEY"] = "test-supabase-secret-key";

resetDatabaseClientForTests();

const [
  { createApp },
  { closeChatDatabase, getChatDatabase },
  { clearTokenVerificationCache },
  { initSandbox },
  { setSkillRepository },
  { SkillRepository },
] = await Promise.all([
  import("../../../app.js"),
  import("../../../platform/database/chatDatabase.js"),
  import("../../../platform/auth/supabaseAuth.js"),
  import("../../../platform/sandbox/sandboxManager.js"),
  import("../../skills/application/skillRepositoryProvider.js"),
  import("../../skills/repositories/skillRepository.js"),
]);

const supabaseUserUrl = `${process.env["SUPABASE_URL"]}/auth/v1/user`;
const nativeFetch = globalThis.fetch.bind(globalThis);
const MOCK_UPSTREAM_BASE = "https://1.1.1.1/v1";

function makeTreeWritable(dir: string): void {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) makeTreeWritable(path.join(dir, entry.name));
  }
  fs.chmodSync(dir, 0o755);
}

after(() => {
  setSkillRepository(null);
  clearTokenVerificationCache();
  closeChatDatabase();
  resetDatabaseClientForTests();
  makeTreeWritable(testDirectory);
  fs.rmSync(testDirectory, { recursive: true, force: true });
  if (originalChatDbPath === undefined) delete process.env["CHAT_DB_PATH"];
  else process.env["CHAT_DB_PATH"] = originalChatDbPath;
  if (originalSandboxBaseDir === undefined) delete process.env["SANDBOX_BASE_DIR"];
  else process.env["SANDBOX_BASE_DIR"] = originalSandboxBaseDir;
  if (originalSupabaseUrl === undefined) delete process.env["SUPABASE_URL"];
  else process.env["SUPABASE_URL"] = originalSupabaseUrl;
  if (originalSupabasePublishableKey === undefined) {
    delete process.env["SUPABASE_PUBLISHABLE_KEY"];
  } else {
    process.env["SUPABASE_PUBLISHABLE_KEY"] = originalSupabasePublishableKey;
  }
  if (originalSupabaseSecretKey === undefined) delete process.env["SUPABASE_SECRET_KEY"];
  else process.env["SUPABASE_SECRET_KEY"] = originalSupabaseSecretKey;
});

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.com",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.com",
    },
  }).trim();
}

function anthropicSseResponse(events: Array<{ event: string; data: unknown }>): string {
  return events
    .map((entry) => `event: ${entry.event}\ndata: ${JSON.stringify(entry.data)}\n\n`)
    .join("");
}

function anthropicSseToolTurn(
  calls: Array<{ id: string; name: string; input: unknown }>,
  text = ""
): Response {
  const events: Array<{ event: string; data: unknown }> = [
    {
      event: "message_start",
      data: { type: "message_start", message: { usage: { input_tokens: 30, output_tokens: 0 } } },
    },
  ];
  let index = 0;
  if (text) {
    events.push(
      {
        event: "content_block_start",
        data: { type: "content_block_start", index, content_block: { type: "text", text: "" } },
      },
      {
        event: "content_block_delta",
        data: { type: "content_block_delta", index, delta: { type: "text_delta", text } },
      },
      { event: "content_block_stop", data: { type: "content_block_stop", index } }
    );
    index += 1;
  }
  for (const call of calls) {
    events.push(
      {
        event: "content_block_start",
        data: {
          type: "content_block_start",
          index,
          content_block: { type: "tool_use", id: call.id, name: call.name },
        },
      },
      {
        event: "content_block_delta",
        data: {
          type: "content_block_delta",
          index,
          delta: { type: "input_json_delta", partial_json: JSON.stringify(call.input) },
        },
      },
      { event: "content_block_stop", data: { type: "content_block_stop", index } }
    );
    index += 1;
  }
  events.push({
    event: "message_delta",
    data: {
      type: "message_delta",
      delta: { stop_reason: "tool_use" },
      usage: { output_tokens: 15 },
    },
  });
  return new Response(anthropicSseResponse(events), {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });
}

function anthropicSseTextTurn(text: string): Response {
  return new Response(
    anthropicSseResponse([
      {
        event: "message_start",
        data: { type: "message_start", message: { usage: { input_tokens: 25, output_tokens: 0 } } },
      },
      {
        event: "content_block_start",
        data: { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      },
      {
        event: "content_block_delta",
        data: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } },
      },
      { event: "content_block_stop", data: { type: "content_block_stop", index: 0 } },
      {
        event: "message_delta",
        data: {
          type: "message_delta",
          delta: { stop_reason: "end_turn" },
          usage: { output_tokens: 10 },
        },
      },
    ]),
    { status: 200, headers: { "Content-Type": "text/event-stream" } }
  );
}

interface SseEvent {
  event: string;
  data: unknown;
}

function parseSseStream(raw: string): SseEvent[] {
  const parsed: SseEvent[] = [];
  for (const chunk of raw.split("\n\n")) {
    const trimmed = chunk.trim();
    if (!trimmed || trimmed.startsWith(":")) continue;
    let eventName = "message";
    const dataLines: string[] = [];
    for (const line of trimmed.split("\n")) {
      if (line.startsWith("event:")) eventName = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
    }
    if (!dataLines.length) continue;
    const rawData = dataLines.join("\n");
    try {
      parsed.push({ event: eventName, data: JSON.parse(rawData) });
    } catch {
      parsed.push({ event: eventName, data: rawData });
    }
  }
  return parsed;
}

function countToolResults(messages: Array<{ role: string; content: unknown }>): number {
  let count = 0;
  for (const msg of messages) {
    if (!Array.isArray(msg.content)) continue;
    for (const block of msg.content as Array<{ type?: unknown }>) {
      if (block?.type === "tool_result") count += 1;
    }
  }
  return count;
}

test("end-to-end chat turn -> isolated implementer -> independent verification -> patch review -> selective apply -> rollback", async (t) => {
  const db = getChatDatabase();
  const skillRepo = new SkillRepository(db);
  setSkillRepository(skillRepo);

  const app = createApp();
  const server: Server = createServer(app);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  });

  const addr = server.address();
  assert.ok(addr && typeof addr !== "string");
  const apiBase = `http://127.0.0.1:${addr.port}/api`;

  // Mock Supabase auth and Anthropic upstream only; backend routes, DB, sandbox and git stay real.
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === supabaseUserUrl) {
      const authorization = new Headers(init?.headers).get("Authorization") ?? "";
      const uid = authorization.match(/^Bearer test-access-token:(.+)$/)?.[1];
      if (!uid) {
        return new Response(JSON.stringify({ message: "Invalid token" }), { status: 401 });
      }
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

    if (url.startsWith(MOCK_UPSTREAM_BASE)) {
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      // A string, or a list of blocks when it is long enough to be cached.
      const systemText = JSON.stringify(body["system"] ?? "");
      const messages = Array.isArray(body["messages"])
        ? (body["messages"] as Array<{ role: string; content: unknown }>)
        : [];
      const serialized = JSON.stringify(messages);
      const step = countToolResults(messages);

      // Isolated implementer specialist loop.
      if (systemText.includes("You are an isolated implementation specialist.")) {
        const isAttempt2 = serialized.includes("Attempt 2");
        if (!isAttempt2) {
          // Attempt 1 runs tests while still passing, then breaks add() without re-running tests.
          if (step === 0) {
            return anthropicSseToolTurn([
              {
                id: "imp1_test",
                name: "Bash",
                input: { command: "node --test src/calc.test.mjs" },
              },
            ]);
          }
          if (step === 1) {
            return anthropicSseToolTurn([
              {
                id: "imp1_edit",
                name: "Edit",
                input: {
                  path: "src/calc.mjs",
                  oldString: "return a + b;",
                  newString: "return a - b;",
                },
              },
            ]);
          }
          if (step === 2) {
            return anthropicSseToolTurn([
              {
                id: "imp1_write",
                name: "Write",
                input: { path: "src/helper.mjs", content: "export const helper = false;\n" },
              },
            ]);
          }
          return anthropicSseTextTurn("Updated src/calc.mjs and added src/helper.mjs.");
        }

        // Attempt 2 keeps add() valid, updates version, writes helper, deletes obsolete.txt, and tests pass.
        if (step === 0) {
          return anthropicSseToolTurn([
            {
              id: "imp2_edit",
              name: "Edit",
              input: {
                path: "src/calc.mjs",
                oldString: "export const version = 1;",
                newString: "export const version = 2;",
              },
            },
          ]);
        }
        if (step === 1) {
          return anthropicSseToolTurn([
            {
              id: "imp2_write",
              name: "Write",
              input: { path: "src/helper.mjs", content: "export const helper = true;\n" },
            },
          ]);
        }
        if (step === 2) {
          return anthropicSseToolTurn([
            { id: "imp2_rm", name: "Bash", input: { command: "rm obsolete.txt" } },
          ]);
        }
        if (step === 3) {
          return anthropicSseToolTurn([
            { id: "imp2_test", name: "Bash", input: { command: "node --test src/calc.test.mjs" } },
          ]);
        }
        return anthropicSseTextTurn(
          "Bumped version in src/calc.mjs, created src/helper.mjs, removed obsolete.txt, tests passed."
        );
      }

      // Parent lead orchestrator loop.
      const isSecondPrompt = serialized.includes("Attempt 2");
      if (serialized.includes("[PATCH_PREVIEW]")) {
        return anthropicSseTextTurn(
          isSecondPrompt
            ? "Attempt 2 finished and exported a verified patch for review."
            : "Attempt 1 finished and exported a patch for review."
        );
      }
      if (step === 0) {
        return anthropicSseToolTurn([
          {
            id: isSecondPrompt ? "lead_invoke_2" : "lead_invoke_1",
            name: "invoke_subagent",
            input: {
              TypeName: "implementer",
              Role: "Feature Implementer",
              Prompt: isSecondPrompt
                ? "Attempt 2: bump calc version to 2, write helper.mjs, remove obsolete.txt, run tests."
                : "Attempt 1: check tests and update calc.mjs with helper.mjs.",
            },
          },
        ]);
      }
      return anthropicSseTextTurn("Waiting for the implementer patch preview.");
    }

    return nativeFetch(input, init);
  });

  // 1. Create owned conversation via HTTP and seed a Git-backed parent workspace with a secret .env file.
  const ownerHeaders = {
    Authorization: "Bearer test-access-token:owner-a",
    "Content-Type": "application/json",
  };
  const createConvRes = await nativeFetch(`${apiBase}/conversations`, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({ title: "Patch Review E2E", model: "claude-sonnet-5.5" }),
  });
  assert.equal(createConvRes.status, 201);
  const { conversation } = (await createConvRes.json()) as { conversation: { id: string } };
  const conversationId = conversation.id;

  const { baseDir: sandboxBaseDir, workspaceDir } = initSandbox(conversationId, []);
  await fsp.mkdir(path.join(workspaceDir, "src"), { recursive: true });
  const initialCalcSource =
    "export const version = 1;\nexport function add(a, b) {\n  return a + b;\n}\n";
  await fsp.writeFile(path.join(workspaceDir, "src/calc.mjs"), initialCalcSource, "utf8");
  await fsp.writeFile(
    path.join(workspaceDir, "src/calc.test.mjs"),
    [
      'import assert from "node:assert/strict";',
      'import fs from "node:fs";',
      'import { add } from "./calc.mjs";',
      'if (fs.existsSync(".env")) throw new Error("SECRET_ENV_LEAKED_INTO_VERIFY");',
      "assert.equal(add(2, 3), 5);",
      'console.log("CWD=" + process.cwd());',
    ].join("\n") + "\n",
    "utf8"
  );
  await fsp.writeFile(path.join(workspaceDir, "obsolete.txt"), "remove me\n", "utf8");
  await fsp.writeFile(
    path.join(workspaceDir, ".env"),
    "TOP_SECRET_API_KEY=sk-never-leak\n",
    "utf8"
  );

  git(workspaceDir, "init", "-q");
  git(workspaceDir, "add", "src/calc.mjs", "src/calc.test.mjs", "obsolete.txt");
  git(workspaceDir, "commit", "-q", "-m", "initial");
  const expectedBaseRevision = git(workspaceDir, "rev-parse", "HEAD");
  assert.match(expectedBaseRevision, /^[a-f0-9]{40}$/);

  const streamHeaders = {
    ...ownerHeaders,
    "x-provider-key": "sk-ant-fixture",
    "x-provider-base-url": MOCK_UPSTREAM_BASE,
    "x-sara-permission-mode": "auto",
  };

  // 2. Turn 1: POST /api/chat/stream runs an implementer whose final edit breaks tests after its self-run passed.
  const turn1Res = await nativeFetch(`${apiBase}/chat/stream`, {
    method: "POST",
    headers: streamHeaders,
    body: JSON.stringify({
      conversationId,
      model: "claude-sonnet-5.5",
      swarmMode: "auto",
      messages: [{ role: "user", content: "Attempt 1: check tests and update calc.mjs." }],
    }),
  });
  assert.equal(turn1Res.status, 200);
  const turn1Events = parseSseStream(await turn1Res.text());
  const turn1Done = turn1Events.find((ev) => ev.event === "done")?.data as
    { content?: string } | undefined;
  assert.match(turn1Done?.content ?? "", /Attempt 1 finished/);

  // Parent workspace remains completely untouched.
  assert.equal(
    await fsp.readFile(path.join(workspaceDir, "src/calc.mjs"), "utf8"),
    initialCalcSource
  );
  assert.equal(await fsp.readFile(path.join(workspaceDir, "obsolete.txt"), "utf8"), "remove me\n");
  await assert.rejects(() => fsp.stat(path.join(workspaceDir, "src/helper.mjs")));

  // Auth & owner isolation checks on patch routes before fetching the list.
  assert.equal(
    (await nativeFetch(`${apiBase}/chat/conversations/${conversationId}/patches`)).status,
    401
  );
  assert.equal(
    (
      await nativeFetch(`${apiBase}/chat/conversations/${conversationId}/patches`, {
        headers: { Authorization: "Bearer test-access-token:other-user" },
      })
    ).status,
    404
  );

  // Independent auto-verification caught the post-test regression on patch 1!
  const listAfterTurn1Res = await nativeFetch(
    `${apiBase}/chat/conversations/${conversationId}/patches`,
    { headers: ownerHeaders }
  );
  assert.equal(listAfterTurn1Res.status, 200);
  const listAfterTurn1 = (await listAfterTurn1Res.json()) as {
    patches: SubagentPatchPreviewRecord[];
  };
  assert.equal(listAfterTurn1.patches.length, 1);
  const firstPatch = listAfterTurn1.patches[0]!;
  assert.equal(firstPatch.provenance.baseRevision, expectedBaseRevision);
  assert.equal(firstPatch.commandRuns[0]?.command, "node --test src/calc.test.mjs");
  assert.equal(firstPatch.commandRuns[0]?.exitCode, 0);
  assert.equal(firstPatch.verification?.passed, false);
  assert.equal(firstPatch.verification?.exitCode, 1);
  assert.equal(firstPatch.verification?.patchDigest, firstPatch.digest);

  // Reject failing patch 1; rejected patches stay rejected and cannot be applied.
  const rejectRes = await nativeFetch(
    `${apiBase}/chat/conversations/${conversationId}/patches/${firstPatch.subagentId}/reject`,
    {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({ digest: firstPatch.digest }),
    }
  );
  assert.equal(rejectRes.status, 200);
  const rejectBody = (await rejectRes.json()) as { patch: SubagentPatchPreviewRecord };
  assert.equal(rejectBody.patch.rejected, true);

  const applyRejectedRes = await nativeFetch(
    `${apiBase}/chat/conversations/${conversationId}/patches/${firstPatch.subagentId}/apply`,
    {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({ digest: firstPatch.digest }),
    }
  );
  assert.equal(applyRejectedRes.status, 409);

  // 3. Turn 2: Second chat turn produces a clean, independently verified patch.
  const turn2Res = await nativeFetch(`${apiBase}/chat/stream`, {
    method: "POST",
    headers: streamHeaders,
    body: JSON.stringify({
      conversationId,
      model: "claude-sonnet-5.5",
      swarmMode: "auto",
      messages: [
        { role: "user", content: "Attempt 1: check tests and update calc.mjs." },
        { role: "assistant", content: turn1Done?.content ?? "" },
        {
          role: "user",
          content: "Attempt 2: bump version cleanly, add helper, delete obsolete.txt.",
        },
      ],
    }),
  });
  assert.equal(turn2Res.status, 200);
  const turn2Events = parseSseStream(await turn2Res.text());
  const turn2Done = turn2Events.find((ev) => ev.event === "done")?.data as
    { content?: string } | undefined;
  assert.match(turn2Done?.content ?? "", /Attempt 2 finished/);

  const listAfterTurn2Res = await nativeFetch(
    `${apiBase}/chat/conversations/${conversationId}/patches`,
    { headers: ownerHeaders }
  );
  assert.equal(listAfterTurn2Res.status, 200);
  const listAfterTurn2 = (await listAfterTurn2Res.json()) as {
    patches: SubagentPatchPreviewRecord[];
  };
  assert.equal(listAfterTurn2.patches.length, 2);
  const summaryPatch2 = listAfterTurn2.patches.find(
    (entry) => entry.subagentId !== firstPatch.subagentId
  );
  assert.ok(summaryPatch2);
  // Summary list omits heavy diffs and never leaks server paths in provenance, exportPath or secrets.
  assert.equal("diff" in summaryPatch2.changedFiles[0]!, false);
  const escapedDir = testDirectory.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  assert.doesNotMatch(
    JSON.stringify({
      exportPath: summaryPatch2.exportPath,
      provenance: summaryPatch2.provenance,
      verification: summaryPatch2.verification,
    }),
    new RegExp(escapedDir)
  );
  assert.doesNotMatch(JSON.stringify(listAfterTurn2), /sk-never-leak/);

  // Inspect detailed preview: base revision, diffs, exit codes, and redacted auto-verification pass.
  const detailRes = await nativeFetch(
    `${apiBase}/chat/conversations/${conversationId}/patches/${summaryPatch2.subagentId}`,
    { headers: ownerHeaders }
  );
  assert.equal(detailRes.status, 200);
  const { patch: detailPatch } = (await detailRes.json()) as { patch: SubagentPatchPreviewRecord };
  assert.equal(detailPatch.provenance.baseRevision, expectedBaseRevision);
  assert.equal(detailPatch.verification?.passed, true);
  assert.equal(detailPatch.verification?.exitCode, 0);
  assert.match(detailPatch.verification?.outputSnippet ?? "", /CWD=\[workspace\]/);
  assert.doesNotMatch(detailPatch.verification?.outputSnippet ?? "", new RegExp(escapedDir));
  assert.doesNotMatch(JSON.stringify(detailPatch), /sk-never-leak/);

  const calcChange = detailPatch.changedFiles.find((file) => file.path === "src/calc.mjs");
  const helperChange = detailPatch.changedFiles.find((file) => file.path === "src/helper.mjs");
  const obsoleteChange = detailPatch.changedFiles.find((file) => file.path === "obsolete.txt");
  assert.equal(calcChange?.status, "modified");
  assert.match(calcChange?.diff ?? "", /^\+export const version = 2;/m);
  assert.equal(helperChange?.status, "added");
  assert.match(helperChange?.diff ?? "", /^\+export const helper = true;/m);
  assert.equal(obsoleteChange?.status, "deleted");

  // Scratch .verify folder was cleaned up after verification.
  const exportDir = path.join(sandboxBaseDir, "subagent-exports", detailPatch.subagentId);
  await assert.rejects(() => fsp.stat(path.join(exportDir, ".verify")));

  // Explicit verification route works for authorized user and rejects stale digest.
  const staleVerifyRes = await nativeFetch(
    `${apiBase}/chat/conversations/${conversationId}/patches/${detailPatch.subagentId}/verify`,
    {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({ digest: "0".repeat(64) }),
    }
  );
  assert.equal(staleVerifyRes.status, 409);

  const explicitVerifyRes = await nativeFetch(
    `${apiBase}/chat/conversations/${conversationId}/patches/${detailPatch.subagentId}/verify`,
    {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({
        digest: detailPatch.digest,
        command: "node --test src/calc.test.mjs",
      }),
    }
  );
  assert.equal(explicitVerifyRes.status, 200);
  const explicitVerifyBody = (await explicitVerifyRes.json()) as {
    verification: { passed: boolean; exitCode: number };
    patch: SubagentPatchPreviewRecord;
  };
  assert.equal(explicitVerifyBody.verification.passed, true);
  assert.equal(explicitVerifyBody.verification.exitCode, 0);

  // 4. Persist both a per-file comment and a patch-level comment.
  const fileCommentRes = await nativeFetch(
    `${apiBase}/chat/conversations/${conversationId}/patches/${detailPatch.subagentId}/comments`,
    {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({
        digest: detailPatch.digest,
        filePath: "src/calc.mjs",
        body: "Looks clean; preserves add() signature.",
      }),
    }
  );
  assert.equal(fileCommentRes.status, 200);

  const patchCommentRes = await nativeFetch(
    `${apiBase}/chat/conversations/${conversationId}/patches/${detailPatch.subagentId}/comments`,
    {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({
        digest: detailPatch.digest,
        body: "Approved for selective rollout.",
      }),
    }
  );
  assert.equal(patchCommentRes.status, 200);
  const afterCommentGet = await nativeFetch(
    `${apiBase}/chat/conversations/${conversationId}/patches/${detailPatch.subagentId}`,
    { headers: ownerHeaders }
  );
  const commentedPatch = ((await afterCommentGet.json()) as { patch: SubagentPatchPreviewRecord })
    .patch;
  assert.equal(commentedPatch.comments?.length, 2);
  assert.equal(commentedPatch.comments?.[0]?.filePath, "src/calc.mjs");
  assert.equal(commentedPatch.comments?.[1]?.filePath, undefined);

  // 5. Selective apply: accept src/calc.mjs first, then remaining files.
  const partialApplyRes = await nativeFetch(
    `${apiBase}/chat/conversations/${conversationId}/patches/${detailPatch.subagentId}/apply`,
    {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({ digest: detailPatch.digest, files: ["src/calc.mjs"] }),
    }
  );
  assert.equal(partialApplyRes.status, 200);
  const partialApplyBody = (await partialApplyRes.json()) as {
    appliedFiles: string[];
    patch: SubagentPatchPreviewRecord;
  };
  assert.deepEqual(partialApplyBody.appliedFiles, ["src/calc.mjs"]);
  assert.equal(partialApplyBody.patch.applied, false);
  assert.deepEqual(partialApplyBody.patch.appliedFiles, ["src/calc.mjs"]);
  assert.deepEqual(partialApplyBody.patch.rollbackFiles, ["src/calc.mjs"]);
  assert.match(await fsp.readFile(path.join(workspaceDir, "src/calc.mjs"), "utf8"), /version = 2/);
  assert.equal(await fsp.readFile(path.join(workspaceDir, "obsolete.txt"), "utf8"), "remove me\n");
  await assert.rejects(() => fsp.stat(path.join(workspaceDir, "src/helper.mjs")));

  const remainingApplyRes = await nativeFetch(
    `${apiBase}/chat/conversations/${conversationId}/patches/${detailPatch.subagentId}/apply`,
    {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({
        digest: detailPatch.digest,
        files: ["src/helper.mjs", "obsolete.txt"],
      }),
    }
  );
  assert.equal(remainingApplyRes.status, 200);
  const remainingApplyBody = (await remainingApplyRes.json()) as {
    appliedFiles: string[];
    deletedFiles: string[];
    patch: SubagentPatchPreviewRecord;
  };
  assert.deepEqual(remainingApplyBody.appliedFiles, ["src/helper.mjs"]);
  assert.deepEqual(remainingApplyBody.deletedFiles, ["obsolete.txt"]);
  assert.equal(remainingApplyBody.patch.applied, true);
  assert.deepEqual(remainingApplyBody.patch.appliedFiles, [
    "src/calc.mjs",
    "src/helper.mjs",
    "obsolete.txt",
  ]);
  assert.equal(
    await fsp.readFile(path.join(workspaceDir, "src/helper.mjs"), "utf8"),
    "export const helper = true;\n"
  );
  await assert.rejects(() => fsp.stat(path.join(workspaceDir, "obsolete.txt")));
  // Secret .env in parent workspace remained intact throughout.
  assert.equal(
    await fsp.readFile(path.join(workspaceDir, ".env"), "utf8"),
    "TOP_SECRET_API_KEY=sk-never-leak\n"
  );

  // 6. Conflict-checked rollback: external edit blocks rollback with 409; clean state rolls back cleanly.
  await fsp.writeFile(
    path.join(workspaceDir, "src/helper.mjs"),
    "export const helper = 99;\n",
    "utf8"
  );
  const conflictRollbackRes = await nativeFetch(
    `${apiBase}/chat/conversations/${conversationId}/patches/${detailPatch.subagentId}/rollback`,
    {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({ digest: detailPatch.digest }),
    }
  );
  assert.equal(conflictRollbackRes.status, 409);
  // Conflicting rollback did not touch src/calc.mjs or obsolete.txt.
  assert.match(await fsp.readFile(path.join(workspaceDir, "src/calc.mjs"), "utf8"), /version = 2/);
  await assert.rejects(() => fsp.stat(path.join(workspaceDir, "obsolete.txt")));

  // Restore expected post-apply content on src/helper.mjs, then perform selective then full rollback.
  await fsp.writeFile(
    path.join(workspaceDir, "src/helper.mjs"),
    "export const helper = true;\n",
    "utf8"
  );
  const partialRollbackRes = await nativeFetch(
    `${apiBase}/chat/conversations/${conversationId}/patches/${detailPatch.subagentId}/rollback`,
    {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({ digest: detailPatch.digest, files: ["src/calc.mjs"] }),
    }
  );
  assert.equal(partialRollbackRes.status, 200);
  const partialRollbackBody = (await partialRollbackRes.json()) as {
    restoredFiles: string[];
    removedFiles: string[];
    patch: SubagentPatchPreviewRecord;
  };
  assert.deepEqual(partialRollbackBody.restoredFiles, ["src/calc.mjs"]);
  assert.equal(partialRollbackBody.patch.rolledBack, undefined);
  assert.deepEqual(partialRollbackBody.patch.appliedFiles, ["src/helper.mjs", "obsolete.txt"]);
  assert.deepEqual(partialRollbackBody.patch.rollbackFiles, ["src/helper.mjs", "obsolete.txt"]);
  assert.equal(
    await fsp.readFile(path.join(workspaceDir, "src/calc.mjs"), "utf8"),
    initialCalcSource
  );
  assert.equal(
    await fsp.readFile(path.join(workspaceDir, "src/helper.mjs"), "utf8"),
    "export const helper = true;\n"
  );

  const restRollbackRes = await nativeFetch(
    `${apiBase}/chat/conversations/${conversationId}/patches/${detailPatch.subagentId}/rollback`,
    {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({ digest: detailPatch.digest }),
    }
  );
  assert.equal(restRollbackRes.status, 200);
  const restRollbackBody = (await restRollbackRes.json()) as {
    restoredFiles: string[];
    removedFiles: string[];
    patch: SubagentPatchPreviewRecord;
  };
  assert.deepEqual(restRollbackBody.restoredFiles, ["obsolete.txt"]);
  assert.deepEqual(restRollbackBody.removedFiles, ["src/helper.mjs"]);
  assert.equal(restRollbackBody.patch.rolledBack, true);
  assert.equal(restRollbackBody.patch.applied, false);
  assert.equal(restRollbackBody.patch.appliedFiles, undefined);
  assert.equal(restRollbackBody.patch.rollbackFiles, undefined);
  assert.equal(await fsp.readFile(path.join(workspaceDir, "obsolete.txt"), "utf8"), "remove me\n");
  await assert.rejects(() => fsp.stat(path.join(workspaceDir, "src/helper.mjs")));
  await assert.rejects(() => fsp.stat(path.join(exportDir, "rollback")));
});
