export interface MarkdownListItem {
  text: string;
  ordered: boolean;
  ordinal: number;
  indent: number;
  children: MarkdownListItem[];
}

export interface MixedMarkdownList {
  items: MarkdownListItem[];
  endIndex: number;
}

/**
 * List items, possibly still without text: "1. " is how one arrives. Everything that asks whether a
 * line is an item and everything that reads one must agree, or a loop over items never ends.
 */
export const BULLET_ITEM = /^(\s*)[-*+]\s+(.*)$/;
export const NUMBERED_ITEM = /^(\s*)(\d+)[.)]\s+(.*)$/;
const LIST_ITEM = /^(\s*)(?:(\d+)[.)]|[-*+])\s+(.*)$/;

export function parseMixedMarkdownList(
  lines: string[],
  startIndex: number
): MixedMarkdownList | null {
  const roots: MarkdownListItem[] = [];
  const stack: MarkdownListItem[] = [];
  let containsMixedNesting = false;
  let index = startIndex;

  while (index < lines.length) {
    const match = LIST_ITEM.exec(lines[index] ?? "");
    if (!match) break;

    const item: MarkdownListItem = {
      text: match[3] ?? "",
      ordered: Boolean(match[2]),
      ordinal: Number(match[2]) || 1,
      indent: match[1]?.length ?? 0,
      children: [],
    };
    while (stack.length && (stack.at(-1)?.indent ?? 0) >= item.indent) stack.pop();
    const parent = stack.at(-1);
    if (parent) {
      parent.children.push(item);
      if (parent.ordered !== item.ordered) containsMixedNesting = true;
    } else {
      roots.push(item);
    }
    stack.push(item);
    index += 1;
  }

  return containsMixedNesting ? { items: roots, endIndex: index } : null;
}
