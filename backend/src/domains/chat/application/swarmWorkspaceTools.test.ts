import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  createAgentScratchTools,
  createWorkspaceFileTools,
  hasReadableFile,
  SwarmToolCoalescer,
  isWorkspaceToolsFeatureEnabled,
  workspaceToolActivityLabel,
  type SwarmToolDefinition,
} from "./swarmWorkspaceTools.js";
import { verifyRepositoryCitations } from "./subagentPrimitives.js";
import { spillOversizedToolOutput } from "./toolOutputSpill.js";
import { withFakeVercelSandboxes } from "../../../testSupport/fakeVercelSandbox.js";

let fixtureIndex = 0;

async function fixture() {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "swarm-workspace-"));
  const previousBaseDir = process.env["SANDBOX_BASE_DIR"];
  process.env["SANDBOX_BASE_DIR"] = base;
  const workspace = createWorkspaceFileTools(`conversation-${++fixtureIndex}`);
  await fs.mkdir(path.join(workspace.paths.workspaceDir, "docs"), { recursive: true });
  await fs.writeFile(
    path.join(workspace.paths.workspaceDir, "docs", "plan.md"),
    "alpha\nbeta alpha\n"
  );
  return {
    ...workspace,
    cleanup: async () => {
      await fs.rm(base, { recursive: true, force: true });
      if (previousBaseDir === undefined) delete process.env["SANDBOX_BASE_DIR"];
      else process.env["SANDBOX_BASE_DIR"] = previousBaseDir;
    },
  };
}

const context = (signal = new AbortController().signal) => ({
  signal,
  runId: "test-run",
  slotIndex: 0,
  maxOutputChars: 6_000,
});

function tool(
  tools: SwarmToolDefinition[],
  name: SwarmToolDefinition["name"]
): SwarmToolDefinition {
  const found = tools.find((entry) => entry.name === name);
  assert.ok(found);
  return found;
}

test("workspace activity labels are deterministic and keep arguments private", () => {
  const query = "private-query-sentinel";
  assert.equal(workspaceToolActivityLabel("list_files", {}), "Listing workspace files");
  assert.equal(
    workspaceToolActivityLabel("read_file", { path: "docs/plan.md" }),
    "Reading docs/plan.md"
  );
  assert.equal(
    workspaceToolActivityLabel("read_file", { path: "/private/user/secret.txt" }),
    "Reading workspace files"
  );
  assert.equal(workspaceToolActivityLabel("search_files", { query }), "Searching workspace");
  assert.doesNotMatch(workspaceToolActivityLabel("search_files", { query }), new RegExp(query));
  assert.ok(
    workspaceToolActivityLabel("read_file", { path: `${"nested/".repeat(20)}plan.md` }).length <= 80
  );
});

test("workspace tools require an explicit feature flag", () => {
  const previous = process.env["SWARM_WORKSPACE_TOOLS_ENABLED"];
  try {
    delete process.env["SWARM_WORKSPACE_TOOLS_ENABLED"];
    assert.equal(isWorkspaceToolsFeatureEnabled(), false);
    assert.equal(isWorkspaceToolsFeatureEnabled("false"), false);
    assert.equal(isWorkspaceToolsFeatureEnabled("TRUE"), true);
    process.env["SWARM_WORKSPACE_TOOLS_ENABLED"] = "false";
    assert.equal(isWorkspaceToolsFeatureEnabled(), false);
    process.env["SWARM_WORKSPACE_TOOLS_ENABLED"] = "true";
    assert.equal(isWorkspaceToolsFeatureEnabled(), true);
  } finally {
    if (previous === undefined) delete process.env["SWARM_WORKSPACE_TOOLS_ENABLED"];
    else process.env["SWARM_WORKSPACE_TOOLS_ENABLED"] = previous;
  }
});

test("workspace registry exposes only read-only tools and preflight caps its manifest", async () => {
  const workspace = await fixture();
  try {
    for (let index = 0; index < 35; index += 1) {
      await fs.writeFile(path.join(workspace.paths.workspaceDir, `file-${index}.txt`), "x");
    }
    const preflight = await workspace.preflight();
    assert.deepEqual(preflight.availableCapabilities, ["workspace_files"]);
    assert.equal(preflight.manifest.length, 30);
    assert.equal(preflight.truncated, true);
    assert.equal(preflight.fileCountBucket, "31+");
    assert.ok(workspace.tools.every((entry) => entry.readOnly === true));
    assert.deepEqual(
      workspace.tools.map((entry) => entry.name),
      ["list_files", "read_file", "search_files"]
    );
  } finally {
    await workspace.cleanup();
  }
});

