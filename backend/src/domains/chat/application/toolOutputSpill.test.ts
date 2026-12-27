import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  DEFAULT_SPILL_MAX_CHARS,
  DEFAULT_SPILL_MAX_LINES,
  SPILL_DIR_NAME,
  pruneStaleToolResults,
  spillOversizedToolOutput,
  type PruneToolResultMessage,
} from "./toolOutputSpill.js";

async function withTempDir(fn: (dir: string) => Promise<void>): Promise<void> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "sara-spill-test-"));
  try {
    await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

/** Room for the "omitted" marker and the note that says where the full result is. */
const NOTE_CHARS = 800;

test("returns output verbatim when within both line and char limits", async () => {
  await withTempDir(async (workspaceDir) => {
    const exactLines = "a line of code\n".repeat(DEFAULT_SPILL_MAX_LINES);
    const result = await spillOversizedToolOutput({
      toolName: "Read",
      output: exactLines,
      workspaceDir,
    });

    assert.equal(result.spilled, false);
    assert.equal(result.content, exactLines);
    assert.equal("relativePath" in result, false);
    assert.equal(result.totalLines, DEFAULT_SPILL_MAX_LINES);
    assert.equal(result.totalChars, exactLines.length);

    const exactChars = "x".repeat(DEFAULT_SPILL_MAX_CHARS);
    const charResult = await spillOversizedToolOutput({
      toolName: "Bash",
      output: exactChars,
      workspaceDir,
    });
    assert.equal(charResult.spilled, false);
    assert.equal(charResult.content, exactChars);

    const spillDirExists = await fs
      .stat(path.join(workspaceDir, SPILL_DIR_NAME))
      .then(() => true)
      .catch(() => false);
    assert.equal(spillDirExists, false);
  });
});

test("spills oversized output to .sara-tool-outputs with clean head/tail preview and footer", async () => {
  await withTempDir(async (workspaceDir) => {
    const lines = Array.from(
      { length: 2_600 },
      (_, idx) => `ROW_${String(idx + 1).padStart(4, "0")}: ${"payload_".repeat(6)}`
    );
    const output = lines.join("\n");

    const result = await spillOversizedToolOutput({
      toolName: "Bash",
      output,
      workspaceDir,
    });

    assert.equal(result.spilled, true);
    assert.ok(result.relativePath?.startsWith(`${SPILL_DIR_NAME}/tool_`));
    assert.ok(result.relativePath?.endsWith(".txt"));
    assert.equal(result.totalLines, 2_600);
    assert.equal(result.totalChars, output.length);

    const savedOnDisk = await fs.readFile(path.join(workspaceDir, result.relativePath!), "utf8");
    assert.equal(savedOnDisk, output);

    assert.ok(result.content.includes("ROW_0001:"));
    assert.ok(result.content.includes("ROW_2600:"));
    assert.ok(!result.content.includes("ROW_1300:"));
    // The note names the first line that is missing, so the model can go straight to it.
    const firstMissing = Number(result.content.match(/from line (\d+)/)?.[1]);
    const row = (line: number) => `ROW_${String(line).padStart(4, "0")}:`;
    assert.ok(result.content.includes(row(firstMissing - 1)));
    assert.ok(!result.content.includes(row(firstMissing)));
    assert.ok(result.content.includes(result.relativePath!));
    assert.match(result.content, /Read "\.sara-tool-outputs\/[^"]+" from line \d+/);
    assert.match(result.content, /or search in it/);
    assert.match(result.content, /\d+ lines \/ \d+ bytes omitted/);
    assert.ok(result.content.length < DEFAULT_SPILL_MAX_CHARS + NOTE_CHARS);
    assert.ok(result.content.length > DEFAULT_SPILL_MAX_CHARS * 0.9, "the preview uses the room");
  });
});

test("triggers spill when line limit is exceeded even if char count is small", async () => {
  await withTempDir(async (workspaceDir) => {
    const total = DEFAULT_SPILL_MAX_LINES + 30;
    const output = Array.from({ length: total }, (_, idx) => `L${idx + 1}`).join("\n");
    assert.ok(output.length < DEFAULT_SPILL_MAX_CHARS);

    const result = await spillOversizedToolOutput({
      toolName: "search_files",
      output,
      workspaceDir,
    });

    assert.equal(result.spilled, true);
    assert.equal(result.totalLines, total);
    assert.ok(result.content.includes("L1\n"));
    assert.ok(result.content.includes(`L${total}`));
    assert.ok(!result.content.includes("L1420\n"));
    const kept = result.content.split("\n").filter((line) => /^L\d+$/.test(line)).length;
    assert.ok(kept <= DEFAULT_SPILL_MAX_LINES && kept > DEFAULT_SPILL_MAX_LINES * 0.9);
    assert.match(result.content, new RegExp(`${total - kept} lines \\/ \\d+ bytes omitted`));
  });
});

test("sanitizes malicious toolName and rejects symlink escaping workspaceDir", async () => {
  await withTempDir(async (workspaceDir) => {
    const output = "A".repeat(DEFAULT_SPILL_MAX_CHARS + 1_000);
    const sanitizedResult = await spillOversizedToolOutput({
      toolName: "../../../../etc/passwd\0;rm -rf",
      output,
      workspaceDir,
    });

    assert.equal(sanitizedResult.spilled, true);
    assert.ok(sanitizedResult.relativePath);
    assert.ok(!sanitizedResult.relativePath.includes(".."));
    const resolvedTarget = await fs.realpath(path.join(workspaceDir, sanitizedResult.relativePath));
    const resolvedWorkspace = await fs.realpath(workspaceDir);
    assert.ok(
      resolvedTarget.startsWith(`${resolvedWorkspace}${path.sep}${SPILL_DIR_NAME}${path.sep}`)
    );
  });

  await withTempDir(async (outerDir) => {
    const workspaceDir = path.join(outerDir, "ws");
    const outsideDir = path.join(outerDir, "outside");
    await fs.mkdir(workspaceDir, { recursive: true });
    await fs.mkdir(outsideDir, { recursive: true });
    await fs.symlink(outsideDir, path.join(workspaceDir, SPILL_DIR_NAME));

    const output = "B".repeat(DEFAULT_SPILL_MAX_CHARS + 1_000);
    const result = await spillOversizedToolOutput({
      toolName: "Bash",
      output,
      workspaceDir,
    });

    assert.equal(result.spilled, false);
    assert.equal("relativePath" in result, false);
    assert.ok(result.content.length < DEFAULT_SPILL_MAX_CHARS + NOTE_CHARS);
    const outsideEntries = await fs.readdir(outsideDir);
    assert.deepEqual(outsideEntries, []);
  });
});

test("falls back cleanly without throwing when workspaceDir is missing or unwritable", async () => {
  const output = Array.from({ length: 2_200 }, (_, i) => `entry ${i}: ${"x".repeat(40)}`).join(
    "\n"
  );

  const noWs = await spillOversizedToolOutput({
    toolName: "Read",
    output,
  });
  assert.equal(noWs.spilled, false);
  assert.equal("relativePath" in noWs, false);
  assert.ok(noWs.content.includes("entry 0:"));
  assert.ok(noWs.content.includes("entry 2199:"));
  assert.ok(noWs.content.length < DEFAULT_SPILL_MAX_CHARS + NOTE_CHARS);

  await withTempDir(async (dir) => {
    const fileAsWorkspace = path.join(dir, "not-a-directory");
    await fs.writeFile(fileAsWorkspace, "blocking-file", "utf8");

    const failedWrite = await spillOversizedToolOutput({
      toolName: "Read",
      output,
      workspaceDir: fileAsWorkspace,
    });
    assert.equal(failedWrite.spilled, false);
    assert.equal("relativePath" in failedWrite, false);
    assert.ok(failedWrite.content.includes("entry 0:"));
    assert.ok(failedWrite.content.length < DEFAULT_SPILL_MAX_CHARS + NOTE_CHARS);
  });
});

test("never cuts a character in half on single-line output", async () => {
  const output = "😀".repeat(DEFAULT_SPILL_MAX_CHARS); // two UTF-16 code units each, 1 line
  const result = await spillOversizedToolOutput({
    toolName: "Bash",
    output,
    previewChars: 1000,
  });

  assert.equal(result.spilled, false);
  assert.equal(result.totalLines, 1);
  assert.equal(result.totalChars, output.length);
  assert.ok(result.content.length < output.length);
  assert.equal(Buffer.from(result.content, "utf8").toString("utf8"), result.content);
});

test("pruneStaleToolResults keeps recent turns verbatim, prunes older oversized results immutably, and preserves pairing", () => {
  const oldOutput = `${"first line of old output\n".repeat(30)}${"x".repeat(600)}\n[Saved to ".sara-tool-outputs/tool_bash_abc12345.txt"]`;
  const shortOutput = "short result under threshold";
  const recentOutput1 = "R1_".repeat(500);
  const recentOutput2 = "R2_".repeat(500);

  const original: PruneToolResultMessage[] = [
    { role: "user", content: "Inspect logs and fix bug" },
    {
      role: "assistant",
      content: [
        { type: "tool_use", id: "call_1", name: "Bash", input: { command: "ls" } },
        { type: "tool_use", id: "call_2", name: "Read", input: { path: "a.ts" } },
      ],
    },
    {
      role: "user",
      content: [
        { type: "tool_result", tool_use_id: "call_1", content: oldOutput, is_error: false },
        { type: "tool_result", tool_use_id: "call_2", content: shortOutput },
        { type: "text", text: "additional user note" },
      ],
    },
    {
      role: "assistant",
      content: [{ type: "tool_use", id: "call_3", name: "Read", input: { path: "b.ts" } }],
    },
    {
      role: "user",
      content: [{ type: "tool_result", tool_use_id: "call_3", content: recentOutput1 }],
    },
    {
      role: "assistant",
      content: [{ type: "tool_use", id: "call_4", name: "Read", input: { path: "c.ts" } }],
    },
    {
      role: "user",
      content: [{ type: "tool_result", tool_use_id: "call_4", content: recentOutput2 }],
    },
  ];

  const snapshot = JSON.stringify(original);
  const pruned = pruneStaleToolResults(original);

  // Input messages/objects were never mutated
  assert.equal(JSON.stringify(original), snapshot);

  assert.equal(pruned.prunedCount, 1);
  assert.ok(pruned.charsSaved > 800);

  const oldBlocks = pruned.messages[2]!.content as Array<Record<string, unknown>>;
  assert.equal(oldBlocks[0]!["type"], "tool_result");
  assert.equal(oldBlocks[0]!["tool_use_id"], "call_1");
  assert.equal(oldBlocks[0]!["is_error"], false);

  const receipt = oldBlocks[0]!["content"] as string;
  assert.ok(receipt.startsWith("[Pruned tool output"));
  assert.equal(receipt.includes("\n"), false);
  assert.equal(receipt.includes("\r"), false);
  assert.ok(receipt.includes(".sara-tool-outputs/tool_bash_abc12345.txt"));
  assert.ok(receipt.includes("first line of old output"));

  // Short block and text block in older turn stay intact
  assert.equal(oldBlocks[1]!["content"], shortOutput);
  assert.equal(oldBlocks[2]!["text"], "additional user note");

  // Latest 2 assistant turns' tool results stay verbatim
  const recent1Blocks = pruned.messages[4]!.content as Array<Record<string, unknown>>;
  const recent2Blocks = pruned.messages[6]!.content as Array<Record<string, unknown>>;
  assert.equal(recent1Blocks[0]!["content"], recentOutput1);
  assert.equal(recent2Blocks[0]!["content"], recentOutput2);

  // Idempotent on second pass
  const secondPass = pruneStaleToolResults(pruned.messages);
  assert.equal(secondPass.prunedCount, 0);
  assert.equal(secondPass.charsSaved, 0);
});

test("pruneStaleToolResults supports custom keepRecentTurns and minPruneChars", () => {
  const messages: PruneToolResultMessage[] = [
    { role: "user", content: "hi" },
    { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "Read", input: {} }] },
    {
      role: "user",
      content: [{ type: "tool_result", tool_use_id: "t1", content: "Z".repeat(300) }],
    },
    { role: "assistant", content: [{ type: "tool_use", id: "t2", name: "Read", input: {} }] },
    {
      role: "user",
      content: [{ type: "tool_result", tool_use_id: "t2", content: "Y".repeat(300) }],
    },
  ];

  const keep1 = pruneStaleToolResults(messages, { keepRecentTurns: 1, minPruneChars: 250 });
  assert.equal(keep1.prunedCount, 1);
  assert.ok(
    (
      (keep1.messages[2]!.content as Array<Record<string, unknown>>)[0]!["content"] as string
    ).startsWith("[Pruned tool output")
  );
  assert.equal(
    (keep1.messages[4]!.content as Array<Record<string, unknown>>)[0]!["content"],
    "Y".repeat(300)
  );

  const keep0 = pruneStaleToolResults(messages, { keepRecentTurns: 0, minPruneChars: 250 });
  assert.equal(keep0.prunedCount, 2);

  // Asked for only a little room, it clears the oldest result and leaves the next one whole.
  const freeSome = pruneStaleToolResults(messages, {
    keepRecentTurns: 0,
    minPruneChars: 250,
    charsToFree: 10,
  });
  assert.equal(freeSome.prunedCount, 1);
  assert.equal(
    (freeSome.messages[4]!.content as Array<Record<string, unknown>>)[0]!["content"],
    "Y".repeat(300)
  );
});
