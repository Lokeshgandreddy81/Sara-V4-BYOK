import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import type { Request, Response } from "express";
import {
  ApplySubagentPatchRequestSchema,
  RejectSubagentPatchRequestSchema,
  RequestSubagentPatchRevisionRequestSchema,
} from "@charan-interiors/contracts";

// Isolated database and sandbox root: tests never touch the user's real data.
const dir = mkdtempSync(path.join(tmpdir(), "patch-review-route-"));
process.env["CHAT_DB_PATH"] = path.join(dir, "chat.sqlite");
process.env["SANDBOX_BASE_DIR"] = path.join(dir, "sandboxes");

const {
  handleApplySubagentPatch,
  handleGetSubagentPatch,
  handleListSubagentPatches,
  handleRejectSubagentPatch,
  handleRequestSubagentPatchRevision,
} = await import("./chat.controller.js");
const { pendingPatchReview } = await import("../application/workspaceSessions.js");
const { readSubagentPatchPreview } = await import("../application/subagentPatchPreview.js");
const { conversationSandboxDirs } = await import("../application/chat.service.js");
const { createSubagentToolCoordinator } = await import("../application/subagentExecutor.js");
const { executeSandboxTool } = await import("../../skills/application/sandboxTools.js");
const { getChatDatabase } = await import("../../../platform/database/chatDatabase.js");

getChatDatabase()
  .prepare(
    "INSERT INTO conversations (id, user_id, title, model, created_at, updated_at) VALUES ('conv-1', 'owner', 'T', 'm', 1, 1)"
  )
  .run();

test.after(() => rmSync(dir, { recursive: true, force: true }));

type Handler = (req: Request, res: Response) => Promise<void>;
async function call(
  handler: Handler,
  params: Record<string, string>,
  body: Record<string, unknown> = {},
  uid = "owner"
) {
  const result: { statusCode: number; body: Record<string, unknown> } = {
    statusCode: 200,
    body: {},
  };
  const res = {
    status(code: number) {
      result.statusCode = code;
      return res;
    },
    json(payload: Record<string, unknown>) {
      result.body = payload;
      return res;
    },
  } as unknown as Response;
  await handler(
    {
      id: "req-1",
      params: { conversationId: "conv-1", ...params },
      body,
      headers: {},
      principal: { uid },
    } as unknown as Request,
    res
  );
  return result;
}

const { sandboxBaseDir, workspaceDir } = conversationSandboxDirs("conv-1");

/** Runs a real implementer in conv-1's sandbox, then settles it so its patch is exported. */
async function implement(
  script: (call: (tool: string, input: object) => Promise<unknown>) => Promise<void>
) {
  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-5-5",
    providerId: "anthropic",
    conversationId: "conv-1",
    apiKey: "sk-ant-test",
    sandboxBaseDir,
    parentWorkspaceDir: workspaceDir,
    baseSubagentTools: [],
    executeSandboxTool: (name, input, ctx) =>
      executeSandboxTool(name, input, ctx?.conversationId ?? "conv-1", {
        baseDir: sandboxBaseDir,
        workspaceDir: ctx?.workspaceDir ?? workspaceDir,
        skillsMountDir: path.join(sandboxBaseDir, "mnt", "skills"),
        attachmentsDir: path.join(sandboxBaseDir, "attachments"),
      }),
    runToolLoop: async ({ executeCustomTool }) => {
      await script(async (tool, input) =>
        executeCustomTool?.(tool, input as Record<string, unknown>)
      );
      return { finalText: "done" };
    },
  });
  const started = JSON.parse(
    (
      await coordinator.executeTool("invoke_subagent", {
        TypeName: "implementer",
        Role: "Implementer",
        Prompt: "Change files.",
      })
    ).content
  ) as { conversationId: string };
  await coordinator.waitForPendingWakeup();
  return { coordinator, id: started.conversationId };
}

