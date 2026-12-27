import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import {
  MAX_READ_BYTES,
  cleanupSandbox,
  initSandbox,
  type SandboxPaths,
  type SkillMount,
} from "../../../platform/sandbox/sandboxManager.js";
import {
  EDIT_TOOL_DEFINITION,
  GLOB_TOOL_DEFINITION,
  READ_TOOL_DEFINITION,
  SANDBOX_TOOLS,
} from "../../../platform/sandbox/toolDefinitions.js";
import { executeSandboxTool } from "./sandboxTools.js";
import { recordBashCpuUsage, resetRateLimitsForTesting } from "./rateLimits.js";
import type { SkillChatPort } from "./skillChatPort.js";
import {
  executeRead,
  executeWrite,
  executeEdit,
  executeGlob,
} from "../../../testSupport/fileTools.js";

const createdConvIds: string[] = [];

function withSandbox(
  baseDir: string,
  convId: string,
  skills: SkillMount[] = []
): { paths: SandboxPaths } {
  process.env["SANDBOX_BASE_DIR"] = baseDir;
  createdConvIds.push(convId);
  const paths = initSandbox(convId, skills);
  return { paths };
}

const contentOf = (file: string, paths: SandboxPaths) =>
  fs.readFileSync(path.join(paths.workspaceDir, file), "utf8");

