import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { computePdfSha256Hex } from "./chatAttachments";

test("computePdfSha256Hex matches backend Node sha256 digest and ignores empty input", async () => {
  const sample = new TextEncoder().encode("%PDF-1.7\nhello sara hybrid rag\n%%EOF");
  const expected = createHash("sha256").update(sample).digest("hex");

  assert.equal(await computePdfSha256Hex(sample), expected);
  assert.equal(await computePdfSha256Hex(new Uint8Array(0)), undefined);
});
