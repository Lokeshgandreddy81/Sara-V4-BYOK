import assert from "node:assert/strict";
import test from "node:test";
import { PDFDocument } from "pdf-lib";
import { Response } from "undici";
import { readWebPage } from "./webPageReader.js";

const signal = new AbortController().signal;
const PARAGRAPH = "Rafts float because they are lighter than the water they push aside. ".repeat(4);
const html = (body: string, init: { status?: number; headers?: Record<string, string> } = {}) =>
  new Response(body, { ...init, headers: { "content-type": "text/html", ...init.headers } });
const redirect = (location: string) => new Response(null, { status: 302, headers: { location } });

/** Reads `url` on a web that consists of `pages`, and records what was asked for. */
async function readFrom(url: string, pages: Record<string, () => Response>) {
  const requested: string[] = [];
  const page = await readWebPage(url, signal, async (address) => {
    requested.push(address);
    return pages[address]?.() ?? html("", { status: 404 });
  }).catch((error: Error) => error);
  return { page, requested };
}

test("a page is read as text, with its title and links", async () => {
  const { page } = await readFrom("rafts.example/guide", {
    "https://rafts.example/guide": () =>
      html(`<title>Rafts</title><nav><a href="/">Home</a></nav>
        <main><h1>Rafts</h1><p>${PARAGRAPH}<a href="/wood">Wood</a></p></main>`),
  });
  assert.ok(!(page instanceof Error));
  assert.equal(page.title, "Rafts");
  assert.match(page.text, /^# Rafts\n\nRafts float because .*\[Wood\]\(\/wood\)$/s);
  assert.deepEqual(page.links, ["https://rafts.example/wood"]);
  assert.equal(page.isCut, false);
});

test("text files are read as they are, other files are refused", async () => {
  const file = (type: string, body: string) => () =>
    new Response(body, { headers: { "content-type": type } });
  const pages = {
    "https://rafts.example/data.json": file("application/json", '{"wood": "dry"}'),
    "https://rafts.example/raft.png": file("image/png", "PNG"),
  };
  const json = await readFrom("https://rafts.example/data.json", pages);
  assert.ok(!(json.page instanceof Error));
  assert.equal(json.page.text, '{"wood": "dry"}');
  const image = await readFrom("https://rafts.example/raft.png", pages);
  assert.match(String(image.page), /raft\.png is a file of type image\/png/);
});

test("a PDF is read page by page", async () => {
  const pdf = await PDFDocument.create();
  pdf.setTitle("Rafts");
  for (const text of ["Lash the logs.", "", "Test it in calm water."]) pdf.addPage().drawText(text);
  const body = Buffer.from(await pdf.save());
  const empty = await PDFDocument.create();
  empty.addPage();
  const file =
    (bytes: Uint8Array, type = "application/pdf") =>
    () =>
      new Response(bytes, { headers: { "content-type": type } });
  const pages = {
    "https://rafts.example/plan": file(body),
    "https://rafts.example/plan.pdf": file(body, "application/octet-stream"),
    "https://rafts.example/scan.pdf": file(await empty.save()),
    "https://rafts.example/broken.pdf": file(Buffer.from("<html>")),
    "https://rafts.example/large.pdf": file(Buffer.alloc(20 * 1024 * 1024 + 1)),
  };
  for (const address of ["https://rafts.example/plan", "https://rafts.example/plan.pdf"]) {
    const { page } = await readFrom(address, pages);
    assert.ok(!(page instanceof Error), String(page));
    assert.equal(page.title, "Rafts");
    assert.equal(page.text, "[Page 1]\nLash the logs.\n\n[Page 3]\nTest it in calm water.");
    assert.equal(page.isCut, false);
  }
  const { page: scan } = await readFrom("https://rafts.example/scan.pdf", pages);
  assert.match((scan as { text: string }).text, /no text, only pictures. Number of pages: 1/);
  const broken = await readFrom("https://rafts.example/broken.pdf", pages);
  assert.match(String(broken.page), /is a PDF that can't be opened/);
  const large = await readFrom("https://rafts.example/large.pdf", pages);
  assert.match(String(large.page), /more than 20 MB/);
});

test("a redirect is followed within a site, and only named when it leaves it", async () => {
  const pages = {
    "https://rafts.example/old": () => redirect("https://www.rafts.example/new"),
    "https://www.rafts.example/new": () => html(`<p>${PARAGRAPH}</p>`),
    "https://rafts.example/away": () => redirect("https://other.example/x?id=1"),
  };
  const within = await readFrom("http://rafts.example/old", pages);
  assert.ok(!(within.page instanceof Error));
  assert.equal(within.page.url, "https://www.rafts.example/new");
  const away = await readFrom("https://rafts.example/away", pages);
  assert.match((away.page as Error).message, /moved to https:\/\/other\.example\/x\?id=1\. Open/);
  assert.deepEqual(away.requested, ["https://rafts.example/away"]);
});

test("a page that redirects forever is given up on", async () => {
  const { page, requested } = await readFrom("https://rafts.example/loop", {
    "https://rafts.example/loop": () => redirect("/loop"),
  });
  assert.match((page as Error).message, /keeps redirecting/);
  assert.ok(requested.length < 10);
});

test("private addresses are refused, whoever leads to them", async () => {
  for (const url of [
    "https://localhost/admin",
    "http://127.0.0.1/",
    "https://169.254.169.254/latest/meta-data",
    "https://[::1]/",
    "https://db.internal/",
  ]) {
    await assert.rejects(readWebPage(url, signal), /private or internal address/, url);
  }
  await assert.rejects(
    readWebPage("https://rafts.example/", signal, () =>
      Promise.reject(
        new TypeError("fetch failed", { cause: new Error("SSRF_BLOCKED_IP_RANGE:private") })
      )
    ),
    /private or internal address/,
    "a public name that points inside"
  );
});

test("only plain web addresses are opened", async () => {
  for (const url of [
    "file:///etc/passwd",
    "ftp://rafts.example/",
    "https://user:secret@rafts.example/",
    "https://rafts.example:8443/",
    "not an address",
    "",
  ]) {
    const { page, requested } = await readFrom(url, {});
    assert.match((page as Error).message, /is not the address of a public web page/, url);
    assert.deepEqual(requested, []);
  }
});

test("a page is read up to a limit, however long it is", async () => {
  let sent = 0;
  const endless = new ReadableStream<Uint8Array>({
    pull(controller) {
      sent += 1;
      controller.enqueue(new TextEncoder().encode("word ".repeat(20_000)));
    },
  });
  const { page } = await readFrom("https://rafts.example/endless", {
    "https://rafts.example/endless": () => new Response(endless),
  });
  assert.ok(!(page instanceof Error));
  assert.equal(page.isCut, true);
  assert.ok(page.text.length <= 100_000);
  assert.ok(sent < 100, `stopped after ${sent} pieces`);
});

test("the model hears why there is little or nothing to read", async () => {
  const pages = {
    "https://rafts.example/app": () => html('<div id="root"></div><script src="/app.js"></script>'),
    "https://rafts.example/short": () =>
      html("<p>Our rafts are sold out until spring. Ask us in March.</p><script></script>"),
  };
  const app = await readFrom("https://rafts.example/app", pages);
  assert.ok(!(app.page instanceof Error));
  assert.match(app.page.text, /builds its text in the browser/);
  const short = await readFrom("https://rafts.example/short", pages);
  assert.ok(!(short.page instanceof Error));
  assert.match(short.page.text, /in March\.$/);
  const missing = await readFrom("https://rafts.example/none", pages);
  assert.match((missing.page as Error).message, /rafts\.example answered "404/);
  for (const status of [403, 429, 503]) {
    const blocked = await readFrom("https://rafts.example/blocked", {
      "https://rafts.example/blocked": () => html("Access Denied", { status }),
    });
    assert.match(
      (blocked.page as Error).message,
      new RegExp(`rafts\\.example answered "${status}.*Try another source.*instead of retrying`)
    );
  }
});

test("older encodings are read correctly", async () => {
  const latin = Uint8Array.from([0x63, 0x61, 0x66, 0xe9]);
  for (const type of ["text/plain; charset=iso-8859-1", 'text/plain; charset="windows-1252"']) {
    const { page } = await readFrom("https://rafts.example/menu", {
      "https://rafts.example/menu": () =>
        new Response(latin, { headers: { "content-type": type } }),
    });
    assert.ok(!(page instanceof Error));
    assert.equal(page.text, "café");
  }
});
