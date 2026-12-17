import assert from "node:assert/strict";
import { describe, it } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RichCodeFence } from "./RichCodeFence.js";
import { renderableRichLanguage, richSourceProblem } from "./richRenderers.js";

describe("rich code block renderers", () => {
  it("renders only smiles and abc fences; tikz stays code", () => {
    assert.equal(renderableRichLanguage("smiles"), "smiles");
    assert.equal(renderableRichLanguage("ABC title"), "abc");
    assert.equal(renderableRichLanguage("tikz"), null);
    assert.equal(renderableRichLanguage("python"), null);
  });

  it("accepts one SMILES molecule, refuses prose and reactions", () => {
    assert.equal(richSourceProblem("smiles", "CC(=O)O\n"), null);
    assert.match(richSourceProblem("smiles", "CCO.O") ?? "", /one SMILES molecule/);
    assert.match(richSourceProblem("smiles", "CC>>CO") ?? "", /one SMILES molecule/);
    assert.match(richSourceProblem("smiles", "  ") ?? "", /empty/);
  });

  it("needs one complete ABC tune", () => {
    const tune = "X:1\nM:4/4\nL:1/8\nK:C\nCDEF GABc|";
    assert.equal(richSourceProblem("abc", tune), null);
    assert.match(richSourceProblem("abc", "X:1\nK:C\nCDEF|") ?? "", /headers/);
    assert.match(richSourceProblem("abc", `${tune}\n${tune}`) ?? "", /one ABC tune/);
  });

  it("shows a cut-off block as code with a note, never a partial render", () => {
    const html = renderToStaticMarkup(
      React.createElement(RichCodeFence, {
        language: "smiles",
        source: "CC(=O",
        complete: false,
        interrupted: true,
      })
    );
    assert.ok(html.includes("cut off before it finished"));
    assert.ok(html.includes("CC(=O"));
  });

  it("shows Rendering… while the reply is still streaming", () => {
    const html = renderToStaticMarkup(
      React.createElement(RichCodeFence, { language: "abc", source: "X:1", complete: false })
    );
    assert.ok(html.includes('data-testid="rich-code-block-incomplete"'));
  });
});
