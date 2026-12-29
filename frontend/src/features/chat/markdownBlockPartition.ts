import { BULLET_ITEM, NUMBERED_ITEM, parseMixedMarkdownList } from "./components/markdownList";
import {
  isMarkdownFenceClose,
  isMarkdownFenceOpen,
  parseMarkdownFence,
} from "./markdownFenceUtils";

export interface CompletedMarkdownBlockSlice {
  startIndex: number;
  endIndex: number;
  precedingParagraph: string;
  chunkText: string;
}

export interface StreamingMarkdownPartition {
  completedBlocks: CompletedMarkdownBlockSlice[];
  tailStartIndex: number;
  tailPrecedingParagraph: string;
}

export function startsBlock(lines: readonly string[], index: number): boolean {
  const line = lines[index] ?? "";
  return (
    isMarkdownFenceOpen(line) ||
    /^\s*(\$\$|\\\[)/.test(line) ||
    /^#{1,6}\s/.test(line) ||
    /^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line) ||
    BULLET_ITEM.test(line) ||
    NUMBERED_ITEM.test(line) ||
    isTableStart(lines, index) ||
    line.startsWith("> ")
  );
}

export function isTableStart(lines: readonly string[], index: number): boolean {
  const header = lines[index] ?? "";
  const separator = lines[index + 1] ?? "";
  if (!header.includes("|") || !separator) return false;

  const headerCells = parseTableRow(header);
  const separatorCells = parseTableRow(separator);
  return (
    headerCells.length === separatorCells.length &&
    separatorCells.every((cell) => /^:?-{3,}:?$/.test(cell.replace(/\s/g, "")))
  );
}

export function isPotentialTableHeader(line: string): boolean {
  const trimmed = line.trim();
  return (
    (trimmed.startsWith("|") || (trimmed.match(/(?<!\\)\|/g)?.length ?? 0) >= 1) &&
    parseTableRow(trimmed).length > 1
  );
}

export function isPartialTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.includes("-") && /^[|:\-\s]+$/.test(trimmed);
}

export function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split(/(?<!\\)\|/)
    .map((cell) => cell.replace(/\\\|/g, "|").trim());
}

export function parseTableAlignments(separator: string): Array<"left" | "center" | "right"> {
  return separator
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => {
      const trimmed = cell.trim();
      const starts = trimmed.startsWith(":");
      const ends = trimmed.endsWith(":");
      return starts && ends ? "center" : ends ? "right" : "left";
    });
}

/**
 * Splits normalized markdown lines during streaming into immutable completed
 * top-level blocks and a live trailing range (`tailStartIndex..end`).
 *
 * A block is only sealed once subsequent lines guarantee appending more text at
 * the end of `lines` cannot alter its parsing, closing state, or lookahead.
 */
