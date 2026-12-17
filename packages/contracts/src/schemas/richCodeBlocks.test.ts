import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_RICH_CODE_BLOCK_SETTINGS,
  RICH_CODE_BLOCK_SOURCE_LIMITS,
  RICH_CODE_BLOCK_SVG_LIMIT,
} from "../types/richCodeBlocks.js";
import {
  RichCodeBlockAppearanceSchema,
  RichCodeBlockPayloadSchema,
  TexDiagnosticSchema,
  checkRichCodeBlockSource,
  checkRichCodeBlockSvgSize,
  parseRichCodeBlockChange,
  parseRichCodeBlockSettings,
} from "./richCodeBlocks.js";

describe("richCodeBlocks contracts & schemas", () => {
  it("parses valid settings and drops legacy v1 inkColor", () => {
    const parsed = parseRichCodeBlockSettings({
      version: 1,
      revision: 3,
      inkColor: "#111111",
      chemicalStructures: true,
      musicalNotation: false,
      technicalDiagrams: true,
    });
    assert.deepEqual(parsed, {
      version: 1,
      revision: 3,
      chemicalStructures: true,
      musicalNotation: false,
      technicalDiagrams: true,
    });
    assert.equal("inkColor" in parsed, false);
    assert.equal(DEFAULT_RICH_CODE_BLOCK_SETTINGS.version, 1);
  });

  it("rejects invalid settings versions, unknown fields, and bad revisions", () => {
    assert.throws(() => parseRichCodeBlockSettings({ version: 2, revision: 0 }));
    assert.throws(() =>
      parseRichCodeBlockSettings({
        version: 1,
        revision: 0,
        chemicalStructures: false,
        musicalNotation: false,
        technicalDiagrams: false,
        extra: true,
      })
    );
    assert.throws(() =>
      parseRichCodeBlockSettings({
        version: 1,
        revision: -1,
        chemicalStructures: false,
        musicalNotation: false,
        technicalDiagrams: false,
      })
    );
  });

  it("parses strict family toggle changes", () => {
    assert.deepEqual(
      parseRichCodeBlockChange({ family: "technicalDiagrams", enabled: true }),
      { family: "technicalDiagrams", enabled: true }
    );
    assert.throws(() =>
      parseRichCodeBlockChange({ family: "unknown", enabled: true })
    );
    assert.throws(() =>
      parseRichCodeBlockChange({ family: "technicalDiagrams", enabled: true, extra: 1 })
    );
  });

  it("validates RichCodeBlockPayload, appearance, and TexDiagnostic schemas", () => {
    const payload = RichCodeBlockPayloadSchema.parse({
      kind: "tikz",
      source: "\\begin{document}\\begin{tikzpicture}\\end{tikzpicture}\\end{document}",
      renderedSvg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>',
      label: "Free body diagram",
      appearance: {
        theme: "auto",
        scale: 1,
        adaptNeutralInk: true,
        adaptTikzBlue: true,
      },
      diagnostics: [
        {
          severity: "warning",
          message: "Sample diagnostic",
          line: 1,
          agreesWithSource: true,
        },
      ],
    });
    assert.equal(payload.kind, "tikz");
    assert.equal(RichCodeBlockAppearanceSchema.safeParse({ theme: "invalid" }).success, false);
    assert.equal(TexDiagnosticSchema.safeParse({ severity: "error", message: "" }).success, false);
  });

  it("enforces source byte limits and SVG size limit", () => {
    assert.throws(() => checkRichCodeBlockSource("tikz", "   "));
    assert.throws(() =>
      checkRichCodeBlockSource("smiles", "C".repeat(RICH_CODE_BLOCK_SOURCE_LIMITS.smiles + 1))
    );
    assert.doesNotThrow(() => checkRichCodeBlockSource("tikz", "\\begin{document}x\\end{document}"));
    assert.throws(() => checkRichCodeBlockSvgSize("a".repeat(RICH_CODE_BLOCK_SVG_LIMIT + 1)));
    assert.doesNotThrow(() => checkRichCodeBlockSvgSize("<svg></svg>"));
  });
});
