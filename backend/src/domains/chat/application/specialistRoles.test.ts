import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { SPECIALIST_READ_BUDGET, createSubagentToolCoordinator } from "./subagentExecutor.js";
import { suggestSubagentType, verifyRepositoryCitations } from "./subagentPrimitives.js";

type Capabilities = {
  tools: string[];
  workspace: "none" | "read-only" | "isolated-preview";
  canWriteFiles: boolean;
  canRunCommands: boolean;
  changesApplied: "after-review" | "none";
  canSearchWeb: boolean;
  canDelegate: boolean;
};

const GENERAL_TYPES = new Set([
  "self",
  "research",
  "planner",
  "ai-architect",
  "deployment-expert",
  "performance-optimizer",
]);

async function fixture(t: { after: (fn: () => Promise<void>) => void }, files: boolean) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "specialist-roles-"));
  const workspace = path.join(base, "workspace");
  await fs.mkdir(path.join(workspace, "src"), { recursive: true });
  if (files) {
    await fs.writeFile(
      path.join(workspace, "src", "app.ts"),
      "import express from 'express';\nexport const app = express();\n"
    );
  }
  const launched: Array<{ prompt: string; tools: string[] }> = [];
  let reply = "done";
  const toolResults: Record<string, { content: string; isError?: boolean } | undefined> = {};
  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-5-5",
    providerId: "anthropic",
    conversationId: `conv-roles-${files ? "files" : "empty"}`,
    apiKey: "sk-ant-test",
    sandboxBaseDir: base,
    parentWorkspaceDir: workspace,
    baseSubagentTools: [{ name: "Read" }],
    writeTools: [{ name: "Write" }, { name: "Bash" }],
    webSearchFn: async () => [],
    executeSandboxTool: async (name) => ({ content: `sandbox:${name}` }),
    runToolLoop: async ({ messages, tools, executeCustomTool }) => {
      const prompt = String(messages[0]?.content ?? "");
      launched.push({ prompt, tools: (tools as Array<{ name: string }>).map((tool) => tool.name) });
      if (prompt.startsWith("probe")) {
        for (const name of ["read_file", "Write", "Bash", "web_search"]) {
          toolResults[name] = await executeCustomTool?.(name, {
            path: "src/app.ts",
            query: "x",
            content: "x",
            command: "ls",
          });
        }
      }
      return { finalText: reply };
    },
  });
  t.after(async () => {
    await coordinator.dispose();
    await fs.rm(base, { recursive: true, force: true });
  });
  return {
    coordinator,
    launched,
    toolResults,
    setReply: (text: string) => {
      reply = text;
    },
  };
}

const invoke = (
  coordinator: Awaited<ReturnType<typeof fixture>>["coordinator"],
  input: Record<string, unknown>
) => coordinator.executeTool("invoke_subagent", { Role: "Specialist", Prompt: "task", ...input });

test("unknown roles are rejected with valid alternatives instead of becoming 'self'", async (t) => {
  const { coordinator, launched } = await fixture(t, true);
  const typo = await invoke(coordinator, { TypeName: "reserch" });
  assert.equal(typo.isError, true);
  assert.match(typo.content, /Unknown subagent TypeName 'reserch'/);
  assert.match(typo.content, /Did you mean 'research'\?/);
  assert.match(typo.content, /Available types: self, research, planner/);
  assert.match(typo.content, /repo-reader/);

  const unknown = await invoke(coordinator, { TypeName: "quantum-oracle" });
  assert.equal(unknown.isError, true);
  assert.doesNotMatch(unknown.content, /Did you mean/);

  const blocked = await invoke(coordinator, { TypeName: "computer" });
  assert.equal(blocked.isError, true);
  assert.match(blocked.content, /not available to specialists/);
  assert.equal(launched.length, 0);

  // Aliases and an omitted TypeName remain valid.
  const alias = JSON.parse((await invoke(coordinator, { TypeName: "architect" })).content);
  assert.equal(alias.typeName, "ai-architect");
  const general = JSON.parse((await invoke(coordinator, {})).content);
  assert.equal(general.typeName, "self");
  await coordinator.waitForPendingWakeup();
});

