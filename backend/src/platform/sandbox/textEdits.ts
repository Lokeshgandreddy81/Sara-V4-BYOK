export interface TextEdit {
  oldString: string;
  newString: string;
  replaceAll?: boolean | undefined;
}

export type EditResult = { text: string; changes: TextRange[]; count: number } | { error: string };

/** A part of a text, by character. */
interface TextRange {
  start: number;
  end: number;
}

interface Match extends TextRange {
  replacement: string;
}

const MAX_COMPARISONS = 5_000_000;
const MAX_SHOWN_LINES = 60;

const DASHES = /[\u2010-\u2015\u2212]/g;
const SINGLE_QUOTES = /[\u2018-\u201b]/g;
const DOUBLE_QUOTES = /[\u201c-\u201f]/g;
const SPACES = /[\u00a0\u2002-\u200a\u202f\u205f\u3000]/g;

const plainPunctuation = (line: string) =>
  line
    .replace(DASHES, "-")
    .replace(SINGLE_QUOTES, "'")
    .replace(DOUBLE_QUOTES, '"')
    .replace(SPACES, " ");

/** Ways to compare two lines, the strictest first. A model often gets spacing slightly wrong. */
const LINE_FORMS: ReadonlyArray<(line: string) => string> = [
  (line) => line,
  (line) => line.trimEnd(),
  (line) => line.trim(),
  (line) => plainPunctuation(line).trim(),
];

/**
 * Where a run of lines begins, for each place that has it. Uses the strictest way of comparing that
 * finds any.
 */
export function findLines(lines: readonly string[], wanted: readonly string[], from = 0): number[] {
  if (wanted.length === 0 || lines.length * wanted.length > MAX_COMPARISONS) return [];
  for (const form of LINE_FORMS) {
    const sought = wanted.map(form);
    const formed = lines.map(form);
    const found: number[] = [];
    for (let at = from; at + sought.length <= formed.length; at += 1) {
      if (sought.every((line, index) => formed[at + index] === line)) found.push(at);
    }
    if (found.length > 0) return found;
  }
  return [];
}

const indentOf = (line: string) => /^[ \t]*/.exec(line)![0];

function exactMatches(text: string, wanted: string, replacement: string): Match[] {
  const matches: Match[] = [];
  for (let at = text.indexOf(wanted); at >= 0; at = text.indexOf(wanted, at + wanted.length)) {
    matches.push({ start: at, end: at + wanted.length, replacement });
  }
  return matches;
}

/** Whole lines that differ from the wanted ones only in spacing or in the kind of quotes. */
function similarLines(text: string, { oldString, newString }: TextEdit): Match[] {
  const wanted = oldString.split("\n");
  const endsLine = wanted.length > 1 && wanted.at(-1) === "";
  if (endsLine) wanted.pop();
  const firstWanted = wanted.find((line) => line.trim());
  if (!firstWanted) return [];
  const rows = [...text.matchAll(/[^\n]*(?:\n|$)/g)].filter(([row]) => row);
  const lines = rows.map(([row]) => row.replace(/\n$/, ""));
  return findLines(lines, wanted).map((at) => {
    // How deep the file has each depth that the model used. A new depth shifts like the first line.
    const depths = new Map<string, string>();
    wanted.forEach((line, index) => {
      const depth = indentOf(line);
      if (line.trim() && !depths.has(depth)) depths.set(depth, indentOf(lines[at + index]!));
    });
    const first = indentOf(firstWanted);
    const replacement = newString
      .split("\n")
      .map((line) => {
        if (!line.trim()) return line;
        const depth = indentOf(line);
        const known = depths.get(depth);
        if (known !== undefined) return known + line.slice(depth.length);
        return line.startsWith(first) ? depths.get(first)! + line.slice(first.length) : line;
      })
      .join("\n");
    const last = rows[at + wanted.length - 1]!;
    const end = last.index! + (endsLine ? last[0].length : lines[at + wanted.length - 1]!.length);
    return { start: rows[at]!.index!, end, replacement };
  });
}

