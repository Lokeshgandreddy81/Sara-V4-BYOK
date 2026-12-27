import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { ChatPermissionRequest } from "@charan-interiors/contracts";
import { openChatDatabase } from "../../../platform/database/chatDatabase.js";
import { initSandbox } from "../../../platform/sandbox/sandboxManager.js";
import { executeSandboxTool } from "../../skills/application/sandboxTools.js";
import { setSkillRepository } from "../../skills/application/skillRepositoryProvider.js";
import { SkillRepository } from "../../skills/repositories/skillRepository.js";
import { SubagentRunRepository } from "../repositories/subagentRunRepository.js";
import { processChat } from "./chat.service.js";
import { createSubagentToolCoordinator } from "./subagentExecutor.js";
import {
  formatUnifiedDiff,
  readSubagentPatchPreview,
  type SubagentPatchPreview,
} from "./subagentPatchPreview.js";
import {
  AUTO_PERMISSION_RULES,
  createRunPermissionCoordinator,
  type RunPermissionCoordinator,
} from "./toolPermissionGate.js";
import { alsoServingResponsesApi } from "../providers/openAiResponsesMock.js";

const gitEnv = {
  ...process.env,
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
};
const git = (dir: string, ...args: string[]) =>
  execFileSync("git", ["-C", dir, ...args], { env: gitEnv, encoding: "utf8" }).trim();

function askingUser(
  runId: string,
  rules: {
    rules?: typeof AUTO_PERMISSION_RULES;
    approvePatch?: (req: ChatPermissionRequest) => boolean;
  } = {}
) {
  const asked: ChatPermissionRequest[] = [];
  const holder: { coordinator?: RunPermissionCoordinator } = {};
  const coordinator = createRunPermissionCoordinator({
    runId,
    ownerId: "user-impl",
    ...(rules.rules ? { rules: rules.rules } : {}),
    onAskPermission: (request) => {
      asked.push(request);
      const approved =
        request.title === "Apply previewed patch" ? (rules.approvePatch?.(request) ?? false) : true;
      setImmediate(() =>
        holder.coordinator!.resolvePermissionDecision({
          permissionId: request.id,
          approved,
        })
      );
    },
  });
  holder.coordinator = coordinator;
  return { coordinator, asked };
}

async function createImplementerHarness(
  t: { after: (fn: () => Promise<void>) => void },
  options: {
    permissionCoordinator?: RunPermissionCoordinator | undefined;
    seedFiles?: Record<string, string>;
    initGit?: boolean;
    dirtyAfterCommit?: Record<string, string>;
    runScript: (helpers: {
      call: (
        tool: string,
        input?: Record<string, unknown>
      ) => Promise<{ content: string; isError?: boolean } | undefined>;
      workspaceDir: string | undefined;
      tools: string[];
    }) => Promise<string>;
  }
) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "implementer-spec-"));
  const parentWorkspace = path.join(base, "workspace");
  const skillsMountDir = path.join(base, "mnt", "skills");
  const attachmentsDir = path.join(base, "attachments");
  await fs.mkdir(parentWorkspace, { recursive: true });
  await fs.mkdir(skillsMountDir, { recursive: true });
  await fs.mkdir(attachmentsDir, { recursive: true });

  for (const [rel, body] of Object.entries(options.seedFiles ?? {})) {
    const full = path.join(parentWorkspace, rel);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, body, "utf8");
  }
  let head: string | undefined;
  if (options.initGit) {
    git(parentWorkspace, "init", "-q");
    git(parentWorkspace, "add", ".");
    git(parentWorkspace, "commit", "-q", "-m", "initial");
    head = git(parentWorkspace, "rev-parse", "HEAD");
    for (const [rel, body] of Object.entries(options.dirtyAfterCommit ?? {})) {
      const full = path.join(parentWorkspace, rel);
      await fs.mkdir(path.dirname(full), { recursive: true });
      await fs.writeFile(full, body, "utf8");
    }
  }

  const launchedTools: string[][] = [];
  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-5-5",
    providerId: "anthropic",
    conversationId: "conv-impl",
    apiKey: "sk-ant-test",
    sandboxBaseDir: base,
    parentWorkspaceDir: parentWorkspace,
    baseSubagentTools: [],
    writeTools: [{ name: "SendUserFile" }],
    permissionCoordinator: options.permissionCoordinator,
    executeSandboxTool: (name, input, ctx) =>
      executeSandboxTool(
        name,
        input,
        ctx?.conversationId ?? "conv-impl",
        {
          baseDir: base,
          workspaceDir: ctx?.workspaceDir ?? parentWorkspace,
          skillsMountDir,
          attachmentsDir,
        },
        undefined,
        "user-impl",
        null,
        ctx?.signal
      ),
    runToolLoop: async ({ tools, workspaceDir, executeCustomTool }) => {
      const toolNames = (tools as Array<{ name: string }>).map((tool) => tool.name);
      launchedTools.push(toolNames);
      const finalText = await options.runScript({
        call: async (tool, input = {}) => executeCustomTool?.(tool, input),
        workspaceDir,
        tools: toolNames,
      });
      return { finalText };
    },
  });

  t.after(async () => {
    await coordinator.dispose();
    options.permissionCoordinator?.dispose();
    await fs.rm(base, { recursive: true, force: true });
  });

  return { base, parentWorkspace, head, launchedTools, coordinator };
}

