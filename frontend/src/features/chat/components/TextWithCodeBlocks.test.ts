import assert from "node:assert/strict";
import { describe, it } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

(globalThis as typeof globalThis & { React: typeof React }).React = React;
const { ExerciseText, TextWithCodeBlocks } = await import("./TextWithCodeBlocks");

const text = "Use `f(x)` **once**.\nReturn:\n```js\nf(1); // `2`\n```\nDone.";

describe("text with code blocks", () => {
  it("formats an exercise and keeps its line breaks", () => {
    const html = renderToStaticMarkup(React.createElement(ExerciseText, { text }));
    assert.match(html, /<code[^>]*>f\(x\)<\/code> <strong>once<\/strong>\.<br\/>Return:/);
    assert.match(html, /<pre[^>]*><code>f\(1\); \/\/ `2`<\/code><\/pre>Done\./);
  });

  it("leaves what a person typed as it is, except for code blocks", () => {
    const html = renderToStaticMarkup(React.createElement(TextWithCodeBlocks, { text }));
    assert.match(html, /^Use `f\(x\)` \*\*once\*\*\.\nReturn:<pre/);
    const plain = "  2 * 3 * 4 and `x`\n";
    assert.equal(
      renderToStaticMarkup(React.createElement(TextWithCodeBlocks, { text: plain })),
      plain
    );
  });
});