/** Shows the part of the text that comes closest to what was looked for. */
function closestTo(text: string, oldString: string): string {
  const lines = text.split("\n");
  const wanted = oldString.split("\n").map((line) => line.trim());
  while (wanted.at(-1) === "") wanted.pop();
  if (lines.length * wanted.length > MAX_COMPARISONS) return "";
  let best = { at: 0, score: 0 };
  for (let at = 0; at < lines.length; at += 1) {
    const score = wanted.filter((line, i) => line && lines[at + i]?.trim() === line).length;
    if (score > best.score) best = { at, score };
  }
  if (best.score === 0) return "";
  const shown = numberLines(
    lines.slice(best.at, best.at + Math.min(wanted.length, 12)),
    best.at + 1
  );
  return ` The closest part is:\n${shown}`;
}

/** Lines with their numbers, as `Read` shows them. */
export const numberLines = (lines: readonly string[], first: number): string =>
  lines.map((line, index) => `${first + index}\t${line}`).join("\n");

/** Makes every edit, each one on the result of those before it. Makes none if one cannot be made. */
export function applyEdits(
  filePath: string,
  original: string,
  edits: readonly TextEdit[]
): EditResult {
  // Models write plain line ends, also for a file that has the ones of Windows.
  const usesCrlf = /\r\n/.test(original) && !/[^\r]\n/.test(original);
  const plain = (text: string) => (usesCrlf ? text.replace(/\r\n/g, "\n") : text);
  let text = plain(original);
  let changes: TextRange[] = [];
  let count = 0;
  for (const [index, edit] of edits.entries()) {
    const which = edits.length > 1 ? `Edit ${index + 1} of ${edits.length}: ` : "";
    const fail = (reason: string) => ({
      error: `Error: ${which}${reason}${edits.length > 1 ? " None of the edits was made." : ""}`,
    });
    const oldString = plain(edit.oldString);
    const newString = plain(edit.newString);
    if (!oldString) return fail("oldString must be a non-empty string.");
    if (oldString === newString) return fail("oldString and newString are identical.");
    let matches = exactMatches(text, oldString, newString);
    if (matches.length === 0) matches = similarLines(text, { oldString, newString });
    matches = matches.filter(({ start }, i) => i === 0 || start >= matches[i - 1]!.end);
    if (matches.length === 0) {
      return fail(`oldString not found in ${filePath}.${closestTo(text, oldString)}`);
    }
    if (matches.length > 1 && !edit.replaceAll) {
      return fail(
        `oldString matched ${matches.length} times in ${filePath}. Provide more surrounding context to identify one match, or pass replaceAll: true.`
      );
    }
    // From the end, so that the places before stay where they are.
    for (const { start, end, replacement } of matches.reverse()) {
      text = text.slice(0, start) + replacement + text.slice(end);
      const shift = replacement.length - (end - start);
      changes = changes.map((range) =>
        range.start >= end ? { start: range.start + shift, end: range.end + shift } : range
      );
      changes.push({ start, end: start + replacement.length });
    }
    count += matches.length;
  }
  return { text: usesCrlf ? text.replace(/\n/g, "\r\n") : text, changes, count };
}

/** The changed lines of a text with a few around them, for the model to check its work. */
export function showChanges(text: string, changes: readonly TextRange[], around = 3): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const lineAt = (position: number) =>
    text.replace(/\r\n/g, "\n").slice(0, position).split("\n").length;
  const parts: Array<{ from: number; to: number }> = [];
  for (const { start, end } of [...changes].sort((a, b) => a.start - b.start)) {
    const from = Math.max(1, lineAt(start) - around);
    const to = Math.min(lines.length, lineAt(end) + around);
    const last = parts.at(-1);
    if (last && from <= last.to + 1) last.to = Math.max(last.to, to);
    else parts.push({ from, to });
    if (parts.length > 5) break;
  }
  let room = MAX_SHOWN_LINES;
  const shown = parts.slice(0, 5).flatMap(({ from, to }) => {
    const part = lines.slice(from - 1, Math.min(to, from - 1 + room));
    room -= part.length;
    return part.length > 0 ? [numberLines(part, from)] : [];
  });
  return shown.join("\n…\n");
}
