const FENCE = /^\s*(?:`{3,}|~{3,})/;
const TITLE = /^\s*(?:#{1,6}\s|\*\*[^*]+\*\*\s*$)/;
const LIST_OR_QUOTE = /^\s*(?:[-*+•>|]|\d{1,3}[.)])\s/;
/** Punctuation that belongs to the words before it. A path such as `./src` is none. */
const CLOSING_MARK = /^\s*[,.;:!?)\]…]+(?:\s|$)/;
/** Nobody ends a line on purpose after one of these. */
const OPEN_END =
  /(?:^|[\s("'])(?:a|an|the|i|to|of|in|on|at|by|for|from|with|and|or|but|if|that|is|are|was|be|my|their|this|its)\s*$/i;
const SENTENCE_END = /[.!?:]\s*$/;

/**
 * Some providers put a line break after every few words of a model's reasoning, even before a
 * full stop. This takes those out again. Text whose line breaks look intended is not changed, and
 * neither are paragraphs, titles, lists and code.
 */
export function rejoinLines(text: string): string {
  const lines = text.split("\n");
  let inCode = false;
  let previousIsProse = false;
  /** The lines that go on with the prose of the line before. */
  const goesOn = lines.map((line) => {
    const isFence = FENCE.test(line);
    const isProse = !inCode && !isFence && line.trim() !== "" && !TITLE.test(line);
    if (isFence) inCode = !inCode;
    const result = previousIsProse && isProse && !LIST_OR_QUOTE.test(line);
    previousIsProse = isProse;
    return result;
  });

  let breaks = 0;
  let inSentence = 0;
  let unmistakable = 0;
  let words = 0;
  let spaced = 0;
  lines.forEach((line, index) => {
    if (!goesOn[index]) return;
    const before = lines[index - 1]!;
    const isMark = CLOSING_MARK.test(line);
    breaks += 1;
    if (isMark || (/^\s*\p{Ll}/u.test(line) && !SENTENCE_END.test(before))) inSentence += 1;
    if (isMark || OPEN_END.test(before)) unmistakable += 1;
    if (isMark) return;
    words += 1;
    if (/^\s/.test(line) || /\s$/.test(before)) spaced += 1;
  });
  if (unmistakable < 2 || inSentence * 2 < breaks) return text;

  // Pieces that kept their spaces fit together as they are, even in the middle of a word.
  const keptSpaces = spaced * 2 > words;
  return lines.reduce((joined, line, index) => {
    if (goesOn[index]) return joined + (keptSpaces || CLOSING_MARK.test(line) ? "" : " ") + line;
    // Nobody knows yet what follows a break at the very end.
    if (index === 0 || (index === lines.length - 1 && line === "")) return joined + line;
    return `${joined}\n${line}`;
  }, "");
}