test("patches are listed, reviewed and applied file by file only with the reviewed digest", async (t) => {
  await fs.mkdir(path.join(workspaceDir, "src"), { recursive: true });
  await fs.writeFile(path.join(workspaceDir, "src/a.ts"), "export const a = 1;\n");
  await fs.writeFile(path.join(workspaceDir, "old.txt"), "old\n");
  const { coordinator, id } = await implement(async (run) => {
    await run("Edit", { path: "src/a.ts", oldString: "= 1", newString: "= 2" });
    await run("Write", { path: "src/b.ts", content: "export const b = 1;\n" });
    await run("Bash", { command: "rm old.txt" });
  });
  t.after(() => coordinator.dispose());

  const listed = await call(handleListSubagentPatches, {});
  assert.equal(listed.statusCode, 200);
  const [summary] = listed.body["patches"] as Array<{
    subagentId: string;
    digest: string;
    changedFiles: Array<Record<string, unknown>>;
  }>;
  assert.equal(summary!.subagentId, id);
  assert.equal(summary!.changedFiles.length, 3);
  assert.equal("diff" in summary!.changedFiles[0]!, false);
  assert.doesNotMatch(
    JSON.stringify(listed.body),
    new RegExp(dir.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  );

  const detail = await call(handleGetSubagentPatch, { subagentId: id });
  const patch = detail.body["patch"] as { digest: string; changedFiles: Array<{ diff: string }> };
  assert.match(patch.changedFiles[0]!.diff, /^\+export const a = 2;/m);

  // Another user cannot see or apply it; a bad ID is rejected before any file access.
  assert.equal((await call(handleListSubagentPatches, {}, {}, "intruder")).statusCode, 404);
  assert.equal(
    (await call(handleApplySubagentPatch, { subagentId: id }, { digest: patch.digest }, "intruder"))
      .statusCode,
    404
  );
  assert.equal((await call(handleGetSubagentPatch, { subagentId: "../x" })).statusCode, 400);
  assert.equal((await call(handleGetSubagentPatch, { subagentId: "sub-missing" })).statusCode, 404);

  // A digest the user did not review is refused.
  const stale = await call(
    handleApplySubagentPatch,
    { subagentId: id },
    { digest: "0".repeat(64) }
  );
  assert.equal(stale.statusCode, 409);
  assert.equal(
    await fs.readFile(path.join(workspaceDir, "src/a.ts"), "utf8"),
    "export const a = 1;\n"
  );

  // Apply one file, then the rest; a file cannot be applied twice.
  const first = await call(
    handleApplySubagentPatch,
    { subagentId: id },
    { digest: patch.digest, files: ["src/a.ts"] }
  );
  assert.equal(first.statusCode, 200);
  assert.deepEqual(first.body["appliedFiles"], ["src/a.ts"]);
  assert.equal(
    await fs.readFile(path.join(workspaceDir, "src/a.ts"), "utf8"),
    "export const a = 2;\n"
  );
  await assert.rejects(() => fs.stat(path.join(workspaceDir, "src/b.ts")));
  const partial = first.body["patch"] as { applied: boolean; appliedFiles: string[] };
  assert.equal(partial.applied, false);

  const again = await call(
    handleApplySubagentPatch,
    { subagentId: id },
    { digest: patch.digest, files: ["src/a.ts"] }
  );
  assert.equal(again.statusCode, 409);

  // A re-export of the same patch keeps the partial apply recorded on disk.
  await coordinator.executeTool("manage_subagents", { Action: "preview" });
  const rest = await call(handleApplySubagentPatch, { subagentId: id }, { digest: patch.digest });
  assert.equal(rest.statusCode, 200);
  assert.deepEqual(rest.body["appliedFiles"], ["src/b.ts"]);
  assert.deepEqual(rest.body["deletedFiles"], ["old.txt"]);
  assert.equal((rest.body["patch"] as { applied: boolean }).applied, true);
  await assert.rejects(() => fs.stat(path.join(workspaceDir, "old.txt")));
});

test("a rejected patch stays rejected and can be applied by no one", async (t) => {
  await fs.writeFile(path.join(workspaceDir, "c.ts"), "export const c = 1;\n");
  const { coordinator, id } = await implement(async (run) => {
    await run("Write", { path: "c.ts", content: "export const c = 2;\n" });
  });
  t.after(() => coordinator.dispose());
  const digest = (
    (await call(handleGetSubagentPatch, { subagentId: id })).body["patch"] as { digest: string }
  ).digest;

  assert.equal(
    (await call(handleRejectSubagentPatch, { subagentId: id }, { digest: "f".repeat(64) }))
      .statusCode,
    409
  );
  const rejected = await call(handleRejectSubagentPatch, { subagentId: id }, { digest });
  assert.equal(rejected.statusCode, 200);
  assert.equal((rejected.body["patch"] as { rejected: boolean }).rejected, true);

  // Re-exporting the same patch does not forget the rejection.
  await coordinator.executeTool("manage_subagents", { Action: "preview" });
  const apply = await call(handleApplySubagentPatch, { subagentId: id }, { digest });
  assert.equal(apply.statusCode, 409);
  assert.match(String(apply.body["error"]), /rejected/);
  const modelApply = await coordinator.executeTool("manage_subagents", {
    Action: "apply",
    ConversationIds: [id],
  });
  assert.equal(modelApply.isError, true);
  assert.match(modelApply.content, /rejected/);
  assert.equal(await fs.readFile(path.join(workspaceDir, "c.ts"), "utf8"), "export const c = 1;\n");
});

test("request bodies must carry a SHA-256 digest", () => {
  const revision = (body: object) => RequestSubagentPatchRevisionRequestSchema.safeParse(body);
  assert.equal(revision({ digest: "a".repeat(64), note: "  " }).success, false);
  assert.equal(revision({ digest: "a".repeat(64), note: "x".repeat(2_001) }).success, false);
  assert.equal(revision({ digest: "abc", note: "Fix it" }).success, false);
  assert.equal(revision({ digest: "a".repeat(64), note: "Fix it" }).success, true);
  assert.equal(ApplySubagentPatchRequestSchema.safeParse({}).success, false);
  assert.equal(ApplySubagentPatchRequestSchema.safeParse({ digest: "abc" }).success, false);
  assert.equal(
    ApplySubagentPatchRequestSchema.safeParse({ digest: "a".repeat(64), files: [] }).success,
    false
  );
  assert.equal(
    ApplySubagentPatchRequestSchema.safeParse({ digest: "a".repeat(64), files: ["x"] }).success,
    true
  );
  assert.equal(
    RejectSubagentPatchRequestSchema.safeParse({ digest: "A".repeat(64) }).success,
    false
  );
});

async function invokeRawPatchHandler(
  handler: (req: never, res: never, next?: never) => unknown,
  options: {
    params?: Record<string, string>;
    body?: unknown;
    uid?: string;
  }
): Promise<{ statusCode: number; body: Record<string, unknown> }> {
  const result: { statusCode: number; body: Record<string, unknown> } = {
    statusCode: 200,
    body: {},
  };
  const req = {
    id: "req-patch-test",
    params: options.params ?? {},
    body: options.body ?? {},
    ...(options.uid !== undefined ? { principal: { uid: options.uid } } : {}),
  };
  const res = {
    status(code: number) {
      result.statusCode = code;
      return res;
    },
    json(payload: Record<string, unknown>) {
      result.body = payload;
      return res;
    },
  };
  await handler(
    req as never,
    res as never,
    ((err: unknown) => {
      throw err;
    }) as never
  );
  return result;
}

test("patch endpoints validate IDs, require auth, isolate non-owners, and report 404/409 conflicts", async (t) => {
  const unauth = await invokeRawPatchHandler(handleListSubagentPatches as never, {
    params: { conversationId: "conv-any" },
  });
  assert.equal(unauth.statusCode, 401);

  const dotConv = await invokeRawPatchHandler(handleListSubagentPatches as never, {
    params: { conversationId: "." },
    uid: "owner",
  });
  assert.equal(dotConv.statusCode, 400);

  const dotSubagent = await invokeRawPatchHandler(handleGetSubagentPatch as never, {
    params: { conversationId: "conv-any", subagentId: "." },
    uid: "owner",
  });
  assert.equal(dotSubagent.statusCode, 400);

  await fs.writeFile(path.join(workspaceDir, "conflict.ts"), "export const v = 1;\n");
  const { coordinator, id } = await implement(async (run) => {
    await run("Write", { path: "conflict.ts", content: "export const v = 2;\n" });
  });
  t.after(() => coordinator.dispose());

  const preview = (await call(handleGetSubagentPatch, { subagentId: id })).body["patch"] as {
    digest: string;
  };

  assert.equal(
    (await call(handleGetSubagentPatch, { subagentId: id }, undefined, "other")).statusCode,
    404
  );
  assert.equal(
    (await call(handleRejectSubagentPatch, { subagentId: id }, { digest: preview.digest }, "other"))
      .statusCode,
    404
  );

  const missingApply = await call(
    handleApplySubagentPatch,
    { subagentId: "missing-subagent-id" },
    { digest: "a".repeat(64) }
  );
  assert.equal(missingApply.statusCode, 404);

  // External parent edit triggers a 409 conflict without mutating the parent file.
  await fs.writeFile(path.join(workspaceDir, "conflict.ts"), "export const v = 99;\n");
  const conflictApply = await call(
    handleApplySubagentPatch,
    { subagentId: id },
    { digest: preview.digest }
  );
  assert.equal(conflictApply.statusCode, 409);
  assert.deepEqual(conflictApply.body["conflicts"], ["conflict.ts"]);
  assert.equal(
    await fs.readFile(path.join(workspaceDir, "conflict.ts"), "utf8"),
    "export const v = 99;\n"
  );
});

test("direct apply refuses empty files, and partial apply works cleanly with reject and Ask-mode apply", async (t) => {
  await fs.writeFile(path.join(workspaceDir, "p1.ts"), "export const p1 = 1;\n");
  await fs.writeFile(path.join(workspaceDir, "p2.ts"), "export const p2 = 1;\n");
  const { coordinator, id } = await implement(async (run) => {
    await run("Write", { path: "p1.ts", content: "export const p1 = 2;\n" });
    await run("Write", { path: "p2.ts", content: "export const p2 = 2;\n" });
  });
  t.after(() => coordinator.dispose());

  const digest = (
    (await call(handleGetSubagentPatch, { subagentId: id })).body["patch"] as { digest: string }
  ).digest;

  const { applySubagentWorkspaceExport, readSubagentPatchPreview } =
    await import("../application/subagentPatchPreview.js");
  const emptyApply = await applySubagentWorkspaceExport({
    sandboxBaseDir,
    parentWorkspaceDir: workspaceDir,
    subagentConversationId: id,
    approvedByUser: true,
    expectedDigest: digest,
    files: [],
  });
  assert.equal(emptyApply.applied, false);
  assert.match(emptyApply.error ?? "", /at least one file/i);
  assert.equal(
    await fs.readFile(path.join(workspaceDir, "p1.ts"), "utf8"),
    "export const p1 = 1;\n"
  );

  const partial = await call(
    handleApplySubagentPatch,
    { subagentId: id },
    { digest, files: ["p1.ts"] }
  );
  assert.equal(partial.statusCode, 200);
  const partialPatch = partial.body["patch"] as { applied: boolean; appliedFiles?: string[] };
  assert.equal(partialPatch.applied, false);
  assert.deepEqual(partialPatch.appliedFiles, ["p1.ts"]);

  const rejected = await call(handleRejectSubagentPatch, { subagentId: id }, { digest });
  assert.equal(rejected.statusCode, 200);
  const rejectedPatch = rejected.body["patch"] as {
    rejected?: boolean;
    appliedFiles?: string[];
  };
  assert.equal(rejectedPatch.rejected, true);
  assert.deepEqual(rejectedPatch.appliedFiles, ["p1.ts"]);

  const afterRejectApply = await call(
    handleApplySubagentPatch,
    { subagentId: id },
    { digest, files: ["p2.ts"] }
  );
  assert.equal(afterRejectApply.statusCode, 409);
  assert.match(String(afterRejectApply.body["error"]), /rejected/);
  assert.equal(
    await fs.readFile(path.join(workspaceDir, "p2.ts"), "utf8"),
    "export const p2 = 1;\n"
  );

  // Second scenario: partial apply followed by Ask-mode manage_subagents apply prompts only for the remaining file.
  const [
    { getChatDatabase },
    { conversationSandboxDirs },
    { createSubagentToolCoordinator },
    { createRunPermissionCoordinator },
    { executeSandboxTool },
  ] = await Promise.all([
    import("../../../platform/database/chatDatabase.js"),
    import("../application/chat.service.js"),
    import("../application/subagentExecutor.js"),
    import("../application/toolPermissionGate.js"),
    import("../../skills/application/sandboxTools.js"),
  ]);

  const askConvId = "conv-partial-ask-apply";
  getChatDatabase()
    .prepare(
      "INSERT INTO conversations (id, user_id, title, model, created_at, updated_at) VALUES (?, 'owner', 'Ask Partial', 'model', 1, 1)"
    )
    .run(askConvId);
  const askDirs = conversationSandboxDirs(askConvId);
  const askSkillsMount = path.join(askDirs.sandboxBaseDir, "skills");
  const askAttachments = path.join(askDirs.sandboxBaseDir, "attachments");
  await fs.mkdir(askDirs.workspaceDir, { recursive: true });
  await fs.mkdir(askSkillsMount, { recursive: true });
  await fs.mkdir(askAttachments, { recursive: true });
  await fs.writeFile(path.join(askDirs.workspaceDir, "r1.ts"), "export const r1 = 1;\n");
  await fs.writeFile(path.join(askDirs.workspaceDir, "r2.ts"), "export const r2 = 1;\n");

  const askedSummaries: string[] = [];
  const permHolder = createRunPermissionCoordinator({
    runId: "run-partial-ask",
    ownerId: "owner",
    onAskPermission: (req) => {
      if (req.title === "Apply previewed patch") {
        askedSummaries.push(req.summary);
      }
      setImmediate(() =>
        permHolder.resolvePermissionDecision({ permissionId: req.id, approved: true })
      );
    },
  });
  const askCoord = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-5-5",
    providerId: "anthropic",
    conversationId: askConvId,
    apiKey: "sk-ant-test",
    sandboxBaseDir: askDirs.sandboxBaseDir,
    parentWorkspaceDir: askDirs.workspaceDir,
    baseSubagentTools: [],
    writeTools: [],
    permissionCoordinator: permHolder,
    executeSandboxTool: (name, input, ctx) =>
      executeSandboxTool(
        name,
        input,
        ctx?.conversationId ?? askConvId,
        {
          baseDir: askDirs.sandboxBaseDir,
          workspaceDir: ctx?.workspaceDir ?? askDirs.workspaceDir,
          skillsMountDir: askSkillsMount,
          attachmentsDir: askAttachments,
        },
        undefined,
        "owner",
        null,
        ctx?.signal
      ),
    runToolLoop: async ({ executeCustomTool }) => {
      await executeCustomTool?.("Write", { path: "r1.ts", content: "export const r1 = 2;\n" });
      await executeCustomTool?.("Write", { path: "r2.ts", content: "export const r2 = 2;\n" });
      return { finalText: "edited r1 and r2" };
    },
  });
  t.after(async () => {
    await askCoord.dispose();
    permHolder.dispose();
  });

  const spawned = await askCoord.executeTool("invoke_subagent", {
    TypeName: "implementer",
    Role: "Partial Ask Implementer",
    Prompt: "Edit both files",
  });
  assert.notEqual(spawned.isError, true);
  const wakeup = await askCoord.waitForPendingWakeup();
  assert.ok(wakeup && wakeup.length === 1);
  const subId = JSON.parse(spawned.content).conversationId as string;
  const beforePartial = await readSubagentPatchPreview(askDirs.sandboxBaseDir, subId);
  assert.ok(beforePartial);

  const partialRes = await applySubagentWorkspaceExport({
    sandboxBaseDir: askDirs.sandboxBaseDir,
    parentWorkspaceDir: askDirs.workspaceDir,
    subagentConversationId: subId,
    approvedByUser: true,
    expectedDigest: beforePartial.digest,
    files: ["r1.ts"],
  });
  assert.equal(partialRes.applied, true);
  assert.equal(partialRes.preview?.applied, false);
  assert.deepEqual(partialRes.preview?.appliedFiles, ["r1.ts"]);

  const remainingApply = await askCoord.executeTool("manage_subagents", {
    Action: "apply",
    ConversationIds: [subId],
  });
  assert.notEqual(remainingApply.isError, true);
  assert.equal(askedSummaries.length, 1);
  assert.match(askedSummaries[0] ?? "", /1 changed, 0 deleted/);
  assert.equal(
    await fs.readFile(path.join(askDirs.workspaceDir, "r1.ts"), "utf8"),
    "export const r1 = 2;\n"
  );
  assert.equal(
    await fs.readFile(path.join(askDirs.workspaceDir, "r2.ts"), "utf8"),
    "export const r2 = 2;\n"
  );
  const afterAll = await readSubagentPatchPreview(askDirs.sandboxBaseDir, subId);
  assert.equal(afterAll?.applied, true);
  assert.deepEqual(afterAll?.appliedFiles?.slice().sort(), ["r1.ts", "r2.ts"]);
});