test("implementer writes only in isolated snapshot, exports preview with diffs/exit codes, and applies only after user review", async (t) => {
  let allowApply = false;
  const { coordinator: permissions, asked } = askingUser("run-impl-ask", {
    approvePatch: () => allowApply,
  });

  const { base, parentWorkspace, head, launchedTools, coordinator } =
    await createImplementerHarness(t, {
      permissionCoordinator: permissions,
      seedFiles: {
        "src/app.ts": "export const greet = () => 'hello';\n",
        "obsolete.txt": "remove me\n",
      },
      initGit: true,
      dirtyAfterCommit: { "notes.txt": "local scratch\n" },
      runScript: async ({ call, workspaceDir }) => {
        assert.ok(workspaceDir && workspaceDir !== parentWorkspace);
        const readRes = await call("read_file", { path: "src/app.ts" });
        assert.match(readRes?.content ?? "", /hello/);
        const editRes = await call("Edit", {
          path: "src/app.ts",
          oldString: "'hello'",
          newString: "'hello world'",
        });
        assert.equal(Boolean(editRes?.isError), false);
        const writeRes = await call("Write", {
          path: "src/helper.ts",
          content: "export const ok = true;\n",
        });
        assert.equal(Boolean(writeRes?.isError), false);
        const rmRes = await call("Bash", { command: "rm obsolete.txt && echo removed" });
        assert.equal(Boolean(rmRes?.isError), false);
        const testRes = await call("Bash", { command: "node -e 'process.exit(2)'" });
        assert.equal(testRes?.isError, true);
        // SendUserFile stays excluded even though writeTools offered it.
        const sendRes = await call("SendUserFile", { path: "src/helper.ts" });
        assert.equal(sendRes?.isError, true);
        return "Edited src/app.ts, added src/helper.ts, removed obsolete.txt.";
      },
    });

  // Capabilities reflect isolated preview-gated write/command access without SendUserFile.
  const { types } = JSON.parse(
    (await coordinator.executeTool("manage_subagents", { Action: "types" })).content
  ) as { types: Array<{ typeName: string; capabilities: Record<string, unknown> }> };
  const implCaps = types.find((entry) => entry.typeName === "implementer")!.capabilities;
  assert.equal(implCaps["workspace"], "isolated-preview");
  assert.equal(implCaps["canWriteFiles"], true);
  assert.equal(implCaps["canRunCommands"], true);
  assert.equal(implCaps["changesApplied"], "after-review");
  assert.equal((implCaps["tools"] as string[]).includes("SendUserFile"), false);

  // Omitting Workspace defaults to snapshot (never inherit).
  const started = JSON.parse(
    (
      await coordinator.executeTool("invoke_subagent", {
        TypeName: "implementer",
        Role: "Feature implementer",
        Prompt: "Update greeting and add helper.",
      })
    ).content
  ) as { conversationId: string; workspace: string };
  assert.equal(started.workspace, "snapshot");

  const wakeup = await coordinator.waitForPendingWakeup();
  assert.ok(wakeup && wakeup.length === 1);
  assert.match(wakeup[0]!, /\[PATCH_PREVIEW\]/);
  assert.doesNotMatch(wakeup[0]!, new RegExp(base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));

  // Check exact tool list delivered to implementer.
  assert.equal(launchedTools[0]!.includes("Write"), true);
  assert.equal(launchedTools[0]!.includes("Edit"), true);
  assert.equal(launchedTools[0]!.includes("Bash"), true);
  assert.equal(launchedTools[0]!.includes("SendUserFile"), false);

  // Parent workspace is completely untouched before review/apply.
  assert.equal(
    await fs.readFile(path.join(parentWorkspace, "src/app.ts"), "utf8"),
    "export const greet = () => 'hello';\n"
  );
  await assert.rejects(() => fs.stat(path.join(parentWorkspace, "src/helper.ts")));
  assert.equal(
    await fs.readFile(path.join(parentWorkspace, "obsolete.txt"), "utf8"),
    "remove me\n"
  );

  // Preview exposes base revision, diffs, command runs with exact exit codes, and no basePath.
  const previewRes = JSON.parse(
    (await coordinator.executeTool("manage_subagents", { Action: "preview" })).content
  ) as { previews: SubagentPatchPreview[] };
  assert.equal(previewRes.previews.length, 1);
  const preview = previewRes.previews[0]!;
  assert.equal(preview.applied, false);
  assert.equal(preview.provenance.baseRevision, head);
  assert.equal("basePath" in preview.provenance, false);
  assert.deepEqual(
    preview.changedFiles.map((file) => [file.path, file.status]),
    [
      ["src/app.ts", "modified"],
      ["src/helper.ts", "added"],
      ["obsolete.txt", "deleted"],
    ]
  );
  assert.match(preview.changedFiles[0]!.diff, /^-export const greet = \(\) => 'hello';/m);
  assert.match(preview.changedFiles[0]!.diff, /^\+export const greet = \(\) => 'hello world';/m);
  assert.deepEqual(
    preview.commandRuns.map((run) => [run.command, run.exitCode]),
    [
      ["rm obsolete.txt && echo removed", 0],
      ["node -e 'process.exit(2)'", 2],
    ]
  );

  // Export on disk matches F22 subagent-exports/<id> and includes preview.json + base/.
  const diskPreview = await readSubagentPatchPreview(base, started.conversationId);
  assert.equal(diskPreview?.digest, preview.digest);
  assert.equal(
    await fs.readFile(path.join(base, preview.exportPath, "base", "src", "app.ts"), "utf8"),
    "export const greet = () => 'hello';\n"
  );

  // Declining user review refuses apply and leaves parent workspace untouched.
  allowApply = false;
  const declined = await coordinator.executeTool("manage_subagents", {
    Action: "apply",
    ConversationIds: [started.conversationId],
  });
  assert.equal(declined.isError, true);
  assert.match(declined.content, /User declined permission/);
  assert.equal(
    await fs.readFile(path.join(parentWorkspace, "src/app.ts"), "utf8"),
    "export const greet = () => 'hello';\n"
  );

  // Approving user review applies the patch to parent workspace.
  allowApply = true;
  const approved = await coordinator.executeTool("manage_subagents", {
    Action: "apply",
    ConversationIds: [started.conversationId],
  });
  assert.equal(approved.isError, undefined);
  const appliedPayload = JSON.parse(approved.content) as {
    applied: boolean;
    appliedFiles: string[];
    deletedFiles: string[];
  };
  assert.equal(appliedPayload.applied, true);
  assert.deepEqual(appliedPayload.appliedFiles, ["src/app.ts", "src/helper.ts"]);
  assert.deepEqual(appliedPayload.deletedFiles, ["obsolete.txt"]);
  assert.equal(
    await fs.readFile(path.join(parentWorkspace, "src/app.ts"), "utf8"),
    "export const greet = () => 'hello world';\n"
  );
  assert.equal(
    await fs.readFile(path.join(parentWorkspace, "src/helper.ts"), "utf8"),
    "export const ok = true;\n"
  );
  await assert.rejects(() => fs.stat(path.join(parentWorkspace, "obsolete.txt")));
  assert.equal(
    await fs.readFile(path.join(parentWorkspace, "notes.txt"), "utf8"),
    "local scratch\n"
  );

  const applyPrompts = asked.filter((req) => req.title === "Apply previewed patch");
  assert.equal(applyPrompts.length, 2);
  assert.match(applyPrompts[0]!.summary, /2 changed, 1 deleted/);
  assert.match(applyPrompts[0]!.summary, /exit=2/);

  // Re-applying an already-applied patch is rejected.
  const reapply = await coordinator.executeTool("manage_subagents", {
    Action: "apply",
    ConversationIds: [started.conversationId],
  });
  assert.equal(reapply.isError, true);
  assert.match(reapply.content, /already been applied/);
});

