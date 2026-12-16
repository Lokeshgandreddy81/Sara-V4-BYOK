import React from "react";
import { renderKatex } from "./katexRender";
import { splitUnclosedInlineMath } from "./inlineMath";
import { completeStreamingInlineMarkdown } from "./streamingMarkdown";

// Inline Markdown (bold, italic, strike, code, links, KaTeX math) shared by the
// chat transcript renderer and intelligent-UI blocks that carry prose bodies.

function renderMarkdownSpan(span: string, isStreaming = false): React.ReactNode {
  if (isStreaming) {
    const partialMath = splitUnclosedInlineMath(span);
    if (partialMath) {
      return (
        <>
          {renderMarkdownSpan(partialMath.prefix)}
          <span className="assistant-math-streaming-inline">
            {partialMath.expression || " "}
            <span className="assistant-streaming-caret" aria-hidden="true" />
          </span>
        </>
      );
    }
  }

  const renderableSpan = isStreaming ? completeStreamingInlineMarkdown(span) : span;
  const tokens = renderableSpan.split(
    /(`[^`]+`|\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\((?!\s)[\s\S]+?\\\)|\$(?!\s)[^$\n]+?\$|\*\*(?!\s)[^*\n]+?(?<!\s)\*\*|\*(?!\s)[^*\n]+?(?<!\s)\*|~~[^~]+~~|\[[^\]]+\]\([^)]+\)|https?:\/\/[^\s<>()]+|www\.[^\s<>()]+)/g
  );
  return tokens.map((token, index) => {
    const isDollarMath = token.startsWith("$") && token.endsWith("$");
    const isBracketMath = token.startsWith("\\[") && token.endsWith("\\]");
    const isParenthesizedMath = token.startsWith("\\(") && token.endsWith("\\)");
    if (isDollarMath || isBracketMath || isParenthesizedMath) {
      const display = (token.startsWith("$$") && token.endsWith("$$")) || isBracketMath;
      const delimiterLength =
        token.startsWith("$$") || isBracketMath || isParenthesizedMath ? 2 : 1;
      const source = token.slice(delimiterLength, -delimiterLength);
      const markup = renderKatex(source, display);
      if (markup) {
        return (
          <span
            key={index}
            className={display ? "assistant-math-display" : "assistant-math-inline"}
            dangerouslySetInnerHTML={{ __html: markup }}
          />
        );
      }
    }
    if (token.startsWith("**") && token.endsWith("**"))
      return <strong key={index}>{token.slice(2, -2)}</strong>;
    if (token.startsWith("*") && token.endsWith("*"))
      return <em key={index}>{token.slice(1, -1)}</em>;
    if (token.startsWith("~~") && token.endsWith("~~"))
      return <del key={index}>{token.slice(2, -2)}</del>;
    if (token.startsWith("`") && token.endsWith("`")) {
      const code = token.slice(1, -1);
      // Short tokens (`npm test`) read as one unit; long ones must still wrap.
      return (
        <code
          key={index}
          className={code.length <= SHORT_INLINE_CODE_CHARS ? "whitespace-nowrap" : undefined}
        >
          {code}
        </code>
      );
    }
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
    if (link) {
      const href = safeHref(link[2] ?? "");
      return href ? (
        <a key={index} href={href} target="_blank" rel="noopener noreferrer">
          {link[1]}
        </a>
      ) : (
        <React.Fragment key={index}>{link[1]}</React.Fragment>
      );
    }
    const bareLink = /^(https?:\/\/|www\.)/i.test(token) ? token : null;
    if (bareLink) {
      const punctuation = /[.,!?;:]+$/.exec(token)?.[0] ?? "";
      const label = punctuation ? token.slice(0, -punctuation.length) : token;
      const href = safeHref(label.startsWith("www.") ? `https://${label}` : label);
      return href ? (
        <React.Fragment key={index}>
          <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`Open ${label}`}>
            {label}
          </a>
          {punctuation}
        </React.Fragment>
      ) : (
        token
      );
    }
    return token;
  });
}

const SHORT_INLINE_CODE_CHARS = 24;

export function InlineMarkdown({
  text,
  streamingCaret = false,
}: {
  text: string;
  streamingCaret?: boolean;
}) {
  // Markdown single newlines are soft wraps. Preserve only explicit <br>,
  // trailing double-space, and backslash breaks as visible line breaks.
  const hardBreak = "\u0000";
  const normalized = text
    .replace(/<br\s*\/?>/gi, hardBreak)
    .replace(/ {2,}\n|\\\n/g, hardBreak)
    .replace(/\n/g, " ");
  const lines = normalized.split(hardBreak);

  return (
    <>
      {lines.map((line, index) => (
        <React.Fragment key={index}>
          {index > 0 && <br />}
          {renderMarkdownSpan(line, streamingCaret)}
        </React.Fragment>
      ))}
      {streamingCaret && <span className="assistant-streaming-caret" aria-hidden="true" />}
    </>
  );
}

function safeHref(value: string): string | null {
  try {
    const base = typeof window === "undefined" ? "https://sara.invalid/" : window.location.href;
    const url = new URL(value, base);
    return ["http:", "https:", "mailto:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}
