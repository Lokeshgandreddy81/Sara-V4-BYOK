import { RICH_CODE_BLOCK_SOURCE_LIMITS } from "@charan-interiors/contracts";

/**
 * LearnHarness rich code blocks: `smiles` (one molecule) and `abc` (one tune) fences
 * become static SVG. TikZ needs a TeX engine and is not rendered yet: it stays code.
 * The libraries load only when a block appears.
 */
export type RenderableRichLanguage = "smiles" | "abc";

export function renderableRichLanguage(rawLanguage: string): RenderableRichLanguage | null {
  const lang = rawLanguage.trim().split(/\s+/, 1)[0]?.toLowerCase() ?? "";
  return lang === "smiles" || lang === "abc" ? lang : null;
}

/** Source rules checked before rendering; returns the learner-facing problem or null. */
export function richSourceProblem(language: RenderableRichLanguage, source: string): string | null {
  const limit = RICH_CODE_BLOCK_SOURCE_LIMITS[language];
  if (new TextEncoder().encode(source).byteLength > limit) {
    return `This ${language} block is larger than ${Math.round(limit / 1024)} KB.`;
  }
  if (language === "smiles") {
    const molecule = source.trim();
    if (!molecule) return "The SMILES block is empty.";
    if (/[\s.>]/.test(molecule)) {
      return "Use one SMILES molecule per block, without prose or reaction notation.";
    }
    return null;
  }
  for (const header of ["X", "M", "L", "K"]) {
    if (!new RegExp(`^${header}:[\\t ]*\\S`, "m").test(source)) {
      return "ABC requires X:, M:, L: and K: headers.";
    }
  }
  if ((source.match(/^X:/gm) ?? []).length !== 1) return "Use one ABC tune per block.";
  return null;
}

async function renderSmiles(_source: string): Promise<string> {
  throw new Error("SMILES visual rendering has been removed to keep the bundle lean.");
}

async function renderAbcTune(_source: string): Promise<string> {
  throw new Error("ABC notation rendering has been removed to keep the bundle lean.");
}

const CACHE_LIMIT = 32;
const cache = new Map<string, string>();

/** Renders to SVG markup (sanitized later by the card). Rejects with a readable message. */
export async function renderRichSource(
  language: RenderableRichLanguage,
  source: string
): Promise<string> {
  const problem = richSourceProblem(language, source);
  if (problem) throw new Error(problem);
  const key = `${language}\u0000${source}`;
  const cached = cache.get(key);
  if (cached !== undefined) {
    cache.delete(key);
    cache.set(key, cached);
    return cached;
  }
  const svg = language === "smiles" ? await renderSmiles(source) : await renderAbcTune(source);
  cache.set(key, svg);
  while (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  return svg;
}
