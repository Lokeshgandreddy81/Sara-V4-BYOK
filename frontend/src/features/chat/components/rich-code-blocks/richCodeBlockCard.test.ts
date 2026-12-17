import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RichCodeBlockCard } from "./RichCodeBlockCard.js";

test("RichCodeBlockCard renders sanitized SVG preview and strips XSS vectors", () => {
  const dirtySvg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50">' +
    "<script>alert(1)</script>" +
    '<rect x="10" y="10" width="30" height="30" fill="#000" onclick="alert(2)" />' +
    "</svg>";

  const html = renderToStaticMarkup(
    React.createElement(RichCodeBlockCard, {
      kind: "svg",
      label: "Sample Box",
      source: dirtySvg,
      renderedSvg: dirtySvg,
    })
  );

  assert.match(html, /data-testid="rich-code-block-card"/);
  assert.match(html, /data-testid="rich-code-block-preview"/);
  assert.match(html, /Sample Box/);
  assert.match(html, /role="img"/);
  assert.doesNotMatch(html, /<script/i);
  assert.doesNotMatch(html, /onclick/i);
  assert.match(html, /data-testid="rich-code-block-toggle-view"/);
  assert.match(html, /data-testid="rich-code-block-copy"/);
  assert.match(html, /data-testid="rich-code-block-zoom-in"/);
  assert.match(html, /data-testid="rich-code-block-zoom-out"/);
  assert.match(html, /data-testid="rich-code-block-zoom-reset"/);
  assert.match(html, /100%/);
});

test("RichCodeBlockCard renders source view when initialView is source", () => {
  const src = "\\begin{tikzpicture}\\draw (0,0) -- (1,1);\\end{tikzpicture}";
  const html = renderToStaticMarkup(
    React.createElement(RichCodeBlockCard, {
      kind: "tikz",
      source: src,
      renderedSvg:
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><path d="M0 0L20 20"/></svg>',
      initialView: "source",
    })
  );

  assert.match(html, /data-testid="rich-code-block-source"/);
  assert.match(html, /\\begin\{tikzpicture\}/);
  assert.match(html, />Preview<\/button>/);
  assert.doesNotMatch(html, /data-testid="rich-code-block-zoom-in"/);
});

test("RichCodeBlockCard displays incomplete rendering state", () => {
  const html = renderToStaticMarkup(
    React.createElement(RichCodeBlockCard, {
      kind: "tikz",
      source: "\\begin{tikzpicture}",
      incomplete: true,
    })
  );

  assert.match(html, /data-testid="rich-code-block-incomplete"/);
  assert.match(html, /Rendering…/);
  assert.match(html, /data-testid="rich-code-block-empty"/);
});

test("RichCodeBlockCard renders TexDiagnostic error banner with role=alert", () => {
  const html = renderToStaticMarkup(
    React.createElement(RichCodeBlockCard, {
      kind: "tex",
      source: "\\begin{document}\n\\badcmd\n\\end{document}",
      diagnostics: [
        {
          severity: "error",
          line: 2,
          message: "TeX compilation failed: Undefined control sequence. Line 2: \\badcmd",
          sourceLine: "\\badcmd",
          agreesWithSource: true,
        },
      ],
    })
  );

  assert.match(html, /role="alert"/);
  assert.match(html, /data-testid="rich-code-block-diagnostics"/);
  assert.match(html, /line 2/i);
  assert.match(html, /Undefined control sequence/);
  assert.match(html, /\\badcmd/);
});

test("RichCodeBlockCard surfaces SVG sanitization error in alert banner", () => {
  const html = renderToStaticMarkup(
    React.createElement(RichCodeBlockCard, {
      kind: "svg",
      source: "<!DOCTYPE svg><svg></svg>",
      renderedSvg: "<!DOCTYPE svg><svg></svg>",
    })
  );

  assert.match(html, /role="alert"/);
  assert.match(html, /SVG document declarations are not supported\./);
});
