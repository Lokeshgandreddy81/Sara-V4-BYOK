import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import type { NetworkPolicy } from "@vercel/sandbox";
import { CommandSession } from "../../../platform/sandbox/commandSession.js";
import { initSandbox } from "../../../platform/sandbox/sandboxManager.js";
import { sandboxToolsFor } from "../../../platform/sandbox/toolDefinitions.js";
import { withFakeVercelSandboxes } from "../../../testSupport/fakeVercelSandbox.js";
import { resetRateLimitsForTesting } from "./rateLimits.js";
import { executeSandboxTool } from "./sandboxTools.js";
import type { SkillChatPort } from "./skillChatPort.js";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);

let chat = 0;

/** Runs tools for a new chat, on this server or, with `remote`, in a sandbox at Vercel. */
async function useChat(
  t: TestContext,
  { remote = false, skills = [] as unknown[], allowed = [] as string[] } = {}
) {
  resetRateLimitsForTesting();
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "sandbox-tools-"));
  const before = process.env["SANDBOX_BASE_DIR"];
  process.env["SANDBOX_BASE_DIR"] = base;
  t.after(async () => {
    if (before === undefined) delete process.env["SANDBOX_BASE_DIR"];
    else process.env["SANDBOX_BASE_DIR"] = before;
    await fs.rm(base, { recursive: true, force: true });
  });
  const vercel = remote ? await withFakeVercelSandboxes(t) : undefined;
  chat += 1;
  const id = `tools-${chat}`;
  const paths = initSandbox(id);
  const folder = vercel
    ? path.join(vercel.root, `openedup-${id}`, "workspace")
    : paths.workspaceDir;
  const commands = new CommandSession();
  t.after(() => commands.dispose());
  const repo = {
    getConversationSkills: async () => skills,
    listFiles: async () => [],
    getApproval: async () => null,
  } as unknown as SkillChatPort;
  const run = (tool: string, input: Record<string, unknown>, signal?: AbortSignal) =>
    executeSandboxTool(tool, input, id, paths, repo, "user-1", null, signal, {
      commands,
      mayReach: (sites) => sites.every((site) => allowed.includes(site)),
    });
  return { run, folder, paths, vercel, commands, name: `openedup-${id}` };
}

