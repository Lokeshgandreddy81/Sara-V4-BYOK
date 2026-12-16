import { parseTableRow } from "../markdownBlockPartition";
import { tableNeedsBreakout } from "./tableWidth";

// Fenced Markdown documents (```markdown / ```md) render as a formatted
// document card instead of a source code block.

const MARKDOWN_DOCUMENT_LANGUAGES = new Set(["markdown", "md", "mdx", "gfm"]);

export function isMarkdownDocumentLanguage(rawLanguage: string): boolean {
  const language = rawLanguage.trim().split(/\s+/, 1)[0]?.toLowerCase() ?? "";
  return MARKDOWN_DOCUMENT_LANGUAGES.has(language);
}

const WIDE_LINE_CHARS = 110;

/**
 * A document earns the wide breakout surface (like a wide table) when its
 * content would otherwise be squeezed: long unbreakable lines or wide tables.
 */
export function isWideMarkdownDocument(source: string): boolean {
  let inFence = false;
  let tableRows: string[][] = [];
  const tableIsWide = () => tableRows.length > 0 && tableNeedsBreakout(tableRows);

  for (const line of source.split("\n")) {
    if (/^ {0,3}(`{3,}|~{3,})/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (line.length > WIDE_LINE_CHARS && (inFence || !/\s/.test(line.trim()))) return true;
    if (!inFence && /^\s*\|/.test(line)) {
      if (!isTableSeparator(line)) tableRows.push(parseTableRow(line));
      continue;
    }
    if (tableIsWide()) return true;
    tableRows = [];
  }
  return tableIsWide();
}

function isTableSeparator(line: string): boolean {
  return /^[\s|:-]+$/.test(line) && line.includes("-");
}