test("empty workspace preflight withholds workspace_files capability", async () => {
  const workspace = await fixture();
  try {
    await fs.rm(workspace.paths.workspaceDir, { recursive: true, force: true });
    const preflight = await workspace.preflight();
    assert.deepEqual(preflight.availableCapabilities, []);
    assert.deepEqual(preflight.manifest, []);
    assert.equal(preflight.fileCountBucket, "0");
  } finally {
    await workspace.cleanup();
  }
});

test("list and search skip secrets, ignored directories, and symlink escapes", async () => {
  const workspace = await fixture();
  const outside = path.join(path.dirname(workspace.paths.workspaceDir), "outside.txt");
  try {
    await fs.writeFile(path.join(workspace.paths.workspaceDir, ".env.local"), "secret-token");
    await fs.mkdir(path.join(workspace.paths.workspaceDir, "node_modules", "pkg"), {
      recursive: true,
    });
    await fs.writeFile(
      path.join(workspace.paths.workspaceDir, "node_modules", "pkg", "secret.txt"),
      "needle"
    );
    await fs.writeFile(outside, "outside");
    await fs.symlink(outside, path.join(workspace.paths.workspaceDir, "escape.txt"));

    const listing = await tool(workspace.tools, "list_files").execute({ path: "." }, context());
    assert.match(listing.excerpt, /docs\/plan\.md/, JSON.stringify(listing));
    assert.doesNotMatch(listing.excerpt, /\.env|node_modules|escape\.txt/);
    const search = await tool(workspace.tools, "search_files").execute(
      { query: "needle" },
      context()
    );
    assert.equal(search.status, "empty");
    const literalSearch = await tool(workspace.tools, "search_files").execute(
      { query: "beta" },
      context()
    );
    assert.equal(literalSearch.status, "ok");
    assert.equal(literalSearch.excerpt, "docs/plan.md:2: beta alpha");
    assert.equal(literalSearch.truncated, false);
    const secret = await tool(workspace.tools, "read_file").execute(
      { path: ".env.local" },
      context()
    );
    assert.equal(secret.errorCode, "not_found");
    const missing = await tool(workspace.tools, "read_file").execute(
      { path: "docs/missing.md" },
      context()
    );
    assert.equal(missing.errorCode, "not_found");
    const escape = await tool(workspace.tools, "read_file").execute(
      { path: "escape.txt" },
      context()
    );
    assert.equal(escape.errorCode, "path_outside_sandbox");
  } finally {
    await workspace.cleanup();
    await fs.rm(outside, { force: true });
  }
});

test("read_file returns bounded numbered lines and rejects large or binary files", async () => {
  const workspace = await fixture();
  try {
    await fs.writeFile(
      path.join(workspace.paths.workspaceDir, "large.txt"),
      Buffer.alloc(5 * 1024 * 1024 + 1, 65)
    );
    await fs.writeFile(
      path.join(workspace.paths.workspaceDir, "image.bin"),
      Buffer.from([65, 0, 66])
    );
    const read = await tool(workspace.tools, "read_file").execute(
      { path: "docs/plan.md", startLine: 2, maxLines: 1 },
      context()
    );
    assert.equal(read.excerpt, "L2: beta alpha");
    const cappedRead = await tool(workspace.tools, "read_file").execute(
      { path: "docs/plan.md", startLine: 2, maxLines: 1 },
      { ...context(), maxOutputChars: 4.8 }
    );
    assert.equal(cappedRead.excerpt.length, 4);
    assert.equal(cappedRead.truncated, true);
    const cappedSearch = await tool(workspace.tools, "search_files").execute(
      { query: "alpha" },
      { ...context(), maxOutputChars: 8.9 }
    );
    assert.ok(cappedSearch.excerpt.length <= 8);
    assert.equal(cappedSearch.truncated, true);
    assert.equal(
      (await tool(workspace.tools, "read_file").execute({ path: "large.txt" }, context()))
        .errorCode,
      "file_too_large"
    );
    assert.equal(
      (await tool(workspace.tools, "read_file").execute({ path: "image.bin" }, context()))
        .errorCode,
      "binary_file"
    );
    const oversizedSearch = await tool(workspace.tools, "search_files").execute(
      { query: "never-present" },
      context()
    );
    assert.equal(oversizedSearch.status, "empty");
    assert.equal(oversizedSearch.truncated, true);
    const controller = new AbortController();
    controller.abort();
    const aborted = await tool(workspace.tools, "read_file").execute(
      { path: "docs/plan.md" },
      context(controller.signal)
    );
    assert.equal(aborted.status, "aborted");
  } finally {
    await workspace.cleanup();
  }
});

