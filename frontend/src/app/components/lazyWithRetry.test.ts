import assert from "node:assert/strict";
import test from "node:test";
import type { ComponentType } from "react";
import { isRecoverableChunkError, loadLazyWithRetry } from "./lazyWithRetry";

test("isRecoverableChunkError recognizes chunk mismatches and React error #306", () => {
  assert.equal(
    isRecoverableChunkError(new Error("Failed to fetch dynamically imported module")),
    true
  );
  assert.equal(isRecoverableChunkError(new Error("Invalid MIME type")), true);
  assert.equal(
    isRecoverableChunkError(
      new Error("Minified React error #306; visit https://react.dev/errors/306?args[]=undefined")
    ),
    true
  );
  assert.equal(isRecoverableChunkError(new Error("Lazy element type must resolve")), true);
  assert.equal(isRecoverableChunkError(new Error("Unrelated render error")), false);
});

test("loadLazyWithRetry rejects missing default export as ChunkLoadError instead of undefined", async () => {
  await assert.rejects(
    () =>
      loadLazyWithRetry(() => Promise.resolve({ default: undefined as unknown as ComponentType })),
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.equal(err.name, "ChunkLoadError");
      assert.equal(isRecoverableChunkError(err), true);
      return true;
    }
  );
});

test("loadLazyWithRetry returns valid lazy module exports unchanged", async () => {
  const Dummy: ComponentType = () => null;
  const loaded = await loadLazyWithRetry(() => Promise.resolve({ default: Dummy }));
  assert.equal(loaded.default, Dummy);
});
