/**
 * Some open models write their reasoning and tool calls into the answer as markup, because the
 * server running them does not separate the two. This takes that markup back out of the text.
 *
 * Markup counts as leaked only at the start of a line and outside a code block, so an answer that
 * explains `<think>` or shows a tool call as an example is left alone.
 */

interface LeakedBlock {
  kind: "thinking" | "tool";
  /** What the block starts with. An entry ending in `=` goes on to the next `>`. */
  open: string;
  close: string | null;
}

const THINKING_TAGS = ["think", "thinking", "thought", "reasoning"];
const TOOL_TAGS = [
  "tool_call",
  "tool_calls",
  "function_call",
  "function_calls",
  "tool_response",
  "｜DSML｜function_calls",
  "｜DSML｜tool_calls",
];

const LEAKED_BLOCKS: readonly LeakedBlock[] = [
  ...THINKING_TAGS.map((tag) => ({
    kind: "thinking" as const,
    open: `<${tag}>`,
    close: `</${tag}>`,
  })),
  { kind: "thinking", open: "[THINK]", close: "[/THINK]" },
  ...TOOL_TAGS.map((tag) => ({ kind: "tool" as const, open: `<${tag}>`, close: `</${tag}>` })),
  { kind: "tool", open: "<function=", close: "</function>" },
  { kind: "tool", open: "<invoke name=", close: "</invoke>" },
  {
    kind: "tool",
    open: "<|tool_calls_section_begin|>",
    close: "<|tool_calls_section_end|>",
  },
  { kind: "tool", open: "<｜tool▁calls▁begin｜>", close: "<｜tool▁calls▁end｜>" },
  { kind: "tool", open: "[TOOL_CALLS]", close: null },
];