test("coalescer keeps shared I/O alive while any specialist still waits", async () => {
  let finish!: (result: { status: "ok"; sourceLabel: string; excerpt: string }) => void;
  let calls = 0;
  const sharedTool: SwarmToolDefinition = {
    name: "read_file",
    capabilityId: "workspace_files",
    readOnly: true,
    description: "test",
    inputSchema: {},
    execute: () => {
      calls += 1;
      return new Promise((resolve) => {
        finish = resolve;
      });
    },
  };
  let now = 0;
  const coalescer = new SwarmToolCoalescer(() => now);
  const first = new AbortController();
  const second = new AbortController();
  const params = {
    tool: sharedTool,
    input: { path: "docs/plan.md" },
    perToolTimeoutMs: 5_000,
    runId: "r",
    maxOutputChars: 100,
  };
  const firstPromise = coalescer.execute({
    ...params,
    specialistSignal: first.signal,
    slotIndex: 0,
  });
  const secondPromise = coalescer.execute({
    ...params,
    input: { path: "docs/plan.md" },
    specialistSignal: second.signal,
    slotIndex: 1,
  });
  first.abort();
  assert.equal((await firstPromise).result.status, "aborted");
  assert.equal(calls, 1);
  finish({ status: "ok", sourceLabel: "docs/plan.md", excerpt: "contents" });
  const secondResult = await secondPromise;
  assert.equal(secondResult.result.status, "ok");
  assert.equal(secondResult.coalescedHit, true);
  assert.equal(calls, 1);
  now += 10;
});

test("coalescer aborts the underlying call after every waiter cancels", async () => {
  let underlyingSignal: AbortSignal | undefined;
  const sharedTool: SwarmToolDefinition = {
    name: "read_file",
    capabilityId: "workspace_files",
    readOnly: true,
    description: "test",
    inputSchema: {},
    execute: (_input, ctx) => {
      underlyingSignal = ctx.signal;
      return new Promise((_resolve, reject) =>
        ctx.signal.addEventListener(
          "abort",
          () => reject(new DOMException("Aborted", "AbortError")),
          { once: true }
        )
      );
    },
  };
  const coalescer = new SwarmToolCoalescer();
  const a = new AbortController();
  const b = new AbortController();
  const args = {
    tool: sharedTool,
    input: { path: "same" },
    perToolTimeoutMs: 5_000,
    runId: "r",
    maxOutputChars: 20,
  };
  const pa = coalescer.execute({ ...args, specialistSignal: a.signal, slotIndex: 0 });
  const pb = coalescer.execute({ ...args, specialistSignal: b.signal, slotIndex: 1 });
  await Promise.resolve();
  a.abort();
  assert.equal(underlyingSignal?.aborted, false);
  b.abort();
  assert.equal(underlyingSignal?.aborted, true);
  assert.equal((await pa).result.status, "aborted");
  assert.equal((await pb).result.status, "aborted");
});

