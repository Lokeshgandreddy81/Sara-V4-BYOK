import assert from "node:assert/strict";
import { test } from "node:test";
import { pythonEnvironment } from "./pythonTools.js";

test("Python gets its own settings and none of the server's secrets", (context) => {
  const before = { ...process.env };
  context.after(() => {
    process.env = before;
  });
  process.env = {
    PATH: "/usr/bin",
    CHAPTER_ENGINE_OCR_ENABLED: "true",
    DATABASE_URL: "postgres://user:password@host/db",
    ENCRYPTION_KEY: "secret",
    PATH_TO_SECRETS: "/secrets",
  };
  assert.deepEqual(pythonEnvironment(), {
    PATH: "/usr/bin",
    CHAPTER_ENGINE_OCR_ENABLED: "true",
  });
});