test("unsupported model tiers are rejected before launch", async (t) => {
  const { coordinator, launched } = await fixture(t, true);
  const rejected = await invoke(coordinator, { TypeName: "research", Model: "gpt-9000-ultra" });
  assert.equal(rejected.isError, true);
  assert.match(
    rejected.content,
    /Unsupported Model 'gpt-9000-ultra'. Use one of: inherit, flash_lite, flash, pro/
  );
  assert.equal(launched.length, 0);
  const accepted = JSON.parse(
    (await invoke(coordinator, { TypeName: "research", Model: "flash" })).content
  );
  assert.equal(accepted.modelTier, "flash");
  await coordinator.waitForPendingWakeup();
});

test("each type's real tools are visible before launch and match what it receives", async (t) => {
  const { coordinator, launched, toolResults } = await fixture(t, true);
  const { types } = JSON.parse(
    (await coordinator.executeTool("manage_subagents", { Action: "types" })).content
  ) as { types: Array<{ typeName: string; capabilities: Capabilities }> };
  const byName = new Map(types.map((type) => [type.typeName, type.capabilities]));
  const reader = byName.get("repo-reader")!;
  assert.equal(reader.workspace, "read-only");
  assert.deepEqual(
    reader.tools.filter((name) => ["list_files", "read_file", "search_files"].includes(name)),
    ["list_files", "read_file", "search_files"]
  );
  for (const [typeName, capabilities] of byName) {
    assert.equal(capabilities.canWriteFiles, typeName === "implementer", typeName);
    assert.equal(capabilities.canRunCommands, typeName === "implementer", typeName);
    assert.equal(
      capabilities.changesApplied,
      typeName === "implementer" ? "after-review" : "none",
      typeName
    );
    // The others keep to their own job: files, attached documents or pages in a browser.
    const isGeneral = GENERAL_TYPES.has(typeName);
    assert.equal(capabilities.canSearchWeb, isGeneral, typeName);
    if (typeName === "implementer") {
      assert.equal(capabilities.workspace, "isolated-preview", typeName);
    } else {
      const readsFiles = isGeneral || typeName === "repo-reader";
      assert.equal(capabilities.workspace, readsFiles ? "read-only" : "none", typeName);
    }
  }
  assert.equal(byName.get("self")!.canDelegate, true);
  assert.equal(byName.get("research")!.canDelegate, false);

  const started = JSON.parse(
    (await invoke(coordinator, { TypeName: "repo-reader", Prompt: "probe the app" })).content
  ) as { capabilities: Capabilities };
  await coordinator.waitForPendingWakeup();
  assert.deepEqual([...started.capabilities.tools].sort(), [...launched[0]!.tools].sort());

  // Denied tools stay denied at dispatch; granted reads work.
  assert.equal(Boolean(toolResults["read_file"]?.isError), false);
  assert.match(toolResults["read_file"]?.content ?? "", /L2: export const app/);
  for (const denied of ["Write", "Bash", "web_search"]) {
    assert.equal(toolResults[denied]?.isError, true, denied);
  }
});

test("a workspace reader refuses an empty workspace; context-only types still run", async (t) => {
  const { coordinator, launched } = await fixture(t, false);
  const refused = await invoke(coordinator, { TypeName: "repo-reader" });
  assert.equal(refused.isError, true);
  assert.match(refused.content, /workspace is empty/);
  assert.equal(launched.length, 0);
  const research = JSON.parse((await invoke(coordinator, { TypeName: "research" })).content);
  assert.equal(research.status, "running");
  await coordinator.waitForPendingWakeup();
});

test("repo-reader findings carry a citation check against the workspace", async (t) => {
  const { coordinator, setReply } = await fixture(t, true);
  setReply(
    "The app is created at src/app.ts:2, imported at src/app.ts:1-2, routed at src/app.ts:40, see missing.ts:1."
  );
  const started = JSON.parse(
    (await invoke(coordinator, { TypeName: "repo-reader", Prompt: "where is the app" })).content
  ) as { conversationId: string };
  await coordinator.waitForPendingWakeup();
  const summary = coordinator.getRecord(started.conversationId)?.summary ?? "";
  assert.match(
    summary,
    /\[Citation check: 2\/4 citations verified; not found in the workspace: src\/app\.ts:40, missing\.ts:1\.\]/
  );
});

test("citation and suggestion helpers handle edge cases", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "citations-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.writeFile(path.join(dir, "a.md"), "one\ntwo\n");
  const check = await verifyRepositoryCitations(
    dir,
    "a.md:2 a.md:3 ../etc/passwd.txt:1 a.md:0",
    "abc123"
  );
  assert.deepEqual(check.verified, ["a.md:2"]);
  assert.deepEqual(check.unverified, ["a.md:3", "../etc/passwd.txt:1", "a.md:0"]);
  assert.deepEqual(check.evidence[0], {
    citation: "a.md:2",
    path: "a.md",
    startLine: 2,
    endLine: 2,
    verified: true,
    revision: "abc123",
  });
  assert.equal(check.evidence[1]?.verified, false);
  assert.equal("revision" in check.evidence[1]!, false);
  assert.equal(suggestSubagentType("plannr", ["planner"]), "planner");
  assert.equal(suggestSubagentType("devop", ["deployment-expert"]), "deployment-expert");
});

