import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import os from "node:os";
import {
  SQL_LAB_DEFAULT_TIMEOUT_MS,
  SQL_LAB_MAX_ROWS,
  type SqlCellValue,
  type SqlResultSet,
  type SqlTableSchemaSummary,
} from "@charan-interiors/contracts";
import { createToolConcurrencyQueue } from "./agentLoopResilience.js";
import { learnerProcessEnvironment } from "./codingRunner.js";

const ALLOWED_LEADING_KEYWORDS = new Set(["SELECT", "WITH", "VALUES", "EXPLAIN"]);

const FORBIDDEN_KEYWORDS_RE =
  /\b(?:INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|ATTACH|DETACH|PRAGMA|VACUUM|REINDEX|REPLACE|BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)\b/i;

/**
 * Strips SQL comments (`-- ...` and `/* ... *\/`) and replaces string literals with `''`
 * so we can safely inspect statement separators and leading keywords.
 */
function stripCommentsAndLiterals(sql: string): string {
  let out = "";
  let i = 0;
  const len = sql.length;

  while (i < len) {
    const ch = sql[i];
    const next = sql[i + 1];

    // Line comment
    if (ch === "-" && next === "-") {
      i += 2;
      while (i < len && sql[i] !== "\n") i += 1;
      out += " ";
      continue;
    }

    // Block comment
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < len && !(sql[i] === "*" && sql[i + 1] === "/")) i += 1;
      i += 2;
      out += " ";
      continue;
    }

    // Single-quoted string literal
    if (ch === "'") {
      i += 1;
      while (i < len) {
        if (sql[i] === "'" && sql[i + 1] === "'") {
          i += 2;
          continue;
        }
        if (sql[i] === "'") {
          i += 1;
          break;
        }
        i += 1;
      }
      out += " '' ";
      continue;
    }

    // Double-quoted identifier
    if (ch === '"') {
      i += 1;
      while (i < len) {
        if (sql[i] === '"' && sql[i + 1] === '"') {
          i += 2;
          continue;
        }
        if (sql[i] === '"') {
          i += 1;
          break;
        }
        i += 1;
      }
      out += ' "" ';
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

export function validateLearnerSql(
  sql: string
): { ok: true; normalizedSql: string } | { ok: false; error: string } {
  const trimmed = sql.trim();
  if (!trimmed) {
    return { ok: false, error: "SQL query cannot be empty." };
  }

  const scrubbed = stripCommentsAndLiterals(trimmed).trim();
  if (!scrubbed) {
    return { ok: false, error: "SQL query contains only comments." };
  }

  // Allow at most one optional trailing semicolon; reject multi-statement queries.
  const withoutTrailingSemi = scrubbed.replace(/;\s*$/, "");
  if (withoutTrailingSemi.includes(";")) {
    return {
      ok: false,
      error: "Multi-statement SQL is not allowed. Submit a single read-only query.",
    };
  }

  const firstKeywordMatch = /^([A-Za-z_]+)/.exec(withoutTrailingSemi.trimStart());
  const leadingKeyword = firstKeywordMatch?.[1]?.toUpperCase() ?? "";
  if (!ALLOWED_LEADING_KEYWORDS.has(leadingKeyword)) {
    return {
      ok: false,
      error: `Only read-only queries (SELECT, WITH, VALUES, EXPLAIN) are allowed; received "${leadingKeyword || "unknown"}".`,
    };
  }

  if (FORBIDDEN_KEYWORDS_RE.test(withoutTrailingSemi)) {
    return {
      ok: false,
      error: "Write, DDL, transaction, and PRAGMA statements are blocked in the SQL sandbox.",
    };
  }

  return {
    ok: true,
    normalizedSql: trimmed.replace(/;\s*$/, ""),
  };
}

/** Exercises share the server, so only a few run at a time. */
const MAX_RUNNING = 3;
const MAX_MEMORY_BYTES = 200 * 1024 * 1024;
const MAX_OUTPUT_BYTES = 1024 * 1024;
/** For starting the process. The limit itself is counted from the first statement. */
const STARTUP_MS = 10_000;

/**
 * SQLite can't be interrupted, and this build ignores SQLite's own memory limits. So a second
 * thread watches both and ends the whole process.
 */
const WATCHDOG_SOURCE = `"use strict";
const { writeSync } = require("node:fs");
const { timeoutMs, maxBytes } = require("node:worker_threads").workerData;
const startedAt = Date.now();
const before = process.memoryUsage.rss();
setInterval(() => {
  const stopped =
    Date.now() - startedAt > timeoutMs
      ? "time"
      : process.memoryUsage.rss() - before > maxBytes
        ? "memory"
        : null;
  if (!stopped) return;
  writeSync(1, JSON.stringify({ stopped }));
  process.kill(process.pid, "SIGKILL");
}, 10);`;

/**
 * The process that runs an exercise. A setup script may only build tables: `ATTACH` and
 * `VACUUM INTO` would open files of the server. SQLite itself says where each statement ends, so
 * none can hide behind a quote or a comment.
 */
const SANDBOX_SOURCE = `"use strict";
const { Worker } = require("node:worker_threads");
const SETUP = new Set(["CREATE", "INSERT", "REPLACE", "UPDATE", "DELETE", "WITH", "SELECT",
  "ALTER", "DROP", "BEGIN", "COMMIT", "END", "ANALYZE"]);
const LEADING = /^(?:[\\s;]+|--[^\\n]*|\\/\\*[\\s\\S]*?(?:\\*\\/|$))*/;

function seed(db, script) {
  let rest = script.replace(LEADING, "");
  while (rest) {
    const keyword = (/^[a-z]+/i.exec(rest)?.[0] ?? "").toUpperCase();
    if (keyword === "PRAGMA") {
      // Settings are left out. Foreign keys are on anyway.
      rest = rest.replace(/^[^;]*/, "").replace(LEADING, "");
      continue;
    }
    if (!SETUP.has(keyword)) {
      throw new Error((keyword || rest.slice(0, 20)) + " can't be used to set up an exercise. Use CREATE TABLE and INSERT.");
    }
    let end = -1;
    for (;;) {
      const next = rest.indexOf(";", end + 1);
      end = next === -1 ? rest.length : next;
      try {
        db.prepare(rest.slice(0, end + 1));
        break;
      } catch (error) {
        const goesOn = /incomplete input|unrecognized token/.test(error.message);
        if (!goesOn || next === -1) throw error;
      }
    }
    db.exec(rest.slice(0, end + 1));
    rest = rest.slice(end + 1).replace(LEADING, "");
  }
}

function describeTables(db) {
  const names = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .pluck()
    .all();
  return names.map((name) => {
    const quoted = '"' + name.replaceAll('"', '""') + '"';
    return {
      name,
      columns: db.prepare("PRAGMA table_info(" + quoted + ")").all().map((column) => ({
        name: column.name,
        type: column.type || "TEXT",
        nullable: column.notnull === 0,
        ...(column.pk > 0 ? { primaryKey: true } : {}),
      })),
      sampleRowCount: db.prepare("SELECT COUNT(*) FROM " + quoted).pluck().get(),
    };
  });
}

function run({ sqlite, schemaSql, querySql, maxRows }) {
  const Database = require(sqlite);
  const db = new Database(":memory:");
  const startedAt = Date.now();
  let stage = "schema";
  try {
    seed(db, schemaSql);
    const tables = describeTables(db);
    stage = "query";
    db.pragma("query_only = ON");
    const statement = db.prepare(querySql);
    if (!statement.reader) {
      throw new Error("Statement did not return a result set. Submit a read-only SELECT query.");
    }
    const columns = statement.columns().map((column) => column.name);
    const rows = [];
    let truncated = false;
    for (const row of statement.raw(true).iterate()) {
      if (rows.length >= maxRows) {
        truncated = true;
        break;
      }
      rows.push(row.map((cell) => (Buffer.isBuffer(cell) ? cell.toString("utf8") : cell)));
    }
    const durationMs = Date.now() - startedAt;
    return { ok: true, tables, result: { columns, rows, rowCount: rows.length, truncated, durationMs } };
  } catch (error) {
    return { ok: false, stage, error: error instanceof Error ? error.message : String(error) };
  }
}

let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => (input += chunk));
process.stdin.on("end", () => {
  const { watchdog, limits, ...exercise } = JSON.parse(input);
  new Worker(watchdog, { eval: true, workerData: limits }).once("online", () => {
    process.stdout.write(JSON.stringify(run(exercise)), () => process.exit());
  });
});`;

export interface ExecuteSandboxedSqlParams {
  schemaSql: string;
  querySql: string;
  maxRows?: number | undefined;
  timeoutMs?: number | undefined;
}

export type ExecuteSandboxedSqlOutcome =
  | { ok: true; tables: SqlTableSchemaSummary[]; result: SqlResultSet }
  | { ok: false; stage: "schema" | "query"; error: string; timedOut?: boolean };

const running = createToolConcurrencyQueue(MAX_RUNNING);

/**
 * Sets up a fresh in-memory database with `schemaSql` and runs one read-only query on it, in a
 * process of its own that is ended when it takes too much time or memory.
 */
export async function executeSandboxedSql(
  params: ExecuteSandboxedSqlParams
): Promise<ExecuteSandboxedSqlOutcome> {
  const validation = validateLearnerSql(params.querySql);
  if (!validation.ok) return { ok: false, stage: "query", error: validation.error };
  const timeoutMs = Math.max(10, Math.min(10_000, params.timeoutMs ?? SQL_LAB_DEFAULT_TIMEOUT_MS));
  const output = await running.run(() =>
    runSandbox(
      {
        sqlite: createRequire(import.meta.url).resolve("better-sqlite3"),
        schemaSql: params.schemaSql,
        querySql: validation.normalizedSql,
        maxRows: Math.max(1, Math.min(SQL_LAB_MAX_ROWS, params.maxRows ?? SQL_LAB_MAX_ROWS)),
        watchdog: WATCHDOG_SOURCE,
        limits: { timeoutMs, maxBytes: MAX_MEMORY_BYTES },
      },
      timeoutMs + STARTUP_MS
    )
  );
  if (output === "too large") {
    return {
      ok: false,
      stage: "query",
      error: "The result is too large to show. Select fewer rows or columns.",
    };
  }
  let answer: ExecuteSandboxedSqlOutcome | { stopped: "time" | "memory" };
  try {
    answer = JSON.parse(output) as typeof answer;
  } catch {
    return { ok: false, stage: "query", error: "The query could not be run. Try it again." };
  }
  if (!("stopped" in answer)) return answer;
  return {
    ok: false,
    stage: "query",
    ...(answer.stopped === "time"
      ? {
          timedOut: true,
          error: `This took longer than ${timeoutMs / 1000} seconds and was stopped. Look for a join without a condition, or a recursion that never ends.`,
        }
      : { error: "This needed too much memory and was stopped. Work with fewer rows." }),
  };
}

/** What the process printed; nothing if it broke down. */
function runSandbox(exercise: object, killAfterMs: number): Promise<string> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["-e", SANDBOX_SOURCE], {
      cwd: os.tmpdir(),
      env: learnerProcessEnvironment(),
      stdio: ["pipe", "pipe", "ignore"],
      timeout: killAfterMs,
      killSignal: "SIGKILL",
    });
    let output = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      output += chunk;
      if (output.length <= MAX_OUTPUT_BYTES) return;
      output = "too large";
      child.stdout.destroy();
      child.kill("SIGKILL");
    });
    // The process may end before it has read everything.
    child.stdin.on("error", () => {});
    child.on("error", () => resolve(""));
    child.on("close", () => resolve(output));
    child.stdin.end(JSON.stringify(exercise));
  });
}