test("Express chatRouter enforces auth, schema validation, owner isolation, and path redaction", async (t) => {
  const originalSupabaseUrl = process.env["SUPABASE_URL"];
  const originalSupabasePublishableKey = process.env["SUPABASE_PUBLISHABLE_KEY"];
  const originalSupabaseSecretKey = process.env["SUPABASE_SECRET_KEY"];
  const supabaseUrl = "https://openedup-patch-routes-test.supabase.co";
  process.env["SUPABASE_URL"] = supabaseUrl;
  process.env["SUPABASE_PUBLISHABLE_KEY"] = "test-supabase-publishable-key";
  process.env["SUPABASE_SECRET_KEY"] = "test-supabase-secret-key";

  const nativeFetch = globalThis.fetch.bind(globalThis);
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === `${supabaseUrl}/auth/v1/user`) {
      const auth = new Headers(init?.headers).get("Authorization") ?? "";
      const uid = auth.match(/^Bearer test-access-token:(.+)$/)?.[1];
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
    return nativeFetch(input, init);
  });

  const [
    { createServer },
    { createApp },
    { getChatDatabase },
    { conversationSandboxDirs },
    { createSubagentToolCoordinator },
    { createRunPermissionCoordinator },
    { executeSandboxTool },
  ] = await Promise.all([
    import("node:http"),
    import("../../../app.js"),
    import("../../../platform/database/chatDatabase.js"),
    import("../application/chat.service.js"),
    import("../application/subagentExecutor.js"),
    import("../application/toolPermissionGate.js"),
    import("../../skills/application/sandboxTools.js"),
  ]);

  const httpConvId = "conv-http-patch-routes";
  getChatDatabase()
    .prepare(
      "INSERT INTO conversations (id, user_id, title, model, created_at, updated_at) VALUES (?, 'http-patch-owner', 'HTTP Patches', 'model', 1, 1)"
    )
    .run(httpConvId);
  const dirs = conversationSandboxDirs(httpConvId);
  const skillsMount = path.join(dirs.sandboxBaseDir, "skills");
  const attachmentsDir = path.join(dirs.sandboxBaseDir, "attachments");
  await fs.mkdir(dirs.workspaceDir, { recursive: true });
  await fs.mkdir(skillsMount, { recursive: true });
  await fs.mkdir(attachmentsDir, { recursive: true });
  await fs.writeFile(path.join(dirs.workspaceDir, "route-file.ts"), "export const ok = false;\n");

  const perm = createRunPermissionCoordinator({
    runId: "run-http-patch-routes",
    ownerId: "http-patch-owner",
    onAskPermission: (req) => {
      setImmediate(() => perm.resolvePermissionDecision({ permissionId: req.id, approved: true }));
    },
  });
  const coord = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-5-5",
    providerId: "anthropic",
    conversationId: httpConvId,
    apiKey: "sk-ant-test",
    sandboxBaseDir: dirs.sandboxBaseDir,
    parentWorkspaceDir: dirs.workspaceDir,
    baseSubagentTools: [],
    writeTools: [],
    permissionCoordinator: perm,
    executeSandboxTool: (name, input, ctx) =>
      executeSandboxTool(
        name,
        input,
        ctx?.conversationId ?? httpConvId,
        {
          baseDir: dirs.sandboxBaseDir,
          workspaceDir: ctx?.workspaceDir ?? dirs.workspaceDir,
          skillsMountDir: skillsMount,
          attachmentsDir,
        },
        undefined,
        "http-patch-owner",
        null,
        ctx?.signal
      ),
    runToolLoop: async ({ executeCustomTool }) => {
      await executeCustomTool?.("Write", {
        path: "route-file.ts",
        content: "export const ok = true;\n",
      });
      return { finalText: "updated route-file.ts" };
    },
  });

  const server = createServer(createApp());
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  t.after(async () => {
    await coord.dispose();
    perm.dispose();
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
    if (originalSupabaseUrl === undefined) delete process.env["SUPABASE_URL"];
    else process.env["SUPABASE_URL"] = originalSupabaseUrl;
    if (originalSupabasePublishableKey === undefined)
      delete process.env["SUPABASE_PUBLISHABLE_KEY"];
    else process.env["SUPABASE_PUBLISHABLE_KEY"] = originalSupabasePublishableKey;
    if (originalSupabaseSecretKey === undefined) delete process.env["SUPABASE_SECRET_KEY"];
    else process.env["SUPABASE_SECRET_KEY"] = originalSupabaseSecretKey;
  });

  const spawned = await coord.executeTool("invoke_subagent", {
    TypeName: "implementer",
    Role: "HTTP Route Implementer",
    Prompt: "Update route-file.ts",
  });
  assert.notEqual(spawned.isError, true);
  const wakeup = await coord.waitForPendingWakeup();
  assert.ok(wakeup && wakeup.length === 1);
  const subId = JSON.parse(spawned.content).conversationId as string;

  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const baseUrl = `http://127.0.0.1:${address.port}/api/chat/conversations/${httpConvId}/patches`;

  const unauthRes = await nativeFetch(baseUrl);
  assert.equal(unauthRes.status, 401);

  const nonOwnerRes = await nativeFetch(baseUrl, {
    headers: { Authorization: "Bearer test-access-token:other-user" },
  });
  assert.equal(nonOwnerRes.status, 404);

  const listRes = await nativeFetch(baseUrl, {
    headers: { Authorization: "Bearer test-access-token:http-patch-owner" },
  });
  assert.equal(listRes.status, 200);
  const listRaw = await listRes.text();
  assert.equal(listRaw.includes(dirs.sandboxBaseDir), false);
  assert.equal(listRaw.includes(dirs.workspaceDir), false);
  const listJson = JSON.parse(listRaw) as {
    patches: Array<{ subagentId: string; digest: string; applied: boolean }>;
  };
  assert.equal(listJson.patches.length, 1);
  assert.equal(listJson.patches[0]?.subagentId, subId);

  const invalidBodyRes = await nativeFetch(`${baseUrl}/${subId}/apply`, {
    method: "POST",
    headers: {
      Authorization: "Bearer test-access-token:http-patch-owner",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ digest: "bad-digest" }),
  });
  assert.equal(invalidBodyRes.status, 400);

  const applyRes = await nativeFetch(`${baseUrl}/${subId}/apply`, {
    method: "POST",
    headers: {
      Authorization: "Bearer test-access-token:http-patch-owner",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      digest: listJson.patches[0]!.digest,
      files: ["route-file.ts"],
    }),
  });
  assert.equal(applyRes.status, 200);
  const applyJson = (await applyRes.json()) as { patch: { applied: boolean } };
  assert.equal(applyJson.patch.applied, true);
  assert.equal(
    await fs.readFile(path.join(dirs.workspaceDir, "route-file.ts"), "utf8"),
    "export const ok = true;\n"
  );

  const getRes = await nativeFetch(`${baseUrl}/${subId}`, {
    headers: { Authorization: "Bearer test-access-token:http-patch-owner" },
  });
  assert.equal(getRes.status, 200);
  const getJson = (await getRes.json()) as {
    patch: { applied: boolean; appliedFiles?: string[] };
  };
  assert.equal(getJson.patch.applied, true);
  assert.deepEqual(getJson.patch.appliedFiles, ["route-file.ts"]);
});

