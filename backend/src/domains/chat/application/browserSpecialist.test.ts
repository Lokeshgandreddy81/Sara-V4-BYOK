import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { ChatPermissionRequest } from "@charan-interiors/contracts";
import type { BrowserSubagentDriver } from "./subagentBuiltinTypes.js";
import { createSubagentToolCoordinator } from "./subagentExecutor.js";
import {
  AUTO_PERMISSION_RULES,
  createRunPermissionCoordinator,
  type RunPermissionCoordinator,
} from "./toolPermissionGate.js";

type ToolResult = { content: string; isError?: boolean } | undefined;

/** A fake tab: `short.example` redirects, and clicking `#external` leaves the site. */
function fakeBrowser() {
  const navigations: string[] = [];
  let current = "about:blank";
  const driver: BrowserSubagentDriver = {
    navigate: async (url) => {
      navigations.push(url);
      current = url.startsWith("https://short.example/") ? "https://landing.example/page" : url;
      return { url: current, title: `Title of ${current}` };
    },
    click: async (selector) => {
      if (selector === "#external") current = "https://other.example/";
    },
    type: async () => undefined,
    snapshot: async () => ({ url: current, title: "Page", text: `Text of ${current}` }),
    screenshot: async () => ({ path: "unused.png", bytes: 0 }),
    close: async () => undefined,
  };
  return { driver, navigations };
}

/** A real Ask-mode coordinator whose "user" answers by origin. */
function askingUser(runId: string, answers: Record<string, boolean>) {
  const asked: ChatPermissionRequest[] = [];
  const holder: { coordinator?: RunPermissionCoordinator } = {};
  const coordinator = createRunPermissionCoordinator({
    runId,
    ownerId: "user-browser",
    onAskPermission: (request) => {
      asked.push(request);
      setImmediate(() =>
        holder.coordinator!.resolvePermissionDecision({
          permissionId: request.id,
          approved: answers[request.target] ?? false,
        })
      );
    },
  });
  holder.coordinator = coordinator;
  return { coordinator, asked };
}

async function browserFixture(
  t: { after: (fn: () => Promise<void>) => void },
  permissionCoordinator: RunPermissionCoordinator | undefined,
  script: (
    call: (tool: string, input?: Record<string, unknown>) => Promise<ToolResult>
  ) => Promise<void>
) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "browser-specialist-"));
  const workspace = path.join(base, "workspace");
  await fs.mkdir(workspace, { recursive: true });
  await fs.writeFile(path.join(workspace, "secret.ts"), "export const x = 1;\n");
  const browser = fakeBrowser();
  const launched: string[][] = [];
  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-5-5",
    providerId: "anthropic",
    conversationId: "conv-browser",
    apiKey: "sk-ant-test",
    sandboxBaseDir: base,
    parentWorkspaceDir: workspace,
    baseSubagentTools: [],
    writeTools: [{ name: "Write" }],
    permissionCoordinator,
    browserDriverFactory: async () => browser.driver,
    executeSandboxTool: async (name) => ({ content: `sandbox:${name}` }),
    runToolLoop: async ({ tools, executeCustomTool }) => {
      launched.push((tools as Array<{ name: string }>).map((tool) => tool.name));
      await script(async (tool, input = {}) => executeCustomTool?.(tool, input));
      return { finalText: "Docs say A (https://docs.example.com/a)." };
    },
  });
  t.after(async () => {
    await coordinator.dispose();
    permissionCoordinator?.dispose();
    await fs.rm(base, { recursive: true, force: true });
  });
  return { coordinator, launched, browser, workspace };
}

const invokeBrowser = (coordinator: ReturnType<typeof createSubagentToolCoordinator>) =>
  coordinator.executeTool("invoke_subagent", {
    TypeName: "browser",
    Role: "Docs browser",
    Prompt: "Check the docs.",
  });

