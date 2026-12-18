import Database from "better-sqlite3";
import {
  SQL_LAB_DEFAULT_TIMEOUT_MS,
  SQL_LAB_MAX_ROWS,
  type SqlCellValue,
  type SqlResultSet,
  type SqlTableSchemaSummary,
} from "@charan-interiors/contracts";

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

function normalizeCellValue(raw: unknown): SqlCellValue {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "string" || typeof raw === "number" || typeof raw === "boolean") {
    return raw;
  }
  if (typeof raw === "bigint") {
    const asNum = Number(raw);
    return Number.isSafeInteger(asNum) ? asNum : raw.toString();
  }
  if (raw instanceof Uint8Array || Buffer.isBuffer(raw)) {
    return Buffer.from(raw).toString("utf8");
  }
  return String(raw);
}

interface MasterTableRow {
  name: string;
}

interface TableInfoRow {
  name: string;
  type: string;
  notnull: number;
  pk: number;
}

interface CountRow {
  count: number;
}

function quoteIdentifier(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

/**
 * Seeds an isolated in-memory SQLite database with `schemaSql` and introspects
 * all user tables, columns, and sample row counts.
 */
export function introspectSeededSchema(schemaSql: string): SqlTableSchemaSummary[] {
  const db = new Database(":memory:");
  try {
    db.exec(schemaSql);
    const tables = db
      .prepare(
        `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC`
      )
      .all() as MasterTableRow[];

    return tables.map((table) => {
      const safeName = quoteIdentifier(table.name);
      const colRows = db.prepare(`PRAGMA table_info(${safeName})`).all() as TableInfoRow[];
      const countRow = db.prepare(`SELECT COUNT(*) AS count FROM ${safeName}`).get() as
        CountRow | undefined;
      return {
        name: table.name,
        columns: colRows.map((col) => ({
          name: col.name,
          type: col.type || "TEXT",
          nullable: col.notnull === 0,
          ...(col.pk > 0 ? { primaryKey: true } : {}),
        })),
        sampleRowCount: countRow?.count ?? 0,
      };
    });
  } finally {
    db.close();
  }
}

export interface ExecuteSandboxedSqlParams {
  schemaSql: string;
  querySql: string;
  maxRows?: number | undefined;
  timeoutMs?: number | undefined;
}

export type ExecuteSandboxedSqlOutcome =
  { ok: true; result: SqlResultSet } | { ok: false; error: string; timedOut?: boolean | undefined };

/**
 * Executes a single read-only SQL query against an isolated, freshly seeded
 * in-memory `better-sqlite3` database with `PRAGMA query_only = ON`, row cap,
 * and wall-clock timeout guard.
 */
export function executeSandboxedSql(params: ExecuteSandboxedSqlParams): ExecuteSandboxedSqlOutcome {
  const validation = validateLearnerSql(params.querySql);
  if (!validation.ok) {
    return { ok: false, error: validation.error };
  }

  const maxRows = Math.max(1, Math.min(SQL_LAB_MAX_ROWS, params.maxRows ?? SQL_LAB_MAX_ROWS));
  const timeoutMs = Math.max(10, Math.min(10_000, params.timeoutMs ?? SQL_LAB_DEFAULT_TIMEOUT_MS));

  const db = new Database(":memory:", { timeout: timeoutMs });
  const startedAt = Date.now();
  const deadline = startedAt + timeoutMs;

  try {
    db.exec(params.schemaSql);
    // Enforce read-only mode at the SQLite engine level after seeding.
    db.pragma("query_only = ON");

    const stmt = db.prepare(validation.normalizedSql);
    if (!stmt.reader) {
      return {
        ok: false,
        error: "Statement did not return a result set. Submit a read-only SELECT query.",
      };
    }

    const columns = stmt.columns().map((col) => col.name);
    const rows: SqlCellValue[][] = [];
    let truncated = false;

    const iterator = stmt.raw(true).iterate();
    for (const rawRow of iterator) {
      if (Date.now() > deadline) {
        return {
          ok: false,
          timedOut: true,
          error: `Query exceeded the ${timeoutMs}ms execution timeout.`,
        };
      }
      if (rows.length >= maxRows) {
        truncated = true;
        break;
      }
      const tuple = Array.isArray(rawRow)
        ? rawRow.map(normalizeCellValue)
        : [normalizeCellValue(rawRow)];
      rows.push(tuple);
    }

    return {
      ok: true,
      result: {
        columns,
        rows,
        rowCount: rows.length,
        truncated,
        durationMs: Math.max(0, Date.now() - startedAt),
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      error: message,
    };
  } finally {
    db.close();
  }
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