describe("Milestone M5b: Edit, Glob, and Read offset/limit", () => {
  let tmpRoot = "";
  let origSandboxBase: string | undefined;

  before(() => {
    origSandboxBase = process.env["SANDBOX_BASE_DIR"];
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "sandbox-m5b-test-"));
    process.env["SANDBOX_BASE_DIR"] = tmpRoot;
  });

  after(() => {
    for (const convId of createdConvIds) {
      cleanupSandbox(convId);
    }
    if (origSandboxBase === undefined) {
      delete process.env["SANDBOX_BASE_DIR"];
    } else {
      process.env["SANDBOX_BASE_DIR"] = origSandboxBase;
    }
    if (tmpRoot && fs.existsSync(tmpRoot)) {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  test("Edit performs exact single match replacement including literal $ tokens", async () => {
    const { paths } = withSandbox(tmpRoot, "conv-edit-single");
    await executeWrite("app.ts", 'const msg = "hello";\nconsole.log(msg);\n', paths);

    const res = await executeEdit("app.ts", '"hello"', '"$& $1 $$ world"', paths);
    assert.equal(res.isError, undefined);
    assert.ok(res.content.includes("Successfully updated app.ts"));
    assert.ok(res.content.includes("1 replacement"));
    assert.ok(res.content.includes("bytes"));

    assert.equal(contentOf("app.ts", paths), 'const msg = "$& $1 $$ world";\nconsole.log(msg);\n');
  });

  test("Edit supports empty newString deletion", async () => {
    const { paths } = withSandbox(tmpRoot, "conv-edit-delete");
    await executeWrite("notes.txt", "alpha\nREMOVE_ME\nbeta\n", paths);

    const res = await executeEdit("notes.txt", "REMOVE_ME\n", "", paths);
    assert.equal(res.isError, undefined);
    assert.equal(contentOf("notes.txt", paths), "alpha\nbeta\n");
  });

  test("Edit returns informative ambiguity error on multiple matches unless replaceAll is true", async () => {
    const { paths } = withSandbox(tmpRoot, "conv-edit-multi");
    const original = "const a = 1;\nconst b = 1;\nconst c = 1;\n";
    await executeWrite("nums.ts", original, paths);

    const ambiguous = await executeEdit("nums.ts", "= 1;", "= 2;", paths);
    assert.equal(ambiguous.isError, true);
    assert.match(ambiguous.content, /3 times/);
    assert.match(ambiguous.content, /replaceAll:\s*true/);
    assert.equal(contentOf("nums.ts", paths), original);

    const replaced = await executeEdit("nums.ts", "= 1;", "= 2;", paths, { replaceAll: true });
    assert.equal(replaced.isError, undefined);
    assert.ok(replaced.content.includes("3 replacements"));
    assert.equal(contentOf("nums.ts", paths), "const a = 2;\nconst b = 2;\nconst c = 2;\n");
  });

  test("Edit fails cleanly on missing file, not-found text, empty oldString, identical strings, directory, and >MAX_READ_BYTES", async () => {
    const { paths } = withSandbox(tmpRoot, "conv-edit-errors");

    const missing = await executeEdit("does-not-exist.ts", "a", "b", paths);
    assert.equal(missing.isError, true);
    assert.match(missing.content, /File not found/);

    await executeWrite("sample.txt", "hello world", paths);

    const notFound = await executeEdit("sample.txt", "xyz", "abc", paths);
    assert.equal(notFound.isError, true);
    assert.match(notFound.content, /oldString not found/);

    const emptyOld = await executeEdit("sample.txt", "", "abc", paths);
    assert.equal(emptyOld.isError, true);
    assert.match(emptyOld.content, /non-empty/);

    const same = await executeEdit("sample.txt", "hello", "hello", paths);
    assert.equal(same.isError, true);
    assert.match(same.content, /identical/);

    fs.mkdirSync(path.join(paths.workspaceDir, "subdir"), { recursive: true });
    const dirEdit = await executeEdit("subdir", "a", "b", paths);
    assert.equal(dirEdit.isError, true);
    assert.match(dirEdit.content, /not a file/);

    const hugePath = path.join(paths.workspaceDir, "huge.txt");
    fs.writeFileSync(hugePath, Buffer.alloc(MAX_READ_BYTES + 1, "a"));
    const tooLarge = await executeEdit("huge.txt", "a", "b", paths);
    assert.equal(tooLarge.isError, true);
    assert.match(tooLarge.content, /5MB/);
  });

  test("Edit blocks /mnt/skills modifications, path traversal, and symlink escapes", async () => {
    const skillDir = path.join(tmpRoot, "skill-src");
    fs.mkdirSync(skillDir, { recursive: true });
    const skillMd = "# Original Skill\n";
    fs.writeFileSync(path.join(skillDir, "SKILL.md"), skillMd, "utf8");
    const sha256 = createHash("sha256").update(skillMd).digest("hex");

    const { paths } = withSandbox(tmpRoot, "conv-edit-sec", [
      {
        name: "demo-skill",
        scope: "builtin",
        storagePath: skillDir,
        files: [{ relativePath: "SKILL.md", sha256 }],
      },
    ]);

    const mntAttempt = await executeEdit(
      "/mnt/skills/builtin/demo-skill/SKILL.md",
      "Original",
      "Hacked",
      paths
    );
    assert.equal(mntAttempt.isError, true);
    assert.match(mntAttempt.content, /read-only/i);
    assert.equal(
      (await executeRead("/mnt/skills/builtin/demo-skill/SKILL.md", paths)).content,
      "1\t# Original Skill"
    );

    const relMntAttempt = await executeEdit(
      "mnt/skills/builtin/demo-skill/SKILL.md",
      "Original",
      "Hacked",
      paths
    );
    assert.equal(relMntAttempt.isError, true);
    assert.match(relMntAttempt.content, /read-only/i);

    const outsideFile = path.join(tmpRoot, "outside-target.txt");
    fs.writeFileSync(outsideFile, "do not touch", "utf8");

    const traversal = await executeEdit("../../outside-target.txt", "do not", "pwned", paths);
    assert.equal(traversal.isError, true);
    assert.match(traversal.content, /Path traversal escape/i);
    assert.equal(fs.readFileSync(outsideFile, "utf8"), "do not touch");

    const linkPath = path.join(paths.workspaceDir, "escape.txt");
    try {
      fs.symlinkSync(outsideFile, linkPath);
    } catch {
      return;
    }
    const symlinkEdit = await executeEdit("escape.txt", "do not", "pwned", paths);
    assert.equal(symlinkEdit.isError, true);
    assert.match(symlinkEdit.content, /Symlink escape/i);
    assert.equal(fs.readFileSync(outsideFile, "utf8"), "do not touch");
  });

  test("Glob matches recursive **/*.ts, single-level *.ts, ?, and escapes regex characters", async () => {
    const { paths } = withSandbox(tmpRoot, "conv-glob-match");
    await executeWrite("root.ts", "export {};", paths);
    await executeWrite("root.js", "export {};", paths);
    await executeWrite("src/a.ts", "export {};", paths);
    await executeWrite("src/nested/b.ts", "export {};", paths);
    await executeWrite("src/nested/file1.ts", "export {};", paths);
    await executeWrite("src/nested/file12.ts", "export {};", paths);
    await executeWrite("src/special+file[1].ts", "export {};", paths);

    const allTs = await executeGlob("**/*.ts", paths);
    assert.equal(allTs.isError, undefined);
    assert.deepEqual(allTs.content.split("\n"), [
      "root.ts",
      "src/a.ts",
      "src/nested/b.ts",
      "src/nested/file1.ts",
      "src/nested/file12.ts",
      "src/special+file[1].ts",
    ]);

    const topTs = await executeGlob("*.ts", paths);
    assert.equal(topTs.content, "root.ts");

    const qMatch = await executeGlob("src/nested/file?.ts", paths);
    assert.equal(qMatch.content, "src/nested/file1.ts");

    const specialMatch = await executeGlob("src/special+file[1].ts", paths);
    assert.equal(specialMatch.content, "src/special+file[1].ts");

    const noneMatch = await executeGlob("**/*.py", paths);
    assert.equal(noneMatch.isError, undefined);
    assert.equal(noneMatch.content, "(No matching files)");
  });

  test("Glob skips symlinks, .git, node_modules, .sara-tool-outputs and blocks traversal", async () => {
    const { paths } = withSandbox(tmpRoot, "conv-glob-sec");
    await executeWrite("src/app.ts", "ok", paths);
    await executeWrite(".git/config.ts", "skip", paths);
    await executeWrite("node_modules/pkg/index.ts", "skip", paths);
    await executeWrite(".sara-tool-outputs/out.ts", "skip", paths);

    const outsideDir = path.join(tmpRoot, "outside-glob-dir");
    fs.mkdirSync(outsideDir, { recursive: true });
    fs.writeFileSync(path.join(outsideDir, "secret.ts"), "secret", "utf8");

    try {
      fs.symlinkSync(outsideDir, path.join(paths.workspaceDir, "symdir"), "dir");
      fs.symlinkSync(
        path.join(outsideDir, "secret.ts"),
        path.join(paths.workspaceDir, "symfile.ts")
      );
    } catch {
      // ignore if symlinks are unsupported
    }

    const res = await executeGlob("**/*.ts", paths);
    assert.equal(res.isError, undefined);
    assert.equal(res.content, "src/app.ts");

    const parentTraversal = await executeGlob("../*.ts", paths);
    assert.equal(parentTraversal.isError, true);
    assert.match(parentTraversal.content, /traversal/i);

    const absPattern = await executeGlob("/etc/*", paths);
    assert.equal(absPattern.isError, true);
    assert.match(absPattern.content, /relative/i);

    const emptyPattern = await executeGlob("", paths);
    assert.equal(emptyPattern.isError, true);
  });

  test("Glob caps results at maxResults (and default 100) and resists ReDoS patterns", async () => {
    const { paths } = withSandbox(tmpRoot, "conv-glob-cap");
    for (let i = 0; i < 110; i++) {
      const padded = String(i).padStart(3, "0");
      await executeWrite(`dir/f_${padded}.ts`, `// ${i}`, paths);
    }

    const capped3 = await executeGlob("**/*.ts", paths, { maxResults: 3 });
    assert.equal(capped3.isError, undefined);
    assert.deepEqual(capped3.content.split("\n"), [
      "dir/f_000.ts",
      "dir/f_001.ts",
      "dir/f_002.ts",
      "[107 more files match. Use a narrower pattern or a higher maxResults.]",
    ]);

    const defaultCap = await executeGlob("**/*.ts", paths);
    assert.equal(defaultCap.isError, undefined);
    assert.equal(defaultCap.content.split("\n").length, 101);

    // Pathological pattern should complete promptly without backtracking explosion
    await executeWrite("a".repeat(60) + "c.ts", "x", paths);
    const start = Date.now();
    const redosRes = await executeGlob("**/**/**/**/**/a*a*a*a*a*a*a*a*b.ts", paths);
    const elapsedMs = Date.now() - start;
    assert.equal(redosRes.isError, undefined);
    assert.equal(redosRes.content, "(No matching files)");
    assert.ok(elapsedMs < 500, `Glob took ${elapsedMs}ms on pathological pattern`);
  });

  test("Read numbers its lines and supports 1-indexed offset and limit", async () => {
    const { paths } = withSandbox(tmpRoot, "conv-read-slice");
    const fullText = "line1\nline2\nline3\nline4\nline5\n";
    await executeWrite(".sara-tool-outputs/spill-1.txt", fullText, paths);

    const defaultRead = await executeRead(".sara-tool-outputs/spill-1.txt", paths);
    assert.equal(defaultRead.isError, undefined);
    assert.equal(defaultRead.content, "1\tline1\n2\tline2\n3\tline3\n4\tline4\n5\tline5");

    const sliced = await executeRead(".sara-tool-outputs/spill-1.txt", paths, {
      offset: 2,
      limit: 3,
    });
    assert.equal(sliced.isError, undefined);
    assert.equal(
      sliced.content,
      "2\tline2\n3\tline3\n4\tline4\n[Lines 2–4 of 5. Read on with offset 5.]"
    );

    const offsetOnly = await executeRead(".sara-tool-outputs/spill-1.txt", paths, { offset: 4 });
    assert.equal(offsetOnly.content, "4\tline4\n5\tline5\n[Lines 4–5 of 5.]");

    const limitOnly = await executeRead(".sara-tool-outputs/spill-1.txt", paths, { limit: 2 });
    assert.equal(limitOnly.content, "1\tline1\n2\tline2\n[Lines 1–2 of 5. Read on with offset 3.]");

    const pastEof = await executeRead(".sara-tool-outputs/spill-1.txt", paths, {
      offset: 50,
      limit: 10,
    });
    assert.equal(pastEof.isError, undefined);
    assert.equal(pastEof.content, "[This file has only 5 lines.]");

    const badOffset = await executeRead(".sara-tool-outputs/spill-1.txt", paths, { offset: -1 });
    assert.equal(badOffset.isError, true);

    const badLimit = await executeRead(".sara-tool-outputs/spill-1.txt", paths, { limit: -2 });
    assert.equal(badLimit.isError, true);
  });

  test("sandboxTools exposes Edit, Glob, and extended Read and executes them via executeSandboxTool", async () => {
    const { paths } = withSandbox(tmpRoot, "conv-tools-dispatch");
    const toolNames = SANDBOX_TOOLS.map((t) => t.name);
    assert.ok(toolNames.includes("Edit"));
    assert.ok(toolNames.includes("Glob"));
    assert.ok("offset" in READ_TOOL_DEFINITION.input_schema.properties);
    assert.ok("limit" in READ_TOOL_DEFINITION.input_schema.properties);
    assert.equal(EDIT_TOOL_DEFINITION.name, "Edit");
    assert.equal(GLOB_TOOL_DEFINITION.name, "Glob");

    await executeSandboxTool(
      "Write",
      { path: "src/mod.ts", content: "one\ntwo\nthree\ntwo\n" },
      "conv-tools-dispatch",
      paths
    );

    const globRes = await executeSandboxTool(
      "Glob",
      { pattern: "**/*.ts", maxResults: 10 },
      "conv-tools-dispatch",
      paths
    );
    assert.equal(globRes.isError, undefined);
    assert.equal(globRes.content, "src/mod.ts");

    const editErr = await executeSandboxTool(
      "Edit",
      { path: "src/mod.ts", oldString: "two", newString: "TWO" },
      "conv-tools-dispatch",
      paths
    );
    assert.equal(editErr.isError, true);

    const editOk = await executeSandboxTool(
      "Edit",
      { path: "src/mod.ts", oldString: "two", newString: "TWO", replaceAll: true },
      "conv-tools-dispatch",
      paths
    );
    assert.equal(editOk.isError, undefined);

    const readSlice = await executeSandboxTool(
      "Read",
      { path: "src/mod.ts", offset: 2, limit: 2 },
      "conv-tools-dispatch",
      paths
    );
    assert.equal(readSlice.isError, undefined);
    assert.equal(readSlice.content, "2\tTWO\n3\tthree\n[Lines 2–3 of 4. Read on with offset 4.]");
  });

  test("executeSandboxTool forwards userId and conversationId to executeBash for quota tracking", async () => {
    resetRateLimitsForTesting();
    const { paths } = withSandbox(tmpRoot, "conv-bash-quota");
    const dummyPort = {
      getConversationSkills: async () => [],
      listVisible: async () => [],
      getUnpreloadedExplicitSkills: async () => [],
      logUsage: async () => undefined,
    } as unknown as SkillChatPort;

    try {
      recordBashCpuUsage("user-quota-test", 1_000_000);
      const blocked = await executeSandboxTool(
        "Bash",
        { command: "echo hi" },
        "conv-bash-quota",
        paths,
        dummyPort,
        "user-quota-test",
        null
      );
      assert.equal(blocked.isError, true);
      assert.match(blocked.content, /Daily sandbox CPU quota exceeded/);
    } finally {
      resetRateLimitsForTesting();
    }
  });
});