test("the browser specialist asks once per origin and never opens or reads a refused one", async (t) => {
  const { coordinator: permissions, asked } = askingUser("run-browser-gate", {
    "https://docs.example.com": true,
    "https://short.example": true,
  });
  const results: Record<string, ToolResult> = {};
  const { coordinator, launched, browser, workspace } = await browserFixture(
    t,
    permissions,
    async (call) => {
      results["first"] = await call("browser_navigate", { url: "https://docs.example.com/a" });
      results["sameOrigin"] = await call("browser_navigate", { url: "https://docs.example.com/b" });
      results["snapshot"] = await call("browser_snapshot");
      results["refused"] = await call("browser_navigate", { url: "https://blocked.example/x" });
      results["refusedAgain"] = await call("browser_navigate", {
        url: "https://blocked.example/y",
      });
      results["clickAfterRefusal"] = await call("browser_click", { selector: "#stay" });
      results["private"] = await call("browser_navigate", { url: "http://169.254.169.254/" });
      results["redirect"] = await call("browser_navigate", { url: "https://short.example/go" });
      results["clickOnRedirect"] = await call("browser_click", { selector: "a" });
      results["back"] = await call("browser_navigate", { url: "https://docs.example.com/c" });
      results["leave"] = await call("browser_click", { selector: "#external" });
      results["snapshotElsewhere"] = await call("browser_snapshot");
      results["read_file"] = await call("read_file", { path: "secret.ts" });
      results["upload"] = await call("browser_upload", { selector: "input", filename: "a.txt" });
    }
  );

  const { types } = JSON.parse(
    (await coordinator.executeTool("manage_subagents", { Action: "types" })).content
  ) as { types: Array<{ typeName: string; capabilities: Record<string, unknown> }> };
  const capabilities = types.find((type) => type.typeName === "browser")!.capabilities;
  assert.equal(capabilities["browsing"], "approval-per-origin");
  assert.equal(capabilities["canWriteFiles"], false);
  assert.equal(capabilities["workspace"], "none");
  assert.equal(
    types.find((type) => type.typeName === "research")!.capabilities["browsing"],
    "none"
  );

  assert.equal((await invokeBrowser(coordinator)).isError, undefined);
  const wakeup = await coordinator.waitForPendingWakeup();

  const browserTools = launched[0]!.filter((name) => name.startsWith("browser_")).sort();
  assert.deepEqual(browserTools, [
    "browser_click",
    "browser_navigate",
    "browser_snapshot",
    "browser_type",
  ]);
  assert.equal(launched[0]!.includes("read_file"), false);
  assert.equal(launched[0]!.includes("Write"), false);

  // One question per new origin, in order; a repeat visit or a refused site never re-asks.
  assert.deepEqual(
    asked.map((request) => request.target),
    [
      "https://docs.example.com",
      "https://blocked.example",
      "https://short.example",
      "https://landing.example",
      "https://other.example",
    ]
  );
  assert.match(asked[0]!.summary, /docs\.example\.com for the rest of this run/);

  assert.equal(results["first"]!.isError, undefined);
  assert.equal(results["sameOrigin"]!.isError, undefined);
  assert.match(results["snapshot"]!.content, /Text of https:\/\/docs\.example\.com\/b/);
  for (const key of ["refused", "refusedAgain", "private", "redirect", "snapshotElsewhere"]) {
    assert.equal(results[key]!.isError, true, key);
  }
  assert.match(results["refused"]!.content, /User declined permission/);
  assert.match(results["refusedAgain"]!.content, /Do not retry this site/);
  assert.match(results["private"]!.content, /Blocked private or local host/);
  // The redirect target was refused, so its page content never reaches the model.
  assert.doesNotMatch(results["redirect"]!.content, /Title of/);
  assert.doesNotMatch(results["snapshotElsewhere"]!.content, /Text of https:\/\/other/);
  // A refused navigation never moved the tab, so it is still on the approved docs page.
  assert.equal(results["clickAfterRefusal"]!.isError, undefined);
  assert.match(results["clickOnRedirect"]!.content, /not on a page the user approved/);
  assert.equal(results["leave"]!.isError, undefined);
  assert.match(results["read_file"]!.content, /unavailable to specialists/);
  assert.match(results["upload"]!.content, /unavailable to specialists/);

  // Refused and private sites were never opened.
  assert.deepEqual(browser.navigations, [
    "https://docs.example.com/a",
    "https://docs.example.com/b",
    "https://short.example/go",
    "https://docs.example.com/c",
  ]);
  const facts = JSON.parse(/\[BROWSER_HOST_FACTS\] (\{.*\})/.exec(wakeup![0]!)![1]!) as {
    approvedOrigins: string[];
  };
  assert.deepEqual(facts.approvedOrigins, ["https://docs.example.com", "https://short.example"]);
  // Browsing leaves nothing behind in the workspace.
  assert.deepEqual(await fs.readdir(workspace), ["secret.ts"]);
});

test("Auto mode cannot approve sites, so the browser specialist is refused", async (t) => {
  const permissions = createRunPermissionCoordinator({
    runId: "run-browser-auto",
    ownerId: "user-browser",
    rules: AUTO_PERMISSION_RULES,
  });
  const { coordinator, launched } = await browserFixture(t, permissions, async () => undefined);
  const result = await invokeBrowser(coordinator);
  assert.equal(result.isError, true);
  assert.match(result.content, /needs Ask permission mode/);
  assert.equal(launched.length, 0);
});

test("alwaysAsk ignores allow rules but honours deny rules and session approvals", async () => {
  const asked: ChatPermissionRequest[] = [];
  const permissions = createRunPermissionCoordinator({
    runId: "run-always-ask",
    ownerId: "user-browser",
    rules: AUTO_PERMISSION_RULES,
    denyRules: [{ action: "external_call", resource: "https://evil.example", effect: "deny" }],
    onAskPermission: (request) => {
      asked.push(request);
      setImmediate(() =>
        permissions.resolvePermissionDecision({
          permissionId: request.id,
          approved: true,
          rememberScope: "session",
        })
      );
    },
  });
  try {
    const ask = (origin: string) =>
      permissions.evaluateToolCall("browser_navigate", { origin }, { alwaysAsk: true });
    assert.equal(permissions.interactive, true);
    // Auto mode would allow this call outright; alwaysAsk still asks the user.
    assert.equal((await ask("https://docs.example.com")).decision, "allow");
    assert.equal(asked.length, 1);
    // Remembered for the session: no second question.
    assert.equal((await ask("https://docs.example.com")).decision, "allow");
    assert.equal(asked.length, 1);
    // A deny rule wins without asking.
    assert.equal((await ask("https://evil.example")).decision, "deny");
    assert.equal(asked.length, 1);
    // Without alwaysAsk, Auto mode still allows ordinary calls silently.
    assert.equal(
      (await permissions.evaluateToolCall("browser_navigate", { url: "https://x.example/" }))
        .decision,
      "allow"
    );
    assert.equal(asked.length, 1);
  } finally {
    permissions.dispose();
  }
});
