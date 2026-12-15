import React from "react";

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const tokenRegex = /(`[^`]+`|\*\*[^*]+\*\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("`") && token.endsWith("`")) {
      parts.push(
        <code
          key={`code-${key++}`}
          className="rounded-[3px] bg-[var(--surface-inset,#efefef)] px-1 py-0.5 font-mono text-[11px] text-[var(--text-strong,#161616)]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith("**") && token.endsWith("**")) {
      parts.push(
        <strong key={`strong-${key++}`} className="font-semibold text-[var(--text-strong,#161616)]">
          {token.slice(2, -2)}
        </strong>
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

export interface PromptRefineMarkdownPreviewProps {
  source: string;
  emptyPlaceholder?: string;
}

/**
 * Safe, dependency-free Markdown previewer using pure React elements (zero HTML injection).
 */
export const PromptRefineMarkdownPreview: React.FC<PromptRefineMarkdownPreviewProps> = ({
  source,
  emptyPlaceholder = "Nothing to preview yet.",
}) => {
  const trimmed = source.replace(/\r\n?/g, "\n").trim();
  if (!trimmed) {
    return (
      <div className="text-[12px] text-[var(--text-muted,#808080)] italic">{emptyPlaceholder}</div>
    );
  }

  const lines = trimmed.split("\n");
  const blocks: React.ReactNode[] = [];
  let idx = 0;
  let key = 0;

  while (idx < lines.length) {
    const line = lines[idx] ?? "";

    // Fenced code block
    if (line.trim().startsWith("```")) {
      const codeLines: string[] = [];
      idx += 1;
      while (idx < lines.length && !(lines[idx] ?? "").trim().startsWith("```")) {
        codeLines.push(lines[idx] ?? "");
        idx += 1;
      }
      idx += 1;
      blocks.push(
        <pre
          key={`pre-${key++}`}
          className="overflow-x-auto rounded-[5px] border border-[var(--border-weak,rgba(0,0,0,0.09))] bg-[var(--surface-raised,#fafafa)] p-2.5 font-mono text-[11.5px] leading-[17px] text-[var(--text-strong,#161616)]"
        >
          <code>{codeLines.join("\n")}</code>
        </pre>
      );
      continue;
    }

    // Blank line
    if (!line.trim()) {
      idx += 1;
      continue;
    }

    // Heading
    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1]!.length;
      const title = headingMatch[2]!;
      const headingClass =
        level === 1
          ? "text-[14px] font-semibold tracking-[-0.01em] text-[var(--text-strong,#161616)]"
          : level === 2
            ? "text-[13px] font-semibold text-[var(--text-strong,#161616)]"
            : "text-[12px] font-semibold text-[var(--text-weak,#5c5c5c)]";
      blocks.push(
        <div key={`h-${key++}`} className={headingClass}>
          {renderInlineMarkdown(title)}
        </div>
      );
      idx += 1;
      continue;
    }

    // Unordered list
    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (idx < lines.length && /^\s*[-*]\s+/.test(lines[idx] ?? "")) {
        items.push((lines[idx] ?? "").replace(/^\s*[-*]\s+/, ""));
        idx += 1;
      }
      blocks.push(
        <ul
          key={`ul-${key++}`}
          className="list-disc pl-5 space-y-1 text-[12px] leading-[18px] text-[var(--text-strong,#161616)]"
        >
          {items.map((item, itemIdx) => (
            <li key={itemIdx}>{renderInlineMarkdown(item)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (idx < lines.length && /^\s*\d+\.\s+/.test(lines[idx] ?? "")) {
        items.push((lines[idx] ?? "").replace(/^\s*\d+\.\s+/, ""));
        idx += 1;
      }
      blocks.push(
        <ol
          key={`ol-${key++}`}
          className="list-decimal pl-5 space-y-1 text-[12px] leading-[18px] text-[var(--text-strong,#161616)]"
        >
          {items.map((item, itemIdx) => (
            <li key={itemIdx}>{renderInlineMarkdown(item)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph (collect contiguous non-empty, non-block lines)
    const paraLines: string[] = [];
    while (
      idx < lines.length &&
      (lines[idx] ?? "").trim() &&
      !(lines[idx] ?? "").trim().startsWith("```") &&
      !/^#{1,3}\s+/.test(lines[idx] ?? "") &&
      !/^\s*[-*]\s+/.test(lines[idx] ?? "") &&
      !/^\s*\d+\.\s+/.test(lines[idx] ?? "")
    ) {
      paraLines.push(lines[idx] ?? "");
      idx += 1;
    }
    blocks.push(
      <p
        key={`p-${key++}`}
        className="text-[12px] leading-[19px] text-[var(--text-strong,#161616)] whitespace-pre-wrap"
      >
        {renderInlineMarkdown(paraLines.join("\n"))}
      </p>
    );
  }

  return <div className="space-y-2.5">{blocks}</div>;
};
