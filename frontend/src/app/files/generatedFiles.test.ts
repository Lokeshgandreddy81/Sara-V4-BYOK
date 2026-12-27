import assert from "node:assert/strict";
import test from "node:test";
import { generatedFileOf, loadGeneratedFile } from "./generatedFiles";

const ORIGIN = "https://sara.example";
Object.assign(globalThis, { window: { location: { href: `${ORIGIN}/chat/1`, origin: ORIGIN } } });
const ID = "3f2b1c4d-0000-4000-8000-1234567890ab";
const link = (key: string) => `/api/conversations/conv-1/files/${key}`;

test("links to files that Sara made are told apart from other links", () => {
  assert.deepEqual(generatedFileOf(link(`${ID}-my%20lamp.png`)), {
    path: link(`${ID}-my%20lamp.png`),
    name: "my lamp.png",
    pictureType: "image/png",
  });
  assert.deepEqual(generatedFileOf(`${ORIGIN}${link("report.pdf")}`), {
    path: link("report.pdf"),
    name: "report.pdf",
  });
  for (const other of [
    `https://other.example${link("report.pdf")}`,
    "/api/conversations/conv-1/messages",
    "/chat/2",
  ]) {
    assert.equal(generatedFileOf(other), null, other);
  }
});

test("a file is loaded with the user's sign-in, also from storage", async (t) => {
  const asked: string[] = [];
  const fromServer = async (input: RequestInfo | URL) => {
    asked.push(String(input));
    return new Response("a report", { headers: { "Content-Disposition": "attachment" } });
  };
  const report = generatedFileOf(link("report.txt"))!;
  assert.equal(await (await loadGeneratedFile(report, fromServer)).text(), "a report");
  assert.deepEqual(asked, [`${link("report.txt")}?link=1`]);

  const plain = t.mock.method(globalThis, "fetch", async () => new Response("pixels"));
  const picture = generatedFileOf(link(`${ID}-lamp.png`))!;
  const fromStorage = async () => Response.json({ url: "https://files.supabase.co/signed" });
  const blob = await loadGeneratedFile(picture, fromStorage);
  assert.equal(blob.type, "image/png");
  assert.equal(await blob.text(), "pixels");
  // The token of the user stays with Sara's own server.
  assert.deepEqual(plain.mock.calls[0]!.arguments, ["https://files.supabase.co/signed"]);

  await loadGeneratedFile(picture, fromStorage);
  assert.equal(plain.mock.callCount(), 1, "a picture is loaded once");
});

test("a file that cannot be loaded is tried again the next time", async () => {
  const picture = generatedFileOf(link("gone.png"))!;
  const refuse = async () => new Response(null, { status: 403 });
  await assert.rejects(loadGeneratedFile(picture, refuse), /not available/);
  const allow = async () =>
    new Response("ok", { headers: { "Content-Disposition": "attachment" } });
  assert.equal(await (await loadGeneratedFile(picture, allow)).text(), "ok");
});