test("POST /patches/:subagentId/verify validates auth/body/state, isolates non-owners, redacts paths, and persists results", async (t) => {
  const { VerifySubagentPatchRequestSchema } = await import("@charan-interiors/contracts");
  assert.equal(VerifySubagentPatchRequestSchema.safeParse({ digest: "bad" }).success, false);
  assert.equal(
    VerifySubagentPatchRequestSchema.safeParse({ digest: "a".repeat(64), command: "   " }).success,
    false
  );
  assert.equal(
    VerifySubagentPatchRequestSchema.safeParse({
      digest: "a".repeat(64),
      command: "node --test",
    }).success,
    true
  );

  const originalSupabaseUrl = process.env["SUPABASE_URL"];
  const originalSupabasePublishableKey = process.env["SUPABASE_PUBLISHABLE_KEY"];
  const originalSupabaseSecretKey = process.env["SUPABASE_SECRET_KEY"];
  const supabaseUrl = "https://openedup-patch-verify-test.supabase.co";
  process.env["SUPABASE_URL"] = supabaseUrl;
  process.env["SUPABASE_PUBLISHABLE_KEY"] = "test-supabase-publishable-key";
  process.env["SUPABASE_SECRET_KEY"] = "test-supabase-secret-key";

  const nativeFetch = globalThis.fetch.bind(globalThis);
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === `${supabaseUrl}/auth/v1/user`) {
      const auth = new Headers(init?.headers).get("Authorization") ?? "";
      const uid = auth.match(/^Bearer test-access-token:(.+)$/)?.[1];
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
    return nativeFetch(input, init);
  });

  const [
    { createServer },
    { createApp },
    { getChatDatabase },
    { conversationSandboxDirs },
    { createSubagentToolCoordinator },
    { createRunPermissionCoordinator },
    { executeSandboxTool },
  ] = await Promise.all([
    import("node:http"),
    import("../../../app.js"),
    import("../../../platform/database/chatDatabase.js"),
    import("../application/chat.service.js"),
    import("../application/subagentExecutor.js"),
    import("../application/toolPermissionGate.js"),
    import("../../skills/application/sandboxTools.js"),
  ]);

  const convId = "conv-http-patch-verify";
  getChatDatabase()
    .prepare(
      "INSERT INTO conversations (id, user_id, title, model, created_at, updated_at) VALUES (?, 'verify-owner', 'HTTP Verify', 'model', 1, 1)"
    )
    .run(convId);
  const dirs = conversationSandboxDirs(convId);
  const skillsMount = path.join(dirs.sandboxBaseDir, "skills");
  const attachmentsDir = path.join(dirs.sandboxBaseDir, "attachments");
  await fs.mkdir(dirs.workspaceDir, { recursive: true });
  await fs.mkdir(skillsMount, { recursive: true });
  await fs.mkdir(attachmentsDir, { recursive: true });
  await fs.writeFile(
    path.join(dirs.workspaceDir, "math.mjs"),
    "export const sum = (a, b) => a + b;\n"
  );
  await fs.writeFile(
    path.join(dirs.workspaceDir, "math.test.mjs"),
    [
      'import test from "node:test";',
      'import assert from "node:assert/strict";',
      'import { sum } from "./math.mjs";',
      'test("sum adds numbers", () => assert.equal(sum(2, 3), 5));',
    ].join("\n")
  );

  const perm = createRunPermissionCoordinator({
    runId: "run-http-verify",
    ownerId: "verify-owner",
    onAskPermission: (req) => {
      setImmediate(() => perm.resolvePermissionDecision({ permissionId: req.id, approved: true }));
    },
  });
  let broken = true;
  const coord = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-5-5",
    providerId: "anthropic",
    conversationId: convId,
    apiKey: "sk-ant-test",
    sandboxBaseDir: dirs.sandboxBaseDir,
    parentWorkspaceDir: dirs.workspaceDir,
    baseSubagentTools: [],
    writeTools: [],
    permissionCoordinator: perm,
    executeSandboxTool: (name, input, ctx) =>
      executeSandboxTool(
        name,
        input,
        ctx?.conversationId ?? convId,
        {
          baseDir: dirs.sandboxBaseDir,
          workspaceDir: ctx?.workspaceDir ?? dirs.workspaceDir,
          skillsMountDir: skillsMount,
          attachmentsDir,
        },
        undefined,
        "verify-owner",
        null,
        ctx?.signal
      ),
    runToolLoop: async ({ executeCustomTool }) => {
      await executeCustomTool?.("Write", {
        path: "math.mjs",
        content: broken
          ? "export const sum = (a, b) => a - b;\n"
          : "export const sum = (a, b) => a + b + 0;\n",
      });
      return { finalText: "edited math.mjs" };
    },
  });

  const server = createServer(createApp());
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  t.after(async () => {
    await coord.dispose();
    perm.dispose();
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
    if (originalSupabaseUrl === undefined) delete process.env["SUPABASE_URL"];
    else process.env["SUPABASE_URL"] = originalSupabaseUrl;
    if (originalSupabasePublishableKey === undefined)
      delete process.env["SUPABASE_PUBLISHABLE_KEY"];
    else process.env["SUPABASE_PUBLISHABLE_KEY"] = originalSupabasePublishableKey;
    if (originalSupabaseSecretKey === undefined) delete process.env["SUPABASE_SECRET_KEY"];
    else process.env["SUPABASE_SECRET_KEY"] = originalSupabaseSecretKey;
  });

  const spawned = await coord.executeTool("invoke_subagent", {
    TypeName: "implementer",
    Role: "Math Implementer",
    Prompt: "Edit math.mjs",
  });
  assert.notEqual(spawned.isError, true);
  await coord.waitForPendingWakeup();
  const subId = JSON.parse(spawned.content).conversationId as string;

  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const baseUrl = `http://127.0.0.1:${address.port}/api/chat/conversations/${convId}/patches`;

  const ownerHeaders = {
    Authorization: "Bearer test-access-token:verify-owner",
    "Content-Type": "application/json",
  };
  const getInitial = await nativeFetch(`${baseUrl}/${subId}`, { headers: ownerHeaders });
  const digest = ((await getInitial.json()) as { patch: { digest: string } }).patch.digest;

  // Unauthenticated, non-owner, missing patch, bad digest, and missing command all fail closed.
  assert.equal((await nativeFetch(`${baseUrl}/${subId}/verify`, { method: "POST" })).status, 401);
  assert.equal(
    (
      await nativeFetch(`${baseUrl}/${subId}/verify`, {
        method: "POST",
        headers: {
          Authorization: "Bearer test-access-token:other-user",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ digest }),
      })
    ).status,
    404
  );
  assert.equal(
    (
      await nativeFetch(`${baseUrl}/nonexistent-patch/verify`, {
        method: "POST",
        headers: ownerHeaders,
        body: JSON.stringify({ digest }),
      })
    ).status,
    404
  );
  assert.equal(
    (
      await nativeFetch(`${baseUrl}/${subId}/verify`, {
        method: "POST",
        headers: ownerHeaders,
        body: JSON.stringify({ digest: "bad" }),
      })
    ).status,
    400
  );
  assert.equal(
    (
      await nativeFetch(`${baseUrl}/${subId}/verify`, {
        method: "POST",
        headers: ownerHeaders,
        body: JSON.stringify({ digest }),
      })
    ).status,
    400
  );
  assert.equal(
    (
      await nativeFetch(`${baseUrl}/${subId}/verify`, {
        method: "POST",
        headers: ownerHeaders,
        body: JSON.stringify({ digest: "f".repeat(64), command: "node --test math.test.mjs" }),
      })
    ).status,
    409
  );

  // Failing tests succeed at running verification (200) and record passed=false without leaking paths.
  const failRun = await nativeFetch(`${baseUrl}/${subId}/verify`, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({ digest, command: "pwd && node --test math.test.mjs" }),
  });
  assert.equal(failRun.status, 200);
  const failBodyText = await failRun.text();
  assert.equal(failBodyText.includes(dirs.sandboxBaseDir), false);
  assert.equal(failBodyText.includes(dirs.workspaceDir), false);
  const failJson = JSON.parse(failBodyText) as {
    verification: { passed: boolean; exitCode: number; outputSnippet?: string };
    patch: { verification?: { passed: boolean } };
  };
  assert.equal(failJson.verification.passed, false);
  assert.equal(failJson.verification.exitCode, 1);
  assert.match(failJson.verification.outputSnippet ?? "", /\[workspace\]/);
  assert.equal(failJson.patch.verification?.passed, false);

  // External parent edit returns 409 conflicts without corrupting parent.
  await fs.writeFile(path.join(dirs.workspaceDir, "math.mjs"), "export const sum = () => 99;\n");
  const conflictVerify = await nativeFetch(`${baseUrl}/${subId}/verify`, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({ digest, command: "node --test math.test.mjs" }),
  });
  assert.equal(conflictVerify.status, 409);
  const conflictJson = (await conflictVerify.json()) as { conflicts?: string[] };
  assert.deepEqual(conflictJson.conflicts, ["math.mjs"]);

  // Restore parent, reject patch, then verify returns 409.
  await fs.writeFile(
    path.join(dirs.workspaceDir, "math.mjs"),
    "export const sum = (a, b) => a + b;\n"
  );
  assert.equal(
    (
      await nativeFetch(`${baseUrl}/${subId}/reject`, {
        method: "POST",
        headers: ownerHeaders,
        body: JSON.stringify({ digest }),
      })
    ).status,
    200
  );
  assert.equal(
    (
      await nativeFetch(`${baseUrl}/${subId}/verify`, {
        method: "POST",
        headers: ownerHeaders,
        body: JSON.stringify({ digest, command: "node --test math.test.mjs" }),
      })
    ).status,
    409
  );

  // Second clean subagent verifies with passed=true and persists verification onto GET preview.
  broken = false;
  const spawnedOk = await coord.executeTool("invoke_subagent", {
    TypeName: "implementer",
    Role: "Math Fix Implementer",
    Prompt: "Fix math.mjs",
  });
  await coord.waitForPendingWakeup();
  const okSubId = JSON.parse(spawnedOk.content).conversationId as string;
  const okInit = (await (
    await nativeFetch(`${baseUrl}/${okSubId}`, { headers: ownerHeaders })
  ).json()) as { patch: { digest: string } };
  const okVerify = await nativeFetch(`${baseUrl}/${okSubId}/verify`, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({ digest: okInit.patch.digest, command: "node --test math.test.mjs" }),
  });
  assert.equal(okVerify.status, 200);
  const okJson = (await okVerify.json()) as {
    verification: { passed: boolean; exitCode: number };
  };
  assert.equal(okJson.verification.passed, true);
  assert.equal(okJson.verification.exitCode, 0);

  const reloaded = (await (
    await nativeFetch(`${baseUrl}/${okSubId}`, { headers: ownerHeaders })
  ).json()) as { patch: { verification?: { passed: boolean; exitCode: number } } };
  assert.equal(reloaded.patch.verification?.passed, true);
  assert.equal(reloaded.patch.verification?.exitCode, 0);

  // Per-file and patch-level review comments validate schema/ownership and persist across GET + re-export.
  const { CommentSubagentPatchRequestSchema } = await import("@charan-interiors/contracts");
  assert.equal(
    CommentSubagentPatchRequestSchema.safeParse({ digest: okInit.patch.digest, body: "   " })
      .success,
    false
  );
  assert.equal(
    (
      await nativeFetch(`${baseUrl}/${okSubId}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ digest: okInit.patch.digest, body: "hi" }),
      })
    ).status,
    401
  );
  assert.equal(
    (
      await nativeFetch(`${baseUrl}/${okSubId}/comments`, {
        method: "POST",
        headers: {
          Authorization: "Bearer test-access-token:other-user",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ digest: okInit.patch.digest, body: "hi" }),
      })
    ).status,
    404
  );
  assert.equal(
    (
      await nativeFetch(`${baseUrl}/${okSubId}/comments`, {
        method: "POST",
        headers: ownerHeaders,
        body: JSON.stringify({
          digest: okInit.patch.digest,
          body: "Check unknown path",
          filePath: "nonexistent.mjs",
        }),
      })
    ).status,
    400
  );
  assert.equal(
    (
      await nativeFetch(`${baseUrl}/${okSubId}/comments`, {
        method: "POST",
        headers: ownerHeaders,
        body: JSON.stringify({ digest: "f".repeat(64), body: "stale digest" }),
      })
    ).status,
    409
  );
  const fileCommentRes = await nativeFetch(`${baseUrl}/${okSubId}/comments`, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({
      digest: okInit.patch.digest,
      body: "Clean up " + "addition here.",
      filePath: "math.mjs",
    }),
  });
  assert.equal(fileCommentRes.status, 200);
  const patchCommentRes = await nativeFetch(`${baseUrl}/${okSubId}/comments`, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({
      digest: okInit.patch.digest,
      body: "Ready after tests.",
    }),
  });
  assert.equal(patchCommentRes.status, 200);

  await coord.executeTool("manage_subagents", { Action: "preview" });
  const reloadedWithComments = (await (
    await nativeFetch(`${baseUrl}/${okSubId}`, { headers: ownerHeaders })
  ).json()) as {
    patch: { comments?: Array<{ body: string; filePath?: string }> };
  };
  assert.deepEqual(
    reloadedWithComments.patch.comments?.map((c) => [c.filePath ?? null, c.body]),
    [
      ["math.mjs", "Clean up addition here."],
      [null, "Ready after tests."],
    ]
  );

  // Apply, check rollback auth/schema/conflicts, then roll back via HTTP route and persist rolledBack state.
  const { RollbackSubagentPatchRequestSchema } = await import("@charan-interiors/contracts");
  assert.equal(RollbackSubagentPatchRequestSchema.safeParse({ digest: "bad" }).success, false);
  assert.equal(
    RollbackSubagentPatchRequestSchema.safeParse({ digest: okInit.patch.digest, files: [] })
      .success,
    false
  );

  // Before apply: rollback fails with 409 (no applied files).
  assert.equal(
    (
      await nativeFetch(`${baseUrl}/${okSubId}/rollback`, {
        method: "POST",
        headers: ownerHeaders,
        body: JSON.stringify({ digest: okInit.patch.digest }),
      })
    ).status,
    409
  );

  assert.equal(
    (
      await nativeFetch(`${baseUrl}/${okSubId}/apply`, {
        method: "POST",
        headers: ownerHeaders,
        body: JSON.stringify({ digest: okInit.patch.digest }),
      })
    ).status,
    200
  );
  assert.equal(
    await fs.readFile(path.join(dirs.workspaceDir, "math.mjs"), "utf8"),
    "export const sum = (a, b) => a + b + 0;\n"
  );

  assert.equal(
    (await nativeFetch(`${baseUrl}/${okSubId}/rollback`, { method: "POST" })).status,
    401
  );
  assert.equal(
    (
      await nativeFetch(`${baseUrl}/${okSubId}/rollback`, {
        method: "POST",
        headers: {
          Authorization: "Bearer test-access-token:other-user",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ digest: okInit.patch.digest }),
      })
    ).status,
    404
  );
  assert.equal(
    (
      await nativeFetch(`${baseUrl}/${okSubId}/rollback`, {
        method: "POST",
        headers: ownerHeaders,
        body: JSON.stringify({ digest: "bad" }),
      })
    ).status,
    400
  );
  assert.equal(
    (
      await nativeFetch(`${baseUrl}/${okSubId}/rollback`, {
        method: "POST",
        headers: ownerHeaders,
        body: JSON.stringify({ digest: "f".repeat(64) }),
      })
    ).status,
    409
  );

  // Conflict check on rollback when parent changed after apply.
  await fs.writeFile(path.join(dirs.workspaceDir, "math.mjs"), "export const sum = () => 7;\n");
  const rbConflict = await nativeFetch(`${baseUrl}/${okSubId}/rollback`, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({ digest: okInit.patch.digest }),
  });
  assert.equal(rbConflict.status, 409);
  assert.deepEqual(((await rbConflict.json()) as { conflicts?: string[] }).conflicts, ["math.mjs"]);

  await fs.writeFile(
    path.join(dirs.workspaceDir, "math.mjs"),
    "export const sum = (a, b) => a + b + 0;\n"
  );
  const rbOk = await nativeFetch(`${baseUrl}/${okSubId}/rollback`, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({ digest: okInit.patch.digest }),
  });
  assert.equal(rbOk.status, 200);
  const rbJson = (await rbOk.json()) as {
    restoredFiles: string[];
    patch: { applied: boolean; rolledBack?: boolean };
  };
  assert.deepEqual(rbJson.restoredFiles, ["math.mjs"]);
  assert.equal(rbJson.patch.applied, false);
  assert.equal(rbJson.patch.rolledBack, true);
  assert.equal(
    await fs.readFile(path.join(dirs.workspaceDir, "math.mjs"), "utf8"),
    "export const sum = (a, b) => a + b;\n"
  );

  const afterRb = (await (
    await nativeFetch(`${baseUrl}/${okSubId}`, { headers: ownerHeaders })
  ).json()) as { patch: { rolledBack?: boolean; rollbackFiles?: string[] } };
  assert.equal(afterRb.patch.rolledBack, true);
  assert.equal(afterRb.patch.rollbackFiles, undefined);

  // Even a partially applied patch whose remainder is rejected can still have its applied file rolled back.
  await fs.writeFile(path.join(workspaceDir, "x1.mjs"), "export const x1 = 1;\n");
  await fs.writeFile(path.join(workspaceDir, "x2.mjs"), "export const x2 = 1;\n");
  const { coordinator: pCoord, id: pId } = await implement(async (run) => {
    await run("Write", { path: "x1.mjs", content: "export const x1 = 2;\n" });
    await run("Write", { path: "x2.mjs", content: "export const x2 = 2;\n" });
  });
  t.after(() => pCoord.dispose());
  const pDigest = (
    (await call(handleGetSubagentPatch, { subagentId: pId })).body["patch"] as { digest: string }
  ).digest;
  assert.equal(
    (
      await call(
        handleApplySubagentPatch,
        { subagentId: pId },
        { digest: pDigest, files: ["x1.mjs"] }
      )
    ).statusCode,
    200
  );
  assert.equal(
    (await call(handleRejectSubagentPatch, { subagentId: pId }, { digest: pDigest })).statusCode,
    200
  );
  const rbAfterReject = await pCoord.rollbackSubagentPatch(pId, {
    approvedByUser: true,
    expectedDigest: pDigest,
  });
  assert.equal(rbAfterReject.rolledBack, true);
  assert.equal(rbAfterReject.preview?.rejected, true);
  assert.equal(rbAfterReject.preview?.rolledBack, true);
  assert.equal(
    await fs.readFile(path.join(workspaceDir, "x1.mjs"), "utf8"),
    "export const x1 = 1;\n"
  );
});

test("request-revision hands a version back to the child and the next export becomes version 2", async (t) => {
  await fs.mkdir(workspaceDir, { recursive: true });
  await fs.writeFile(path.join(workspaceDir, "v.ts"), "export const v = 1;\n");
  let turn = 0;
  const { coordinator, id } = await implement(async (run) => {
    turn += 1;
    await run("Write", { path: "v.ts", content: `export const v = ${turn + 1};\n` });
  });
  t.after(() => coordinator.dispose());
  const first = (await call(handleGetSubagentPatch, { subagentId: id })).body["patch"] as {
    digest: string;
    version?: number;
    history?: unknown[];
  };
  assert.equal(first.version, 1);
  assert.equal(first.history, undefined);

  // Validation, ownership and digest checks come before any state change.
  assert.equal(
    (
      await call(
        handleRequestSubagentPatchRevision,
        { subagentId: id },
        { digest: first.digest, note: "x" },
        "intruder"
      )
    ).statusCode,
    404
  );
  const stale = await call(
    handleRequestSubagentPatchRevision,
    { subagentId: id },
    { digest: "f".repeat(64), note: "Use a constant" }
  );
  assert.equal(stale.statusCode, 409);

  const requested = await call(
    handleRequestSubagentPatchRevision,
    { subagentId: id },
    { digest: first.digest, note: "Use a named constant" }
  );
  assert.equal(requested.statusCode, 200);
  const patch = requested.body["patch"] as {
    revisionRequest?: { note: string };
    comments?: Array<{ body: string }>;
    changedFiles: Array<{ diff?: string }>;
  };
  assert.equal(patch.revisionRequest?.note, "Use a named constant");
  assert.match(patch.comments?.at(-1)?.body ?? "", /^Revision requested: Use a named constant$/);
  assert.equal(patch.changedFiles[0]?.diff, undefined);
  assert.doesNotMatch(
    JSON.stringify(requested.body),
    new RegExp(sandboxBaseDir.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  );

  // While the revision is outstanding the child is not awaiting the user's approval.
  const stored = await readSubagentPatchPreview(sandboxBaseDir, id);
  assert.ok(stored);
  assert.equal(pendingPatchReview(stored), null);
  const { revisionRequest: _revision, ...withoutRevision } = stored;
  assert.ok(pendingPatchReview(withoutRevision));

  // The child's next turn exports a different patch: version 2 with version 1 summarized.
  const resumed = await coordinator.executeTool("send_message", {
    Recipient: id,
    Message: "Use a named constant",
  });
  assert.notEqual(resumed.isError, true);
  await coordinator.waitForPendingWakeup();
  const second = (await call(handleGetSubagentPatch, { subagentId: id })).body["patch"] as {
    digest: string;
    version?: number;
    revisionRequest?: unknown;
    history?: Array<{
      version: number;
      digest: string;
      outcome: string;
      commentsCount: number;
      revisionRequest?: { note: string };
      files: Array<{ path: string; newSha256?: string }>;
    }>;
  };
  assert.notEqual(second.digest, first.digest);
  assert.equal(second.version, 2);
  assert.equal(second.revisionRequest, undefined);
  assert.equal(second.history?.length, 1);
  assert.deepEqual(
    {
      version: second.history?.[0]?.version,
      digest: second.history?.[0]?.digest,
      outcome: second.history?.[0]?.outcome,
      note: second.history?.[0]?.revisionRequest?.note,
      path: second.history?.[0]?.files[0]?.path,
    },
    {
      version: 1,
      digest: first.digest,
      outcome: "revision_requested",
      note: "Use a named constant",
      path: "v.ts",
    }
  );
  assert.match(second.history?.[0]?.files[0]?.newSha256 ?? "", /^[a-f0-9]{64}$/);

  // Applied versions cannot be sent back.
  assert.equal(
    (await call(handleApplySubagentPatch, { subagentId: id }, { digest: second.digest }))
      .statusCode,
    200
  );
  const late = await call(
    handleRequestSubagentPatchRevision,
    { subagentId: id },
    { digest: second.digest, note: "Too late" }
  );
  assert.equal(late.statusCode, 409);
  assert.match(String(late.body["error"]), /Applied changes/);
});
