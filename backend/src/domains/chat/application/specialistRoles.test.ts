import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createSubagentToolCoordinator } from "./subagentExecutor.js";
import { suggestSubagentType, verifyRepositoryCitations } from "./subagentPrimitives.js";

type Capabilities = {
  tools: string[];
  workspace: "none" | "read-only";
  canWriteFiles: boolean;
  canSearchWeb: boolean;
  canDelegate: boolean;
};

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

  const blocked = await invoke(coordinator, { TypeName: "browser" });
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
    assert.equal(capabilities.canWriteFiles, false, typeName);
    assert.equal(capabilities.canSearchWeb, false, typeName);
    if (typeName !== "repo-reader") assert.equal(capabilities.workspace, "none", typeName);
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
  assert.deepEqual(
    await verifyRepositoryCitations(dir, "a.md:2 a.md:3 ../etc/passwd.txt:1 a.md:0"),
    {
      verified: ["a.md:2"],
      unverified: ["a.md:3", "../etc/passwd.txt:1", "a.md:0"],
    }
  );
  assert.equal(suggestSubagentType("plannr", ["planner"]), "planner");
  assert.equal(suggestSubagentType("devop", ["deployment-expert"]), "deployment-expert");
});
