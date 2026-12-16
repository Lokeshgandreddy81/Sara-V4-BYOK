import { renderToString as renderKatexToString } from "katex";
import "katex/dist/katex.min.css";

const KATEX_CACHE_LIMIT = 256;
const katexRenderCache = new Map<string, string | null>();

export function renderKatex(source: string, displayMode: boolean): string | null {
  if (!source.trim()) return null;
  const cacheKey = `${displayMode ? "D" : "I"}:${source}`;
  const cached = katexRenderCache.get(cacheKey);
  if (cached !== undefined) {
    // Refresh LRU order
    katexRenderCache.delete(cacheKey);
    katexRenderCache.set(cacheKey, cached);
    return cached;
  }
  let rendered: string | null = null;
  try {
    rendered = renderKatexToString(source, {
      displayMode,
      output: "htmlAndMathml",
      throwOnError: false,
      strict: "ignore",
      trust: false,
    });
  } catch {
    rendered = null;
  }
  if (katexRenderCache.size >= KATEX_CACHE_LIMIT) {
    const oldestKey = katexRenderCache.keys().next().value;
    if (oldestKey !== undefined) katexRenderCache.delete(oldestKey);
  }
  katexRenderCache.set(cacheKey, rendered);
  return rendered;
}
