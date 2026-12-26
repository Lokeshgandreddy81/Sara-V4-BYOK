import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { computeSha256Hex, cutText, readChatAttachments, requestBytes } from "./chatAttachments";

test("computeSha256Hex matches backend Node sha256 digest and ignores empty input", async () => {
  const sample = new TextEncoder().encode("%PDF-1.7\nhello sara hybrid rag\n%%EOF");
  const expected = createHash("sha256").update(sample).digest("hex");

  assert.equal(await computeSha256Hex(sample), expected);
  assert.equal(await computeSha256Hex(new Uint8Array(0)), undefined);
});

test("a long text file is used up to the limit, and the reader is told", async () => {
  const text = "नमस्ते दुनिया। ".repeat(100);
  const { files, errors } = await readChatAttachments(
    [new File([text], "notes.txt")],
    [],
    undefined,
    200
  );
  const [notes] = files;
  assert.ok(text.startsWith(notes!.content!));
  assert.ok(requestBytes(notes!.content!) > 190 && requestBytes(notes!.content!) <= 200);
  assert.deepEqual(errors, [
    "notes.txt: only the beginning can be used, because files can have 0.2 KB of text.",
  ]);

  // The next file finds no room, and says why.
  const next = await readChatAttachments([new File(["More."], "more.txt")], files, undefined, 200);
  assert.equal(next.files.length, 0);
  assert.match(next.errors[0]!, /already have 0\.2 KB of text/);
});

test("the same text has the same ID, whatever the file is called", async () => {
  const { files } = await readChatAttachments([
    new File(["Same."], "a.md"),
    new File(["Same."], "b.md"),
    new File(["Other."], "c.md"),
  ]);
  const [a, b, c] = files.map(({ documentHash }) => documentHash);
  assert.ok(a);
  assert.equal(a, b);
  assert.notEqual(a, c);
});

test("a document is cut between pages where it can be", () => {
  const pages = ["--- Page 1 ---\nOne.", "--- Page 2 ---\nTwo.", "--- Page 3 ---\nThree."];
  const text = pages.join("\n\n");
  assert.equal(cutText(text, 1_000), text);
  assert.equal(cutText(text, requestBytes(text) - 1), pages.slice(0, 2).join("\n\n"));
  assert.equal(cutText(text, 12), "--- Page 1");
  // Quotes and line breaks need more room in a request than in the file.
  const table = '"a"\n'.repeat(1_000);
  assert.ok(requestBytes(cutText(table, 3_000)) <= 3_000);
});