test("agent scratch tools isolate per-agent writes, enforce bounds, and scope handoff reads", async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "swarm-scratch-"));
  const previousBaseDir = process.env["SANDBOX_BASE_DIR"];
  process.env["SANDBOX_BASE_DIR"] = base;
  try {
    const convId = "conv-scratch-1";
    const agentATools = createAgentScratchTools({ conversationId: convId, agentId: "agent-a" });
    const agentBTools = createAgentScratchTools({
      conversationId: convId,
      agentId: "agent-b",
      readableHandoffAgentIds: ["agent-a"],
    });
    const writeA = agentATools.find((t) => t.name === "write_scratch")!;
    const readA = agentATools.find((t) => t.name === "read_scratch")!;
    const writeB = agentBTools.find((t) => t.name === "write_scratch")!;
    const readB = agentBTools.find((t) => t.name === "read_scratch")!;
    const listB = agentBTools.find((t) => t.name === "list_scratch")!;
    const ctx = { signal: new AbortController().signal, runId: "r", slotIndex: 0 };

    const resA = await writeA.execute({ path: "notes/draft.md", content: "Alpha draft\n" }, ctx);
    const resB = await writeB.execute({ path: "notes/draft.md", content: "Beta draft\n" }, ctx);
    assert.equal(resA.status, "ok");
    assert.equal(resB.status, "ok");

    // Own scratch reads stay isolated even with identical filenames.
    const ownA = await readA.execute({ path: "notes/draft.md" }, ctx);
    const ownB = await readB.execute({ path: "notes/draft.md" }, ctx);
    assert.equal(String(ownA.excerpt).includes("Alpha draft"), true);
    assert.equal(String(ownB.excerpt).includes("Beta draft"), true);

    // Authorized handoff read & list succeed; unauthorized agent-c is denied.
    const handoffRead = await readB.execute(
      { path: "notes/draft.md", fromAgentId: "agent-a" },
      ctx
    );
    assert.equal(String(handoffRead.excerpt).includes("Alpha draft"), true);
    const handoffList = await listB.execute({ fromAgentId: "agent-a" }, ctx);
    assert.equal(String(handoffList.excerpt).includes("notes/draft.md"), true);
    const denied = await readB.execute({ path: "notes/draft.md", fromAgentId: "agent-c" }, ctx);
    assert.equal(denied.status, "rejected");
    assert.equal(denied.reason, "handoff_access_denied");

    // Traversal & size caps fail safely.
    const escape = await writeA.execute({ path: "../agent-b/evil.txt", content: "x" }, ctx);
    assert.equal(escape.status, "failed");
    assert.equal(escape.errorCode, "path_outside_sandbox");
    const oversize = await writeA.execute({ path: "big.txt", content: "a".repeat(70_000) }, ctx);
    assert.equal(oversize.status, "failed");
    assert.equal(oversize.errorCode, "file_too_large");

    // 8-file cap per agent.
    for (let i = 0; i < 7; i += 1) {
      const ok = await writeA.execute({ path: `extra-${i}.txt`, content: "ok" }, ctx);
      assert.equal(ok.status, "ok");
    }
    const ninth = await writeA.execute({ path: "extra-overflow.txt", content: "overflow" }, ctx);
    assert.equal(ninth.status, "failed");
    assert.equal(ninth.errorCode, "file_limit_reached");

    // Trailing-slash directory paths are rejected cleanly.
    const trailingSlash = await writeB.execute({ path: "notes/", content: "bad" }, ctx);
    assert.equal(trailingSlash.status, "failed");
    assert.equal(trailingSlash.errorCode, "invalid_arguments");

    // Concurrent write_scratch calls serialize per-agent so total files cannot exceed the 8-file cap.
    const agentCTools = createAgentScratchTools({ conversationId: convId, agentId: "agent-c" });
    const writeC = agentCTools.find((t) => t.name === "write_scratch")!;
    const listC = agentCTools.find((t) => t.name === "list_scratch")!;
    const concurrentResults = await Promise.all(
      Array.from({ length: 12 }, (_, idx) =>
        writeC.execute({ path: `race-${idx}.txt`, content: `payload-${idx}` }, ctx)
      )
    );
    const okCount = concurrentResults.filter((res) => res.status === "ok").length;
    const limitCount = concurrentResults.filter(
      (res) => res.status === "failed" && res.errorCode === "file_limit_reached"
    ).length;
    assert.equal(okCount, 8);
    assert.equal(limitCount, 4);
    const listed = await listC.execute({}, ctx);
    assert.equal(listed.status, "ok");
    const filesOnDisk = String(listed.excerpt ?? "")
      .split("\n")
      .filter((line: string) => line.includes("race-"));
    assert.equal(filesOnDisk.length, 8);
  } finally {
    await fs.rm(base, { recursive: true, force: true });
    if (previousBaseDir === undefined) delete process.env["SANDBOX_BASE_DIR"];
    else process.env["SANDBOX_BASE_DIR"] = previousBaseDir;
  }
});

