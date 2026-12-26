/** Words too common to say anything about a text. */
const STOPWORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "by",
  "for",
  "from",
  "has",
  "have",
  "in",
  "is",
  "it",
  "of",
  "on",
  "or",
  "that",
  "the",
  "to",
  "was",
  "were",
  "will",
  "with",
]);

/** The words of a text, in any script. A single digit counts: "chapter 3". */
export function wordsOf(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{M}\p{N}_+#.-]+/gu) ?? [])
    .map((token) => token.replace(/^[.-]+|[.-]+$/g, ""))
    .filter((token) => (token.length >= 2 || /\p{N}/u.test(token)) && !STOPWORDS.has(token));
}

const MAX_SEARCH_WORDS = 48;

/** The different words to look for. */
export function searchWords(query: string): string[] {
  return [...new Set(wordsOf(query))].slice(0, MAX_SEARCH_WORDS);
}

/** BM25: rare words count more, and long texts have no advantage. */
export function rankByWords<T>(
  query: string,
  candidates: ReadonlyArray<{ item: T; tokens: string[]; recency: number }>,
  limit: number
): Array<{ item: T; score: number }> {
  const queryTerms = searchWords(query);
  if (queryTerms.length === 0 || candidates.length === 0) return [];
  const N = candidates.length;
  const avgDocLen = candidates.reduce((sum, c) => sum + c.tokens.length, 0) / Math.max(1, N);
  const k1 = 1.5;
  const b = 0.75;

  const docFreq = new Map<string, number>();
  for (const term of queryTerms) {
    let df = 0;
    for (const c of candidates) {
      if (c.tokens.includes(term)) df += 1;
    }
    docFreq.set(term, df);
  }

  const scored: Array<{ item: T; score: number; recency: number }> = [];
  for (const c of candidates) {
    if (c.tokens.length === 0) continue;
    const tfMap = new Map<string, number>();
    for (const tok of c.tokens) tfMap.set(tok, (tfMap.get(tok) ?? 0) + 1);
    let score = 0;
    const dl = c.tokens.length;
    for (const term of queryTerms) {
      const tf = tfMap.get(term) ?? 0;
      if (tf === 0) continue;
      const df = docFreq.get(term) ?? 0;
      const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      score += idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * dl) / Math.max(1, avgDocLen))));
    }
    if (score > 0) {
      scored.push({ item: c.item, score: Math.round(score * 10_000) / 10_000, recency: c.recency });
    }
  }
  scored.sort((a, bItem) => bItem.score - a.score || bItem.recency - a.recency);
  return scored.slice(0, Math.max(1, limit)).map(({ item, score }) => ({ item, score }));
}
