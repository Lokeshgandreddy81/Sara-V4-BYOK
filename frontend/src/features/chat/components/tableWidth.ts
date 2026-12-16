// Decides whether a Markdown table needs the wide breakout surface. Column count
// alone is a poor signal: five one-word columns fit the reading column, while
// three columns of sentences do not.

/** Roughly the characters that fit across the reading column before cells cramp. */
const READING_COLUMN_CHARS = 96;
/** Per-column allowance for cell padding, expressed in characters. */
const CELL_PADDING_CHARS = 4;
/** A long cell wraps anyway; past this it stops arguing for more width. */
const MAX_CELL_CHARS = 48;

export function tableNeedsBreakout(rows: readonly (readonly string[])[]): boolean {
  const widths: number[] = [];
  for (const row of rows) {
    row.forEach((cell, index) => {
      const length = Math.min(MAX_CELL_CHARS, plainLength(cell));
      widths[index] = Math.max(widths[index] ?? 0, length);
    });
  }
  const needed = widths.reduce((sum, width) => sum + width + CELL_PADDING_CHARS, 0);
  return needed > READING_COLUMN_CHARS;
}

function plainLength(cell: string): number {
  return cell
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`~]/g, "")
    .trim().length;
}
