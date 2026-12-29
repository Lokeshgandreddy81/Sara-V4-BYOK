import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Hash,
  MessageSquarePlus,
  WrapText,
} from "lucide-react";
import {
  CONNECTOR_CARD_LANGUAGE,
  classifyVisualFence,
  normalizeVisualFences,
  parseConnectorCard,
  sanitizeSvgMarkup,
  type ComparisonTablePayload,
} from "@charan-interiors/contracts";
import { ConnectorCard } from "../../customize/publicApi";
import "katex/dist/katex.min.css";
import Prism from "prismjs";
import "../../../app/rendering/registerPrismLanguages";
import { IntelligentUiDispatcher, DiagramRenderingState } from "./intelligent-ui";
const LazyMermaidRenderer = React.lazy(() =>
  import("./intelligent-ui/MermaidRenderer").then((m) => ({ default: m.MermaidRenderer }))
);
import { withoutBareMarker } from "./streamingMarkdown";
import {
  BULLET_ITEM,
  NUMBERED_ITEM,
  parseMixedMarkdownList,
  type MarkdownListItem,
} from "./markdownList";
import { InlineMarkdown } from "./inlineMarkdown";
import { renderKatex } from "./katexRender";
import { tableNeedsBreakout } from "./tableWidth";
import { isMarkdownDocumentLanguage, isWideMarkdownDocument } from "./markdownDocumentBlock";
import type { InteractiveUiMessageScope } from "./intelligent-ui/interactiveUiState";
import { SpeechPlaybackControl } from "./SpeechPlaybackControl";
import { ComparisonWorkspaceSkeleton } from "../comparison-workspace/ComparisonWorkspace";
import { usePacedText } from "./pacedText";
import { arrangeAnswer } from "./answerTimeline";
import { UserNote } from "./UserNote";
import { WorkBlock } from "./WorkBlock";
import type { LiveChatActivity } from "./thinkingProgress";
import { RichCodeFence, renderableRichLanguage } from "./rich-code-blocks";
import {
  collectMarkdownSectionHeadings,
  isMarkdownFenceClose,
  parseMarkdownFence,
} from "../markdownFenceUtils";
import {
  isPartialTableSeparator,
  isPotentialTableHeader,
  isTableStart,
  parseTableAlignments,
  parseTableRow,
  partitionStreamingMarkdownLines,
  startsBlock,
} from "../markdownBlockPartition";

interface AssistantResponseProps {
  content: string;
  isStreaming: boolean;
  isLatestResponse?: boolean;
  repairStatus?: string | null;
  onSelectSuggestion?: (prompt: string) => void;
  onSaveRecommendationAsTask?: (
    recommendation: NonNullable<ComparisonTablePayload["recommendation"]>
  ) => void;
  onAnnotateCodeLines?: (annotation: {
    text: string;
    language: string;
    startLine: number;
    endLine: number;
  }) => void;
  interactiveUiStateScope?: InteractiveUiMessageScope;
  showSpeechPlayback?: boolean;
  /** False for an answer that failed or was stopped, which is announced elsewhere. */
  isComplete?: boolean;
  /** Thinking and tool use, shown where they happened in the text. */
  activities?: readonly LiveChatActivity[] | undefined;
  /** Messages sent to the running answer that Sara has not read yet. */
  waitingNotes?: readonly { id: string; text: string }[] | undefined;
  /** Said while no step is under way, such as "Planning the lesson". */
  workLabel?: string | undefined;
  runStartedAt?: number | undefined;
}

const NO_ACTIVITIES: readonly LiveChatActivity[] = [];
const NO_NOTES: readonly { id: string; text: string }[] = [];

function countLines(text: string): number {
  return text.split("\n").length - 1;
}

export const AssistantResponse = React.memo(function AssistantResponse({
  content,
  isStreaming,
  isLatestResponse = false,
  isComplete = true,
  repairStatus = null,
  onSelectSuggestion,
  onSaveRecommendationAsTask,
  onAnnotateCodeLines,
  interactiveUiStateScope,
  showSpeechPlayback = true,
  activities = NO_ACTIVITIES,
  waitingNotes = NO_NOTES,
  workLabel,
  runStartedAt,
}: AssistantResponseProps) {
  const [isSettling, setIsSettling] = useState(false);
  const [streamAnnouncement, setStreamAnnouncement] = useState("");
  const previousStreamState = useRef({ isLatestResponse: false, isStreaming: false });
  const hasContent = Boolean(content.trim());
  const { text: pacedContent, isRevealing } = usePacedText(content, isStreaming);
  const parts = useMemo(
    () => arrangeAnswer(content, activities, pacedContent.length),
    [content, activities, pacedContent.length]
  );
  const lastPart = parts.at(-1);
  // A note that was read waits here too, until the words before it are on screen.
  const notesBelow = [
    ...activities
      .filter((activity) => activity.kind === "note")
      .slice(parts.filter((part) => part.type === "note").length),
    ...waitingNotes,
  ];

  useEffect(() => {
    if (!isLatestResponse || isStreaming || !hasContent) {
      setIsSettling((prev) => (prev ? false : prev));
      return;
    }

    setIsSettling(true);
    const timeout = window.setTimeout(() => setIsSettling(false), 650);
    return () => window.clearTimeout(timeout);
  }, [hasContent, isLatestResponse, isStreaming]);

  useEffect(() => {
    const previous = previousStreamState.current;
    const becameLatestAndStreaming =
      isLatestResponse && isStreaming && (!previous.isLatestResponse || !previous.isStreaming);
    const finishedStreaming =
      isLatestResponse && previous.isLatestResponse && previous.isStreaming && !isStreaming;

    if (becameLatestAndStreaming) {
      setStreamAnnouncement("Sara is responding.");
    } else if (finishedStreaming) {
      setStreamAnnouncement(isComplete ? "Sara's response is complete." : "");
    } else if (!isLatestResponse) {
      setStreamAnnouncement("");
    }
    previousStreamState.current = { isLatestResponse, isStreaming };
  }, [isComplete, isLatestResponse, isStreaming]);

  const responseState = isLatestResponse
    ? isStreaming
      ? "assistant-response-streaming"
      : isSettling
        ? "assistant-response-settling"
        : ""
    : "";

  return (
    <div
      className={`assistant-markdown min-w-0 w-full ${responseState}`}
      aria-live={isStreaming ? "off" : undefined}
    >
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {streamAnnouncement}
      </span>
      <div className="assistant-response-content" aria-busy={isStreaming}>
        {parts.map((part) =>
          part.type === "work" ? (
            <WorkBlock
              key={part.key}
              activities={part.activities}
              isActive={isStreaming && part === lastPart}
              isFirst={part.at === 0}
              statusLabel={workLabel}
              runStartedAt={runStartedAt}
            />
          ) : part.type === "note" ? (
            <UserNote key={part.key} text={part.text} />
          ) : (
            <div key={part.key} className="assistant-answer-passage">
              <MarkdownBlocks
                content={pacedContent.slice(part.start, part.end)}
                firstLine={part.start === 0 ? 0 : countLines(content.slice(0, part.start))}
                isStreaming={isRevealing && part === lastPart}
                repairStatus={repairStatus}
                onSelectSuggestion={onSelectSuggestion}
                onSaveRecommendationAsTask={onSaveRecommendationAsTask}
                onAnnotateCodeLines={onAnnotateCodeLines}
                interactiveUiStateScope={interactiveUiStateScope}
              />
            </div>
          )
        )}
        {/* The same place and key as the next stretch of work, which takes over from it. */}
        {(!lastPart || lastPart.type === "note") && isStreaming && workLabel !== undefined && (
          <WorkBlock
            key={`work-${parts.filter((part) => part.type !== "text").length}`}
            activities={NO_ACTIVITIES}
            isActive
            isFirst={!lastPart}
            statusLabel={workLabel}
            runStartedAt={runStartedAt}
          />
        )}
        {notesBelow.map((note) => (
          <UserNote key={note.id} text={note.text ?? ""} isWaiting />
        ))}
      </div>
      {showSpeechPlayback && !isRevealing && (
        <SpeechPlaybackControl content={content} isStreaming={false} />
      )}
    </div>
  );
});

