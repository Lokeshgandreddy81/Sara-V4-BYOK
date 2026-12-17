import assert from "node:assert/strict";
import test from "node:test";
import {
  assertByokKeyNotCompromised,
  assertProductionConfig,
  byokKeyFingerprint,
  COMPROMISED_BYOK_KEY_SHA256,
  warnIfCompromisedFallbackKeys,
} from "./startupCheck.js";

test("assertProductionConfig passes in development mode regardless of missing vars", () => {
  const oldNodeEnv = process.env["NODE_ENV"];
  const oldContainer = process.env["OPENEDUP_CONTAINER_RUNTIME"];
  process.env["NODE_ENV"] = "development";
  delete process.env["OPENEDUP_CONTAINER_RUNTIME"];
  delete process.env["CHAT_DB_PATH"];
  delete process.env["BYOK_ENCRYPTION_KEY"];
  try {
    assert.doesNotThrow(() => assertProductionConfig());
  } finally {
    if (oldNodeEnv === undefined) delete process.env["NODE_ENV"];
    else process.env["NODE_ENV"] = oldNodeEnv;
    if (oldContainer === undefined) delete process.env["OPENEDUP_CONTAINER_RUNTIME"];
    else process.env["OPENEDUP_CONTAINER_RUNTIME"] = oldContainer;
  }
});

test("assertProductionConfig throws in production if ALLOW_DEV_HEADER_AUTH is true", () => {
  const oldNodeEnv = process.env["NODE_ENV"];
  const oldFlag = process.env["ALLOW_DEV_HEADER_AUTH"];
  process.env["NODE_ENV"] = "production";
  process.env["ALLOW_DEV_HEADER_AUTH"] = "true";
  try {
    assert.throws(
      () => assertProductionConfig(),
      /ALLOW_DEV_HEADER_AUTH cannot be enabled in production/
    );
  } finally {
    if (oldNodeEnv === undefined) delete process.env["NODE_ENV"];
    else process.env["NODE_ENV"] = oldNodeEnv;
    if (oldFlag === undefined) delete process.env["ALLOW_DEV_HEADER_AUTH"];
    else process.env["ALLOW_DEV_HEADER_AUTH"] = oldFlag;
  }
});

test("assertProductionConfig throws in production if BYOK_ENCRYPTION_KEY is missing or invalid", () => {
  const oldNodeEnv = process.env["NODE_ENV"];
  const oldFlag = process.env["ALLOW_DEV_HEADER_AUTH"];
  const oldKey = process.env["BYOK_ENCRYPTION_KEY"];
  process.env["NODE_ENV"] = "production";
  delete process.env["ALLOW_DEV_HEADER_AUTH"];
  delete process.env["BYOK_ENCRYPTION_KEY"];
  try {
    // Missing key
    assert.throws(
      () => assertProductionConfig(),
      /BYOK_ENCRYPTION_KEY environment variable is missing/
    );

    // Invalid length key
    process.env["BYOK_ENCRYPTION_KEY"] = Buffer.from("short").toString("base64");
    assert.throws(
      () => assertProductionConfig(),
      /BYOK_ENCRYPTION_KEY must be a valid base64-encoded 32-byte key/
    );

    // A base64url key decodes to 32 bytes in Node but the vault rejects it at runtime,
    // so startup must reject it too.
    const urlSafeKey = Buffer.alloc(32, 0xfb).toString("base64url");
    assert.equal(Buffer.from(urlSafeKey, "base64").length, 32);
    process.env["BYOK_ENCRYPTION_KEY"] = urlSafeKey;
    assert.throws(
      () => assertProductionConfig(),
      /BYOK_ENCRYPTION_KEY must be a valid base64-encoded 32-byte key/
    );
  } finally {
    if (oldNodeEnv === undefined) delete process.env["NODE_ENV"];
    else process.env["NODE_ENV"] = oldNodeEnv;
    if (oldFlag === undefined) delete process.env["ALLOW_DEV_HEADER_AUTH"];
    else process.env["ALLOW_DEV_HEADER_AUTH"] = oldFlag;
    if (oldKey === undefined) delete process.env["BYOK_ENCRYPTION_KEY"];
    else process.env["BYOK_ENCRYPTION_KEY"] = oldKey;
  }
});

