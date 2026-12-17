export const RICH_CODE_BLOCK_KINDS = ["svg", "tex", "tikz"] as const;
export type RichCodeBlockKind = (typeof RICH_CODE_BLOCK_KINDS)[number];

export const RICH_CODE_BLOCK_FAMILIES = [
  "chemicalStructures",
  "musicalNotation",
  "technicalDiagrams",
] as const;
export type RichCodeBlockFamily = (typeof RICH_CODE_BLOCK_FAMILIES)[number];

export const RICH_CODE_BLOCK_LANGUAGES = ["smiles", "abc", "tikz", "tex", "svg"] as const;
export type RichCodeBlockLanguage = (typeof RICH_CODE_BLOCK_LANGUAGES)[number];

export const RICH_CODE_BLOCK_FAMILY_LANGUAGES: Record<
  RichCodeBlockFamily,
  "smiles" | "abc" | "tikz"
> = {
  chemicalStructures: "smiles",
  musicalNotation: "abc",
  technicalDiagrams: "tikz",
};

export const RICH_CODE_BLOCK_LABELS: Record<RichCodeBlockFamily, string> = {
  chemicalStructures: "Chemical structures",
  musicalNotation: "Musical notation",
  technicalDiagrams: "Technical diagrams",
};

export const RICH_CODE_BLOCK_INSTRUCTIONS: Record<RichCodeBlockFamily, string> = {
  chemicalStructures:
    "For chemical structures, use a smiles fenced code block containing one SMILES molecule. Write explanations outside the block; do not author raw SVG.",
  musicalNotation:
    "For musical notation, use an abc fenced code block containing one complete ABC tune with X:, M:, L: and K: headers. It renders a static score, not audio; do not author raw SVG.",
  technicalDiagrams: [
    "For static technical diagrams, use a tikz fenced code block containing one self-contained TeX document. These blocks support physics/free-body diagrams, geometry, circuit schematics (not simulation), commutative diagrams, and analytic function plots.",
    "Every block is compiled independently. Put all required package and library declarations before \\begin{document}, then the diagram, then \\end{document}. The engine supplies the standalone document class: never include \\documentclass or \\documentstyle, and never rely on declarations from another block.",
    "Explicitly load the packages required by the diagram: \\usepackage{tikz}, \\usepackage{circuitikz}, \\usepackage{tikz-cd}, or \\usepackage{pgfplots}. For labels using \\text{...} or aligned equations, also load \\usepackage{amsmath}. Declare needed TikZ libraries with \\usetikzlibrary in the preamble.",
    "Place the tikzpicture, circuitikz, or tikzcd environment directly inside document. Do not wrap the diagram in \\[...\\], $$...$$, or an equation environment. Use $...$ for math in TikZ node labels; tikzcd cells already use math mode.",
    "The bundled PGFPlots version is 1.16. For plots, put \\pgfplotsset{compat=1.16} in the preamble; do not request 1.18 or another newer version.",
    "Write explanations outside the block. Author notation, not raw SVG, JavaScript, or external resources.",
  ].join("\n\n"),
};

export const RICH_CODE_BLOCK_SOURCE_LIMITS: Record<RichCodeBlockLanguage, number> = {
  smiles: 2 * 1024,
  abc: 16 * 1024,
  tikz: 32 * 1024,
  tex: 32 * 1024,
  svg: 2 * 1024 * 1024,
};

export const RICH_CODE_BLOCK_SVG_LIMIT = 2 * 1024 * 1024;
export const RICH_CODE_BLOCK_TEX_TIMEOUT_MS = 10_000;
export const RICH_CODE_BLOCK_TEX_QUEUE_LIMIT = 16;
export const RICH_CODE_BLOCK_TEX_ERROR_BYTES = 2048;
export const RICH_CODE_BLOCK_CACHE_ENTRIES = 32;
export const RICH_CODE_BLOCK_CACHE_BYTES = 8 * 1024 * 1024;

export interface RichCodeBlockSettings {
  version: 1;
  revision: number;
  chemicalStructures: boolean;
  musicalNotation: boolean;
  technicalDiagrams: boolean;
}

export const DEFAULT_RICH_CODE_BLOCK_SETTINGS: Readonly<RichCodeBlockSettings> = Object.freeze({
  version: 1,
  revision: 0,
  chemicalStructures: false,
  musicalNotation: false,
  technicalDiagrams: false,
});

export interface RichCodeBlockAppearance {
  theme: "light" | "dark" | "auto";
  scale?: number | undefined;
  fontSizeEm?: number | undefined;
  preserveColors?: boolean | undefined;
  adaptNeutralInk?: boolean | undefined;
  adaptTikzBlue?: boolean | undefined;
}

export interface TexDiagnostic {
  severity: "error" | "warning";
  message: string;
  line?: number | undefined;
  excerpt?: string | undefined;
  sourceLine?: string | undefined;
  agreesWithSource?: boolean | undefined;
}

export interface RichCodeBlockPayload {
  kind: RichCodeBlockKind;
  source: string;
  renderedSvg?: string | undefined;
  label?: string | undefined;
  appearance?: RichCodeBlockAppearance | undefined;
  diagnostics?: TexDiagnostic[] | undefined;
  incomplete?: boolean | undefined;
}