test("implementer refuses inherit mode, blocks type-switch bypass, and never auto-applies in Auto mode", async (t) => {
  const autoPermissions = createRunPermissionCoordinator({
    runId: "run-impl-auto",
    ownerId: "user-impl",
    rules: AUTO_PERMISSION_RULES,
  });

  const { base, parentWorkspace, coordinator } = await createImplementerHarness(t, {
    permissionCoordinator: autoPermissions,
    seedFiles: { "index.ts": "export const v = 1;\n" },
    runScript: async ({ call }) => {
      await call("Write", { path: "index.ts", content: "export const v = 2;\n" });
      return "Updated index.ts to v=2.";
    },
  });

  // Explicit inherit workspace is refused.
  const inheritRefused = await coordinator.executeTool("invoke_subagent", {
    TypeName: "implementer",
    Role: "Unsafe writer",
    Workspace: "inherit",
    Prompt: "Edit index.ts directly.",
  });
  assert.equal(inheritRefused.isError, true);
  assert.match(inheritRefused.content, /never 'inherit'/);

  // Starting an inherit research agent and switching it to implementer via send_message is refused.
  const readerStarted = JSON.parse(
    (
      await coordinator.executeTool("invoke_subagent", {
        TypeName: "research",
        Role: "Analyst",
        Prompt: "Summarize.",
      })
    ).content
  ) as { conversationId: string };
  await coordinator.waitForPendingWakeup();
  const switchRefused = await coordinator.executeTool("send_message", {
    Recipient: readerStarted.conversationId,
    TypeName: "implementer",
    Message: "Now edit index.ts",
  });
  assert.equal(switchRefused.isError, true);
  assert.match(switchRefused.content, /Cannot switch an 'inherit' subagent to 'implementer'/);

  // Implementer succeeds in Auto mode inside its isolated workspace and exports preview.
  const implStarted = JSON.parse(
    (
      await coordinator.executeTool("invoke_subagent", {
        TypeName: "implementer",
        Role: "Auto implementer",
        Prompt: "Bump v to 2.",
      })
    ).content
  ) as { conversationId: string };
  await coordinator.waitForPendingWakeup();

  // Parent workspace remains untouched!
  assert.equal(
    await fs.readFile(path.join(parentWorkspace, "index.ts"), "utf8"),
    "export const v = 1;\n"
  );

  // Auto mode cannot auto-apply via manage_subagents without user approval.
  const autoApplyRefused = await coordinator.executeTool("manage_subagents", {
    Action: "apply",
    ConversationIds: [implStarted.conversationId],
  });
  assert.equal(autoApplyRefused.isError, true);
  assert.match(autoApplyRefused.content, /requires explicit user review/);
  assert.equal(
    await fs.readFile(path.join(parentWorkspace, "index.ts"), "utf8"),
    "export const v = 1;\n"
  );

  // Direct host apply without approval is refused; after dispose + explicit approval it applies.
  const unapprovedHost = await coordinator.applySubagentPatch(implStarted.conversationId, {
    approvedByUser: false,
  });
  assert.equal(unapprovedHost.applied, false);

  await coordinator.dispose();
  assert.ok(await readSubagentPatchPreview(base, implStarted.conversationId));

  const approvedAfterDispose = await coordinator.applySubagentPatch(implStarted.conversationId, {
    approvedByUser: true,
  });
  assert.equal(approvedAfterDispose.applied, true);
  assert.equal(
    await fs.readFile(path.join(parentWorkspace, "index.ts"), "utf8"),
    "export const v = 2;\n"
  );
});

