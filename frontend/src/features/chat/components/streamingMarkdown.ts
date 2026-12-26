const MARKERS = ["***", "**", "*", "_", "~~"] as const;
type EmphasisMarker = (typeof MARKERS)[number];

interface OpenMarker {
  marker: EmphasisMarker;
  index: number;
}

const WORD = /[\p{L}\p{N}]/u;

/**
 * A line that is only the start of something: a heading, list item, quote, table, rule or emphasis
 * whose text has not arrived yet.
 */
const BARE_MARKER =
  /^\s*(?:#{1,6}|-+|[+>|]|\d{1,2}[.)]?|[*_]+|`{1,2}|~{1,2}|\${1,2}|[-+*]\s+\[[ xX]?\]?)\s*$/;

/** Drops a last line of which only the marker has arrived. The first line opens the block. */
export function withoutBareMarker(lines: string[]): string[] {
  const isLiteral = /^\s*(?:`{3}|~{3}|\$\$|\\\[)/.test(lines[0] ?? "");
  return !isLiteral && BARE_MARKER.test(lines.at(-1) ?? "") ? lines.slice(0, -1) : lines;
}

function canOpen(value: string, index: number, marker: EmphasisMarker): boolean {
  const next = value[index + marker.length];
  if (!next || /\s/.test(next)) return false;
  const previous = value[index - 1];
  if (marker === "**") return true;
  // Inside a word or a product, as in snake_case and 2*3.
  return !previous || !WORD.test(previous);
}

function canClose(value: string, index: number, marker: EmphasisMarker): boolean {
  const previous = value[index - 1];
  if (!previous || /\s/.test(previous)) return false;
  const next = value[index + marker.length];
  return !next || marker === "**" || !WORD.test(next);
}

/**
 * Shows an unfinished link as its label, without the brackets and the address being written. A
 * number could also be a citation like [1], so it waits until that is clear.
 */
function withoutUnfinishedLink(value: string): string {
  const unfinished =
    /(?<![\\\p{L}\p{N}\])])!?\[((?:[^[\]]|\[[^[\]]*\])*)(?:\](?:\((?:[^()]|\([^()]*\))*(?:\([^()]*)?)?)?$/u;
  return value.replace(unfinished, (_link, label: string) => (/^\^?\d*$/.test(label) ? "" : label));
}

/** Closes a code span that is still being written. */
function closeCode(value: string): { value: string; wasOpen: boolean } {
  const ticks = [...value.matchAll(/(?<!\\)`+/g)];
  for (let index = 0; index < ticks.length; index += 1) {
    const opening = ticks[index]!;
    const length = opening[0].length;
    const closing = ticks.findIndex((run, next) => next > index && run[0].length === length);
    if (closing >= 0) {
      index = closing;
      continue;
    }
    const code = value.slice(opening.index + length).replace(/`+$/, "");
    return code.trim()
      ? {
          value: `${value.slice(0, opening.index)}${opening[0]}${code}${opening[0]}`,
          wasOpen: true,
        }
      : { value: value.slice(0, opening.index), wasOpen: false };
  }
  return { value, wasOpen: false };
}

/** Code, links and escaped marks, in which `*`, `_` and `~` mean nothing. */
const LITERAL =
  /^(?:\\.|(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)|https?:\/\/\S+|\]\((?:[^()]|\([^()]*\))*\))/;

/**
 * Makes the last line of an arriving answer read as it will once it is complete: open emphasis and
 * code are closed, and a marker that has only partly arrived is left out.
 */
export function completeStreamingInlineMarkdown(source: string): string {
  const code = closeCode(source);
  let value = code.wasOpen
    ? code.value
    : withoutUnfinishedLink(code.value).replace(/(^|\s)\$$|\\$/, "$1");
  const open: OpenMarker[] = [];

  let index = 0;
  while (index < value.length) {
    const rest = value.slice(index);
    const literal = LITERAL.exec(rest)?.[0];
    const run = literal ? undefined : /^(?:\*+|~+|_+)/.exec(rest)?.[0];
    if (!run) {
      index += literal?.length ?? 1;
      continue;
    }
    const marker = MARKERS.find((known) => known === run);
    const opened = open.findIndex((item) => item.marker === marker);
    if (marker && opened >= 0 && canClose(value, index, marker)) {
      open.length = opened;
    } else if (run.length === rest.length) {
      // The start of an opening marker, or the first part of a closing one.
      value = value.slice(0, index);
      break;
    } else if (marker && opened < 0 && canOpen(value, index, marker)) {
      open.push({ marker, index });
    }
    index += run.length;
  }

  const [outer, inner] = open;
  if (!outer) return value;
  // The only nesting the renderer reads is italics within bold; otherwise keep the inner marker.
  if (inner && !(outer.marker === "**" && (inner.marker === "*" || inner.marker === "_"))) {
    const withoutOuter =
      value.slice(0, outer.index) + value.slice(outer.index + outer.marker.length);
    return completeStreamingInlineMarkdown(withoutOuter);
  }
  return `${value.trimEnd()}${inner?.marker ?? ""}${outer.marker}`;
}