test("assertProductionConfig logs warning but does not throw when CRON_SECRET is unset in production", () => {
  const oldNodeEnv = process.env["NODE_ENV"];
  const oldKey = process.env["BYOK_ENCRYPTION_KEY"];
  const oldCron = process.env["CRON_SECRET"];
  const oldDb = process.env["CHAT_DB_PATH"];
  const oldDbUrl = process.env["DATABASE_URL"];
  process.env["NODE_ENV"] = "production";
  delete process.env["ALLOW_DEV_HEADER_AUTH"];
  process.env["BYOK_ENCRYPTION_KEY"] = Buffer.alloc(32, 1).toString("base64");
  process.env["CHAT_DB_PATH"] = "/var/data/journal/chat.sqlite";
  process.env["DATABASE_URL"] = "postgresql://user:pass@db.example.com:5432/postgres";
  delete process.env["CRON_SECRET"];

  const warnings: string[] = [];
  const originalWarn = console.warn;
  console.warn = (msg: string) => {
    warnings.push(msg);
  };

  try {
    assert.doesNotThrow(() => assertProductionConfig());
    assert.ok(warnings.some((w) => w.includes("CRON_SECRET environment variable is unset")));
  } finally {
    console.warn = originalWarn;
    if (oldNodeEnv === undefined) delete process.env["NODE_ENV"];
    else process.env["NODE_ENV"] = oldNodeEnv;
    if (oldKey === undefined) delete process.env["BYOK_ENCRYPTION_KEY"];
    else process.env["BYOK_ENCRYPTION_KEY"] = oldKey;
    if (oldCron === undefined) delete process.env["CRON_SECRET"];
    else process.env["CRON_SECRET"] = oldCron;
    if (oldDb === undefined) delete process.env["CHAT_DB_PATH"];
    else process.env["CHAT_DB_PATH"] = oldDb;
    if (oldDbUrl === undefined) delete process.env["DATABASE_URL"];
    else process.env["DATABASE_URL"] = oldDbUrl;
  }
});

test("assertProductionConfig succeeds in production when DATABASE_URL is set without CHAT_DB_PATH", () => {
  const oldNodeEnv = process.env["NODE_ENV"];
  const oldKey = process.env["BYOK_ENCRYPTION_KEY"];
  const oldDbUrl = process.env["DATABASE_URL"];
  const oldDbPath = process.env["CHAT_DB_PATH"];
  process.env["NODE_ENV"] = "production";
  delete process.env["ALLOW_DEV_HEADER_AUTH"];
  process.env["BYOK_ENCRYPTION_KEY"] = Buffer.alloc(32, 1).toString("base64");
  process.env["DATABASE_URL"] = "postgresql://user:pass@ep-test.pooler.supabase.com:6543/postgres";
  delete process.env["CHAT_DB_PATH"];

  try {
    assert.doesNotThrow(() => assertProductionConfig());
  } finally {
    if (oldNodeEnv === undefined) delete process.env["NODE_ENV"];
    else process.env["NODE_ENV"] = oldNodeEnv;
    if (oldKey === undefined) delete process.env["BYOK_ENCRYPTION_KEY"];
    else process.env["BYOK_ENCRYPTION_KEY"] = oldKey;
    if (oldDbUrl === undefined) delete process.env["DATABASE_URL"];
    else process.env["DATABASE_URL"] = oldDbUrl;
    if (oldDbPath === undefined) delete process.env["CHAT_DB_PATH"];
    else process.env["CHAT_DB_PATH"] = oldDbPath;
  }
});

test("assertProductionConfig requires PostgreSQL in production", () => {
  const oldNodeEnv = process.env["NODE_ENV"];
  const oldKey = process.env["BYOK_ENCRYPTION_KEY"];
  const oldDbUrl = process.env["DATABASE_URL"];
  const oldDb = process.env["CHAT_DB_PATH"];
  process.env["NODE_ENV"] = "production";
  delete process.env["ALLOW_DEV_HEADER_AUTH"];
  process.env["BYOK_ENCRYPTION_KEY"] = Buffer.alloc(32, 1).toString("base64");
  delete process.env["DATABASE_URL"];
  delete process.env["CHAT_DB_PATH"];

  try {
    // A configured SQLite path does not satisfy production persistence.
    process.env["CHAT_DB_PATH"] = "/var/data/journal/chat.sqlite";
    assert.throws(() => assertProductionConfig(), /DATABASE_URL is required in production/);

    // A SQLite URI is rejected as the database URL.
    process.env["DATABASE_URL"] = "sqlite:///var/data/journal/chat.sqlite";
    assert.throws(
      () => assertProductionConfig(),
      /DATABASE_URL must use the postgres:\/\/ or postgresql:\/\/ scheme/
    );

    // PostgreSQL is accepted, but malformed URLs fail clearly.
    process.env["DATABASE_URL"] = "postgresql://user:pass@db.example.com:6543/postgres";
    assert.doesNotThrow(() => assertProductionConfig());
    process.env["DATABASE_URL"] = "not-a-url";
    assert.throws(
      () => assertProductionConfig(),
      /DATABASE_URL must be a valid PostgreSQL connection URI/
    );
  } finally {
    if (oldNodeEnv === undefined) delete process.env["NODE_ENV"];
    else process.env["NODE_ENV"] = oldNodeEnv;
    if (oldKey === undefined) delete process.env["BYOK_ENCRYPTION_KEY"];
    else process.env["BYOK_ENCRYPTION_KEY"] = oldKey;
    if (oldDbUrl === undefined) delete process.env["DATABASE_URL"];
    else process.env["DATABASE_URL"] = oldDbUrl;
    if (oldDb === undefined) delete process.env["CHAT_DB_PATH"];
    else process.env["CHAT_DB_PATH"] = oldDb;
  }
});