test("implementer supports worktree conflicts, empty workspaces, and alwaysAsk even with AUTO_PERMISSION_RULES", async (t) => {
  let askCount = 0;
  const { coordinator: interactiveAuto } = askingUser("run-impl-auto-ask", {
    rules: AUTO_PERMISSION_RULES,
    approvePatch: () => {
      askCount += 1;
      return false;
    },
  });

  const { parentWorkspace, head, coordinator } = await createImplementerHarness(t, {
    permissionCoordinator: interactiveAuto,
    seedFiles: { "clean.ts": "export const n = 1;\n" },
    initGit: true,
    dirtyAfterCommit: { "dirty.txt": "keep uncommitted\n" },
    runScript: async ({ call }) => {
      await call("Write", { path: "clean.ts", content: "export const n = 2;\n" });
      return "Updated clean.ts in worktree.";
    },
  });

  const started = JSON.parse(
    (
      await coordinator.executeTool("invoke_subagent", {
        TypeName: "implementer",
        Role: "Worktree implementer",
        Workspace: "worktree",
        Prompt: "Update clean.ts.",
      })
    ).content
  ) as { conversationId: string; workspace: string };
  assert.equal(started.workspace, "worktree");
  await coordinator.waitForPendingWakeup();
  assert.equal(coordinator.getPatchPreview(started.conversationId)?.provenance.baseRevision, head);

  // Even with AUTO_PERMISSION_RULES + interactive handler, apply still asks the user (alwaysAsk).
  const declined = await coordinator.executeTool("manage_subagents", {
    Action: "apply",
    ConversationIds: [started.conversationId],
  });
  assert.equal(declined.isError, true);
  assert.equal(askCount, 1);

  // If parent modified clean.ts concurrently, conflict detection aborts cleanly without overwriting.
  await fs.writeFile(path.join(parentWorkspace, "clean.ts"), "export const n = 999;\n", "utf8");
  const conflict = await coordinator.applySubagentPatch(started.conversationId, {
    approvedByUser: true,
  });
  assert.equal(conflict.applied, false);
  assert.deepEqual(conflict.conflicts, ["clean.ts"]);
  assert.equal(
    await fs.readFile(path.join(parentWorkspace, "clean.ts"), "utf8"),
    "export const n = 999;\n"
  );
  assert.equal(
    await fs.readFile(path.join(parentWorkspace, "dirty.txt"), "utf8"),
    "keep uncommitted\n"
  );
});

test("implementer starts cleanly in an empty workspace and works end-to-end through processChat", async (t) => {
  const db = openChatDatabase(":memory:");
  setSkillRepository(new SkillRepository(db));
  const previousBaseDir = process.env["SANDBOX_BASE_DIR"];
  const sandboxRoot = await fs.mkdtemp(path.join(os.tmpdir(), "impl-chat-"));
  process.env["SANDBOX_BASE_DIR"] = sandboxRoot;

  let leadCalls = 0;
  let implCalls = 0;
  contextCleanup(t, async () => {
    setSkillRepository(null);
    db.close();
    await fs.rm(sandboxRoot, { recursive: true, force: true });
    if (previousBaseDir === undefined) delete process.env["SANDBOX_BASE_DIR"];
    else process.env["SANDBOX_BASE_DIR"] = previousBaseDir;
  });

  t.mock.method(
    globalThis,
    "fetch",
    alsoServingResponsesApi(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        messages?: Array<{ role?: string; content?: unknown }>;
      };
      const system = JSON.stringify(body.messages?.find((m) => m.role === "system") ?? "");
      const reply = (message: Record<string, unknown>, finish = "stop") =>
        Response.json({ choices: [{ message, finish_reason: finish }] });

      if (system.includes("isolated implementation specialist")) {
        implCalls += 1;
        if (implCalls === 1) {
          return reply(
            {
              content: "",
              tool_calls: [
                {
                  id: "call_write",
                  type: "function",
                  function: {
                    name: "Write",
                    arguments: JSON.stringify({
                      path: "created.txt",
                      content: "from implementer\n",
                    }),
                  },
                },
                {
                  id: "call_bash",
                  type: "function",
                  function: {
                    name: "Bash",
                    arguments: JSON.stringify({ command: "test -f created.txt && echo ok" }),
                  },
                },
              ],
            },
            "tool_calls"
          );
        }
        return reply({ content: "Created created.txt and verified with test -f." });
      }

      leadCalls += 1;
      if (leadCalls === 1) {
        return reply(
          {
            content: "",
            tool_calls: [
              {
                id: "call_impl",
                type: "function",
                function: {
                  name: "invoke_subagent",
                  arguments: JSON.stringify({
                    TypeName: "implementer",
                    Role: "Code implementer",
                    Prompt: "Create created.txt in the workspace.",
                  }),
                },
              },
            ],
          },
          "tool_calls"
        );
      }
      return reply({ content: "Implementer finished and left patch preview for review." });
    })
  );

  const convId = "conv-impl-chat";
  const paths = initSandbox(convId);
  const result = await processChat(
    {
      model: "gpt-6.2-sol",
      conversationId: convId,
      swarmMode: "auto",
      messages: [{ role: "user", content: "Create created.txt safely." }],
    },
    {
      userId: "user-impl",
      permissionMode: "auto",
      injectedApiKey: "fixture-openai-key",
      subagentPersistence: {
        repository: new SubagentRunRepository(db),
        userId: "user-impl",
        conversationId: convId,
      },
    }
  );

  assert.equal(result.swarmState?.agents[0]?.name, "Code implementer");
  // Parent sandbox workspace must still be empty because changes are preview-gated!
  await assert.rejects(() => fs.stat(path.join(paths.workspaceDir, "created.txt")));

  const exportsDir = path.join(paths.baseDir, "subagent-exports");
  const exportIds = await fs.readdir(exportsDir);
  assert.equal(exportIds.length, 1);
  const exportedPreview = await readSubagentPatchPreview(paths.baseDir, exportIds[0]!);
  assert.ok(exportedPreview);
  assert.equal(exportedPreview.applied, false);
  assert.deepEqual(
    exportedPreview.changedFiles.map((file) => [file.path, file.status]),
    [["created.txt", "added"]]
  );
  assert.deepEqual(
    exportedPreview.commandRuns.map((run) => [run.command, run.exitCode]),
    [["test -f created.txt && echo ok", 0]]
  );
});