const gitEnv = {
  ...process.env,
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
};

test("repo-reader evidence is pinned to the revision only when the files match it", async (t) => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "repo-reader-evidence-"));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const workspace = path.join(base, "workspace");
  await fs.mkdir(workspace, { recursive: true });
  await fs.writeFile(path.join(workspace, "app.ts"), "line one\nline two\n");
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", workspace, ...args], { env: gitEnv, encoding: "utf8" }).trim();
  git("init", "-q");
  git("add", ".");
  git("commit", "-q", "-m", "base");
  const head = git("rev-parse", "HEAD");
  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-5-5",
    providerId: "anthropic",
    conversationId: "conv-evidence",
    apiKey: "sk-ant-test",
    sandboxBaseDir: base,
    parentWorkspaceDir: workspace,
    baseSubagentTools: [],
    executeSandboxTool: async (name) => ({ content: `sandbox:${name}` }),
    runToolLoop: async () => ({ finalText: "Defined at app.ts:2." }),
  });
  t.after(() => coordinator.dispose());

  const evidenceFor = async (workspaceMode: string) => {
    const started = JSON.parse(
      (
        await invoke(coordinator, {
          TypeName: "repo-reader",
          Workspace: workspaceMode,
          Prompt: `read ${workspaceMode}`,
        })
      ).content
    ) as { conversationId: string };
    await coordinator.waitForPendingWakeup();
    const listed = JSON.parse(
      (await coordinator.executeTool("manage_subagents", { Action: "list" })).content
    ) as { subagents: Array<{ conversationId: string; evidence?: unknown[] }> };
    return listed.subagents.find((agent) => agent.conversationId === started.conversationId)
      ?.evidence;
  };

  // Clean checkout: the citation is pinned to HEAD.
  assert.deepEqual(await evidenceFor("inherit"), [
    {
      citation: "app.ts:2",
      path: "app.ts",
      startLine: 2,
      endLine: 2,
      verified: true,
      revision: head,
    },
  ]);
  // Uncommitted edits: the citation is verified against the files but not pinned.
  await fs.writeFile(path.join(workspace, "app.ts"), "line one\nline two changed\n");
  const dirty = (await evidenceFor("inherit")) as Array<Record<string, unknown>>;
  assert.equal(dirty[0]?.["verified"], true);
  assert.equal("revision" in dirty[0]!, false);
  // A worktree reads exactly HEAD, so it is pinned even while the parent is dirty.
  const worktree = (await evidenceFor("worktree")) as Array<Record<string, unknown>>;
  assert.equal(worktree[0]?.["revision"], head);
});

test("a reader stops at its read budget", async (t) => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "repo-reader-budget-"));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const workspace = path.join(base, "workspace");
  await fs.mkdir(workspace, { recursive: true });
  await fs.writeFile(path.join(workspace, "notes.md"), "hello\n");
  const outcomes: boolean[] = [];
  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-5-5",
    providerId: "anthropic",
    conversationId: "conv-budget",
    apiKey: "sk-ant-test",
    sandboxBaseDir: base,
    parentWorkspaceDir: workspace,
    baseSubagentTools: [],
    executeSandboxTool: async (name) => ({ content: `sandbox:${name}` }),
    runToolLoop: async ({ executeCustomTool }) => {
      for (let index = 0; index < SPECIALIST_READ_BUDGET.calls + 3; index += 1) {
        const result = await executeCustomTool?.("read_file", {
          path: "notes.md",
          startLine: index + 1,
        });
        outcomes.push(
          Boolean(result?.isError) && /Read budget reached/.test(result?.content ?? "")
        );
      }
      return { finalText: "done" };
    },
  });
  t.after(() => coordinator.dispose());
  await invoke(coordinator, { TypeName: "repo-reader" });
  await coordinator.waitForPendingWakeup();
  assert.equal(outcomes.filter((blocked) => !blocked).length, SPECIALIST_READ_BUDGET.calls);
  assert.deepEqual(outcomes.slice(-3), [true, true, true]);
});
