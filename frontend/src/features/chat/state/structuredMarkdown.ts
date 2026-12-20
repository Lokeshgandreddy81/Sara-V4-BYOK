const MARKDOWN_TABLE_RE = /(?:^|\n)\|?.+\|.+\n\|?[\s:-]+\|[\s|:-]+/;

export const hasStructuredMarkdown = (content: string): boolean =>
  /```/.test(content) || MARKDOWN_TABLE_RE.test(content);