test("formatUnifiedDiff handles added, modified, deleted, and binary files", () => {
  const added = formatUnifiedDiff("new.txt", null, Buffer.from("a\nb\n"));
  assert.equal(added.binary, false);
  assert.match(added.diff, /^--- \/dev\/null\n\+\+\+ b\/new\.txt\n@@ -0,0 \+1,2 @@\n\+a\n\+b$/);

  const modified = formatUnifiedDiff(
    "f.txt",
    Buffer.from("one\ntwo\n"),
    Buffer.from("one\nthree\n")
  );
  assert.match(modified.diff, /-two\n\+three/);

  const deleted = formatUnifiedDiff("old.txt", Buffer.from("gone\n"), null);
  assert.match(deleted.diff, /^--- a\/old\.txt\n\+\+\+ \/dev\/null\n@@ -1,1 \+0,0 @@\n-gone$/);

  const binary = formatUnifiedDiff(
    "img.png",
    Buffer.from([0x89, 0x50, 0x00, 0x01]),
    Buffer.from([0x89, 0x50, 0x00, 0x02])
  );
  assert.equal(binary.binary, true);
  assert.match(binary.diff, /Binary file img\.png/);
});

function contextCleanup(t: { after: (fn: () => Promise<void>) => void }, fn: () => Promise<void>) {
  t.after(fn);
}

test("a patch that changes while its approval is pending is refused, not applied", async (t) => {
  const holder: {
    permissions?: RunPermissionCoordinator;
    subagents?: ReturnType<typeof createSubagentToolCoordinator>;
    id?: string;
  } = {};
  let turn = 0;
  holder.permissions = createRunPermissionCoordinator({
    runId: "run-impl-race",
    ownerId: "user-impl",
    onAskPermission: (request) => {
      if (request.title !== "Apply previewed patch") {
        setImmediate(() =>
          holder.permissions!.resolvePermissionDecision({
            permissionId: request.id,
            approved: true,
          })
        );
        return;
      }
      // While the user is still looking at v1, the implementer resumes and writes v2.
      void (async () => {
        await holder.subagents!.executeTool("send_message", {
          Recipient: holder.id,
          Message: "One more change.",
        });
        await holder.subagents!.waitForPendingWakeup();
        holder.permissions!.resolvePermissionDecision({ permissionId: request.id, approved: true });
      })();
    },
  });
  const { parentWorkspace, coordinator } = await createImplementerHarness(t, {
    permissionCoordinator: holder.permissions,
    seedFiles: { "a.ts": "export const v = 0;\n" },
    runScript: async ({ call }) => {
      turn += 1;
      await call("Write", { path: "a.ts", content: `export const v = ${turn};\n` });
      return `wrote v${turn}`;
    },
  });
  holder.subagents = coordinator;
  const started = JSON.parse(
    (
      await coordinator.executeTool("invoke_subagent", {
        TypeName: "implementer",
        Role: "Implementer",
        Prompt: "Bump v.",
      })
    ).content
  ) as { conversationId: string };
  holder.id = started.conversationId;
  await coordinator.waitForPendingWakeup();

  const result = await coordinator.executeTool("manage_subagents", {
    Action: "apply",
    ConversationIds: [started.conversationId],
  });
  assert.equal(turn, 2);
  assert.equal(result.isError, true);
  assert.match(result.content, /changed after it was reviewed/);
  assert.equal(
    await fs.readFile(path.join(parentWorkspace, "a.ts"), "utf8"),
    "export const v = 0;\n"
  );

  // The host API refuses a stale digest too, and applies the current one.
  const preview = coordinator.getPatchPreview(started.conversationId)!;
  const stale = await coordinator.applySubagentPatch(started.conversationId, {
    approvedByUser: true,
    expectedDigest: "0".repeat(64),
  });
  assert.equal(stale.applied, false);
  const fresh = await coordinator.applySubagentPatch(started.conversationId, {
    approvedByUser: true,
    expectedDigest: preview.digest,
  });
  assert.equal(fresh.applied, true);
  assert.equal(
    await fs.readFile(path.join(parentWorkspace, "a.ts"), "utf8"),
    "export const v = 2;\n"
  );
});

test("apply refuses exported bytes that differ from the preview and base-less deletions", async (t) => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "implementer-apply-"));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const parent = path.join(base, "workspace");
  const exportDir = path.join(base, "subagent-exports", "sub-1");
  await fs.mkdir(path.join(exportDir, "files"), { recursive: true });
  await fs.mkdir(parent, { recursive: true });
  await fs.writeFile(path.join(parent, "keep.txt"), "user edits\n");
  await fs.writeFile(path.join(exportDir, "files", "new.txt"), "tampered\n");
  const writePreview = (changedFiles: SubagentPatchPreview["changedFiles"]) =>
    fs.writeFile(
      path.join(exportDir, "preview.json"),
      JSON.stringify({
        subagentId: "sub-1",
        role: "Implementer",
        typeName: "implementer",
        exportPath: "subagent-exports/sub-1",
        provenance: { requestedMode: "snapshot", mode: "snapshot" },
        changedFiles,
        commandRuns: [],
        digest: "d",
        exportedAt: 0,
        applied: false,
      })
    );
  const { applySubagentWorkspaceExport } = await import("./subagentPatchPreview.js");
  const apply = () =>
    applySubagentWorkspaceExport({
      sandboxBaseDir: base,
      parentWorkspaceDir: parent,
      subagentConversationId: "sub-1",
      approvedByUser: true,
    });

  await writePreview([{ path: "new.txt", status: "added", diff: "", newSha256: "f".repeat(64) }]);
  const tampered = await apply();
  assert.equal(tampered.applied, false);
  assert.match(tampered.error ?? "", /no longer matches the reviewed preview/);
  await assert.rejects(() => fs.stat(path.join(parent, "new.txt")));

  // No recorded base: the parent's copy may hold edits the implementer never saw.
  await writePreview([{ path: "keep.txt", status: "deleted", diff: "" }]);
  const deletion = await apply();
  assert.equal(deletion.applied, false);
  assert.deepEqual(deletion.conflicts, ["keep.txt"]);
  assert.equal(await fs.readFile(path.join(parent, "keep.txt"), "utf8"), "user edits\n");
});