test("COMPROMISED_BYOK_KEY_SHA256 is a valid sha256 fingerprint", () => {
  assert.match(COMPROMISED_BYOK_KEY_SHA256, /^[0-9a-f]{64}$/);
});

test("assertByokKeyNotCompromised rejects a denylisted key fingerprint", () => {
  const key = Buffer.alloc(32, 7);
  const fingerprint = byokKeyFingerprint(key);
  assert.throws(
    () => assertByokKeyNotCompromised(key, [fingerprint]),
    /previously committed, compromised key/
  );
  // An empty denylist and the real default denylist both accept a fresh key.
  assert.doesNotThrow(() => assertByokKeyNotCompromised(key, []));
  assert.doesNotThrow(() => assertByokKeyNotCompromised(key));
});

test("warnIfCompromisedFallbackKeys warns only when a denylisted key is present", () => {
  const compromised = Buffer.alloc(32, 9);
  const compromisedFingerprint = byokKeyFingerprint(compromised);
  const compromisedToken = compromised.toString("base64");
  const warnings: string[] = [];
  const originalWarn = console.warn;
  console.warn = (msg: string) => {
    warnings.push(msg);
  };
  try {
    assert.equal(warnIfCompromisedFallbackKeys(undefined, [compromisedFingerprint]), false);
    assert.equal(warnings.length, 0);

    assert.equal(warnIfCompromisedFallbackKeys(compromisedToken, [compromisedFingerprint]), true);
    assert.ok(warnings.some((w) => w.includes("compromised key")));

    warnings.length = 0;
    const safeToken = Buffer.alloc(32, 11).toString("base64");
    assert.equal(warnIfCompromisedFallbackKeys(safeToken, [compromisedFingerprint]), false);
    assert.equal(warnings.length, 0);
  } finally {
    console.warn = originalWarn;
  }
});

test("assertProductionConfig rejects SQLite in a Vercel container without NODE_ENV", () => {
  const oldNodeEnv = process.env["NODE_ENV"];
  const oldContainer = process.env["OPENEDUP_CONTAINER_RUNTIME"];
  const oldKey = process.env["BYOK_ENCRYPTION_KEY"];
  const oldDbUrl = process.env["DATABASE_URL"];
  const oldDbPath = process.env["CHAT_DB_PATH"];
  const oldHeaderAuth = process.env["ALLOW_DEV_HEADER_AUTH"];

  delete process.env["NODE_ENV"];
  process.env["OPENEDUP_CONTAINER_RUNTIME"] = "1";
  process.env["BYOK_ENCRYPTION_KEY"] = Buffer.alloc(32, 1).toString("base64");
  delete process.env["ALLOW_DEV_HEADER_AUTH"];
  delete process.env["DATABASE_URL"];
  process.env["CHAT_DB_PATH"] = "/var/data/journal/chat.sqlite";

  try {
    assert.throws(() => assertProductionConfig(), /DATABASE_URL is required in production/);
  } finally {
    if (oldNodeEnv === undefined) delete process.env["NODE_ENV"];
    else process.env["NODE_ENV"] = oldNodeEnv;
    if (oldContainer === undefined) delete process.env["OPENEDUP_CONTAINER_RUNTIME"];
    else process.env["OPENEDUP_CONTAINER_RUNTIME"] = oldContainer;
    if (oldKey === undefined) delete process.env["BYOK_ENCRYPTION_KEY"];
    else process.env["BYOK_ENCRYPTION_KEY"] = oldKey;
    if (oldDbUrl === undefined) delete process.env["DATABASE_URL"];
    else process.env["DATABASE_URL"] = oldDbUrl;
    if (oldDbPath === undefined) delete process.env["CHAT_DB_PATH"];
    else process.env["CHAT_DB_PATH"] = oldDbPath;
    if (oldHeaderAuth === undefined) delete process.env["ALLOW_DEV_HEADER_AUTH"];
    else process.env["ALLOW_DEV_HEADER_AUTH"] = oldHeaderAuth;
  }
});

test("readDevEnvJson never reads dev config files in a production runtime", async () => {
  const { readDevEnvJson } = await import("./index.js");
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dev-env-"));
  const originalCwd = process.cwd();
  const originalEnv = process.env["NODE_ENV"];
  try {
    fs.writeFileSync(
      path.join(dir, ".dev.env.json"),
      JSON.stringify({ SUPABASE_URL: "https://x.example" })
    );
    process.chdir(dir);
    process.env["NODE_ENV"] = "development";
    assert.equal(readDevEnvJson()["SUPABASE_URL"], "https://x.example");
    process.env["NODE_ENV"] = "production";
    assert.deepEqual(readDevEnvJson(), {});
  } finally {
    process.chdir(originalCwd);
    process.env["NODE_ENV"] = originalEnv;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