/** Whether a table is arriving of which only the header, or part of the line below it, is there. */
function isTableHeaderArriving(lines: readonly string[], index: number): boolean {
  return (
    /^\s*\|/.test(lines[index] ?? "") &&
    lines.slice(index + 1).every((line) => /^[|:\-\s]*$/.test(line))
  );
}

interface RenderMarkdownLinesParams {
  lines: string[];
  lineOffset: number;
  initialPrecedingParagraph: string;
  isStreaming: boolean;
  isMessageTail: boolean;
  navigationId: string;
  repairStatus: string | null;
  onSelectSuggestion?: ((prompt: string) => void) | undefined;
  onSaveRecommendationAsTask?:
    ((recommendation: NonNullable<ComparisonTablePayload["recommendation"]>) => void) | undefined;
  onAnnotateCodeLines?:
    | ((annotation: { text: string; language: string; startLine: number; endLine: number }) => void)
    | undefined;
  interactiveUiStateScope?: InteractiveUiMessageScope | undefined;
}

function renderMarkdownLines({
  lines: allLines,
  lineOffset,
  initialPrecedingParagraph,
  isStreaming,
  isMessageTail,
  navigationId,
  repairStatus,
  onSelectSuggestion,
  onSaveRecommendationAsTask,
  onAnnotateCodeLines,
  interactiveUiStateScope,
}: RenderMarkdownLinesParams): React.ReactNode[] {
  const lines = isStreaming && isMessageTail ? withoutBareMarker(allLines) : allLines;
  const allBlocks: React.ReactNode[] = [];
  let precedingParagraph = initialPrecedingParagraph;
  let index = 0;
  while (index < lines.length) {
    const line = lines[index] ?? "";
    const isOpenStreamingLine = isStreaming && isMessageTail && index === lines.length - 1;
    if (!line.trim()) {
      index += 1;
      continue;
    }

    const fenceOpen = parseMarkdownFence(line);
    if (fenceOpen) {
      const startIndex = lineOffset + index;
      const language = fenceOpen.info.trim();
      index += 1;
      const code: string[] = [];
      while (index < lines.length && !isMarkdownFenceClose(lines[index] ?? "", fenceOpen)) {
        code.push(lines[index] ?? "");
        index += 1;
      }
      const isFenceClosed = index < lines.length;
      const isCodeComplete = isFenceClosed || !isStreaming;
      if (isFenceClosed) index += 1;
      const lineReference = parseLineReference(precedingParagraph, code.length);
      const answerContext = precedingParagraph;
      precedingParagraph = "";

      const blockNode = renderVisualOrCodeBlock({
        startIndex,
        rawLanguage: language,
        code: code.join("\n"),
        isCodeComplete,
        isFenceClosed,
        isStreaming,
        repairStatus,
        lineReference,
        answerContext,
        onSelectSuggestion,
        onSaveRecommendationAsTask,
        onAnnotateCodeLines,
        interactiveUiStateScope,
      });
      allBlocks.push(blockNode);
      continue;
    }

    const displayMathOpening = /^\s*(\$\$|\\\[)/.exec(line);
    if (displayMathOpening) {
      const startIndex = lineOffset + index;
      const delimiter = displayMathOpening[1] ?? "$$";
      const closingDelimiter = delimiter === "$$" ? "$$" : "\\]";
      const closeLine = delimiter === "$$" ? /^\s*\$\$\s*$/ : /^\s*\\\]\s*$/;
      const firstLine = line.trim().slice(delimiter.length);
      let formula = "";
      let isFormulaComplete = false;
      if (firstLine.endsWith(closingDelimiter) && firstLine.length > closingDelimiter.length) {
        formula = firstLine.slice(0, -closingDelimiter.length).trim();
        isFormulaComplete = true;
        index += 1;
      } else {
        const formulaLines = firstLine ? [firstLine] : [];
        index += 1;
        while (index < lines.length && !closeLine.test(lines[index] ?? "")) {
          formulaLines.push(lines[index] ?? "");
          index += 1;
        }
        isFormulaComplete = index < lines.length || !isStreaming;
        if (index < lines.length) index += 1;
        formula = formulaLines.join("\n").trim();
      }
      precedingParagraph = "";
      if (isStreaming && !isFormulaComplete) {
        allBlocks.push(
          <div key={`math-streaming-${startIndex}`} className="assistant-math-streaming">
            <span className="sr-only">Equation in progress</span>
            <pre className="assistant-math-fallback">
              {formula || " "}
              <span className="assistant-streaming-caret" aria-hidden="true" />
            </pre>
          </div>
        );
        continue;
      }
      const markup = renderKatex(formula, true);
      allBlocks.push(
        markup ? (
          <div
            key={`math-${startIndex}`}
            className="assistant-math-display"
            dangerouslySetInnerHTML={{ __html: markup }}
          />
        ) : (
          <pre key={`math-fallback-${startIndex}`} className="assistant-math-fallback">
            {formula}
          </pre>
        )
      );
      continue;
    }

    const isTable = !isOpenStreamingLine && isTableStart(lines, index);
    if (isTable || (isStreaming && isMessageTail && isTableHeaderArriving(lines, index))) {
      const startIndex = lineOffset + index;
      const tableRows = [parseTableRow(line)];
      const alignments = isTable ? parseTableAlignments(lines[index + 1] ?? "") : [];
      index = Math.min(index + 2, lines.length);
      while (index < lines.length && lines[index]?.includes("|")) {
        tableRows.push(parseTableRow(lines[index] ?? ""));
        index += 1;
      }
      const [header, ...body] = tableRows;
      const breaksOut = tableNeedsBreakout(tableRows);
      const hasOpenStreamingTableRow = isStreaming && isMessageTail && index === lines.length;
      precedingParagraph = "";
      const tableNode = (
        <div
          key={`table-${startIndex}`}
          className={`assistant-markdown-table-layout @container w-full min-w-0 ${
            breaksOut ? "chat-breakout-surface" : ""
          }`}
        >
          <div
            className="assistant-table-region assistant-markdown-table assistant-markdown-table-frame"
            role="region"
            aria-label={`Table: ${(header ?? []).join(", ")}`}
            tabIndex={0}
          >
            <table
              style={{
                // Narrow tables use the fixed label/value colgroup below; wider ones
                // size columns to their content.
                tableLayout: (header?.length ?? 0) < 4 ? "fixed" : "auto",
              }}
            >
              <caption className="sr-only">{(header ?? []).join("; ")}</caption>
              {(header?.length ?? 0) < 4 && (
                <colgroup>
                  <col style={{ width: "26%" }} />
                  {(header ?? []).slice(1).map((cell, cellIndex) => (
                    <col
                      key={`${cell}-${cellIndex}`}
                      style={{ width: `${74 / Math.max((header?.length ?? 1) - 1, 1)}%` }}
                    />
                  ))}
                </colgroup>
              )}
              <thead>
                <tr>
                  {header?.map((cell, cellIndex) => (
                    <th
                      key={cellIndex}
                      scope="col"
                      style={{ textAlign: alignments[cellIndex] ?? "left" }}
                    >
                      <InlineMarkdown
                        text={cell}
                        streamingCaret={
                          hasOpenStreamingTableRow &&
                          body.length === 0 &&
                          cellIndex === (header?.length ?? 0) - 1
                        }
                      />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {body.map((row, rowIndex) => (
                  <tr key={rowIndex}>
                    {header?.map((_, cellIndex) => (
                      <td key={cellIndex} style={{ textAlign: alignments[cellIndex] ?? "left" }}>
                        <InlineMarkdown
                          text={row[cellIndex] ?? ""}
                          streamingCaret={
                            hasOpenStreamingTableRow &&
                            rowIndex === body.length - 1 &&
                            cellIndex === row.length - 1
                          }
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="assistant-mobile-table">
            {body.map((row, rowIndex) => (
              <section key={rowIndex} className="assistant-mobile-table-row">
                <h3 className="assistant-mobile-table-criterion">
                  <InlineMarkdown
                    text={row[0] || `Row ${rowIndex + 1}`}
                    streamingCaret={
                      hasOpenStreamingTableRow && rowIndex === body.length - 1 && row.length === 1
                    }
                  />
                </h3>
                <dl className="assistant-mobile-table-values">
                  {(header ?? []).slice(1).map((cell, cellIndex) => (
                    <div key={`${cell}-${cellIndex}`} className="min-w-0">
                      <dt>{cell}</dt>
                      <dd>
                        <InlineMarkdown
                          text={row[cellIndex + 1] ?? "—"}
                          streamingCaret={
                            hasOpenStreamingTableRow &&
                            rowIndex === body.length - 1 &&
                            cellIndex === row.length - 2
                          }
                        />
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        </div>
      );
      allBlocks.push(tableNode);
      continue;
    }

    if (isStreaming && isPartialTableSeparator(line)) {
      precedingParagraph = "";
      index += 1;
      continue;
    }

    if (
      isStreaming &&
      isPotentialTableHeader(line) &&
      (isOpenStreamingLine || isPartialTableSeparator(lines[index + 1] ?? ""))
    ) {
      const startIndex = lineOffset + index;
      precedingParagraph = "";
      const cells = parseTableRow(line);
      allBlocks.push(
        <p key={`table-pending-${startIndex}`} className="assistant-streaming-table-line">
          {cells.map((cell, cellIndex) => (
            <React.Fragment key={cellIndex}>
              {cellIndex > 0 && <span className="text-neutral-400"> · </span>}
              <InlineMarkdown text={cell} />
            </React.Fragment>
          ))}
          <InlineMarkdown text="" streamingCaret />
        </p>
      );
      index += 1;
      continue;
    }

    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    if (heading) {
      const startIndex = lineOffset + index;
      precedingParagraph = "";
      const headingLevel = Math.min((heading[1]?.length ?? 1) + 1, 6);
      const Tag = `h${headingLevel}` as "h2" | "h3" | "h4" | "h5" | "h6";
      const sectionId = /^ {0,3}(#{1,3})\s+(.+)$/.test(line)
        ? `assistant-section-${navigationId}-${startIndex}`
        : undefined;
      const headingNode = (
        <Tag
          key={`heading-${startIndex}`}
          id={sectionId}
          className={sectionId ? "assistant-section" : undefined}
        >
          <InlineMarkdown
            text={heading[2] ?? ""}
            streamingCaret={isStreaming && isOpenStreamingLine}
          />
        </Tag>
      );
      allBlocks.push(headingNode);
      index += 1;
      continue;
    }

    if (!isOpenStreamingLine && /^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
      const startIndex = lineOffset + index;
      precedingParagraph = "";
      const hrNode = <hr key={`rule-${startIndex}`} />;
      allBlocks.push(hrNode);
      index += 1;
      continue;
    }

    const mixedList = parseMixedMarkdownList(lines, index);
    if (mixedList) {
      const startIndex = lineOffset + index;
      index = mixedList.endIndex;
      precedingParagraph = "";
      allBlocks.push(
        <React.Fragment key={`mixed-list-${startIndex}`}>
          {renderMixedMarkdownLists(
            mixedList.items,
            isStreaming && isMessageTail && index === lines.length
          )}
        </React.Fragment>
      );
      continue;
    }

    if (BULLET_ITEM.test(line)) {
      const startIndex = lineOffset + index;
      precedingParagraph = "";
      type UnorderedListItem = { text: string; indent: number; children: UnorderedListItem[] };
      const items: UnorderedListItem[] = [];
      const stack: UnorderedListItem[] = [];
      while (index < lines.length) {
        const match = BULLET_ITEM.exec(lines[index] ?? "");
        if (!match) break;
        const item: UnorderedListItem = {
          text: match[2] ?? "",
          indent: match[1]?.length ?? 0,
          children: [],
        };
        while (stack.length && (stack.at(-1)?.indent ?? 0) >= item.indent) stack.pop();
        const parent = stack.at(-1);
        if (parent) parent.children.push(item);
        else items.push(item);
        stack.push(item);
        index += 1;
      }
      const hasOpenStreamingListItem = isStreaming && isMessageTail && index === lines.length;
      const renderItems = (
        listItems: UnorderedListItem[],
        isTrailingBranch = true
      ): React.ReactNode =>
        listItems.map((item, itemIndex) => {
          const isLastItem = isTrailingBranch && itemIndex === listItems.length - 1;
          return (
            <li key={`${item.indent}-${itemIndex}`}>
              <ListItemText
                text={item.text}
                streamingCaret={
                  hasOpenStreamingListItem && isLastItem && item.children.length === 0
                }
              />
              {item.children.length > 0 && <ul>{renderItems(item.children, isLastItem)}</ul>}
            </li>
          );
        });
      const ulNode = <ul key={`list-${startIndex}`}>{renderItems(items, true)}</ul>;
      allBlocks.push(ulNode);
      continue;
    }

    if (NUMBERED_ITEM.test(line)) {
      const startIndex = lineOffset + index;
      precedingParagraph = "";
      const firstOrderedIndent = line.match(/^\s*/)?.[0].length ?? 0;
      const orderedLines: string[] = [];
      for (
        let cursor = index;
        cursor < lines.length && NUMBERED_ITEM.test(lines[cursor] ?? "");
        cursor += 1
      ) {
        orderedLines.push(lines[cursor] ?? "");
      }
      const containsNestedOrderedItems = orderedLines.some(
        (orderedLine) => (orderedLine.match(/^\s*/)?.[0].length ?? 0) > firstOrderedIndent
      );
      if (containsNestedOrderedItems) {
        type OrderedListItem = {
          text: string;
          ordinal: number;
          indent: number;
          children: OrderedListItem[];
        };
        const roots: OrderedListItem[] = [];
        const stack: OrderedListItem[] = [];
        while (index < lines.length) {
          const match = NUMBERED_ITEM.exec(lines[index] ?? "");
          if (!match) break;
          const item: OrderedListItem = {
            text: match[3] ?? "",
            ordinal: Number(match[2]) || 1,
            indent: match[1]?.length ?? 0,
            children: [],
          };
          while (stack.length && (stack.at(-1)?.indent ?? 0) >= item.indent) stack.pop();
          const parent = stack.at(-1);
          if (parent) parent.children.push(item);
          else roots.push(item);
          stack.push(item);
          index += 1;
        }
        const hasOpenStreamingListItem = isStreaming && isMessageTail && index === lines.length;
        const renderItems = (
          listItems: OrderedListItem[],
          isTrailingBranch = true
        ): React.ReactNode =>
          listItems.map((item, itemIndex) => {
            const isLastItem = isTrailingBranch && itemIndex === listItems.length - 1;
            return (
              <li key={`${item.indent}-${itemIndex}`} value={item.ordinal}>
                <ListItemText
                  text={item.text}
                  streamingCaret={
                    hasOpenStreamingListItem && isLastItem && item.children.length === 0
                  }
                />
                {item.children.length > 0 && (
                  <ol start={item.children[0]?.ordinal}>
                    {renderItems(item.children, isLastItem)}
                  </ol>
                )}
              </li>
            );
          });
        allBlocks.push(
          <ol key={`ordered-${startIndex}`} start={roots[0]?.ordinal}>
            {renderItems(roots, true)}
          </ol>
        );
        continue;
      }
      const items: { text: string; detail?: string; ordinal: number }[] = [];
      while (index < lines.length) {
        const itemMatch = NUMBERED_ITEM.exec(lines[index] ?? "");
        if (!itemMatch) break;
        const item: { text: string; detail?: string; ordinal: number } = {
          text: itemMatch[3] ?? "",
          ordinal: Number(itemMatch[2]) || 1,
        };
        items.push(item);
        index += 1;
        while (index < lines.length && !lines[index]?.trim()) index += 1;

        if (index < lines.length && !startsBlock(lines, index)) {
          const detail = [lines[index] ?? ""];
          index += 1;
          while (index < lines.length && lines[index]?.trim() && !startsBlock(lines, index)) {
            detail.push(lines[index] ?? "");
            index += 1;
          }
          item.detail = detail.join("\n");
          while (index < lines.length && !lines[index]?.trim()) index += 1;
        }
      }
      const hasOpenStreamingListItem = isStreaming && isMessageTail && index === lines.length;
      const firstOrdinal = items[0]?.ordinal ?? 1;
      const ordinalsRepeat =
        items.length > 1 && items.every((item) => item.ordinal === firstOrdinal);
      const olNode = (
        <ol key={`ordered-${startIndex}`} start={firstOrdinal}>
          {items.map((item, itemIndex) => (
            <li key={itemIndex} value={ordinalsRepeat ? firstOrdinal + itemIndex : item.ordinal}>
              <ListItemText
                text={item.text}
                streamingCaret={
                  hasOpenStreamingListItem && !item.detail && itemIndex === items.length - 1
                }
              />
              {item.detail && (
                <div className="assistant-step-detail">
                  <InlineMarkdown
                    text={item.detail}
                    streamingCaret={hasOpenStreamingListItem && itemIndex === items.length - 1}
                  />
                </div>
              )}
            </li>
          ))}
        </ol>
      );
      allBlocks.push(olNode);
      continue;
    }

    if (line.startsWith("> ")) {
      const startIndex = lineOffset + index;
      precedingParagraph = "";
      const quote: string[] = [];
      while (index < lines.length && lines[index]?.startsWith("> ")) {
        quote.push((lines[index] ?? "").slice(2));
        index += 1;
      }
      const quoteNode = (
        <blockquote key={`quote-${startIndex}`}>
          <InlineMarkdown
            text={quote.join("\n")}
            streamingCaret={isStreaming && isMessageTail && index === lines.length}
          />
        </blockquote>
      );
      allBlocks.push(quoteNode);
      continue;
    }

    const startIndex = lineOffset + index;
    const paragraph = [line];
    index += 1;
    while (index < lines.length && lines[index]?.trim() && !startsBlock(lines, index)) {
      paragraph.push(lines[index] ?? "");
      index += 1;
    }
    precedingParagraph = paragraph.join("\n");
    const paragraphNode = (
      <p key={`paragraph-${startIndex}`}>
        <InlineMarkdown
          text={paragraph.join("\n")}
          streamingCaret={isStreaming && isMessageTail && index === lines.length}
        />
      </p>
    );
    allBlocks.push(paragraphNode);
  }
  return allBlocks;
}

const CompletedMarkdownBlockChunk = React.memo(function CompletedMarkdownBlockChunk({
  chunkText,
  startIndex,
  precedingParagraph,
  isStreaming,
  isMessageTail,
  navigationId,
  repairStatus,
  onSelectSuggestion,
  onSaveRecommendationAsTask,
  onAnnotateCodeLines,
  interactiveUiStateScope,
}: {
  chunkText: string;
  startIndex: number;
  precedingParagraph: string;
  isStreaming: boolean;
  isMessageTail: boolean;
  navigationId: string;
  repairStatus: string | null;
  onSelectSuggestion?: ((prompt: string) => void) | undefined;
  onSaveRecommendationAsTask?:
    ((recommendation: NonNullable<ComparisonTablePayload["recommendation"]>) => void) | undefined;
  onAnnotateCodeLines?:
    | ((annotation: { text: string; language: string; startLine: number; endLine: number }) => void)
    | undefined;
  interactiveUiStateScope?: InteractiveUiMessageScope | undefined;
}) {
  return (
    <>
      {renderMarkdownLines({
        lines: chunkText.split("\n"),
        lineOffset: startIndex,
        initialPrecedingParagraph: precedingParagraph,
        isStreaming,
        isMessageTail,
        navigationId,
        repairStatus,
        onSelectSuggestion,
        onSaveRecommendationAsTask,
        onAnnotateCodeLines,
        interactiveUiStateScope,
      })}
    </>
  );
});

const MarkdownBlocks = React.memo(function MarkdownBlocks({
  content,
  firstLine,
  isStreaming,
  repairStatus = null,
  onSelectSuggestion,
  onSaveRecommendationAsTask,
  onAnnotateCodeLines,
  interactiveUiStateScope,
}: {
  content: string;
  /** Line of the whole answer that `content` starts at. Saved interactive state is found by it. */
  firstLine: number;
  isStreaming: boolean;
  repairStatus?: string | null;
  onSelectSuggestion?: (prompt: string) => void;
  onSaveRecommendationAsTask?: (
    recommendation: NonNullable<ComparisonTablePayload["recommendation"]>
  ) => void;
  onAnnotateCodeLines?: (annotation: {
    text: string;
    language: string;
    startLine: number;
    endLine: number;
  }) => void;
  interactiveUiStateScope?: InteractiveUiMessageScope;
}) {
  const navigationId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const partitionCacheRef = useRef<{
    lines: readonly string[];
    partition: ReturnType<typeof partitionStreamingMarkdownLines>;
  } | null>(null);
  if (!content.trim() && isStreaming) {
    return null;
  }

  // Normalize provider fence formatting variations (compact single-line fences,
  // 4+ backticks, indented visual fences, aliases) at the shared contract boundary.
  const normalizedContent =
    content.includes("`") || content.includes("~") ? normalizeVisualFences(content) : content;
  const lines = normalizedContent.replace(/\r\n/g, "\n").split("\n");
  const partition = partitionStreamingMarkdownLines(lines, partitionCacheRef.current ?? undefined);
  partitionCacheRef.current = { lines, partition };

  const sectionHeadings = isStreaming ? [] : collectMarkdownSectionHeadings(lines);
  const sectionIds = new Map(
    sectionHeadings.map((heading) => [
      heading.line,
      `assistant-section-${navigationId}-${firstLine + heading.line}`,
    ])
  );
  const blocks = partition.completedBlocks.map((block) => ({ ...block, isMessageTail: false }));
  if (partition.tailStartIndex < lines.length) {
    blocks.push({
      startIndex: partition.tailStartIndex,
      endIndex: lines.length,
      chunkText: lines.slice(partition.tailStartIndex).join("\n"),
      precedingParagraph: partition.tailPrecedingParagraph,
      isMessageTail: true,
    });
  }

  return (
    <>
      {sectionHeadings.length >= 4 && (
        <details key="assistant-section-nav" className="assistant-answer-navigation">
          <summary>Jump to a section</summary>
          <nav aria-label="Sections in this answer">
            {sectionHeadings.map((heading) => (
              <a
                key={heading.line}
                href={`#${sectionIds.get(heading.line)}`}
                onClick={(event) => {
                  event.preventDefault();
                  const targetId = sectionIds.get(heading.line);
                  if (!targetId) return;
                  event.currentTarget.closest("details")?.removeAttribute("open");
                  window.requestAnimationFrame(() => {
                    const targetEl = document.getElementById(targetId);
                    if (!targetEl) return;
                    document
                      .querySelectorAll('.assistant-section[data-section-jump-active="true"]')
                      .forEach((node) => node.removeAttribute("data-section-jump-active"));
                    // Force reflow so re-clicking the same section replays the highlight cleanly.
                    void targetEl.offsetWidth;
                    targetEl.setAttribute("data-section-jump-active", "true");
                    targetEl.scrollIntoView({
                      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
                        ? "instant"
                        : "smooth",
                      block: "start",
                    });
                  });
                }}
              >
                <InlineMarkdown text={heading.text} />
              </a>
            ))}
          </nav>
        </details>
      )}
      {/* One list: a block that completes keeps its key, so React keeps its DOM and state. */}
      {blocks.map((block) => (
        <CompletedMarkdownBlockChunk
          key={`chunk-${block.startIndex}`}
          chunkText={block.chunkText}
          startIndex={firstLine + block.startIndex}
          precedingParagraph={block.precedingParagraph}
          isStreaming={isStreaming && block.isMessageTail}
          isMessageTail={block.isMessageTail}
          navigationId={navigationId}
          repairStatus={repairStatus}
          onSelectSuggestion={onSelectSuggestion}
          onSaveRecommendationAsTask={onSaveRecommendationAsTask}
          onAnnotateCodeLines={onAnnotateCodeLines}
          interactiveUiStateScope={interactiveUiStateScope}
        />
      ))}
    </>
  );
});

const STREAMING_DIAGRAM_LANGUAGES = new Set([
  "mermaid",
  "mmd",
  "flowchart",
  "flowchart-v2",
  "flowchart-elk",
  "graph",
  "diagram",
  "sequencediagram",
  "classdiagram",
  "classdiagram-v2",
  "statediagram",
  "statediagram-v2",
  "erdiagram",
  "mindmap",
  "timeline",
  "gitgraph",
  "quadrantchart",
  "journey",
  "sara-ui:diagram",
  "sara-ui:flowchart",
]);

function isStreamingDiagramLanguage(normalizedLang: string): boolean {
  return STREAMING_DIAGRAM_LANGUAGES.has(normalizedLang) || normalizedLang.startsWith("mermaid:");
}

function StreamingVisualSkeleton({
  rawLanguage,
  repairStatus,
}: {
  rawLanguage: string;
  repairStatus: string | null;
}) {
  const normalizedLang = rawLanguage.trim().split(/\s+/, 1)[0]?.toLowerCase() ?? "";
  if (normalizedLang === "sara-ui:table" && !repairStatus) {
    return <ComparisonWorkspaceSkeleton />;
  }

  if (normalizedLang === "sara-ui:chart" && !repairStatus) {
    return (
      <section
        data-testid="chart-visual-skeleton"
        role="status"
        aria-live="polite"
        aria-label="Preparing chart"
        className="my-4 w-full space-y-3 rounded-xl border border-[var(--border-weak,rgba(255,255,255,0.1))] bg-[var(--surface-raised,rgba(255,255,255,0.03))] p-4 text-[var(--text-strong,#f4f4f5)]"
      >
        <div className="h-4 w-40 animate-pulse rounded bg-[var(--surface-inset,rgba(255,255,255,0.08))] motion-reduce:animate-none" />
        <div className="flex h-28 items-end gap-3 pt-2">
          {[55, 85, 42, 70].map((height, idx) => (
            <div
              key={idx}
              style={{ height: `${height}%` }}
              className="flex-1 animate-pulse rounded-t bg-[var(--surface-inset,rgba(255,255,255,0.08))] motion-reduce:animate-none"
            />
          ))}
        </div>
      </section>
    );
  }

  if (
    (normalizedLang === "sara-ui:composite" ||
      normalizedLang === "a2ui" ||
      normalizedLang === "sara-ui:a2ui" ||
      normalizedLang === "openui" ||
      normalizedLang === "sara-ui:diagram" ||
      normalizedLang === "sara-ui:flowchart" ||
      normalizedLang === "diagram" ||
      normalizedLang === "sara-ui:questionnaire" ||
      normalizedLang === "sara-ui:calculator" ||
      normalizedLang === "sara-ui:ripple" ||
      normalizedLang === "ripple" ||
      normalizedLang === "sara-ui:widget" ||
      normalizedLang === "widget" ||
      normalizedLang === "sandbox") &&
    !repairStatus
  ) {
    const labelByKind: Record<string, string> = {
      "sara-ui:composite": "Preparing visual presentation",
      a2ui: "Preparing visual presentation",
      "sara-ui:a2ui": "Preparing visual presentation",
      openui: "Preparing visual presentation",
      "sara-ui:diagram": "Preparing diagram",
      "sara-ui:flowchart": "Preparing diagram",
      diagram: "Preparing diagram",
      "sara-ui:questionnaire": "Preparing clarifying questions",
      "sara-ui:calculator": "Preparing interactive calculator",
      "sara-ui:ripple": "Preparing interactive calculator",
      ripple: "Preparing interactive calculator",
      "sara-ui:widget": "Preparing interactive widget",
      widget: "Preparing interactive widget",
      sandbox: "Preparing interactive widget",
    };
    const isWidget =
      normalizedLang === "sara-ui:widget" ||
      normalizedLang === "widget" ||
      normalizedLang === "sandbox";
    return (
      <DiagramRenderingState
        testId="intelligent-ui-skeleton"
        ariaLabel={labelByKind[normalizedLang] ?? "Preparing visual"}
        statusText={labelByKind[normalizedLang] ?? "Preparing visual…"}
        badgeLabel={
          isStreamingDiagramLanguage(normalizedLang)
            ? "Diagram"
            : isWidget
              ? "Interactive Widget"
              : "Visual"
        }
      />
    );
  }

  return (
    <DiagramRenderingState
      statusText={repairStatus || "Preparing visual…"}
      badgeLabel={isStreamingDiagramLanguage(normalizedLang) ? "Diagram" : "Visual"}
    />
  );
}

function renderVisualOrCodeBlock({
  startIndex,
  rawLanguage,
  code,
  isCodeComplete,
  isFenceClosed,
  isStreaming,
  repairStatus = null,
  lineReference,
  answerContext,
  onSelectSuggestion,
  onSaveRecommendationAsTask,
  onAnnotateCodeLines,
  interactiveUiStateScope,
}: {
  startIndex: number;
  rawLanguage: string;
  code: string;
  isCodeComplete: boolean;
  isFenceClosed: boolean;
  isStreaming: boolean;
  repairStatus?: string | null;
  lineReference: CodeLineReference | null;
  answerContext: string;
  onSelectSuggestion?: (prompt: string) => void;
  onSaveRecommendationAsTask?: (
    recommendation: NonNullable<ComparisonTablePayload["recommendation"]>
  ) => void;
  onAnnotateCodeLines?: (annotation: {
    text: string;
    language: string;
    startLine: number;
    endLine: number;
  }) => void;
  interactiveUiStateScope?: InteractiveUiMessageScope;
}): React.ReactNode {
  if (rawLanguage.trim().toLowerCase() === CONNECTOR_CARD_LANGUAGE) {
    // Sara writes the card once the answer is final, so a partial fence shows nothing yet.
    const card = isFenceClosed ? parseConnectorCard(code) : null;
    return card ? (
      <ConnectorCard
        key={`connector-${startIndex}`}
        payload={card}
        onAskAgain={onSelectSuggestion}
      />
    ) : null;
  }
  const richLanguage = renderableRichLanguage(rawLanguage);
  if (richLanguage) {
    return (
      <RichCodeFence
        key={`rich-${startIndex}`}
        language={richLanguage}
        source={code}
        complete={isFenceClosed}
        interrupted={!isFenceClosed && isCodeComplete}
      />
    );
  }
  const classification = classifyVisualFence(rawLanguage, code, isFenceClosed);

  if (classification.kind === "mermaid") {
    if (classification.isTruncated && !isStreaming) {
      return (
        <section
          key={`mermaid-truncated-${startIndex}`}
          className="my-4 w-full min-w-0 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-[var(--text-strong,#161616)]"
          role="alert"
          aria-label="Incomplete diagram"
        >
          <p className="text-[13px] font-semibold leading-5">
            This diagram was interrupted before completion and cannot be rendered as complete.
          </p>
          <details className="mt-2 text-xs text-[var(--text-weak,#5c5c5c)]">
            <summary className="w-fit cursor-pointer font-medium underline underline-offset-4">
              Inspect partial diagram source
            </summary>
            <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-[var(--surface-raised,#fafafa)] px-3 py-2 font-mono text-[11px] leading-5 text-[var(--text-weak,#5c5c5c)]">
              <code>{code}</code>
            </pre>
          </details>
        </section>
      );
    }
    if (!isFenceClosed && isStreaming && repairStatus) {
      return (
        <DiagramRenderingState
          key={`mermaid-repairing-${startIndex}`}
          statusText={repairStatus}
          badgeLabel="Diagram"
        />
      );
    }
    return (
      <React.Suspense
        key={`mermaid-${startIndex}`}
        fallback={
          <DiagramRenderingState
            statusText={repairStatus || "Rendering diagram..."}
            badgeLabel="Diagram"
          />
        }
      >
        <LazyMermaidRenderer
          chart={classification.chart}
          title={classification.title}
          isStreaming={!isFenceClosed && isStreaming}
          answerContext={answerContext}
        />
      </React.Suspense>
    );
  }

  if (classification.kind === "svg") {
    if (!isFenceClosed && isStreaming) {
      return (
        <DiagramRenderingState
          key={`svg-loading-${startIndex}`}
          statusText={repairStatus || "Rendering visual..."}
          badgeLabel="Visual"
        />
      );
    }
    if (classification.isTruncated && !isStreaming) {
      return (
        <section
          key={`svg-truncated-${startIndex}`}
          className="my-4 w-full min-w-0 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-[var(--text-strong,#161616)]"
          role="alert"
          aria-label="Incomplete visual"
        >
          <p className="text-[13px] font-semibold leading-5">
            This visual was interrupted before completion and cannot be rendered as complete.
          </p>
          <details className="mt-2 text-xs text-[var(--text-weak,#5c5c5c)]">
            <summary className="w-fit cursor-pointer font-medium underline underline-offset-4">
              Inspect partial visual source
            </summary>
            <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-[var(--surface-raised,#fafafa)] px-3 py-2 font-mono text-[11px] leading-5 text-[var(--text-weak,#5c5c5c)]">
              <code>{code}</code>
            </pre>
          </details>
        </section>
      );
    }
    const safeSvg = sanitizeSvgMarkup(classification.svg);
    if (/<svg[\s>]/i.test(safeSvg)) {
      return (
        <div
          key={`svg-${startIndex}`}
          data-testid="chat-inline-svg-visual"
          className="chat-breakout-surface my-4 min-w-0 overflow-x-auto rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base,#ffffff)] p-4 [&>svg]:mx-auto [&>svg]:block [&>svg]:h-auto [&>svg]:max-w-full"
          dangerouslySetInnerHTML={{ __html: safeSvg }}
        />
      );
    }
  }

  if (classification.kind === "intelligent-ui") {
    if (!isFenceClosed && isStreaming) {
      return (
        <StreamingVisualSkeleton
          key={`sara-ui-loading-${startIndex}`}
          rawLanguage={rawLanguage}
          repairStatus={repairStatus}
        />
      );
    }
    if (classification.isTruncated && !isStreaming) {
      return (
        <section
          key={`sara-ui-truncated-${startIndex}`}
          className="my-4 w-full min-w-0 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-[var(--text-strong,#161616)]"
          role="alert"
          aria-label="Incomplete visual"
        >
          <p className="text-[13px] font-semibold leading-5">
            This visual was cut off before completion and could not be rendered.
          </p>
          <details className="mt-2 text-xs text-[var(--text-weak,#5c5c5c)]">
            <summary className="w-fit cursor-pointer font-medium underline underline-offset-4">
              Inspect partial visual data
            </summary>
            <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-[var(--surface-raised,#fafafa)] px-3 py-2 font-mono text-[11px] leading-5 text-[var(--text-weak,#5c5c5c)]">
              <code>{code}</code>
            </pre>
          </details>
        </section>
      );
    }
    return (
      <IntelligentUiDispatcher
        key={`sara-ui-${startIndex}`}
        payload={classification.payload}
        fenceType={classification.fenceType}
        rawContent={code}
        answerContext={answerContext}
        isStreaming={false}
        onSelectSuggestion={onSelectSuggestion}
        onSaveRecommendationAsTask={onSaveRecommendationAsTask}
        interactiveUiStateScope={interactiveUiStateScope}
        interactiveUiBlockId={`fence-${startIndex}`}
      />
    );
  }

  if (isMarkdownDocumentLanguage(rawLanguage)) {
    return (
      <AssistantMarkdownDocumentBlock
        key={`markdown-doc-${startIndex}`}
        startIndex={startIndex}
        source={code}
        isStreaming={isStreaming && !isFenceClosed}
        onSelectSuggestion={onSelectSuggestion}
        onSaveRecommendationAsTask={onSaveRecommendationAsTask}
        interactiveUiStateScope={interactiveUiStateScope}
      />
    );
  }

  return (
    <AssistantCodeBlock
      key={`code-${startIndex}`}
      language={rawLanguage}
      code={code}
      isCodeComplete={isCodeComplete}
      isStreaming={isStreaming}
      lineReference={lineReference}
      onAnnotateCodeLines={onAnnotateCodeLines}
    />
  );
}

/**
 * A fenced Markdown document (```markdown) shown as formatted content, with the
 * raw source one toggle away. Sized like tables: column width by default, the
 * wide breakout surface when wide tables or long code lines need the room.
 */
const AssistantMarkdownDocumentBlock = React.memo(function AssistantMarkdownDocumentBlock({
  startIndex,
  source,
  isStreaming,
  onSelectSuggestion,
  onSaveRecommendationAsTask,
  interactiveUiStateScope,
}: {
  startIndex: number;
  source: string;
  isStreaming: boolean;
  onSelectSuggestion?: ((prompt: string) => void) | undefined;
  onSaveRecommendationAsTask?:
    ((recommendation: NonNullable<ComparisonTablePayload["recommendation"]>) => void) | undefined;
  interactiveUiStateScope?: InteractiveUiMessageScope | undefined;
}) {
  const [view, setView] = useState<"preview" | "source">("preview");
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const navigationId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    },
    []
  );

  const isWide = useMemo(() => isWideMarkdownDocument(source), [source]);
  const preview = useMemo(
    () =>
      renderMarkdownLines({
        lines: normalizeVisualFences(source).replace(/\r\n/g, "\n").split("\n"),
        lineOffset: 0,
        initialPrecedingParagraph: "",
        isStreaming,
        isMessageTail: isStreaming,
        navigationId: `doc-${navigationId}`,
        repairStatus: null,
        onSelectSuggestion,
        onSaveRecommendationAsTask,
        onAnnotateCodeLines: undefined,
        interactiveUiStateScope,
      }),
    [
      source,
      isStreaming,
      navigationId,
      onSelectSuggestion,
      onSaveRecommendationAsTask,
      interactiveUiStateScope,
    ]
  );

  const copySource = async () => {
    try {
      await writeTextToClipboard(source);
      setCopied(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      className={`assistant-markdown-document-layout w-full min-w-0 ${
        isWide ? "chat-breakout-surface" : ""
      }`}
      data-markdown-document-start={startIndex}
    >
      <div className="assistant-code-block assistant-markdown-document">
        <div className="assistant-code-toolbar">
          <span className="assistant-code-language">Markdown</span>
          {!isStreaming && (
            <div className="assistant-code-actions">
              <div className="assistant-markdown-document-views" role="group" aria-label="View">
                {(["preview", "source"] as const).map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={view === option}
                    onClick={() => setView(option)}
                    className={`assistant-code-copy ${
                      view === option
                        ? "!bg-[var(--surface-inset,#f2f2f2)] !text-[var(--text-strong,#161616)]"
                        : "!bg-transparent"
                    }`}
                  >
                    {option === "preview" ? "Preview" : "Source"}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={copySource}
                aria-label={copied ? "Markdown copied to clipboard" : "Copy markdown"}
                className="assistant-code-copy"
              >
                {copied ? (
                  <Check size={14} aria-hidden="true" strokeWidth={2} />
                ) : (
                  <Copy size={14} aria-hidden="true" strokeWidth={1.75} />
                )}
                <span>{copied ? "Copied" : "Copy"}</span>
              </button>
            </div>
          )}
        </div>
        {view === "source" && !isStreaming ? (
          <pre tabIndex={0} className="assistant-markdown-document-source">
            <code>{source}</code>
          </pre>
        ) : (
          <div className="assistant-markdown-document-body">{preview}</div>
        )}
      </div>
    </div>
  );
});

const codeLanguageAliases: Record<string, string> = {
  py: "python",
  python3: "python",
  js: "javascript",
  jsx: "jsx",
  ts: "typescript",
  tsx: "tsx",
  sh: "bash",
  shell: "bash",
  zsh: "bash",
  html: "markup",
  xml: "markup",
  yml: "yaml",
  "c++": "cpp",
  golang: "go",
};

const codeLanguageLabels: Record<string, string> = {
  javascript: "JavaScript",
  js: "JavaScript",
  jsx: "JSX",
  typescript: "TypeScript",
  ts: "TypeScript",
  tsx: "TSX",
  python: "Python",
  py: "Python",
  python3: "Python",
  bash: "Bash",
  sh: "Shell",
  shell: "Shell",
  zsh: "Zsh",
  sql: "SQL",
  json: "JSON",
  html: "HTML",
  markup: "HTML",
  xml: "XML",
  css: "CSS",
  yaml: "YAML",
  yml: "YAML",
  java: "Java",
  c: "C",
  cpp: "C++",
  "c++": "C++",
  go: "Go",
  golang: "Go",
  rust: "Rust",
  rs: "Rust",
  markdown: "Markdown",
  md: "Markdown",
};

function formatCodeLanguageLabel(language: string): string {
  if (!language) return "Code";
  return codeLanguageLabels[language] ?? language.charAt(0).toUpperCase() + language.slice(1);
}

/**
 * One line of code. Memoized, so a growing block renders its last line and not all of them. A line
 * given as text colors itself; constructs spanning lines get their color once the block is whole.
 */
const CodeLine = React.memo(function CodeLine({
  lineNumber,
  line,
  grammar,
  hasCaret,
  isSelected,
  referenceKind,
  onSelect,
}: {
  lineNumber: number;
  line: string | React.ReactNode[];
  grammar?: Prism.Grammar | undefined;
  hasCaret: boolean;
  isSelected: boolean;
  referenceKind?: CodeLineReference["kind"] | undefined;
  onSelect?: ((lineNumber: number, shiftKey: boolean) => void) | undefined;
}) {
  const content = useMemo(
    () =>
      typeof line === "string" && grammar
        ? renderCodeLines(Prism.tokenize(line, grammar))[0]
        : line,
    [grammar, line]
  );
  return (
    <span
      className={`assistant-code-line ${
        isSelected
          ? "assistant-code-line-selected"
          : referenceKind
            ? `assistant-code-line-${referenceKind}`
            : ""
      }`}
    >
      {onSelect ? (
        <button
          type="button"
          onClick={(event) => onSelect(lineNumber, event.shiftKey)}
          className="assistant-code-line-number assistant-code-line-number-btn"
          title="Click to comment on line (Shift+Click for range)"
          aria-label={`Select line ${lineNumber} to comment`}
          aria-pressed={isSelected}
        >
          {lineNumber}
        </button>
      ) : (
        <span className="assistant-code-line-number" aria-hidden="true">
          {lineNumber}
        </span>
      )}
      <span className="assistant-code-line-content">
        {content?.length ? content : "\u00a0"}
        {hasCaret && <span className="assistant-streaming-caret" aria-hidden="true" />}
        {referenceKind && (
          <span className="sr-only">
            {referenceKind === "issue" ? "Referenced issue line" : "Referenced line"}
          </span>
        )}
      </span>
    </span>
  );
});

const AssistantCodeBlock = React.memo(function AssistantCodeBlock({
  language,
  code,
  isCodeComplete,
  isStreaming,
  lineReference,
  onAnnotateCodeLines,
}: {
  language: string;
  code: string;
  isCodeComplete: boolean;
  isStreaming: boolean;
  lineReference: CodeLineReference | null;
  onAnnotateCodeLines?: (annotation: {
    text: string;
    language: string;
    startLine: number;
    endLine: number;
  }) => void;
}) {
  const [copied, setCopied] = useState(false);
  const [wrapLines, setWrapLines] = useState(false);
  const [showLineNumbers, setShowLineNumbers] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [selectedLines, setSelectedLines] = useState<{
    anchor: number;
    start: number;
    end: number;
  } | null>(null);
  // Keep streamed code expanded when generation ends; collapsing it at that
  // moment can move the reader away from the lines they were following.
  const [isExpanded, setIsExpanded] = useState(isStreaming);
  const requestedLanguage = language.trim().split(/\s+/, 1)[0]?.toLowerCase() ?? "";
  const displayLanguage = formatCodeLanguageLabel(requestedLanguage);
  const prismLanguage = codeLanguageAliases[requestedLanguage] ?? requestedLanguage;
  const showGutter = showLineNumbers || Boolean(lineReference) || Boolean(selectedLines);
  const codeLines = code.split("\n");
  if (code.endsWith("\n")) codeLines.pop();
  const lineCount = Math.max(1, codeLines.length);
  const canCollapse = !isStreaming && lineCount > 18;
  const isCollapsed = canCollapse && !isExpanded;
  const visibleCode = isCollapsed ? codeLines.slice(0, 18).join("\n") : code;
  const grammar = Prism.languages[prismLanguage] as Prism.Grammar | undefined;
  const renderedCodeLines = useMemo<Array<string | React.ReactNode[]>>(
    () =>
      isCodeComplete
        ? renderCodeLines(grammar ? Prism.tokenize(visibleCode, grammar) : [visibleCode])
        : visibleCode.split("\n"),
    [grammar, isCodeComplete, visibleCode]
  );

  const handleSelectLine = useCallback((lineNumber: number, shiftKey: boolean) => {
    setSelectedLines((prev) => {
      if (shiftKey && prev) {
        return {
          anchor: prev.anchor,
          start: Math.min(prev.anchor, lineNumber),
          end: Math.max(prev.anchor, lineNumber),
        };
      }
      if (prev && prev.start === lineNumber && prev.end === lineNumber) {
        return null;
      }
      return { anchor: lineNumber, start: lineNumber, end: lineNumber };
    });
  }, []);

  const commitLineAnnotation = () => {
    if (!selectedLines || !onAnnotateCodeLines) return;
    const slice = codeLines.slice(selectedLines.start - 1, selectedLines.end).join("\n");
    if (!slice.trim()) return;
    onAnnotateCodeLines({
      text: slice,
      language: requestedLanguage || "code",
      startLine: selectedLines.start,
      endLine: selectedLines.end,
    });
    setSelectedLines(null);
  };

  const copyTimerRef = React.useRef<number | null>(null);
  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    },
    []
  );

  const copyCode = async () => {
    try {
      await writeTextToClipboard(code);
      setCopied(true);
      setCopyFailed(false);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
      setCopyFailed(true);
    }
  };

  return (
    <div className={`assistant-code-block${showGutter ? " assistant-code-with-line-numbers" : ""}`}>
      <div className="assistant-code-toolbar">
        <span className="assistant-code-language">
          <Code2
            size={14}
            aria-hidden="true"
            strokeWidth={1.75}
            className="assistant-code-language-icon"
          />
          <span>{displayLanguage}</span>
        </span>
        <div className="assistant-code-actions">
          {!isStreaming && selectedLines && onAnnotateCodeLines && (
            <button
              type="button"
              onClick={commitLineAnnotation}
              className="assistant-code-copy tabular-nums"
              aria-label={`Comment on ${selectedLines.end > selectedLines.start ? `lines ${selectedLines.start} to ${selectedLines.end}` : `line ${selectedLines.start}`}`}
            >
              <MessageSquarePlus size={13} aria-hidden="true" strokeWidth={1.75} />
              <span>
                Comment L{selectedLines.start}
                {selectedLines.end > selectedLines.start ? `–L${selectedLines.end}` : ""}
              </span>
            </button>
          )}
          {!isStreaming && onAnnotateCodeLines && (
            <button
              type="button"
              onClick={() => setShowLineNumbers((prev) => !prev)}
              aria-pressed={showGutter}
              aria-label={showGutter ? "Hide line numbers" : "Show line numbers to comment"}
              title={showGutter ? "Hide line numbers" : "Line numbers"}
              data-active={showGutter ? "true" : undefined}
              className="assistant-code-icon-btn"
            >
              <Hash size={15} aria-hidden="true" strokeWidth={1.75} />
            </button>
          )}
          {!isStreaming && (
            <button
              type="button"
              onClick={() => setWrapLines((prev) => !prev)}
              aria-pressed={wrapLines}
              aria-label={wrapLines ? "Disable line wrap" : "Wrap long lines"}
              title={wrapLines ? "Unwrap lines" : "Wrap lines"}
              data-active={wrapLines ? "true" : undefined}
              className="assistant-code-icon-btn assistant-code-wrap-toggle"
            >
              <WrapText size={15} aria-hidden="true" strokeWidth={1.75} />
            </button>
          )}
          {!isStreaming && (
            <button
              type="button"
              onClick={copyCode}
              aria-label={
                copied ? "Code copied to clipboard" : copyFailed ? "Copy code failed" : "Copy code"
              }
              title={copied ? "Copied!" : copyFailed ? "Copy failed" : "Copy code"}
              data-copied={copied ? "true" : undefined}
              data-failed={copyFailed ? "true" : undefined}
              className="assistant-code-icon-btn"
            >
              {copied ? (
                <Check size={15} aria-hidden="true" strokeWidth={2} />
              ) : (
                <Copy size={15} aria-hidden="true" strokeWidth={1.75} />
              )}
            </button>
          )}
        </div>
      </div>
      <pre
        tabIndex={0}
        className={wrapLines ? "whitespace-pre-wrap break-words" : undefined}
        aria-label={
          showGutter
            ? `${displayLanguage} code with line numbers. Scroll horizontally to read long lines.`
            : `${displayLanguage} code. Scroll horizontally to read long lines.`
        }
      >
        <code>
          {renderedCodeLines.map((line, index) => {
            const lineNumber = index + 1;
            const isReferenced = Boolean(
              lineReference && lineNumber >= lineReference.start && lineNumber <= lineReference.end
            );
            const isSelected = Boolean(
              selectedLines && lineNumber >= selectedLines.start && lineNumber <= selectedLines.end
            );
            return (
              <CodeLine
                key={lineNumber}
                lineNumber={lineNumber}
                line={line}
                grammar={grammar}
                hasCaret={isStreaming && index === renderedCodeLines.length - 1}
                isSelected={isSelected}
                referenceKind={isReferenced ? lineReference?.kind : undefined}
                onSelect={onAnnotateCodeLines && !isStreaming ? handleSelectLine : undefined}
              />
            );
          })}
        </code>
      </pre>
      {canCollapse && (
        <button
          type="button"
          className="assistant-code-expand"
          aria-expanded={!isCollapsed}
          onClick={() => setIsExpanded((current) => !current)}
        >
          {isCollapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
          {isCollapsed ? `Show all ${lineCount} lines` : "Show less"}
        </button>
      )}
    </div>
  );
});

interface CodeLineReference {
  start: number;
  end: number;
  kind: "issue" | "reference";
}

function parseLineReference(text: string, lineCount: number): CodeLineReference | null {
  const match = /\b(?:lines?|l)\s*(\d+)(?:\s*(?:-|–|—|to)\s*(\d+))?\b/i.exec(text);
  if (!match || lineCount === 0) return null;
  const first = Math.min(lineCount, Number(match[1]));
  const last = Math.min(lineCount, Number(match[2] ?? match[1]));
  return {
    start: Math.min(first, last),
    end: Math.max(first, last),
    kind: /\b(?:bug|error|issue|exception|invalid|fail(?:s|ed|ing)?)\b/i.test(text)
      ? "issue"
      : "reference",
  };
}

function renderCodeLines(tokens: Prism.TokenStream): React.ReactNode[][] {
  const lines: React.ReactNode[][] = [[]];
  const items = Array.isArray(tokens) ? tokens : [tokens];

  for (const [tokenIndex, token] of items.entries()) {
    const contentLines =
      typeof token === "string"
        ? token.split("\n").map((part) => [part])
        : renderCodeLines(token.content).map((part, lineIndex) => {
            const aliases = Array.isArray(token.alias)
              ? token.alias
              : token.alias
                ? [token.alias]
                : [];
            return [
              <span
                key={`${tokenIndex}-${lineIndex}`}
                className={["token", token.type, ...aliases].join(" ")}
              >
                {part}
              </span>,
            ];
          });

    for (const [lineIndex, content] of contentLines.entries()) {
      if (lineIndex > 0) lines.push([]);
      lines[lines.length - 1]?.push(...content);
    }
  }

  return lines;
}

async function writeTextToClipboard(text: string) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fall through to the legacy copy command when browser clipboard access is denied.
    }
  }
  const fallback = document.createElement("textarea");
  fallback.value = text;
  fallback.setAttribute("readonly", "");
  fallback.style.position = "fixed";
  fallback.style.opacity = "0";
  document.body.appendChild(fallback);
  let copied = false;
  try {
    fallback.select();
    copied = document.execCommand("copy");
  } finally {
    fallback.remove();
  }
  if (!copied) throw new Error("Clipboard copy was unavailable");
}

/** A list item's text, with `[ ]` or `[x]` in front drawn as the checkbox it stands for. */
function ListItemText({ text, streamingCaret }: { text: string; streamingCaret: boolean }) {
  const task = /^\[([ xX])\]\s+(.*)$/s.exec(text);
  if (!task) return <InlineMarkdown text={text} streamingCaret={streamingCaret} />;
  return (
    <>
      <input
        type="checkbox"
        checked={task[1] !== " "}
        readOnly
        disabled
        aria-label={task[1] === " " ? "To do" : "Done"}
        className="mr-2 align-[-2px]"
      />
      <InlineMarkdown text={task[2] ?? ""} streamingCaret={streamingCaret} />
    </>
  );
}

function renderMixedMarkdownLists(
  items: MarkdownListItem[],
  hasOpenStreamingListItem: boolean
): React.ReactNode[] {
  let lastLeaf = items.at(-1);
  while (lastLeaf?.children.length) lastLeaf = lastLeaf.children.at(-1);

  const renderGroups = (siblings: MarkdownListItem[], path: string): React.ReactNode[] => {
    const groups: MarkdownListItem[][] = [];
    siblings.forEach((item) => {
      const lastGroup = groups.at(-1);
      if (!lastGroup || lastGroup[0]?.ordered !== item.ordered) groups.push([item]);
      else lastGroup.push(item);
    });

    return groups.map((group, groupIndex) => {
      const ordered = group[0]?.ordered ?? false;
      const firstOrdinal = group[0]?.ordinal ?? 1;
      const repeatsInitialOrdinal =
        group.length > 1 && group.every((item) => item.ordinal === firstOrdinal);
      const children = group.map((item, itemIndex) => (
        <li
          key={`${path}-${groupIndex}-${itemIndex}`}
          value={
            ordered ? (repeatsInitialOrdinal ? firstOrdinal + itemIndex : item.ordinal) : undefined
          }
        >
          <ListItemText
            text={item.text}
            streamingCaret={hasOpenStreamingListItem && item === lastLeaf}
          />
          {item.children.length > 0 &&
            renderGroups(item.children, `${path}-${groupIndex}-${itemIndex}`)}
        </li>
      ));

      return ordered ? (
        <ol key={`${path}-ordered-${groupIndex}`} start={firstOrdinal}>
          {children}
        </ol>
      ) : (
        <ul key={`${path}-unordered-${groupIndex}`}>{children}</ul>
      );
    });
  };

  return renderGroups(items, "list");
}
