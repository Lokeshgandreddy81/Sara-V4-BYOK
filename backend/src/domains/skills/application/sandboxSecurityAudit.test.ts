import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  initSandbox,
  cleanupSandbox,
  resolveSandboxPath,
  SandboxSecurityError,
} from "../../../platform/sandbox/sandboxManager.js";
import { executeWrite } from "../../../testSupport/fileTools.js";

test("SECURITY AUDIT: Symlink traversal via non-existent nested target is strictly blocked", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sec-audit-symlink-"));
  const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), "sec-audit-outside-"));
  process.env["SANDBOX_BASE_DIR"] = tmpDir;

  const convId = "conv-sec-symlink";
  const paths = initSandbox(convId, []);

  try {
    // Attacker creates a symlink inside the workspace pointing to an outside directory
    const linkPath = path.join(paths.workspaceDir, "escape_link");
    try {
      fs.symlinkSync(outsideDir, linkPath, "dir");
    } catch {
      // If symlinks not permitted on environment, skip
      return;
    }

    // Attempting to resolve or write to a non-existent child inside escape_link must be blocked!
    assert.throws(
      () => resolveSandboxPath("escape_link/pwned.txt", paths, false),
      (err: unknown) =>
        err instanceof SandboxSecurityError &&
        err.message.includes("Symlink escape from workspace detected")
    );

    // Attempting executeWrite to that path must fail safely
    const writeRes = await executeWrite("escape_link/pwned.txt", "malicious payload", paths);
    assert.equal(writeRes.isError, true);
    assert.ok(writeRes.content.includes("Symlink escape from workspace detected"));
    assert.equal(
      fs.existsSync(path.join(outsideDir, "pwned.txt")),
      false,
      "Payload must NOT be written to outside directory"
    );
  } finally {
    cleanupSandbox(convId);
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(outsideDir, { recursive: true, force: true });
  }
});

test("SECURITY AUDIT: postgresPlaceholders correctly ignores question marks inside SQL comments", async () => {
  const { queryPostgres } = await import("../../../platform/database/postgres.js");

  // We can test postgresPlaceholders behavior by querying with comments containing '?'
  // Using Mock executor
  let executedSql = "";
  let executedValues: readonly unknown[] = [];
  const mockExecutor = {
    async query<Row extends object = Record<string, unknown>>(
      sql: string,
      values?: readonly unknown[]
    ) {
      executedSql = sql;
      executedValues = values ?? [];
      return { rows: [] as Row[], rowCount: 0 } as unknown as import("pg").QueryResult<Row>;
    },
  };

  const sqlWithComments = `
    -- Should this query convert? No!
    /* Is this a block comment? Also no! */
    SELECT id, title FROM scheduled_tasks WHERE user_id = ? AND is_active = ?
  `;

  await queryPostgres(sqlWithComments, ["usr-123", 1], mockExecutor);

  assert.ok(executedSql.includes("$1"), "First actual placeholder should be $1");
  assert.ok(executedSql.includes("$2"), "Second actual placeholder should be $2");
  assert.ok(
    !executedSql.includes("$3"),
    "There should be no third placeholder generated from comments"
  );
  assert.deepEqual(executedValues, ["usr-123", 1]);
});
