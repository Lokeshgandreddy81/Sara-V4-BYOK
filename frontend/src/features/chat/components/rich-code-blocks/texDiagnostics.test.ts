import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  TEX_ERROR_BYTES,
  boundTexError,
  extractTexDiagnostics,
  prepareTexSource,
  texErrorMessage,
} from "./texDiagnostics.js";

describe("texDiagnostics & prepareTexSource", () => {
  it("strips documentclass/documentstyle without drifting line numbers and injects amsmath", () => {
    const input = [
      "\\documentclass[border=2pt]{standalone}[2022/01/01]",
      "\\usepackage{tikz}",
      "\\begin{document}",
      "\\begin{tikzpicture}\\draw (0,0) -- (1,1);\\end{tikzpicture}",
      "\\end{document}",
    ].join("\n");

    const prepared = prepareTexSource(input);
    const inputLines = input.split("\n");
    const preparedLines = prepared.split("\n");

    assert.equal(preparedLines.length, inputLines.length);
    assert.ok(!prepared.includes("\\documentclass"));
    assert.ok(preparedLines[2]!.startsWith("\\usepackage{amsmath}\\begin{document}"));
    assert.equal(preparedLines[1], inputLines[1]);
    assert.equal(preparedLines[3], inputLines[3]);
  });

  it("stops scanning after tokenization-changing primitives like \\def or \\catcode", () => {
    const input =
      "\\def\\foo{\\documentclass{article}}\n\\documentclass{article}\n\\begin{document}x\\end{document}";
    const prepared = prepareTexSource(input);
    assert.equal(prepared, input);
  });

  it("maps TeX log line numbers back to saved source only when excerpt agrees", () => {
    const source = [
      "\\usepackage{tikz}",
      "\\begin{document}",
      "\\begin{tikzpicture}",
      "  \\unknowncmd{x}",
      "\\end{tikzpicture}",
      "\\end{document}",
    ].join("\n");

    // Engine prepends 1 newline, so line 4 of source is reported as l.5
    const matchingError = Object.assign(new Error("compile failed"), {
      texLog: "! Undefined control sequence.\nl.5   \\unknowncmd{x}\n",
    });
    const matching = extractTexDiagnostics(matchingError, source);
    assert.equal(matching[0]?.line, 4);
    assert.equal(matching[0]?.agreesWithSource, true);
    assert.ok(texErrorMessage(matchingError, source).includes("Line 4: \\unknowncmd{x}"));

    // Mismatched excerpt (e.g., from a .sty file) must NOT attribute to saved source
    const mismatchedError = Object.assign(new Error("compile failed"), {
      texLog: "! Undefined control sequence.\nl.5   \\somethingFromSty\n",
    });
    const mismatched = extractTexDiagnostics(mismatchedError, source);
    assert.equal(mismatched[0]?.agreesWithSource, false);
    assert.ok(!texErrorMessage(mismatchedError, source).includes("Line 4:"));
  });

  it("strips control characters and bounds error text to 2048 UTF-8 bytes", () => {
    const noisy = "bad\u0000\u0007 " + "x".repeat(TEX_ERROR_BYTES + 200);
    const bounded = boundTexError(noisy);
    assert.ok(!bounded.includes("\u0000"));
    assert.ok(!bounded.includes("\u0007"));
    assert.ok(bounded.endsWith("…"));
    assert.ok(new TextEncoder().encode(bounded).byteLength <= TEX_ERROR_BYTES);
  });
});
