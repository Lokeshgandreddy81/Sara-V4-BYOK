import { AsyncLocalStorage } from "node:async_hooks";
import type { Database as BetterSqliteDatabase } from "better-sqlite3";
import type { Pool } from "pg";
import { getPostgresPool, queryPostgres, withPostgresTransaction } from "./postgres.js";
import { getChatDatabase as getSqliteDatabase } from "./chatDatabase.js";

export interface DatabaseResult {
  changes: number;
}

export type DatabaseTransaction<T> = (() => Promise<T>) & {
  immediate: () => Promise<T>;
};

export interface DatabaseClient {
  prepare(sql: string): {
    all<Row extends object = Record<string, unknown>>(...values: unknown[]): Promise<Row[]>;
    get<Row extends object = Record<string, unknown>>(
      ...values: unknown[]
    ): Promise<Row | undefined>;
    run(...values: unknown[]): Promise<DatabaseResult>;
  };
  all<Row extends object = Record<string, unknown>>(
    sql: string,
    values?: readonly unknown[]
  ): Promise<Row[]>;
  get<Row extends object = Record<string, unknown>>(
    sql: string,
    values?: readonly unknown[]
  ): Promise<Row | undefined>;
  run(sql: string, values?: readonly unknown[]): Promise<DatabaseResult>;
  transaction<T>(operation: (database: DatabaseClient) => Promise<T>): DatabaseTransaction<T>;
}

class AsyncMutex {
  private tail = Promise.resolve();

  async run<T>(operation: () => Promise<T> | T): Promise<T> {
    const previous = this.tail;
    let release!: () => void;
    this.tail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await operation();
    } finally {
      release();
    }
  }
}

function createSqliteClient(database: BetterSqliteDatabase): DatabaseClient {
  const mutex = new AsyncMutex();
  const transactionContext = new AsyncLocalStorage<{ nextSavepoint: number }>();
  const execute = <T>(operation: () => T): Promise<T> =>
    transactionContext.getStore() ? Promise.resolve(operation()) : mutex.run(operation);

  const client: DatabaseClient = {
    prepare(sql) {
      return {
        all: (...values) => client.all(sql, values),
        get: (...values) => client.get(sql, values),
        run: (...values) => client.run(sql, values),
      };
    },
    all: <Row extends object = Record<string, unknown>>(
      sql: string,
      values: readonly unknown[] = []
    ) => execute(() => database.prepare(sql).all(...values) as unknown as Row[]),
    get: <Row extends object = Record<string, unknown>>(
      sql: string,
      values: readonly unknown[] = []
    ) => execute(() => database.prepare(sql).get(...values) as unknown as Row | undefined),
    run: (sql, values = []) =>
      execute(() => ({ changes: database.prepare(sql).run(...values).changes })),
    transaction: (operation) => {
      const run = () => {
        const context = transactionContext.getStore();
        if (context) {
          const savepoint = `nested_${context.nextSavepoint++}`;
          database.exec(`SAVEPOINT ${savepoint}`);
          return transactionContext.run(context, async () => {
            try {
              const result = await operation(client);
              database.exec(`RELEASE SAVEPOINT ${savepoint}`);
              return result;
            } catch (error) {
              database.exec(`ROLLBACK TO SAVEPOINT ${savepoint}`);
              database.exec(`RELEASE SAVEPOINT ${savepoint}`);
              throw error;
            }
          });
        }
        return mutex.run(async () => {
          database.exec("BEGIN IMMEDIATE");
          try {
            const result = await transactionContext.run({ nextSavepoint: 0 }, () =>
              operation(client)
            );
            database.exec("COMMIT");
            return result;
          } catch (error) {
            database.exec("ROLLBACK");
            throw error;
          }
        });
      };
      return Object.assign(run, { immediate: run });
    },
  };
  return client;
}

export function adaptSqliteDatabase(database: BetterSqliteDatabase): DatabaseClient {
  return createSqliteClient(database);
}