/** Marks the model uses for itself, such as `<|im_end|>`, and a closing tag with no opening one. */
const STRAY_MARKS = /<[|｜][^|｜<>\n]{1,40}[|｜]>|<\/(?:think|thinking|thought|reasoning)>/g;
const STRAY_MARK_START = /<(?:[|｜][^|｜<>\n]{0,40}[|｜]?|\/[a-z]{0,9})?$/;
const CODE_FENCE = /^ {0,3}(`{3,}|~{3,})/;
const MAX_OPENING_CHARS = 160;
const MAX_TOOL_MARKUP_CHARS = 64_000;

export interface LeakedMarkupFilter {
  push(delta: string): void;
  /** Releases text that was held back in case it was the start of markup. */
  finish(): void;
}

export interface LeakedMarkupHandlers {
  onText(text: string): void;
  onThinking?: ((text: string) => void) | undefined;
  /** The whole of a tool call the model wrote out as text. */
  onToolMarkup?: ((body: string) => void) | undefined;
}

type Opening = { block: LeakedBlock; length: number } | "maybe" | null;

function findOpening(line: string, lineIsWhole: boolean): Opening {
  for (const block of LEAKED_BLOCKS) {
    if (line.startsWith(block.open)) {
      if (!block.open.endsWith("=")) return { block, length: block.open.length };
      const end = line.indexOf(">");
      if (end >= 0) return { block, length: end + 1 };
      if (!lineIsWhole && line.length < MAX_OPENING_CHARS) return "maybe";
    } else if (!lineIsWhole && line && block.open.startsWith(line)) {
      return "maybe";
    }
  }
  return null;
}

function heldBackLength(text: string, close: string): number {
  for (let size = Math.min(close.length - 1, text.length); size > 0; size -= 1) {
    if (close.startsWith(text.slice(-size))) return size;
  }
  return 0;
}

export function createLeakedMarkupFilter(handlers: LeakedMarkupHandlers): LeakedMarkupFilter {
  let buffer = "";
  /** The current line as far as it has been passed on. */
  let line = "";
  let fence: string | null = null;
  let inside: LeakedBlock | null = null;
  let toolMarkup = "";

  const endLine = () => {
    const marker = CODE_FENCE.exec(line)?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length) fence = null;
    }
    line = "";
  };

  const passOn = (text: string) => {
    if (!text) return;
    handlers.onText(text);
    line += text;
  };

  const isInCode = (before: string) => fence !== null || (before.split("`").length - 1) % 2 === 1;

  const withoutStrayMarks = (text: string) =>
    text.replace(STRAY_MARKS, (mark: string, index: number) =>
      isInCode(line + text.slice(0, index)) ? mark : ""
    );

  const closeBlock = (block: LeakedBlock) => {
    if (block.kind === "tool" && toolMarkup.trim()) handlers.onToolMarkup?.(toolMarkup);
    toolMarkup = "";
    inside = null;
  };

  const readInside = (block: LeakedBlock, atEnd: boolean): boolean => {
    const closeAt = block.close ? buffer.indexOf(block.close) : -1;
    const held = closeAt < 0 && block.close && !atEnd ? heldBackLength(buffer, block.close) : 0;
    const body = closeAt >= 0 ? buffer.slice(0, closeAt) : buffer.slice(0, buffer.length - held);
    if (block.kind === "thinking") {
      if (body) handlers.onThinking?.(body);
    } else if (toolMarkup.length < MAX_TOOL_MARKUP_CHARS) {
      toolMarkup += body;
    }
    buffer = buffer.slice(closeAt >= 0 ? closeAt + block.close!.length : buffer.length - held);
    if (closeAt >= 0 || atEnd) closeBlock(block);
    return closeAt >= 0;
  };

  const read = (atEnd: boolean) => {
    while (buffer) {
      if (inside) {
        if (!readInside(inside, atEnd)) return;
        continue;
      }
      const newline = buffer.indexOf("\n");
      const lineIsWhole = newline >= 0 || atEnd;
      const rest = newline >= 0 ? buffer.slice(0, newline) : buffer;

      if (!fence && !line.trim()) {
        const indent = rest.length - rest.trimStart().length;
        const opening = findOpening(rest.slice(indent), lineIsWhole);
        if (opening === "maybe") return;
        if (opening) {
          inside = opening.block;
          buffer = buffer.slice(indent + opening.length);
          continue;
        }
      }

      const strayStart = lineIsWhole ? -1 : rest.search(STRAY_MARK_START);
      const ready = strayStart >= 0 ? rest.slice(0, strayStart) : rest;
      passOn(withoutStrayMarks(ready));
      if (newline >= 0) {
        handlers.onText("\n");
        endLine();
        buffer = buffer.slice(newline + 1);
        continue;
      }
      buffer = buffer.slice(ready.length);
      return;
    }
    if (atEnd && inside) closeBlock(inside);
  };

  return {
    push(delta) {
      buffer += delta;
      read(false);
    },
    finish() {
      read(true);
    },
  };
}

export interface CleanedText {
  text: string;
  thinking: string;
  toolMarkup: string[];
}

/** The same for text that is already complete. */
export function takeOutLeakedMarkup(raw: string): CleanedText {
  const cleaned: CleanedText = { text: "", thinking: "", toolMarkup: [] };
  const filter = createLeakedMarkupFilter({
    onText: (text) => (cleaned.text += text),
    onThinking: (text) => (cleaned.thinking += text),
    onToolMarkup: (body) => cleaned.toolMarkup.push(body),
  });
  filter.push(raw);
  filter.finish();
  return cleaned;
}

/**
 * Reads a tool call written as `{"name": …, "arguments": {…}}`, the form Qwen, Hermes and Mistral
 * models use. Null for anything else, and for a tool that was not offered.
 */
export function parseWrittenToolCalls(
  markup: string,
  offeredTools: ReadonlySet<string>
): Array<{ name: string; input: Record<string, unknown> }> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(markup.trim());
  } catch {
    return [];
  }
  return (Array.isArray(parsed) ? parsed : [parsed]).flatMap((entry: unknown) => {
    if (!entry || typeof entry !== "object") return [];
    const { name, arguments: input } = entry as { name?: unknown; arguments?: unknown };
    if (typeof name !== "string" || !offeredTools.has(name)) return [];
    if (!input || typeof input !== "object" || Array.isArray(input)) return [];
    return [{ name, input: input as Record<string, unknown> }];
  });
}
