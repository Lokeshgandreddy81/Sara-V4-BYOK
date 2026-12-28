import React, { Fragment } from "react";
import { InlineMarkdown } from "./inlineMarkdown";

const CODE_BLOCK = /^```[^\n`]*\n([\s\S]*?)\n?^```[ \t]*$/gm;

/** Text with its line breaks as written, and code blocks that look like code. */
export function TextWithCodeBlocks({
  text,
  inlineMarkdown = false,
}: {
  text: string;
  /** Also shows bold, code and formulas. Off for what people type: that stays as they wrote it. */
  inlineMarkdown?: boolean;
}) {
  // Every other part is the code of a block.
  const parts = text.split(CODE_BLOCK);
  return parts.map((part, index) => {
    if (index % 2 === 1)
      return (
        <pre
          key={index}
          data-testid="text-code-block"
          className="m-0 my-2 overflow-x-auto rounded-[6px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-3 py-2 font-mono text-[12.5px] leading-[1.6] whitespace-pre"
        >
          <code>{part}</code>
        </pre>
      );
    const prose = parts.length === 1 ? part : part.trim();
    return (
      <Fragment key={index}>
        {inlineMarkdown ? <InlineMarkdown text={prose.replace(/ *\n/g, "  \n")} /> : prose}
      </Fragment>
    );
  });
}

/** The text of an exercise, question or card, which models write with Markdown. */
export function ExerciseText({ text }: { text: string }) {
  return (
    <span className="exercise-text">
      <TextWithCodeBlocks text={text} inlineMarkdown />
    </span>
  );
}
