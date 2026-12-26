import assert from "node:assert/strict";
import test from "node:test";
import { getChatModels, modelSupportsInput } from "@charan-interiors/contracts";
import {
  earlierPhotos,
  filesToResend,
  rememberText,
  storeText,
  textToSend,
  type AttachedFile,
} from "./attachedFiles";
import { requestBytes } from "./chatAttachments";

const pages = (count: number) =>
  Array.from({ length: count }, (_, i) => `--- Page ${i + 1} ---\nText of page ${i + 1}.`).join(
    "\n\n"
  );
const file = (name: string, content = `Text of ${name}.`): AttachedFile => ({
  id: name,
  name,
  size: 9,
  documentHash: `hash-${name}`,
  content,
});
const signal = new AbortController().signal;
const ROOM = 100_000;

test("the server gets a text once, and without it the text goes along with each question", async () => {
  const [pdf, notes] = [file("a.pdf", pages(3)), file("a.md")];
  rememberText([pdf, notes]);
  // The messages of the chat don't hold the text.
  const files = [pdf, notes].map(({ content: _content, ...rest }) => rest);
  const sent: string[] = [];
  const store = (isUp: boolean) =>
    storeText(files, "student", signal, async (url, init) => {
      sent.push(`${String(url)} ${(JSON.parse(String(init?.body)) as { title: string }).title}`);
      return new Response(null, { status: isUp || String(url).includes("a.md") ? 204 : 500 });
    });

  assert.deepEqual(await store(false), ["hash-a.md"]);
  const unsent = textToSend(files, "student", ROOM);
  assert.deepEqual(unsent, [{ documentId: "hash-a.pdf", name: "a.pdf", content: pages(3) }]);

  assert.deepEqual(await store(true), ["hash-a.pdf"]);
  assert.deepEqual(await store(true), []);
  assert.deepEqual(textToSend(files, "student", ROOM), []);
  assert.deepEqual(sent, [
    "/api/documents/hash-a.pdf/text a.pdf",
    "/api/documents/hash-a.md/text a.md",
    "/api/documents/hash-a.pdf/text a.pdf",
  ]);

  // A temporary chat stores nothing, and another account on this device has nothing stored.
  assert.equal(textToSend(files, null, ROOM).length, 2);
  assert.equal(textToSend(files, "somebody-else", ROOM).length, 2);

  // Attached again: the chat that had it may be deleted by now.
  rememberText([pdf]);
  assert.deepEqual(await store(true), ["hash-a.pdf"]);
});

test("a server that can't be reached doesn't stop the question", async () => {
  const pdf = file("offline.pdf");
  rememberText([pdf]);
  const store = storeText([pdf], "student", signal, () => Promise.reject(new Error("offline")));
  assert.deepEqual(await store, []);
  assert.equal(textToSend([pdf], "student", ROOM).length, 1);
});

test("a request that can't hold every text has the newest whole, and as much as fits of the others", () => {
  const [old, long, latest] = [file("old.md"), file("long.pdf", pages(50)), file("latest.md")];
  rememberText([old, long, latest]);
  const sent = textToSend([old, long, latest, latest], null, 400);
  const byName = new Map(sent.map(({ name, content }) => [name, content]));
  assert.equal(byName.size, sent.length);
  assert.equal(byName.get("latest.md"), latest.content);
  assert.match(byName.get("long.pdf")!, /^--- Page 1 ---[\s\S]+Text of page \d+\.$/);
  assert.ok(sent.reduce((sum, { content }) => sum + requestBytes(content), 0) <= 400);
});

test("a model that can see gets the latest photos again", () => {
  const photo = (n: number): AttachedFile => ({
    id: `p${n}`,
    name: `p${n}.png`,
    size: 9,
    mimeType: "image/png",
    storagePath: `u/image/${n}.png`,
  });
  const files = [1, 2, 3, 4, 5].map(photo).concat(file("a.md"));
  const lost = { ...photo(6), storagePath: undefined };
  const ids = getChatModels().map(({ id }) => id);
  const seeing = ids.find((id) => modelSupportsInput(id, "image"))!;
  const reading = ids.find((id) => !modelSupportsInput(id, "image"))!;
  const again = (model: string, newPhotos: number) =>
    earlierPhotos([...files, lost], model, newPhotos).map(({ id }) => id);

  assert.deepEqual(again(seeing, 0), ["p2", "p3", "p4", "p5"]);
  assert.deepEqual(again(seeing, 8), ["p4", "p5"]);
  assert.deepEqual(again(seeing, 10), []);
  assert.deepEqual(again(reading, 0), []);
});

test("a question that is sent again keeps its files", () => {
  const { content: _content, ...saved } = file("a.pdf");
  assert.deepEqual(filesToResend({ attachments: [saved, { name: "old.txt", size: 1 }] }), [
    saved,
    { id: "old.txt", name: "old.txt", size: 1 },
  ]);
  assert.deepEqual(filesToResend(undefined), []);
});