function normalizeCellForComparison(cell: SqlCellValue): string {
  if (cell === null) return "NULL";
  if (typeof cell === "number") {
    // Tolerate tiny floating-point representation differences
    return Number.isInteger(cell) ? `N:${cell}` : `N:${Number(cell.toFixed(6))}`;
  }
  if (typeof cell === "boolean") return `B:${cell ? 1 : 0}`;
  return `S:${cell}`;
}

function serializeRow(row: readonly SqlCellValue[]): string {
  return JSON.stringify(row.map(normalizeCellForComparison));
}

export function compareSqlResultSets(
  actual: SqlResultSet,
  expected: SqlResultSet,
  options: { orderSensitive: boolean }
): { passed: boolean; diffSummary?: string } {
  const actualCols = actual.columns.map((c) => c.trim().toLowerCase());
  const expectedCols = expected.columns.map((c) => c.trim().toLowerCase());

  if (actualCols.length !== expectedCols.length) {
    return {
      passed: false,
      diffSummary: `Expected ${expectedCols.length} column(s) [${expected.columns.join(", ")}], got ${actualCols.length} [${actual.columns.join(", ")}].`,
    };
  }

  for (let i = 0; i < expectedCols.length; i += 1) {
    if (actualCols[i] !== expectedCols[i]) {
      return {
        passed: false,
        diffSummary: `Column mismatch at position ${i + 1}: expected "${expected.columns[i]}", got "${actual.columns[i]}".`,
      };
    }
  }

  if (actual.rows.length !== expected.rows.length) {
    return {
      passed: false,
      diffSummary: `Row count mismatch: expected ${expected.rows.length} row(s), got ${actual.rows.length}.`,
    };
  }

  const actualSerialized = actual.rows.map(serializeRow);
  const expectedSerialized = expected.rows.map(serializeRow);

  if (options.orderSensitive) {
    for (let i = 0; i < expectedSerialized.length; i += 1) {
      if (actualSerialized[i] !== expectedSerialized[i]) {
        return {
          passed: false,
          diffSummary: `Row ${i + 1} differs (query result order is significant).`,
        };
      }
    }
    return { passed: true };
  }

  const sortedActual = [...actualSerialized].sort();
  const sortedExpected = [...expectedSerialized].sort();
  for (let i = 0; i < sortedExpected.length; i += 1) {
    if (sortedActual[i] !== sortedExpected[i]) {
      return {
        passed: false,
        diffSummary: "Returned rows do not match the expected result set.",
      };
    }
  }

  return { passed: true };
}