test("specialists search by pattern, read on, and open a saved result by its name", async () => {
  const workspace = await fixture();
  const run = (name: string, input: Record<string, unknown>) =>
    tool(workspace.tools, name).execute(input, { ...context(), maxOutputChars: 24_000 });
  const write = async (file: string, text: string) => {
    const target = path.join(workspace.paths.workspaceDir, file);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, text);
  };
  try {
    await write("a/b/c/d/deep.ts", "const total = sum(items[0]);\n");
    await write("a/b/c/d/deep.md", "total\n");
    await write(".sara-tool-outputs/tool_x.txt", "needle\n");
    await write("long.txt", Array.from({ length: 900 }, (_, i) => `row ${i + 1}`).join("\n"));

    const pattern = await run("search_files", { query: "t\\w+l = ", include: "*.ts" });
    assert.equal(pattern.excerpt, "a/b/c/d/deep.ts:1: const total = sum(items[0]);");
    const plain = await run("search_files", { query: "items[0]" });
    assert.equal(plain.excerpt, "a/b/c/d/deep.ts:1: const total = sum(items[0]);");

    const first = await run("read_file", { path: "long.txt" });
    assert.match(
      first.excerpt,
      /L400: row 400\n\[900 lines in all\. Read on with startLine 401\.\]$/
    );
    assert.equal(first.truncated, true);
    const last = await run("read_file", { path: "long.txt", startLine: 401, maxLines: 1_000 });
    assert.match(last.excerpt, /L900: row 900$/);
    assert.equal(last.truncated, false);

    const saved = await run("read_file", { path: ".sara-tool-outputs/tool_x.txt" });
    assert.equal(saved.excerpt, "L1: needle");
    assert.equal((await run("search_files", { query: "needle" })).status, "empty");
  } finally {
    await workspace.cleanup();
  }
});

test("at Vercel, specialists see the chat's files and long results are saved there", async (t) => {
  const workspace = await fixture();
  t.after(() => workspace.cleanup());
  const { workspaceDir } = workspace.paths;
  const vercel = await withFakeVercelSandboxes(t);
  assert.equal(await hasReadableFile(workspaceDir), false);
  assert.deepEqual(vercel.chats, [], "looking for files makes no sandbox");

  const output = Array.from({ length: 3_000 }, (_, i) => `row ${i + 1}`).join("\n");
  const spilled = await spillOversizedToolOutput({ toolName: "Bash", output, workspaceDir });
  const chatId = path.basename(path.dirname(workspaceDir));
  assert.deepEqual(vercel.chats, [`openedup-${chatId}`]);
  const read = await tool(workspace.tools, "read_file").execute(
    { path: spilled.relativePath, startLine: 2_999 },
    context()
  );
  assert.equal(read.excerpt, "L2999: row 2999\nL3000: row 3000");

  const files = path.join(vercel.root, `openedup-${chatId}`, "workspace");
  await fs.writeFile(path.join(files, "app.ts"), "one\ntwo\n");
  // An agent's copy is a folder of its own on this server, and has the same files at Vercel.
  const copy = path.join(path.dirname(workspaceDir), "subagents", "sub-1", "workspace");
  assert.equal(await hasReadableFile(copy), true);
  const check = await verifyRepositoryCitations(copy, "See app.ts:2 and app.ts:3.");
  assert.deepEqual([check.verified, check.unverified], [["app.ts:2"], ["app.ts:3"]]);
});

test("read_file gives the text of a PDF, and a picture only where one can be shown", async () => {
  const workspace = await fixture();
  try {
    const objects = [
      "<</Type/Catalog/Pages 2 0 R>>",
      "<</Type/Pages/Kids[3 0 R]/Count 1>>",
      "<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
      "<</Length 40>>stream\nBT /F1 12 Tf 20 100 Td (Hello PDF) Tj ET\nendstream",
      "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
    ];
    const body = objects.map((object, index) => `${index + 1} 0 obj${object}endobj`).join("\n");
    const folder = workspace.paths.workspaceDir;
    await fs.writeFile(
      path.join(folder, "a.pdf"),
      `%PDF-1.4\n${body}\ntrailer<</Root 1 0 R/Size 6>>\n%%EOF`
    );
    const picture = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1]);
    await fs.writeFile(path.join(folder, "a.png"), picture);
    const read = tool(workspace.tools, "read_file");

    const pdf = await read.execute({ path: "a.pdf" }, context());
    assert.equal(pdf.excerpt, "L1: --- Page 1 of 1 ---\nL2: Hello PDF");
    assert.equal((await read.execute({ path: "a.png" }, context())).errorCode, "binary_file");
    const shown: unknown[] = [];
    await read.execute(
      { path: "a.png" },
      { ...context(), showImage: (image) => shown.push(image) }
    );
    assert.deepEqual(shown, [{ mimeType: "image/png", base64Data: picture.toString("base64") }]);
  } finally {
    await workspace.cleanup();
  }
});