function createPostgresClient(getPool: () => Pool = getPostgresPool): DatabaseClient {
  const client: DatabaseClient = {
    prepare(sql) {
      return {
        all: (...values) => client.all(sql, values),
        get: (...values) => client.get(sql, values),
        run: (...values) => client.run(sql, values),
      };
    },
    all: async <Row extends object = Record<string, unknown>>(
      sql: string,
      values: readonly unknown[] = []
    ): Promise<Row[]> => (await queryPostgres<Row>(sql, values, getPool())).rows,
    get: async <Row extends object = Record<string, unknown>>(
      sql: string,
      values: readonly unknown[] = []
    ): Promise<Row | undefined> => (await queryPostgres<Row>(sql, values, getPool())).rows[0],
    run: async (sql, values = []) => ({
      changes: (await queryPostgres(sql, values, getPool())).rowCount ?? 0,
    }),
    transaction: (operation) => {
      const run = () => withPostgresTransaction(async () => operation(client), getPool);
      return Object.assign(run, { immediate: run });
    },
  };
  return client;
}

/**
 * The production Postgres adapter (placeholders, rowCount, transactions) over a caller's pool.
 * For tests against a disposable Postgres; production uses getDatabaseClient().
 */
export function createPostgresDatabaseClient(pool: Pool): DatabaseClient {
  return createPostgresClient(() => pool);
}

let client: DatabaseClient | undefined;
let cachedSqliteDatabase: BetterSqliteDatabase | undefined;

export function isPostgresRequired(): boolean {
  return (
    process.env["VERCEL"] === "1" ||
    process.env["OPENEDUP_CONTAINER_RUNTIME"] === "1" ||
    process.env["NODE_ENV"] === "production" ||
    process.env["REQUIRE_DATABASE_URL"] === "1"
  );
}

/** One repository-facing async interface with local SQLite and production Postgres drivers. */
export function getDatabaseClient(): DatabaseClient {
  if (client) {
    if (!cachedSqliteDatabase || cachedSqliteDatabase.open) {
      return client;
    }
    client = undefined;
    cachedSqliteDatabase = undefined;
  }

  const isVercel = process.env["VERCEL"] === "1";
  const isVercelContainer = process.env["OPENEDUP_CONTAINER_RUNTIME"] === "1";
  const requireDatabaseUrl = isPostgresRequired();
  const databaseUrl = process.env["DATABASE_URL"]?.trim();

  if (databaseUrl) {
    client = createPostgresClient();
    cachedSqliteDatabase = undefined;
    return client;
  }

  // Production and Vercel runtimes must use durable PostgreSQL; SQLite is local-development only.
  if (requireDatabaseUrl) {
    throw new Error(
      isVercel || isVercelContainer
        ? "DATABASE_URL is required for persistent production storage on Vercel."
        : "DATABASE_URL is required for persistent production storage."
    );
  }

  // Non-Vercel environments (e.g. self-hosted containers or local dev):
  const chatDbPath = process.env["CHAT_DB_PATH"]?.trim();
  if (chatDbPath) {
    const sqlite = getSqliteDatabase();
    cachedSqliteDatabase = sqlite;
    client = createSqliteClient(sqlite);
    return client;
  }

  if (process.env["NODE_ENV"] === "production") {
    throw new Error("DATABASE_URL or CHAT_DB_PATH is required for persistent production storage.");
  }

  const sqlite = getSqliteDatabase();
  cachedSqliteDatabase = sqlite;
  client = createSqliteClient(sqlite);
  return client;
}

export function resetDatabaseClientForTests(): void {
  client = undefined;
  cachedSqliteDatabase = undefined;
}

export function getDatabaseDriverName(): "postgres" | "sqlite" {
  if (process.env["DATABASE_URL"]?.trim()) return "postgres";
  return "sqlite";
}

export function asDatabaseClient(input?: DatabaseClient | BetterSqliteDatabase): DatabaseClient {
  if (!input) return getDatabaseClient();
  if ("all" in input && typeof input.all === "function") return input as DatabaseClient;
  return createSqliteClient(input as BetterSqliteDatabase);
}
