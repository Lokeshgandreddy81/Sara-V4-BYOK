import assert from "node:assert/strict";
import test from "node:test";
import { readPageText } from "./webPageText.js";

const PAGE = "https://rafts.example/guide/";
const textOf = (html: string) => readPageText(html, PAGE).text;
const FILLER = "Rafts float because they are light. ".repeat(8).trim();

test("structure survives as light Markdown", () => {
  assert.equal(
    textOf(
      "<h2>Build <em>it</em></h2><p>Use dry\n  wood.<br>Never &quot;wet&quot; &#8212; ok?</p>"
    ),
    '## Build it\n\nUse dry wood.\nNever "wet" — ok?'
  );
  assert.equal(
    textOf("<ol><li>Rope<ul><li>thin</li></ul></li><li>Nails</li></ol>"),
    "1. Rope\n\n  - thin\n\n2. Nails"
  );
  assert.equal(
    textOf(
      "<table><tr><th>Name</th><th>Cost</th></tr><tr><td><p>Rope</p></td><td>&euro;5</td></tr></table>"
    ),
    "Name | Cost\nRope | €5"
  );
  assert.equal(
    textOf(
      "<p>Run <code>build()</code>:</p><pre><code>if (a &lt; 1) {\n  go();\n}</code></pre><p>Done.</p>"
    ),
    "Run `build()`:\n\n```\nif (a < 1) {\n  go();\n}\n```\n\nDone."
  );
});

test("links are kept where they stand, and other schemes are not", () => {
  const page = readPageText(
    '<p>See <a href="../wood?x=1&amp;y=2#dry">wood</a>, <a href="https://other.example/a">more</a>, ' +
      '<a href="#top">top</a> and <a href="javascript:alert(1)">this</a>.</p>',
    PAGE
  );
  assert.equal(
    page.text,
    "See [wood](/wood?x=1&y=2#dry), [more](https://other.example/a), top and this."
  );
  assert.deepEqual(page.links, [
    "https://rafts.example/wood?x=1&y=2#dry",
    "https://other.example/a",
  ]);
});

test("only what the page says is read, not what surrounds it", () => {
  const html = `<title>Rafts &amp; more</title><style>p { color: red }</style>
    <script>document.write("<p>ad</p>")</script><!-- <p>note</p> -->
    <nav>Menu</nav><p>Banner</p><main><h1>Rafts</h1><p>${FILLER}</p>
    <span aria-hidden="true">★</span><button>Copy</button></main><footer>Imprint</footer>`;
  const page = readPageText(html, PAGE);
  assert.equal(page.title, "Rafts & more");
  assert.equal(page.text, `# Rafts\n\n${FILLER}`);
  assert.equal(textOf(`<nav><p>${FILLER}</p></nav>`), FILLER, "unless there is nothing else");
});

test("words in code survive the buttons that explain them, and translations are left out", () => {
  assert.equal(
    textOf("<pre><code>const <button>raft</button> = 1;</code><button>Copy</button></pre>"),
    "```\nconst raft = 1;Copy\n```"
  );
  assert.equal(
    textOf(
      '<h1>Raft</h1><ul><li><a href="https://af.example/Vlot" hreflang="af">Afrikaans</a></li></ul>'
    ),
    "# Raft"
  );
});

test("broken markup is still read", () => {
  assert.equal(textOf("1 < 2 and <b>bold<p>next"), "1 < 2 and bold\n\nnext");
  assert.equal(textOf('<p title="a > b">text</p>'), "text");
  assert.equal(textOf("<p>text<script>never closed"), "text");
});

test("a hostile page cannot hold up the server", () => {
  const started = performance.now();
  for (const piece of ["<a ", '<a href="', "<", "&", "<!--", "<div>", '<a href="/x">y</a>', " "]) {
    readPageText(piece.repeat(Math.floor(1_000_000 / piece.length)), PAGE);
  }
  assert.ok(performance.now() - started < 5_000);
});
