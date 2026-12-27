import { findLines } from "./textEdits.js";

/** A place in a file to change: lines that stay, go and come, in order. */
interface Hunk {
  /** A line further up, such as the head of a function, to look below. */
  below?: string;
  lines: Array<{ kind: " " | "-" | "+"; text: string }>;
  isAtEnd: boolean;
}

export type PatchStep =
  | { kind: "add"; path: string; content: string }
  | { kind: "delete"; path: string }
  | { kind: "update"; path: string; moveTo?: string; hunks: Hunk[] };

const HEADERS = /^\*\*\* (Add File|Delete File|Update File|Move to): (.+)$/;

/** The files that a patch names, also when the rest of it is not valid. */
export function patchedPaths(patch: string): string[] {
  const paths = patch
    .split(/\r?\n/)
    .flatMap((line) => HEADERS.exec(line.trimEnd())?.[2]?.trim() ?? []);
  return [...new Set(paths)];
}

/** Reads the patch format that OpenAI's models are trained on. Throws with a reason for the model. */
export function parsePatch(patch: string): PatchStep[] {
  const lines = patch.replace(/\r\n/g, "\n").split("\n");
  const trimmed = lines.map((line) => line.trim());
  const begin = trimmed.indexOf("*** Begin Patch");
  const end = trimmed.lastIndexOf("*** End Patch");
  if (begin < 0 || end < begin) {
    throw new Error("The patch must begin with '*** Begin Patch' and end with '*** End Patch'.");
  }
  const steps: PatchStep[] = [];
  let hunk: Hunk | undefined;
  for (const [index, line] of lines.slice(begin + 1, end).entries()) {
    const where = `Line ${begin + index + 2} of the patch`;
    const step = steps.at(-1);
    const [, header, value = ""] = HEADERS.exec(line.trimEnd()) ?? [];
    const path = value.trim();
    if (header === "Move to") {
      if (step?.kind !== "update" || step.hunks.length > 0) {
        throw new Error(`${where}: '*** Move to:' belongs right below '*** Update File:'.`);
      }
      step.moveTo = path;
    } else if (header) {
      hunk = undefined;
      if (header === "Add File") steps.push({ kind: "add", path, content: "" });
      else if (header === "Delete File") steps.push({ kind: "delete", path });
      else steps.push({ kind: "update", path, hunks: [] });
    } else if (step?.kind === "add") {
      if (!line.startsWith("+")) throw new Error(`${where}: a line of a new file begins with '+'.`);
      step.content += `${line.slice(1)}\n`;
    } else if (step?.kind === "update") {
      if (line.startsWith("@@")) {
        const below = line.slice(2).trim();
        hunk = { lines: [], isAtEnd: false, ...(below ? { below } : {}) };
        step.hunks.push(hunk);
      } else if (line.trim() === "*** End of File") {
        if (hunk) hunk.isAtEnd = true;
      } else {
        if (!hunk) step.hunks.push((hunk = { lines: [], isAtEnd: false }));
        const kind = line[0] ?? " ";
        if (kind !== " " && kind !== "-" && kind !== "+") {
          throw new Error(`${where}: a line begins with a space, '-' or '+'.`);
        }
        hunk.lines.push({ kind, text: line.slice(1) });
      }
    } else if (line.trim()) {
      throw new Error(
        `${where}: expected '*** Add File:', '*** Update File:' or '*** Delete File:'.`
      );
    }
  }
  const empty = steps.find((step) => step.kind === "update" && !step.moveTo && !step.hunks.length);
  if (empty) throw new Error(`The patch has no change for ${empty.path}.`);
  if (steps.length === 0) throw new Error("The patch changes nothing.");
  return steps;
}

/** The text of a file after its hunks. Throws with a reason for the model if one does not fit. */
export function applyHunks(
  path: string,
  original: string,
  hunks: readonly Hunk[]
): { text: string; changes: Array<{ start: number; end: number }> } {
  const usesCrlf = original.includes("\r\n");
  const lines = original.replace(/\r\n/g, "\n").split("\n");
  const endsWithNewline = lines.at(-1) === "";
  if (endsWithNewline) lines.pop();

  const result: string[] = [];
  const changedLines: Array<[from: number, to: number]> = [];
  let position = 0;
  for (const { below, lines: hunkLines, isAtEnd } of hunks) {
    let from = position;
    if (below) {
      const [at] = findLines(lines, [below], from);
      if (at === undefined) throw new Error(`'${below}' was not found in ${path}.`);
      from = at + 1;
    }
    const expected = hunkLines.filter(({ kind }) => kind !== "+").map(({ text }) => text);
    let at = expected.length > 0 ? undefined : below ? from : lines.length;
    if (at === undefined) {
      const places = findLines(lines, expected, from);
      at = isAtEnd ? places.at(-1) : places[0];
    }
    if (at === undefined) {
      const quoted = expected.slice(0, 6).join("\n");
      throw new Error(`These lines were not found in ${path}:\n${quoted}`);
    }
    result.push(...lines.slice(position, at));
    const start = result.length;
    position = at;
    for (const { kind, text } of hunkLines) {
      if (kind === "+") result.push(text);
      else {
        // What stays is kept as it is in the file, whose spacing may differ.
        if (kind === " ") result.push(lines[position]!);
        position += 1;
      }
    }
    changedLines.push([start, result.length]);
  }
  result.push(...lines.slice(position));

  const text = result.join("\n") + (endsWithNewline || original === "" ? "\n" : "");
  const startOf = (line: number) =>
    result.slice(0, line).reduce((total, row) => total + row.length + 1, 0);
  return {
    text: usesCrlf ? text.replace(/\n/g, "\r\n") : text,
    changes: changedLines.map(([from, to]) => ({
      start: startOf(from),
      end: Math.max(startOf(from), startOf(to) - 1),
    })),
  };
}
