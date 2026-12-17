import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sanitizeSvgMarkup } from "./svgSanitizer.js";

describe("svgSanitizer & appearance engine", () => {
  it("strips script, foreignObject, style, event handlers, and unsafe hrefs", () => {
    const dirty = `
      <svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="120" height="80" onclick="alert(1)">
        <script>alert('xss')</script>
        <style>.x { fill: red; }</style>
        <foreignObject width="10" height="10"><div>html</div></foreignObject>
        <rect id="box" x="10" y="10" width="40" height="20" fill="#000000" onmouseover="evil()"/>
        <use xlink:href="https://evil.example/a.svg#x"/>
        <use xlink:href="#box"/>
      </svg>
    `;
    const result = sanitizeSvgMarkup(dirty, { label: "Test diagram", language: "svg" });
    assert.ok(!result.svg.includes("<script"));
    assert.ok(!result.svg.includes("<foreignObject"));
    assert.ok(!result.svg.includes("<style"));
    assert.ok(!result.svg.includes("onclick"));
    assert.ok(!result.svg.includes("onmouseover"));
    assert.ok(!result.svg.includes("https://evil.example"));
    assert.ok(result.svg.includes('role="img"'));
    assert.ok(result.svg.includes('aria-label="Test diagram"'));
    assert.ok(result.svg.includes('preserveAspectRatio="xMidYMid meet"'));
    assert.ok(result.svg.includes('href="#rich-code-blocks-'));
    assert.ok(result.strippedElements >= 3);
    assert.ok(result.strippedAttributes >= 3);
  });

  it("rejects DOCTYPE and ENTITY declarations", () => {
    assert.throws(() =>
      sanitizeSvgMarkup(
        '<!DOCTYPE svg [<!ENTITY x "1">]><svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'
      )
    );
  });

  it("normalizes missing viewBox from width/height and scales tikz width in em", () => {
    const raw = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"><path d="M0 0 L10 10" stroke="#0000b3"/></svg>`;
    const res = sanitizeSvgMarkup(raw, { label: "TikZ", language: "tikz" });
    assert.equal(res.viewBox, "0 0 100 50");
    assert.equal(res.widthAttribute, `${100 * (1.21 / 10)}em`);
    assert.ok(!res.svg.includes('height="50"'));
    assert.ok(res.svg.includes("var(--rich-code-blocks-tikz-blue)"));
    assert.equal(res.appearanceApplied, true);
  });

  it("adapts neutral ink colors and freezes mask luminance subtrees", () => {
    const raw = `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">
        <defs>
          <mask id="m1"><rect x="0" y="0" width="40" height="40" fill="#000000"/></mask>
        </defs>
        <circle cx="20" cy="20" r="10" fill="#000000" stroke="#222222"/>
      </svg>
    `;
    const res = sanitizeSvgMarkup(raw, { label: "Mask test", language: "smiles" });
    assert.ok(res.svg.includes('fill="var(--rich-code-blocks-black)"'));
    assert.ok(res.svg.includes('stroke="var(--rich-code-blocks-carbon)"'));
    assert.ok(res.svg.includes("--rich-code-blocks-black:#000000"));
    assert.ok(res.svg.includes('fill="#000000"'));
  });

  it("rejects cyclic <use> references and missing dimensions", () => {
    const cyclic = `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">
        <g id="a"><use href="#b"/></g>
        <g id="b"><use href="#a"/></g>
      </svg>
    `;
    assert.throws(() => sanitizeSvgMarkup(cyclic), /Cyclic SVG references/);
    assert.throws(
      () =>
        sanitizeSvgMarkup(
          '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>'
        ),
      /dimensions are missing/
    );
  });
});
