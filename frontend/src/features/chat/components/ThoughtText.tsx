import { useMemo } from "react";
import { InlineMarkdown } from "./inlineMarkdown";
import { usePacedText } from "./pacedText";
import { rejoinLines } from "./thoughtLines";

type ThoughtBlock = { type: "title" | "prose" | "code"; text: string };

/**
 * Reasoning is notes, not a finished document, so only its outline is formatted: titles, lists
 * and code. A visual drafted in a thought is left as code rather than drawn.
 */
function thoughtBlocks(text: string): ThoughtBlock[] {
  const blocks: ThoughtBlock[] = [];
  let code: string[] | null = null;
  let prose: string[] = [];
  const endProse = () => {
    if (prose.length > 0) blocks.push({ type: "prose", text: prose.join("  \n") });
    prose = [];
  };
  for (const line of text.split("\n")) {
    if (/^\s*(?:`{3,}|~{3,})/.test(line)) {
      if (code) blocks.push({ type: "code", text: code.join("\n") });
      else endProse();
      code = code ? null : [];
    } else if (code) {
      code.push(line);
    } else if (!line.trim()) {
      endProse();
    } else {
      const title = /^(?:#{1,6}\s+(.+?)|\*\*([^*]+)\*\*)\s*$/.exec(line);
      if (title) {
        endProse();
        blocks.push({ type: "title", text: title[1] ?? title[2]! });
      } else {
        prose.push(line.replace(/^(\s*)[-*+]\s+/, "$1• "));
      }
    }
  }
  endProse();
  if (code?.length) blocks.push({ type: "code", text: code.join("\n") });
  return blocks;
}

export function ThoughtText({ text, isActive }: { text: string; isActive: boolean }) {
  const whole = useMemo(() => rejoinLines(text), [text]);
  const { text: shown } = usePacedText(whole, isActive);
  return (
    <div className="min-w-0 space-y-2 text-[13px] leading-[1.6] text-[var(--text-weak,#5c5c5c)]">
      {thoughtBlocks(shown).map((block, index) =>
        block.type === "code" ? (
          <div
            key={index}
            className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-[8px] bg-[var(--surface-inset,#f2f2f2)] px-3 py-2 font-mono text-[11.5px] leading-5"
          >
            {block.text}
          </div>
        ) : (
          <div
            key={index}
            className={`break-words ${block.type === "title" ? "font-[530] text-[var(--text-strong,#161616)]" : ""}`}
          >
            <InlineMarkdown text={block.text} />
          </div>
        )
      )}
    </div>
  );
}