for (const remote of [false, true]) {
  const where = remote ? "in a sandbox at Vercel" : "on this server";

  test(`files are written, read, searched and changed ${where}`, async (t) => {
    const { run, folder, paths } = await useChat(t, { remote });
    assert.equal((await run("Read", { path: "." })).content, "(Empty folder)");
    await run("Write", { path: "src/app.ts", content: "const a = items[0];\nconst b = 2;\n" });
    await run("Write", { path: "src/lib/util.js", content: "export const items = [];\n" });

    assert.equal((await run("Read", { path: "src" })).content, "app.ts (33 bytes)\nlib/");
    assert.equal(
      (await run("Read", { path: "src/app.ts" })).content,
      "1\tconst a = items[0];\n2\tconst b = 2;"
    );
    assert.equal((await run("Glob", { pattern: "**/*.js" })).content, "src/lib/util.js");
    assert.equal(
      (await run("Grep", { pattern: "const \\w = \\d" })).content,
      "src/app.ts:2: const b = 2;"
    );
    // Code that is no pattern for what it says is found as it is.
    assert.match(
      (await run("Grep", { pattern: "items[0]" })).content,
      /^src\/app\.ts:1: const a = items\[0\];\n\[Found as plain text/
    );
    assert.equal(
      (await run("Grep", { pattern: "ITEMS", ignoreCase: true, include: "*.js", context: 1 }))
        .content,
      "src/lib/util.js:1: export const items = [];"
    );

    const several = await run("Edit", {
      path: "src/app.ts",
      edits: [
        { oldString: "const a", newString: "let a" },
        { oldString: "b = 2", newString: "b = 3" },
      ],
    });
    assert.match(several.content, /2 replacements/);
    const patch = await run("ApplyPatch", {
      patch: [
        "*** Begin Patch",
        "*** Update File: src/app.ts",
        "*** Move to: src/main.ts",
        "@@",
        " let a = items[0];",
        "-const b = 3;",
        "+const b = 4;",
        "*** Add File: notes.txt",
        "+hello",
        "*** Delete File: src/lib/util.js",
        "*** End Patch",
      ].join("\n"),
    });
    assert.equal(patch.isError, undefined, patch.content);
    assert.equal(
      await fs.readFile(path.join(folder, "src/main.ts"), "utf8"),
      "let a = items[0];\nconst b = 4;\n"
    );
    assert.equal((await run("Glob", { pattern: "**/*" })).content, "notes.txt\nsrc/main.ts");
    if (remote) assert.deepEqual(await fs.readdir(paths.workspaceDir), []);
  });

  test(`a patch that does not fit changes nothing ${where}`, async (t) => {
    const { run, folder } = await useChat(t, { remote });
    await run("Write", { path: "a.txt", content: "one\n" });
    const result = await run("ApplyPatch", {
      patch:
        "*** Begin Patch\n*** Add File: b.txt\n+two\n*** Update File: a.txt\n@@\n-three\n+four\n*** End Patch",
    });
    assert.equal(result.isError, true);
    assert.deepEqual(await fs.readdir(folder), ["a.txt"]);
  });

  test(`no path leads out of the workspace ${where}`, async (t) => {
    const { run, folder } = await useChat(t, { remote });
    await run("Write", { path: "a.txt", content: "one\n" });
    await fs.writeFile(path.join(folder, "..", "secret.txt"), "secret");
    await fs.symlink(path.join(folder, ".."), path.join(folder, "up"));
    const calls: Array<[string, Record<string, unknown>]> = [
      ["Read", { path: "../secret.txt" }],
      ["Read", { path: "up/secret.txt" }],
      ["Grep", { pattern: "secret", path: "up" }],
      ["Edit", { path: "up/secret.txt", oldString: "secret", newString: "x" }],
      ["Write", { path: "../secret.txt", content: "x" }],
      ["Bash", { command: "ls", workdir: "../.." }],
      ["ApplyPatch", { patch: "*** Begin Patch\n*** Delete File: ../secret.txt\n*** End Patch" }],
    ];
    for (const [tool, input] of calls) {
      const result = await run(tool, input);
      assert.equal(result.isError, true, `${tool} ${JSON.stringify(input)}: ${result.content}`);
      assert.doesNotMatch(result.content, /:1: secret|1\tsecret/);
    }
    assert.equal((await run("Grep", { pattern: "secret" })).content, "(No matches)");
    assert.equal(await fs.readFile(path.join(folder, "..", "secret.txt"), "utf8"), "secret");
  });

  test(`a picture is shown and another binary file is explained ${where}`, async (t) => {
    const { run, folder } = await useChat(t, { remote });
    await run("Write", { path: "a.txt", content: "" });
    await fs.writeFile(path.join(folder, "dot.png"), PNG);
    await fs.writeFile(path.join(folder, "data.bin"), Buffer.from([1, 0, 2]));
    const picture = await run("Read", { path: "dot.png" });
    assert.deepEqual(picture.images, [
      { mimeType: "image/png", base64Data: PNG.toString("base64") },
    ]);
    assert.doesNotMatch(picture.content, /iVBOR/);
    assert.match((await run("Read", { path: "data.bin" })).content, /not a text file/);
    assert.equal((await run("Read", { path: "a.txt" })).content, "[This file is empty.]");
  });

  test(`a command runs in the folder and time it is given ${where}`, async (t) => {
    const { run } = await useChat(t, { remote });
    await run("Write", { path: "sub/a.txt", content: "x" });
    assert.equal((await run("Bash", { command: "ls", workdir: "sub" })).content, "a.txt");
    if (remote) return; // The time is kept by Vercel.
    const slow = await run("Bash", { command: "echo begun; sleep 5", timeoutSeconds: 0.3 });
    assert.equal(slow.timedOut, true);
    assert.match(slow.content, /^begun\nSTDERR:\nError: Command timed out after 0\.3 seconds/);
  });

  test(`a background command is followed, typed into and stopped ${where}`, async (t) => {
    const { run } = await useChat(t, { remote });
    await run("Write", { path: "a.txt", content: "" });
    const begun = Date.now();
    const started = await run("Bash", {
      command: "echo ready; read name; echo hello $name; sleep 30",
      background: true,
    });
    assert.match(started.content, /^\[cmd-1 is running \(\d+ s so far\)\.\]\nready$/);
    const typed = await run("BashSession", { id: "cmd-1", input: "Sara\n", waitSeconds: 1 });
    assert.match(typed.content, /is running.*\nhello Sara$/s);
    const quiet = await run("BashSession", { id: "cmd-1", waitSeconds: 0 });
    assert.match(quiet.content, /\(No new output\)$/);
    const stopped = await run("BashSession", { id: "cmd-1", stop: true });
    assert.match(stopped.content, /ended with exit code/);
    assert.ok(Date.now() - begun < 10_000);
    const late = await run("BashSession", { id: "cmd-1", input: "x\n" });
    assert.match(late.content, /takes no input any more/);
    assert.match((await run("BashSession", { id: "cmd-9" })).content, /There are: cmd-1\./);
  });

  test(`the end of the answer stops what is still running ${where}`, async (t) => {
    const { run, folder, commands } = await useChat(t, { remote });
    await run("Write", { path: "a.txt", content: "" });
    await run("Bash", {
      command: "while true; do echo tick >> ticks.txt; sleep 0.05; done",
      background: true,
    });
    await commands.dispose();
    await new Promise((resolve) => setTimeout(resolve, 300));
    const ticks = () => fs.readFile(path.join(folder, "ticks.txt"), "utf8");
    const before = await ticks();
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(await ticks(), before);
  });
}

test("a long file is read in parts that say where to go on", async (t) => {
  const { run } = await useChat(t);
  const lines = Array.from({ length: 3_000 }, (_, index) => `line ${index + 1}`);
  await run("Write", { path: "long.txt", content: lines.join("\n") });
  const first = await run("Read", { path: "long.txt" });
  assert.match(
    first.content,
    /2000\tline 2000\n\[Lines 1–2000 of 3000\. Read on with offset 2001\.\]$/
  );
  const rest = await run("Read", { path: "long.txt", offset: 2_001 });
  assert.match(
    rest.content,
    /^2001\tline 2001\n.*3000\tline 3000\n\[Lines 2001–3000 of 3000\.\]$/s
  );
});

test("the text of a PDF is read by page", async (t) => {
  const { run, folder } = await useChat(t);
  const objects = [
    "<</Type/Catalog/Pages 2 0 R>>",
    "<</Type/Pages/Kids[3 0 R]/Count 1>>",
    "<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
    "<</Length 40>>stream\nBT /F1 12 Tf 20 100 Td (Hello PDF) Tj ET\nendstream",
    "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
  ];
  const body = objects.map((object, index) => `${index + 1} 0 obj${object}endobj`).join("\n");
  await fs.writeFile(
    path.join(folder, "a.pdf"),
    `%PDF-1.4\n${body}\ntrailer<</Root 1 0 R/Size 6>>\n%%EOF`
  );
  const result = await run("Read", { path: "a.pdf" });
  assert.match(result.content, /1\t--- Page 1 of 1 ---\n2\tHello PDF/);
});

test("skills are copied into a sandbox at Vercel once, and again when they change", async (t) => {
  const skills = [{ id: "s1", version: 1, updatedAt: 1, scope: "user", name: "demo" }];
  const { run, vercel } = await useChat(t, { remote: true, skills });
  const copies = () => vercel!.commands.filter((command) => command.includes("rm -rf")).length;
  await run("Write", { path: "a.txt", content: "x" });
  await run("Read", { path: "a.txt" });
  assert.equal(copies(), 1);
  skills[0]!.updatedAt = 2;
  await run("Read", { path: "a.txt" });
  assert.equal(copies(), 2);
});

test("OpenAI's newer models change files with patches, and others with edits", () => {
  const names = (model: string) => sandboxToolsFor(model).map((tool) => tool.name);
  assert.ok(names("gpt-5.5").includes("ApplyPatch") && !names("gpt-5.5").includes("Edit"));
  assert.ok(names("openai/gpt-6").includes("ApplyPatch"));
  for (const model of ["claude-opus-5-6", "gemini-3-pro", "gpt-4.1", "gpt-oss-120b"]) {
    assert.ok(names(model).includes("Edit") && !names(model).includes("ApplyPatch"), model);
  }
});

const PACKAGES = ["files.pythonhosted.org", "pypi.org", "registry.npmjs.org"];
/** The sites that a network lets through. */
const openSites = (network: NetworkPolicy | undefined) =>
  typeof network === "object" ? Object.keys(network.allow ?? {}).sort() : network;

test("a sandbox at Vercel only reaches the sites for packages, and cannot send them anything", async (t) => {
  const { run, vercel, name } = await useChat(t, { remote: true });
  await run("Bash", { command: "true" });
  const networks = vercel!.networks.get(name)!;
  assert.deepEqual(networks.map(openSites), [PACKAGES]);
  const [network] = networks;
  assert.ok(typeof network === "object" && network.allow && !Array.isArray(network.allow));
  for (const site of PACKAGES) {
    assert.deepEqual(network.allow[site], [
      { match: { method: ["POST", "PUT", "PATCH", "DELETE"] }, response: { statusCode: 403 } },
    ]);
  }
});

test("a sandbox from before is closed before anything runs in it", async (t) => {
  const { run, vercel, name } = await useChat(t, { remote: true });
  await vercel!.addOldSandbox(name);
  await run("Bash", { command: "echo hi" });
  assert.deepEqual(vercel!.networks.get(name)!.map(openSites), ["allow-all", PACKAGES]);

  const other = await useChat(t, { remote: true });
  await other.vercel!.addOldSandbox(other.name);
  other.vercel!.failures.update = 2;
  await assert.rejects(other.run("Bash", { command: "touch ran" }), /network could not be changed/);
  assert.deepEqual(other.vercel!.commands, []);
});

test("a site is open only while the command that needs it runs", async (t) => {
  const allowed = ["example.com", "github.com"];
  const { run, vercel, name, commands } = await useChat(t, { remote: true, allowed });
  const networks = () => vercel!.networks.get(name)!.map(openSites);
  await run("Bash", { command: "true", sites: ["https://GitHub.com/some/repo", "pypi.org"] });
  assert.deepEqual(networks(), [PACKAGES, [...PACKAGES, "github.com"].sort(), PACKAGES]);

  await run("Bash", { command: "sleep 30", background: true, sites: ["example.com"] });
  await run("Bash", { command: "true", sites: ["github.com"] });
  await commands.dispose();
  await wait(50);
  assert.deepEqual(networks().slice(3), [
    [...PACKAGES, "example.com"].sort(),
    [...PACKAGES, "example.com", "github.com"].sort(),
    [...PACKAGES, "example.com"].sort(),
    PACKAGES,
  ]);
});

test("a sandbox is asked for once, not for each tool", async (t) => {
  const { run, vercel, name } = await useChat(t, { remote: true });
  await Promise.all([run("Read", { path: "." }), run("Glob", { pattern: "*" })]);
  await run("Bash", { command: "true" });
  assert.deepEqual(vercel!.requests, [`open ${name}`]);
});

test("sites that the user has not allowed, or that are none, stop a command", async (t) => {
  const { run, folder } = await useChat(t);
  const refused = await run("Bash", { command: "touch ran", sites: ["example.com"] });
  assert.match(refused.content, /cannot reach other sites here/);
  for (const site of ["*.example.com", "10.0.0.1", "localhost", "db.internal", "[::1]", "com"]) {
    const { content } = await run("Bash", { command: "touch ran", sites: [site] });
    assert.match(content, /cannot be used in sites/, site);
  }
  // The question to the user has room for only so many.
  const hidden = [`${"long-".repeat(12)}x.example.com`, `${"long-".repeat(12)}y.example.com`];
  for (const sites of [["a.io", "b.io", "c.io", "d.io", "e.io", "f.io"], hidden]) {
    const { content } = await run("Bash", { command: "touch ran", sites });
    assert.match(content, /5 sites at most/);
  }
  assert.deepEqual(await fs.readdir(folder), []);
});

test("a command that could not reach a site is told how to", async (t) => {
  const { run } = await useChat(t);
  const command = "echo 'Could not resolve host: github.com' >&2; exit 6";
  assert.match((await run("Bash", { command })).content, /name the host in sites/);
  assert.doesNotMatch((await run("Bash", { command: "exit 1" })).content, /in sites/);
});