export function partitionStreamingMarkdownLines(
  lines: readonly string[],
  previous?: {
    lines: readonly string[];
    partition: StreamingMarkdownPartition;
  }
): StreamingMarkdownPartition {
  let completedBlocks: CompletedMarkdownBlockSlice[] = [];
  let precedingParagraph = "";
  let index = 0;

  // Incremental fast path: if `lines` extends `previous.lines` without changing
  // any line before the previous tail boundary, reuse the immutable completed
  // block slices and resume scanning from `tailStartIndex`.
  if (
    previous &&
    previous.partition.tailStartIndex > 0 &&
    lines.length >= previous.partition.tailStartIndex &&
    previous.lines.length >= previous.partition.tailStartIndex
  ) {
    let prefixUnchanged = true;
    for (let i = 0; i < previous.partition.tailStartIndex; i += 1) {
      if (lines[i] !== previous.lines[i]) {
        prefixUnchanged = false;
        break;
      }
    }
    if (prefixUnchanged) {
      completedBlocks = previous.partition.completedBlocks.slice();
      precedingParagraph = previous.partition.tailPrecedingParagraph;
      index = previous.partition.tailStartIndex;
    }
  }

  // A trailing single newline creates one empty EOF line where text can still
  // arrive without a blank separator. Wait for either >=2 lines after `endIndex`
  // or non-blank content on `lines[endIndex]` before sealing greedy blocks.
  const hasDefinitiveLineAfter = (nextIndex: number): boolean =>
    nextIndex < lines.length - 1 || (nextIndex < lines.length && Boolean(lines[nextIndex]?.trim()));

  while (index < lines.length) {
    const line = lines[index] ?? "";
    const isOpenStreamingLine = index === lines.length - 1;
    if (!line.trim()) {
      index += 1;
      continue;
    }

    const startIndex = index;
    const fenceOpen = parseMarkdownFence(line);
    if (fenceOpen) {
      let cursor = startIndex + 1;
      while (cursor < lines.length && !isMarkdownFenceClose(lines[cursor] ?? "", fenceOpen)) {
        cursor += 1;
      }
      const isFenceClosed = cursor < lines.length;
      if (!isFenceClosed) {
        return {
          completedBlocks,
          tailStartIndex: startIndex,
          tailPrecedingParagraph: precedingParagraph,
        };
      }
      const endIndex = cursor + 1;
      if (endIndex >= lines.length) {
        return {
          completedBlocks,
          tailStartIndex: startIndex,
          tailPrecedingParagraph: precedingParagraph,
        };
      }
      completedBlocks.push({
        startIndex,
        endIndex,
        precedingParagraph,
        chunkText: lines.slice(startIndex, endIndex).join("\n"),
      });
      precedingParagraph = "";
      index = endIndex;
      continue;
    }

    const displayMathOpening = /^\s*(\$\$|\\\[)/.exec(line);
    if (displayMathOpening) {
      const delimiter = displayMathOpening[1] ?? "$$";
      const closingDelimiter = delimiter === "$$" ? "$$" : "\\]";
      const closeLine = delimiter === "$$" ? /^\s*\$\$\s*$/ : /^\s*\\\]\s*$/;
      const firstLine = line.trim().slice(delimiter.length);
      let cursor = startIndex;
      let isFormulaComplete = false;
      if (firstLine.endsWith(closingDelimiter) && firstLine.length > closingDelimiter.length) {
        isFormulaComplete = true;
        cursor = startIndex + 1;
      } else {
        cursor = startIndex + 1;
        while (cursor < lines.length && !closeLine.test(lines[cursor] ?? "")) {
          cursor += 1;
        }
        isFormulaComplete = cursor < lines.length;
        if (isFormulaComplete) cursor += 1;
      }
      if (!isFormulaComplete || cursor >= lines.length) {
        return {
          completedBlocks,
          tailStartIndex: startIndex,
          tailPrecedingParagraph: precedingParagraph,
        };
      }
      completedBlocks.push({
        startIndex,
        endIndex: cursor,
        precedingParagraph: "",
        chunkText: lines.slice(startIndex, cursor).join("\n"),
      });
      precedingParagraph = "";
      index = cursor;
      continue;
    }

    if (!isOpenStreamingLine && isTableStart(lines, startIndex)) {
      let cursor = startIndex + 2;
      while (cursor < lines.length && lines[cursor]?.includes("|")) {
        cursor += 1;
      }
      if (!hasDefinitiveLineAfter(cursor)) {
        return {
          completedBlocks,
          tailStartIndex: startIndex,
          tailPrecedingParagraph: precedingParagraph,
        };
      }
      completedBlocks.push({
        startIndex,
        endIndex: cursor,
        precedingParagraph: "",
        chunkText: lines.slice(startIndex, cursor).join("\n"),
      });
      precedingParagraph = "";
      index = cursor;
      continue;
    }

    if (isPartialTableSeparator(line)) {
      if (startIndex >= lines.length - 1) {
        return {
          completedBlocks,
          tailStartIndex: startIndex,
          tailPrecedingParagraph: precedingParagraph,
        };
      }
      completedBlocks.push({
        startIndex,
        endIndex: startIndex + 1,
        precedingParagraph: "",
        chunkText: line,
      });
      precedingParagraph = "";
      index = startIndex + 1;
      continue;
    }

    if (
      isPotentialTableHeader(line) &&
      (isOpenStreamingLine || isPartialTableSeparator(lines[startIndex + 1] ?? ""))
    ) {
      if (startIndex >= lines.length - 2) {
        return {
          completedBlocks,
          tailStartIndex: startIndex,
          tailPrecedingParagraph: precedingParagraph,
        };
      }
      completedBlocks.push({
        startIndex,
        endIndex: startIndex + 1,
        precedingParagraph: "",
        chunkText: line,
      });
      precedingParagraph = "";
      index = startIndex + 1;
      continue;
    }

    if (
      /^(#{1,6})\s+(.+)$/.test(line) ||
      (!isOpenStreamingLine && /^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line))
    ) {
      const endIndex = startIndex + 1;
      if (endIndex >= lines.length) {
        return {
          completedBlocks,
          tailStartIndex: startIndex,
          tailPrecedingParagraph: precedingParagraph,
        };
      }
      completedBlocks.push({
        startIndex,
        endIndex,
        precedingParagraph: "",
        chunkText: line,
      });
      precedingParagraph = "";
      index = endIndex;
      continue;
    }

    const mixedList = parseMixedMarkdownList(lines as string[], startIndex);
    if (mixedList) {
      if (!hasDefinitiveLineAfter(mixedList.endIndex)) {
        return {
          completedBlocks,
          tailStartIndex: startIndex,
          tailPrecedingParagraph: precedingParagraph,
        };
      }
      completedBlocks.push({
        startIndex,
        endIndex: mixedList.endIndex,
        precedingParagraph: "",
        chunkText: lines.slice(startIndex, mixedList.endIndex).join("\n"),
      });
      precedingParagraph = "";
      index = mixedList.endIndex;
      continue;
    }

    if (BULLET_ITEM.test(line)) {
      let cursor = startIndex;
      while (cursor < lines.length && BULLET_ITEM.test(lines[cursor] ?? "")) {
        cursor += 1;
      }
      if (!hasDefinitiveLineAfter(cursor)) {
        return {
          completedBlocks,
          tailStartIndex: startIndex,
          tailPrecedingParagraph: precedingParagraph,
        };
      }
      completedBlocks.push({
        startIndex,
        endIndex: cursor,
        precedingParagraph: "",
        chunkText: lines.slice(startIndex, cursor).join("\n"),
      });
      precedingParagraph = "";
      index = cursor;
      continue;
    }

    if (NUMBERED_ITEM.test(line)) {
      const firstOrderedIndent = line.match(/^\s*/)?.[0].length ?? 0;
      const orderedLines: string[] = [];
      let cursor = startIndex;
      while (cursor < lines.length && NUMBERED_ITEM.test(lines[cursor] ?? "")) {
        orderedLines.push(lines[cursor] ?? "");
        cursor += 1;
      }
      const containsNestedOrderedItems = orderedLines.some(
        (orderedLine) => (orderedLine.match(/^\s*/)?.[0].length ?? 0) > firstOrderedIndent
      );
      if (!containsNestedOrderedItems) {
        cursor = startIndex;
        while (cursor < lines.length && NUMBERED_ITEM.test(lines[cursor] ?? "")) {
          cursor += 1;
          while (cursor < lines.length && !lines[cursor]?.trim()) cursor += 1;
          if (cursor < lines.length && !startsBlock(lines, cursor)) {
            cursor += 1;
            while (cursor < lines.length && lines[cursor]?.trim() && !startsBlock(lines, cursor)) {
              cursor += 1;
            }
            while (cursor < lines.length && !lines[cursor]?.trim()) cursor += 1;
          }
        }
      }
      if (!hasDefinitiveLineAfter(cursor)) {
        return {
          completedBlocks,
          tailStartIndex: startIndex,
          tailPrecedingParagraph: precedingParagraph,
        };
      }
      completedBlocks.push({
        startIndex,
        endIndex: cursor,
        precedingParagraph: "",
        chunkText: lines.slice(startIndex, cursor).join("\n"),
      });
      precedingParagraph = "";
      index = cursor;
      continue;
    }

    if (line.startsWith("> ")) {
      let cursor = startIndex;
      while (cursor < lines.length && lines[cursor]?.startsWith("> ")) {
        cursor += 1;
      }
      if (!hasDefinitiveLineAfter(cursor)) {
        return {
          completedBlocks,
          tailStartIndex: startIndex,
          tailPrecedingParagraph: precedingParagraph,
        };
      }
      completedBlocks.push({
        startIndex,
        endIndex: cursor,
        precedingParagraph: "",
        chunkText: lines.slice(startIndex, cursor).join("\n"),
      });
      precedingParagraph = "";
      index = cursor;
      continue;
    }

    let cursor = startIndex + 1;
    while (cursor < lines.length && lines[cursor]?.trim() && !startsBlock(lines, cursor)) {
      cursor += 1;
    }
    if (!hasDefinitiveLineAfter(cursor)) {
      return {
        completedBlocks,
        tailStartIndex: startIndex,
        tailPrecedingParagraph: precedingParagraph,
      };
    }
    const paragraphText = lines.slice(startIndex, cursor).join("\n");
    completedBlocks.push({
      startIndex,
      endIndex: cursor,
      precedingParagraph: "",
      chunkText: paragraphText,
    });
    precedingParagraph = paragraphText;
    index = cursor;
  }

  return {
    completedBlocks,
    tailStartIndex: lines.length,
    tailPrecedingParagraph: precedingParagraph,
  };
}