test("the implementer is refused where its edits would run in a remote sandbox", async (t) => {
  const previous = process.env["VERCEL"];
  process.env["VERCEL"] = "1";
  t.after(() => {
    if (previous === undefined) delete process.env["VERCEL"];
    else process.env["VERCEL"] = previous;
  });
  let launched = false;
  const { base, coordinator } = await createImplementerHarness(t, {
    seedFiles: { "a.ts": "export const v = 0;\n" },
    runScript: async () => {
      launched = true;
      return "unexpected";
    },
  });
  const result = await coordinator.executeTool("invoke_subagent", {
    TypeName: "implementer",
    Role: "Implementer",
    Prompt: "Bump v.",
  });
  assert.equal(result.isError, true);
  assert.match(result.content, /could not be previewed or reviewed/);
  assert.equal(launched, false);
  await assert.rejects(() => fs.stat(path.join(base, "subagents")));
});

test("independent verification catches regressions introduced after the implementer's last test pass", async (t) => {
  let turn = 0;
  const { coordinator: permissions } = askingUser("run-impl-verify-auto");
  const { base, parentWorkspace, coordinator } = await createImplementerHarness(t, {
    permissionCoordinator: permissions,
    seedFiles: {
      ".env": "SECRET_KEY=do_not_copy\n",
      "calc.mjs": "export const add = (a, b) => a + b;\n",
      "calc.test.mjs": [
        'import test from "node:test";',
        'import assert from "node:assert/strict";',
        'import fs from "node:fs";',
        'import { add } from "./calc.mjs";',
        'test("adds two numbers without .env leak", () => {',
        '  assert.equal(fs.existsSync(".env"), false);',
        "  assert.equal(add(2, 3), 5);",
        "});",
      ].join("\n"),
    },
    runScript: async ({ call }) => {
      turn += 1;
      if (turn === 1) {
        const testRes = await call("Bash", { command: "node --test calc.test.mjs" });
        assert.equal(Boolean(testRes?.isError), false);
        // Edit after the test ran: implementer's own commandRuns still says exit=0.
        await call("Write", {
          path: "calc.mjs",
          content: "export const add = (a, b) => a - b;\n",
        });
        return "All tests passed.";
      }
      // Second turn fixes the implementation without re-running Bash; verifier must re-run automatically.
      await call("Write", {
        path: "calc.mjs",
        content: "export const add = (a, b) => a + b;\n",
      });
      return "Restored add.";
    },
  });

  const started = JSON.parse(
    (
      await coordinator.executeTool("invoke_subagent", {
        TypeName: "implementer",
        Role: "Calc implementer",
        Prompt: "Implement calc.mjs cleanly.",
      })
    ).content
  ) as { conversationId: string };

  const wake1 = await coordinator.waitForPendingWakeup();
  assert.ok(wake1 && wake1.length === 1);
  assert.doesNotMatch(wake1[0]!, new RegExp(base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.doesNotMatch(
    wake1[0]!,
    new RegExp(parentWorkspace.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  );

  const preview1 = await readSubagentPatchPreview(base, started.conversationId);
  assert.ok(preview1);
  assert.equal(preview1.commandRuns[0]?.exitCode, 0);
  assert.ok(preview1.verification);
  assert.equal(preview1.verification.passed, false);
  assert.equal(preview1.verification.exitCode, 1);
  assert.equal(preview1.verification.patchDigest, preview1.digest);
  assert.equal(preview1.verification.basis, "parent");
  await assert.rejects(() => fs.stat(path.join(base, ".verify")));

  // Resuming without a new Bash call re-verifies the new digest automatically in a fresh copy.
  const resumed = await coordinator.executeTool("send_message", {
    Recipient: started.conversationId,
    Message: "Fix the subtraction bug.",
  });
  assert.notEqual(resumed.isError, true);
  await coordinator.waitForPendingWakeup();

  const preview2 = await readSubagentPatchPreview(base, started.conversationId);
  assert.ok(preview2);
  assert.notEqual(preview2.digest, preview1.digest);
  assert.ok(preview2.verification);
  assert.equal(preview2.verification.passed, true);
  assert.equal(preview2.verification.exitCode, 0);
  assert.equal(preview2.verification.patchDigest, preview2.digest);
  assert.equal(
    await fs.readFile(path.join(parentWorkspace, "calc.mjs"), "utf8"),
    "export const add = (a, b) => a + b;\n"
  );
});

test("verifySubagentPatchExport selects test commands, excludes .env, redacts server paths, and rejects tampered/Vercel/racing runs", async (t) => {
  const { selectVerificationCommand, verifySubagentPatchExport } =
    await import("./subagentPatchPreview.js");
  assert.equal(
    selectVerificationCommand({
      commandRuns: [
        { command: "echo step1", exitCode: 0, ranAt: 1 },
        { command: "node --test a.test.mjs", exitCode: 0, ranAt: 2 },
        { command: "git status", exitCode: 0, ranAt: 3 },
      ],
    }),
    "node --test a.test.mjs"
  );
  assert.equal(
    selectVerificationCommand(
      { commandRuns: [{ command: "git status", exitCode: 0, ranAt: 1 }] },
      "custom check"
    ),
    "custom check"
  );
  assert.equal(selectVerificationCommand({ commandRuns: [] }), null);

  const root = await fs.mkdtemp(path.join(os.tmpdir(), "impl-verify-edge-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const base = path.join(root, "sandbox");
  const parent = path.join(root, "parent");
  await fs.mkdir(parent, { recursive: true });
  await fs.writeFile(path.join(parent, ".env"), "API_KEY=secret_value\n");
  await fs.writeFile(path.join(parent, "mod.mjs"), "export const ok = false;\n");
  const newBytes = Buffer.from("export const ok = true;\n");
  const exportDir = path.join(base, "subagent-exports", "sub-v");
  await fs.mkdir(path.join(exportDir, "files"), { recursive: true });
  await fs.writeFile(path.join(exportDir, "files", "mod.mjs"), newBytes);

  const { createHash } = await import("node:crypto");
  const sha = (buf: Buffer) => createHash("sha256").update(buf).digest("hex");
  const writePreview = async (digest: string, shaOverride?: string) => {
    await fs.writeFile(
      path.join(exportDir, "preview.json"),
      JSON.stringify({
        subagentId: "sub-v",
        role: "Implementer",
        typeName: "implementer",
        exportPath: "subagent-exports/sub-v",
        provenance: { requestedMode: "snapshot", mode: "snapshot", gitRepository: false },
        changedFiles: [
          {
            path: "mod.mjs",
            status: "modified",
            diff: "+export const ok = true;",
            baseSha256: sha(Buffer.from("export const ok = false;\n")),
            newSha256: shaOverride ?? sha(newBytes),
          },
        ],
        commandRuns: [{ command: "echo hi", exitCode: 0, ranAt: 1 }],
        digest,
        exportedAt: 1,
        applied: false,
      })
    );
  };
  await writePreview("d1".repeat(32));

  // Runs cleanly in a fresh secret-free directory, redacting server paths.
  const okRes = await verifySubagentPatchExport({
    sandboxBaseDir: base,
    parentWorkspaceDir: parent,
    subagentConversationId: "sub-v",
    expectedDigest: "d1".repeat(32),
    runCommand: async (command, verifyDir) => {
      assert.equal(command, "echo hi");
      assert.notEqual(verifyDir, parent);
      await assert.rejects(() => fs.stat(path.join(verifyDir, ".env")));
      assert.equal(await fs.readFile(path.join(verifyDir, "mod.mjs"), "utf8"), newBytes.toString());
      return { exitCode: 0, output: `ran in ${verifyDir} (base ${base})` };
    },
  });
  assert.equal(okRes.verified, true);
  assert.equal(okRes.verification?.passed, true);
  assert.equal(okRes.verification?.outputSnippet?.includes(base), false);
  assert.match(okRes.verification?.outputSnippet ?? "", /\[workspace\]/);

  // Race: if preview changes while verification runs, stale results are not attached.
  const raceRes = await verifySubagentPatchExport({
    sandboxBaseDir: base,
    parentWorkspaceDir: parent,
    subagentConversationId: "sub-v",
    expectedDigest: "d1".repeat(32),
    runCommand: async () => {
      await writePreview("d2".repeat(32));
      return { exitCode: 0, output: "stale pass" };
    },
  });
  assert.equal(raceRes.verified, false);
  assert.match(raceRes.error ?? "", /changed while verification ran/);
  const latest = await readSubagentPatchPreview(base, "sub-v");
  assert.notEqual(latest?.verification?.patchDigest, "d2".repeat(32));

  // Tampered export never executes the command.
  await writePreview("d3".repeat(32), "0".repeat(64));
  let invokedTampered = false;
  const tamperedRes = await verifySubagentPatchExport({
    sandboxBaseDir: base,
    parentWorkspaceDir: parent,
    subagentConversationId: "sub-v",
    expectedDigest: "d3".repeat(32),
    runCommand: async () => {
      invokedTampered = true;
      return { exitCode: 0 };
    },
  });
  assert.equal(tamperedRes.verified, false);
  assert.match(tamperedRes.error ?? "", /no longer matches the reviewed preview/);
  assert.equal(invokedTampered, false);

  // Vercel runtime refuses independent local verification before executing.
  const prevVercel = process.env["VERCEL"];
  process.env["VERCEL"] = "1";
  try {
    let invokedVercel = false;
    const vercelRes = await verifySubagentPatchExport({
      sandboxBaseDir: base,
      parentWorkspaceDir: parent,
      subagentConversationId: "sub-v",
      runCommand: async () => {
        invokedVercel = true;
        return { exitCode: 0 };
      },
    });
    assert.equal(vercelRes.verified, false);
    assert.match(vercelRes.error ?? "", /unavailable on Vercel/);
    assert.equal(invokedVercel, false);
  } finally {
    if (prevVercel === undefined) delete process.env["VERCEL"];
    else process.env["VERCEL"] = prevVercel;
  }
});

test("rollback saves pre-apply parent state, supports partial and full restore, and aborts cleanly on post-apply conflict or tampered backup", async (t) => {
  const { coordinator: permissions } = askingUser("run-impl-rollback");
  const { base, parentWorkspace, coordinator } = await createImplementerHarness(t, {
    permissionCoordinator: permissions,
    seedFiles: {
      "src/app.ts": "export const v = 1;\n",
      "obsolete.txt": "keep before apply\n",
    },
    runScript: async ({ call }) => {
      await call("Write", { path: "src/app.ts", content: "export const v = 2;\n" });
      await call("Write", { path: "src/added.ts", content: "export const added = true;\n" });
      await call("Bash", { command: "rm obsolete.txt" });
      return "Edited app.ts, added added.ts, deleted obsolete.txt.";
    },
  });

  const started = JSON.parse(
    (
      await coordinator.executeTool("invoke_subagent", {
        TypeName: "implementer",
        Role: "Rollback Implementer",
        Prompt: "Modify, add, and delete files.",
      })
    ).content
  ) as { conversationId: string };
  await coordinator.waitForPendingWakeup();

  const initialPreview = coordinator.getPatchPreview(started.conversationId)!;
  assert.ok(initialPreview);

  // Partial apply of src/app.ts + src/added.ts saves backups into rollback/ without breaking remaining obsolete.txt.
  const partialApply = await coordinator.applySubagentPatch(started.conversationId, {
    approvedByUser: true,
    expectedDigest: initialPreview.digest,
    files: ["src/app.ts", "src/added.ts"],
  });
  assert.equal(partialApply.applied, true);
  assert.deepEqual(partialApply.preview?.rollbackFiles?.slice().sort(), [
    "src/added.ts",
    "src/app.ts",
  ]);
  assert.equal(
    await fs.readFile(
      path.join(base, initialPreview.exportPath, "rollback", "files", "src", "app.ts"),
      "utf8"
    ),
    "export const v = 1;\n"
  );

  // Apply the remaining deletion; existing backups are preserved and obsolete.txt backup is added.
  const restApply = await coordinator.applySubagentPatch(started.conversationId, {
    approvedByUser: true,
    expectedDigest: initialPreview.digest,
    files: ["obsolete.txt"],
  });
  assert.equal(restApply.applied, true);
  assert.equal(restApply.preview?.applied, true);
  assert.deepEqual(restApply.preview?.rollbackFiles?.slice().sort(), [
    "obsolete.txt",
    "src/added.ts",
    "src/app.ts",
  ]);
  await assert.rejects(() => fs.stat(path.join(parentWorkspace, "obsolete.txt")));

  // Unapproved or wrong-digest rollback refuses without modifying parent.
  const unapproved = await coordinator.rollbackSubagentPatch(started.conversationId, {
    approvedByUser: false,
    expectedDigest: initialPreview.digest,
  });
  assert.equal(unapproved.rolledBack, false);
  const wrongDigest = await coordinator.rollbackSubagentPatch(started.conversationId, {
    approvedByUser: true,
    expectedDigest: "e".repeat(64),
  });
  assert.equal(wrongDigest.rolledBack, false);

  // Post-apply external edit to src/app.ts triggers conflict on rollback and leaves other files intact.
  await fs.writeFile(path.join(parentWorkspace, "src", "app.ts"), "export const v = 999;\n");
  const conflictRb = await coordinator.rollbackSubagentPatch(started.conversationId, {
    approvedByUser: true,
    expectedDigest: initialPreview.digest,
  });
  assert.equal(conflictRb.rolledBack, false);
  assert.deepEqual(conflictRb.conflicts, ["src/app.ts"]);
  assert.equal(
    await fs.readFile(path.join(parentWorkspace, "src", "app.ts"), "utf8"),
    "export const v = 999;\n"
  );
  assert.equal(
    await fs.readFile(path.join(parentWorkspace, "src", "added.ts"), "utf8"),
    "export const added = true;\n"
  );

  // Restore post-apply content, then roll back just obsolete.txt and src/added.ts selectively.
  await fs.writeFile(path.join(parentWorkspace, "src", "app.ts"), "export const v = 2;\n");
  const partialRb = await coordinator.rollbackSubagentPatch(started.conversationId, {
    approvedByUser: true,
    expectedDigest: initialPreview.digest,
    files: ["src/added.ts", "obsolete.txt"],
  });
  assert.equal(partialRb.rolledBack, true);
  assert.deepEqual(partialRb.restoredFiles, ["obsolete.txt"]);
  assert.deepEqual(partialRb.removedFiles, ["src/added.ts"]);
  assert.equal(partialRb.preview?.applied, false);
  assert.deepEqual(partialRb.preview?.appliedFiles, ["src/app.ts"]);
  assert.deepEqual(partialRb.preview?.rollbackFiles, ["src/app.ts"]);
  assert.equal(
    await fs.readFile(path.join(parentWorkspace, "obsolete.txt"), "utf8"),
    "keep before apply\n"
  );
  await assert.rejects(() => fs.stat(path.join(parentWorkspace, "src", "added.ts")));

  // Tampering the saved backup fails closed before overwriting src/app.ts.
  const backupAppPath = path.join(
    base,
    initialPreview.exportPath,
    "rollback",
    "files",
    "src",
    "app.ts"
  );
  await fs.writeFile(backupAppPath, "tampered\n");
  const tamperedRb = await coordinator.rollbackSubagentPatch(started.conversationId, {
    approvedByUser: true,
    expectedDigest: initialPreview.digest,
  });
  assert.equal(tamperedRb.rolledBack, false);
  assert.match(tamperedRb.error ?? "", /missing or corrupted/);
  assert.equal(
    await fs.readFile(path.join(parentWorkspace, "src", "app.ts"), "utf8"),
    "export const v = 2;\n"
  );

  // Restoring original backup lets final rollback succeed, marks rolledBack=true, and removes rollback/.
  await fs.writeFile(backupAppPath, "export const v = 1;\n");
  const finalRb = await coordinator.rollbackSubagentPatch(started.conversationId, {
    approvedByUser: true,
    expectedDigest: initialPreview.digest,
  });
  assert.equal(finalRb.rolledBack, true);
  assert.deepEqual(finalRb.restoredFiles, ["src/app.ts"]);
  assert.equal(finalRb.preview?.rolledBack, true);
  assert.equal(finalRb.preview?.appliedFiles, undefined);
  assert.equal(finalRb.preview?.rollbackFiles, undefined);
  await assert.rejects(() => fs.stat(path.join(base, initialPreview.exportPath, "rollback")));
  assert.equal(
    await fs.readFile(path.join(parentWorkspace, "src", "app.ts"), "utf8"),
    "export const v = 1;\n"
  );

  // Re-applying after full rollback works cleanly and clears rolledBack.
  const reapply = await coordinator.applySubagentPatch(started.conversationId, {
    approvedByUser: true,
    expectedDigest: initialPreview.digest,
  });
  assert.equal(reapply.applied, true);
  assert.equal(reapply.preview?.rolledBack, undefined);
  assert.equal(reapply.preview?.applied, true);
});
