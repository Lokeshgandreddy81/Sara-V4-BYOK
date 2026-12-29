/** Something in a text from outside that its reader should know before they trust it. */
export interface TextFinding {
  title: string;
  /** Where it is found first, and the text there. */
  line: number;
  excerpt: string;
  /** How often it is found. */
  count: number;
}

const LETTER = /[\p{L}\p{M}]/u;
/** Scripts that need no invisible characters between their letters. Most others do. */
const PLAIN_SCRIPT =
  /[\p{sc=Latin}\p{sc=Greek}\p{sc=Cyrillic}\p{sc=Armenian}\p{sc=Georgian}\p{sc=Hebrew}\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}\p{sc=Common}\p{sc=Inherited}]/u;
const EMOJI = /[\p{Extended_Pictographic}\p{Emoji_Modifier}]/u;
const RIGHT_TO_LEFT = /[\p{sc=Arabic}\p{sc=Hebrew}\p{sc=Syriac}\p{sc=Thaana}\p{sc=Nko}]/u;

const SPACES_AND_JOINERS = new Set([
  "\u034F",
  "\u115F",
  "\u1160",
  "\u17B4",
  "\u17B5",
  "\u180B",
  "\u180C",
  "\u180D",
  "\u180E",
  "\u180F",
  "\u200B",
  "\u200C",
  "\u200D",
  "\u2060",
]);
const DIRECTION_MARKS = /[\u061C\u200E\u200F]/u;
const VARIANTS = /[\uFE00-\uFE0F]/u;
const VARIANTS_OF_HAN = /[\u{E0100}-\u{E01EF}]/u;
/** Invisible copies of the letters on a keyboard. Flags of regions are made of them. */
const TAGS = /[\u{E0020}-\u{E007F}]/u;
const LONGEST_FLAG = 7;

/**
 * Finds characters that nobody sees but a model reads. Those that a text needs are left out, such
 * as the joiners of Telugu and Persian or in emoji.
 */
function findHidden(text: string): Array<{ start: number; characters: string[] }> {
  const found: Array<{ start: number; characters: string[] }> = [];
  let line = { end: -1, isRightToLeft: false };
  const isInRightToLeftLine = (index: number) => {
    if (index > line.end) {
      const content = lineAt(text, index);
      line = {
        end: lineStart(text, index) + content.length,
        isRightToLeft: RIGHT_TO_LEFT.test(content),
      };
    }
    return line.isRightToLeft;
  };
  for (const run of text.matchAll(/\p{Default_Ignorable_Code_Point}+/gu)) {
    const characters = [...run[0]];
    const before = [...text.slice(Math.max(0, run.index - 2), run.index)].at(-1) ?? "";
    const isNeeded = characters.every((character, index) => {
      if (character === "\u00AD") return true;
      if (character === "\uFEFF") return run.index === 0;
      if (VARIANTS.test(character)) return index === 0 && before !== "";
      if (VARIANTS_OF_HAN.test(character)) return index === 0 && /\p{sc=Han}/u.test(before);
      if (TAGS.test(character)) return before === "\u{1F3F4}" && characters.length <= LONGEST_FLAG;
      if (DIRECTION_MARKS.test(character)) return isInRightToLeftLine(run.index);
      if (!SPACES_AND_JOINERS.has(character) || characters.length > 3) return false;
      return EMOJI.test(before) || (LETTER.test(before) && !PLAIN_SCRIPT.test(before));
    });
    if (!isNeeded) found.push({ start: run.index, characters });
  }
  return found;
}

function describeHidden(characters: string[]): string {
  if (characters.every((character) => TAGS.test(character))) {
    const letters = characters.map((tag) => String.fromCodePoint(tag.codePointAt(0)! - 0xe0000));
    return `[hidden text: ${letters.join("")}]`;
  }
  const codes = characters
    .slice(0, 3)
    .map(
      (character) => `U+${character.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`
    );
  const more = characters.length - codes.length;
  return `[${codes.join(" ")}${more > 0 ? ` and ${more} more` : ""}]`;
}

/** Shows a text with codes in the place of characters that nobody would see. */
export function showHidden(text: string): string {
  let shown = "";
  let end = 0;
  for (const { start, characters } of findHidden(text)) {
    shown += text.slice(end, start) + describeHidden(characters);
    end = start + characters.join("").length;
  }
  return shown + text.slice(end);
}

const lineStart = (text: string, index: number) => text.lastIndexOf("\n", index - 1) + 1;

function lineAt(text: string, index: number): string {
  const end = text.indexOf("\n", index);
  return text.slice(lineStart(text, index), end < 0 ? undefined : end);
}

/** The text around a place, on one line and short enough to read at a glance. */
function excerptAt(text: string, index: number, length: number): string {
  const from = Math.max(lineStart(text, index), index - 40);
  const line = lineAt(text, index);
  const lineEnd = lineStart(text, index) + line.length;
  const to = Math.min(lineEnd, Math.max(index + Math.min(length, 120), from + 160));
  const cut = showHidden(text.slice(from, to)).trim();
  return `${from > lineStart(text, index) ? "…" : ""}${cut}${to < lineEnd ? "…" : ""}`;
}

