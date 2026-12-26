import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// The math renderer imports KaTeX's stylesheet, which only a bundler can load.
registerHooks({
  load: (url, context, nextLoad) =>
    url.endsWith(".css")
      ? { format: "module", source: "", shortCircuit: true }
      : nextLoad(url, context),
});
const { InlineMarkdown } = await import("./inlineMarkdown");

function render(text: string, streamingCaret = false): string {
  return renderToStaticMarkup(createElement(InlineMarkdown, { text, streamingCaret })).replace(
    / (?:target|rel|class|aria-label|aria-hidden)="[^"]*"/g,
    ""
  );
}

test("prices stay prices, with their dollar signs", () => {
  for (const text of [
    "It costs $5 and $10 per seat.",
    "From $20/month to $200/month, or $1,000 a year.",
    "A $5\u2013$10 range, or $5-$10",
  ]) {
    assert.equal(render(text), text);
  }
  assert.equal(render("It costs \\$5 and \\$10."), "It costs $5 and $10.");
});

test("a price is not shown as an equation while the sentence is still streaming", () => {
  for (const text of ["It costs $20/month", "About $5-10", "Raised $3M"]) {
    assert.doesNotMatch(render(text, true), /math|<span>\d/, text);
    assert.ok(render(text, true).includes(text), text);
  }
});

test("inline equations still render as math", () => {
  for (const text of ["$x$", "between $n$ and $2n$ items", "$e^{i\\pi}+1=0$", "\\(a+b\\)"]) {
    assert.match(render(text), /<math/, text);
    assert.doesNotMatch(render(text).replace(/<annotation.*?<\/annotation>/g, ""), /\$/, text);
  }
});

test("links keep the whole address, including its parentheses", () => {
  const url = "https://en.wikipedia.org/wiki/Raft_(algorithm)";
  assert.equal(render(`[Raft](${url}) is`), `<a href="${url}">Raft</a> is`);
  assert.equal(render(`See ${url}.`), `See <a href="${url}">${url}</a>.`);
  assert.equal(render('[a](https://a.b/c "Title")'), '<a href="https://a.b/c">a</a>');
  assert.equal(render("[[1]](https://a.b/c)"), '<a href="https://a.b/c">[1]</a>');
  assert.equal(render("[https://a.b](https://a.b/c)"), '<a href="https://a.b/c">https://a.b</a>');
});

test("unsafe link targets are shown as plain text", () => {
  assert.equal(render("[click](javascript:void)"), "click");
  assert.equal(render("**[click](javascript:void)**"), "<strong>click</strong>");
});

test("formatting inside formatting is rendered, not printed", () => {
  assert.equal(render("**run `npm test`**"), "<strong>run <code>npm test</code></strong>");
  assert.equal(render("**bold *nested* text**"), "<strong>bold <em>nested</em> text</strong>");
  assert.equal(render("***both***"), "<strong><em>both</em></strong>");
  assert.equal(render("**a `x*y` b**"), "<strong>a <code>x*y</code> b</strong>");
  assert.equal(render("`` a ` b ``"), "<code>a ` b</code>");
});

test("arithmetic, identifiers and escaped marks are left as written", () => {
  assert.equal(render("2*3*4 and 5 * 6 * 7"), "2*3*4 and 5 * 6 * 7");
  assert.equal(render("snake_case_name in __init__.py"), "snake_case_name in __init__.py");
  assert.equal(render("a \\*literal\\* star"), "a *literal* star");
});

test("long runs of unmatched marks do not stall rendering", () => {
  const startedAt = performance.now();
  for (const mark of ["*", "**a ", "_a ", "[", "[a](", "$a ", "`", "\\(", "(", "https://a("]) {
    render(mark.repeat(2_000));
  }
  const elapsed = performance.now() - startedAt;
  assert.ok(elapsed < 2_000, `took ${Math.round(elapsed)}ms`);
});
