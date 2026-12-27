import React from "react";
import { renderKatex } from "./katexRender";
import { splitUnclosedInlineMath } from "./inlineMath";
import { completeStreamingInlineMarkdown } from "./streamingMarkdown";
import { generatedFileOf } from "../../../app/files/generatedFiles";
import { GeneratedFileLink, GeneratedPicture } from "./GeneratedFileLink";

// Inline Markdown (bold, italic, strike, code, links, KaTeX math) shared by the
// chat transcript renderer and intelligent-UI blocks that carry prose bodies.

/** Text inside bold and italics: code spans count as one unit, so a `*` in code closes nothing. */
const EMPHASIZED = /[^*`\n]|`[^`\n]+`/.source;
/** A URL, including the balanced parentheses found in many Wikipedia addresses. */
const URL_REST = /(?:[^\s<>()]|\([^\s<>()]*\))+/.source;

const INLINE_TOKENS = new RegExp(
  `(${[
    /``(?!`)[\s\S]+?(?<!`)``(?!`)/.source,
    /`[^`]+`/.source,
    /\$\$[\s\S]+?\$\$/.source,
    /\\\[[\s\S]+?\\\]/.source,
    /\\\((?!\s)[\s\S]+?\\\)/.source,
    // A backslash makes the next mark plain text, as in \$5 or \*.
    /\\[\\`*_#+\-.!$~|<>{}]/.source,
    // The end conditions keep prices as text: "$5 and $10", "$5-$10".
    /\$(?!\s)[^$\n]+?(?<!\s)\$(?!\d)/.source,
    /\*\*\*(?![\s*])[^*\n]+?(?<!\s)\*\*\*/.source,
    String.raw`\*\*(?!\s)(?:${EMPHASIZED}|\*(?![\s*])[^*\n]+\*|(?<=\s)\*(?=\s))+?(?<!\s)\*\*(?!\*)`,
    // Not next to a digit, so 2*3*4 stays a product.
    String.raw`(?<![\d*])\*(?![\s*])(?:${EMPHASIZED})+?(?<!\s)\*(?![\d*])`,
    /(?<!\w)_(?![\s_])[^_\n]+?(?<!\s)_(?!\w|\.\w)/.source,
    /~~[^~]+~~/.source,
    /!?\[(?:[^[\]]|\[[^[\]]*\])+\]\((?:[^()]|\([^()]*\))+\)/.source,
    String.raw`https?:\/\/${URL_REST}`,
    String.raw`www\.${URL_REST}`,
  ].join("|")})`,
  "g"
);

function renderMarkdownSpan(
  span: string,
  { isStreaming = false, insideLink = false }: { isStreaming?: boolean; insideLink?: boolean } = {}
): React.ReactNode {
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
  const nested = (text: string) => renderMarkdownSpan(text, { insideLink });
  // Splitting on one captured group puts plain text at even positions and tokens at odd ones.
  return renderableSpan.split(INLINE_TOKENS).map((token, index) => {
    if (index % 2 === 0) return token;

    if (token.startsWith("`")) {
      const fence = token.startsWith("``") ? 2 : 1;
      const inner = token.slice(fence, -fence);
      // Double backticks take one space of padding, which lets the code itself hold a backtick.
      const code = fence === 2 ? inner.replace(/^ (.*\S.*) $/, "$1") : inner;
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

    const isBracketMath = token.startsWith("\\[");
    const isParenthesizedMath = token.startsWith("\\(");
    if (token.startsWith("$") || isBracketMath || isParenthesizedMath) {
      const display = token.startsWith("$$") || isBracketMath;
      const delimiterLength = display || isParenthesizedMath ? 2 : 1;
      const markup = renderKatex(token.slice(delimiterLength, -delimiterLength), display);
      return markup ? (
        <span
          key={index}
          className={display ? "assistant-math-display" : "assistant-math-inline"}
          dangerouslySetInnerHTML={{ __html: markup }}
        />
      ) : (
        token
      );
    }
    if (token.startsWith("\\")) return token.slice(1);

    if (token.startsWith("***"))
      return (
        <strong key={index}>
          <em>{nested(token.slice(3, -3))}</em>
        </strong>
      );
    if (token.startsWith("**")) return <strong key={index}>{nested(token.slice(2, -2))}</strong>;
    if (token.startsWith("*") || token.startsWith("_"))
      return <em key={index}>{nested(token.slice(1, -1))}</em>;
    if (token.startsWith("~~")) return <del key={index}>{nested(token.slice(2, -2))}</del>;

    const link = /^!?\[([\s\S]+?)\]\(\s*<?([\s\S]+?)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)$/.exec(
      token
    );
    if (link) {
      const label = renderMarkdownSpan(link[1] ?? "", { insideLink: true });
      const href = insideLink ? null : safeHref(link[2] ?? "");
      const file = href ? generatedFileOf(href) : null;
      if (file) {
        return token.startsWith("!") && file.pictureType ? (
          <GeneratedPicture key={index} file={file} alt={link[1] ?? file.name} />
        ) : (
          <GeneratedFileLink key={index} file={file}>
            {label}
          </GeneratedFileLink>
        );
      }
      return href ? (
        <a key={index} href={href} target="_blank" rel="noopener noreferrer">
          {label}
        </a>
      ) : (
        <React.Fragment key={index}>{label}</React.Fragment>
      );
    }

    if (insideLink) return token;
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
          {renderMarkdownSpan(line, { isStreaming: streamingCaret })}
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
