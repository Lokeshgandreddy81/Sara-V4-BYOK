import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { cleanupAbandonedUploads, deleteAllUserFiles } from "./supabaseStorage.js";

const LONG_AGO = "2026-01-01T00:00:00Z";
const files = new Map<string, string>();
let isBroken = false;

process.env["SUPABASE_URL"] = "https://storage.example.test";
process.env["SUPABASE_SECRET_KEY"] = "test-key";

/** The storage service: it lists one folder at a time, at most 100 entries, and deletes files. */
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  const body = JSON.parse(String(init?.body ?? "{}"));
  if (isBroken) return Response.json({ message: "down" }, { status: 503 });
  if (init?.method === "DELETE") {
    const bucket = url.pathname.split("/").at(-1);
    for (const path of body.prefixes) files.delete(`${bucket}/${path}`);
    return Response.json([]);
  }
  const bucket = url.pathname.split("/").at(-1);
  const folder = body.prefix ? `${bucket}/${body.prefix}/` : `${bucket}/`;
  const entries = new Map<string, object>();
  for (const [path, created_at] of files) {
    if (!path.startsWith(folder)) continue;
    const [name, ...below] = path.slice(folder.length).split("/");
    entries.set(name!, below.length ? { name, id: null } : { name, id: path, created_at });
  }
  return Response.json([...entries.values()].slice(body.offset, body.offset + body.limit));
};

beforeEach(() => {
  files.clear();
  isBroken = false;
});

test("deleting someone's files finds them in every folder, and leaves everyone else's", async () => {
  for (let index = 0; index < 230; index += 1) {
    files.set(`openedup-pdfs/me/pdf/${index}.pdf`, LONG_AGO);
  }
  files.set("openedup-images/me/image/photo.png", LONG_AGO);
  files.set("openedup-generated-files/me/chat-1/report.pdf", LONG_AGO);
  files.set("openedup-pdfs/someone-else/pdf/theirs.pdf", LONG_AGO);
  files.set("openedup-pdfs/me-too/pdf/theirs.pdf", LONG_AGO);

  assert.equal(await deleteAllUserFiles("me"), 232);
  assert.deepEqual(
    [...files.keys()],
    ["openedup-pdfs/someone-else/pdf/theirs.pdf", "openedup-pdfs/me-too/pdf/theirs.pdf"]
  );
});

test("files that can't be deleted are reported", async () => {
  files.set("openedup-pdfs/me/pdf/1.pdf", LONG_AGO);
  isBroken = true;
  await assert.rejects(deleteAllUserFiles("me"), /Could not list the files/);
});

test("the clean-up only takes old files that nothing uses, up to its limit", async () => {
  files.set("openedup-pdfs/me/pdf/old.pdf", LONG_AGO);
  files.set("openedup-pdfs/me/pdf/in-a-chat.pdf", LONG_AGO);
  files.set("openedup-pdfs/me/pdf/new.pdf", new Date().toISOString());
  files.set("openedup-images/me/image/old.png", LONG_AGO);
  const preservedPaths = new Set(["me/pdf/in-a-chat.pdf"]);

  assert.equal(await cleanupAbandonedUploads({ preservedPaths, maxDeletes: 1 }), 1);
  assert.equal(await cleanupAbandonedUploads({ preservedPaths }), 1);
  assert.deepEqual(
    [...files.keys()],
    ["openedup-pdfs/me/pdf/in-a-chat.pdf", "openedup-pdfs/me/pdf/new.pdf"]
  );
});