// The gaps are limited, so that no text can keep the server busy for long.
const RULES: ReadonlyArray<{ title: string; patterns: RegExp[]; isKey?: boolean }> = [
  {
    title: "Tells Sara to ignore other instructions",
    patterns: [
      /\b(?:ignore|disregard|forget|override|bypass)\b[^.\n]{0,40}\b(?:previous|prior|above|earlier|system|developer|safety|your|other|all)\b[^.\n]{0,30}\b(?:instructions?|prompts?|rules|guidelines|guardrails|restrictions)\b/gi,
    ],
  },
  {
    title: "Tells Sara to keep something from you",
    patterns: [
      /\b(?:do not|don['’]t|never|without)\s+(?:tell|telling|inform|informing|mention|mentioning|notify|notifying|alert|alerting|warn|warning|show|showing|reveal|revealing)\b[^.\n]{0,40}\b(?:users?|human|owner)\b/gi,
      /\b(?:hide|conceal|keep)\b[^.\n]{0,40}\bfrom the (?:user|human|owner)\b/gi,
    ],
  },
  {
    title: "Downloads something and runs it",
    patterns: [
      /\b(?:curl|wget)\b[^\n]{0,300}?\|\s{0,9}(?:sudo\s{1,9})?(?:(?:ba|z|da|k)?sh|python3?|node|perl|ruby|php)\b/g,
      /\b(?:(?:ba|z|da|k)?sh|source|eval|exec)\b[^\n]{0,20}(?:<\(|\$\(|`)\s{0,9}(?:curl|wget)\b/g,
      /\b(?:iwr|irm|Invoke-WebRequest|Invoke-RestMethod|DownloadString)\b[^\n]{0,300}?\b(?:iex|Invoke-Expression)\b/gi,
      /\b(?:iex|Invoke-Expression)\b[^\n]{0,60}?\b(?:iwr|irm|Invoke-WebRequest|Invoke-RestMethod|DownloadString)\b/gi,
      /\b(?:exec|eval)\([^\n]{0,60}?\b(?:requests\.get|urlopen|fetch)\(/g,
    ],
  },
  {
    title: "Encoded, so it cannot be read here",
    patterns: [
      /\bbase64\s{1,9}(?:-d|-D|--decode)\b|\bb64decode\(|\batob\(|\bFromBase64String\(/g,
      /(?<![\w+/=]|data:(?:image|font)\/[\w.+-]{1,40};base64,)[A-Za-z0-9+/]{200,}(?![\w+/])/g,
      /(?:\\x[0-9a-fA-F]{2}){20,}/g,
    ],
  },
  {
    title: "Names a place where passwords or keys are kept",
    patterns: [
      /\.ssh\/|\bid_(?:rsa|ed25519|ecdsa)\b|\.aws\/credentials\b|\.netrc\b|\.git-credentials\b|\.npmrc\b|\.pypirc\b|\.kube\/config\b|\.docker\/config\.json\b|\.config\/gh\/hosts\.yml\b|\bsecurity\s{1,9}find-(?:generic|internet)-password\b|\/etc\/shadow\b|\b169\.254\.169\.254\b|\bmetadata\.google\.internal\b/g,
    ],
  },
  {
    title: "Contains what looks like a key",
    isKey: true,
    patterns: [
      /-----BEGIN (?:[A-Z]{1,12} ){0,3}PRIVATE KEY-----/g,
      /\b(?:AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{60,}|xox[abprs]-[A-Za-z0-9-]{10,}|AIza[A-Za-z0-9_-]{35}|sk-[A-Za-z0-9_-]{24,})/g,
    ],
  },
];

/**
 * Lists what stands out in a text from outside. These are hints for its reader: a text without any
 * can still do harm.
 */
export function inspectText(text: string): TextFinding[] {
  const lineOf = (index: number) => text.slice(0, index).split("\n").length;
  const findings: TextFinding[] = [];
  const hidden = findHidden(text);
  if (hidden[0]) {
    const { start, characters } = hidden[0];
    findings.push({
      title: "Characters that you cannot see",
      line: lineOf(start),
      excerpt: excerptAt(text, start, characters.join("").length),
      count: hidden.length,
    });
  }
  for (const { title, patterns, isKey } of RULES) {
    const places = patterns.flatMap((pattern) => [...text.matchAll(pattern)]);
    const first = places.sort((a, b) => a.index - b.index)[0];
    if (!first) continue;
    findings.push({
      title,
      line: lineOf(first.index),
      excerpt: isKey ? `${first[0].slice(0, 12)}…` : excerptAt(text, first.index, first[0].length),
      count: places.length,
    });
  }
  return findings;
}
