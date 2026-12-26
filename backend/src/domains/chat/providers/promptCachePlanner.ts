/**
 * Deterministic 4-breakpoint prompt-cache planner for Anthropic Messages API requests (P0-6).
 *
 * Anthropic evaluates prompt cache prefixes strictly in the order: `tools` -> `system` -> `messages`,
 * with a hard limit of 4 `cache_control` breakpoints per request. Placing up to 4 ephemeral
 * breakpoints (final tool definition, system prompt, the user's files or a mid-history stable anchor
 * for long threads, and penultimate message before the latest turn) maximizes 90%+ cache-read reuse
 * while respecting per-model minimum token floors (1,024 tokens for Sonnet/Opus, 2,048 tokens for
 * Haiku).
 */

/** Around the user's files, at the start of the first question. */
export const FILES_TAGS = { open: "<files>", close: "</files>" } as const;

export interface AnthropicCacheControl {
  type: "ephemeral";
}

export const ANTHROPIC_EPHEMERAL_CACHE_CONTROL: AnthropicCacheControl = { type: "ephemeral" };
export const MAX_ANTHROPIC_CACHE_BREAKPOINTS = 4;

/**
 * Default minimum character threshold before emitting `cache_control` blocks.
 */
export const DEFAULT_MIN_CACHEABLE_CHARS = 1024;

export interface AnthropicTextBlock {
  type: "text";
  text: string;
  cache_control?: AnthropicCacheControl;
}

export type AnthropicSystemPayload = string | AnthropicTextBlock[];

export interface AnthropicMessageLike {
  role: "user" | "assistant";
  content: string | Array<Record<string, unknown>>;
}

export interface PlanAnthropicCacheInput<
  TTool extends Record<string, unknown> = Record<string, unknown>,
  TMessage extends AnthropicMessageLike = AnthropicMessageLike,
> {
  system: string;
  messages: TMessage[];
  tools?: TTool[];
  modelId?: string;
  minChars?: number;
}

export interface PlanAnthropicCacheOutput<
  TTool extends Record<string, unknown> = Record<string, unknown>,
  TMessage extends AnthropicMessageLike = AnthropicMessageLike,
> {
  system: AnthropicSystemPayload;
  messages: TMessage[];
  tools?: Array<TTool & { cache_control?: AnthropicCacheControl }>;
  breakpointsPlaced: number;
}

export function resolveMinCacheableChars(modelId?: string, explicitMinChars?: number): number {
  if (
    typeof explicitMinChars === "number" &&
    Number.isFinite(explicitMinChars) &&
    explicitMinChars > 0
  ) {
    return explicitMinChars;
  }
  if (modelId && /haiku/i.test(modelId)) {
    // Haiku requires a higher minimum cacheable prefix (2,048 tokens)
    return 4096;
  }
  return DEFAULT_MIN_CACHEABLE_CHARS;
}

function estimatePayloadChars(value: unknown): number {
  if (typeof value === "string") return value.length;
  try {
    return JSON.stringify(value).length;
  } catch {
    return 0;
  }
}

function attachBreakpointToMessage<TMessage extends AnthropicMessageLike>(msg: TMessage): TMessage {
  if (typeof msg.content === "string") {
    return {
      ...msg,
      content: [
        {
          type: "text",
          text: msg.content,
          cache_control: ANTHROPIC_EPHEMERAL_CACHE_CONTROL,
        },
      ],
    } as TMessage;
  }
  if (Array.isArray(msg.content) && msg.content.length > 0) {
    const updatedBlocks = msg.content.map((block, blockIdx) =>
      blockIdx === msg.content.length - 1
        ? { ...block, cache_control: ANTHROPIC_EPHEMERAL_CACHE_CONTROL }
        : block
    );
    return {
      ...msg,
      content: updatedBlocks,
    } as TMessage;
  }
  return msg;
}

/**
 * Ends the cached part right after the files, because what follows them in the same message can
 * change from question to question.
 */
function attachBreakpointToFiles<TMessage extends AnthropicMessageLike>(
  message: TMessage,
  minChars: number
): TMessage | null {
  const blocks: Array<Record<string, unknown>> =
    typeof message.content === "string"
      ? [{ type: "text", text: message.content }]
      : message.content;
  const index = blocks.findIndex(
    ({ text }) => typeof text === "string" && text.startsWith(FILES_TAGS.open)
  );
  const text = String(blocks[index]?.["text"] ?? "");
  const end = text.indexOf(FILES_TAGS.close) + FILES_TAGS.close.length;
  if (!text.includes(FILES_TAGS.close) || end < minChars) return null;
  const rest = text.slice(end).trimStart();
  return {
    ...message,
    content: [
      ...blocks.slice(0, index),
      {
        type: "text",
        text: text.slice(0, end),
        cache_control: ANTHROPIC_EPHEMERAL_CACHE_CONTROL,
      },
      ...(rest ? [{ type: "text", text: rest }] : []),
      ...blocks.slice(index + 1),
    ],
  };
}

export function planAnthropicCacheBreakpoints<
  TTool extends Record<string, unknown> = Record<string, unknown>,
  TMessage extends AnthropicMessageLike = AnthropicMessageLike,
>(input: PlanAnthropicCacheInput<TTool, TMessage>): PlanAnthropicCacheOutput<TTool, TMessage> {
  const minChars = resolveMinCacheableChars(input.modelId, input.minChars);
  let breakpointsPlaced = 0;

  // 1. Tools breakpoint (last tool caches the entire tool schema catalog)
  let plannedTools: Array<TTool & { cache_control?: AnthropicCacheControl }> | undefined =
    input.tools;
  if (
    breakpointsPlaced < MAX_ANTHROPIC_CACHE_BREAKPOINTS &&
    input.tools &&
    input.tools.length > 0 &&
    estimatePayloadChars(input.tools) >= minChars
  ) {
    plannedTools = input.tools.map((tool, index) =>
      index === input.tools!.length - 1
        ? { ...tool, cache_control: ANTHROPIC_EPHEMERAL_CACHE_CONTROL }
        : tool
    );
    breakpointsPlaced += 1;
  }

  // 2. System prompt breakpoint
  let plannedSystem: AnthropicSystemPayload = input.system;
  if (
    breakpointsPlaced < MAX_ANTHROPIC_CACHE_BREAKPOINTS &&
    input.system.trim().length >= minChars
  ) {
    plannedSystem = [
      {
        type: "text",
        text: input.system,
        cache_control: ANTHROPIC_EPHEMERAL_CACHE_CONTROL,
      },
    ];
    breakpointsPlaced += 1;
  }

  // 3. The files stay the same while the conversation around them changes.
  let messages = input.messages;
  const firstQuestion = messages.findIndex((message) => message.role === "user");
  const withFiles =
    firstQuestion >= 0 ? attachBreakpointToFiles(messages[firstQuestion]!, minChars) : null;
  if (withFiles) {
    messages = messages.map((message, index) => (index === firstQuestion ? withFiles : message));
    breakpointsPlaced += 1;
  }

  // 4. Multi-turn message breakpoints, as far as there are any left:
  //    - Penultimate message (index = len - 2) caches the full conversation prefix
  //    - Optional mid-history anchor (for threads with >= 6 messages and >= 2x minChars)
  //      uses the 4th breakpoint so editing/branching recent turns still hits cache.
  let plannedMessages: TMessage[] = messages;
  if (messages.length >= 2 && breakpointsPlaced < MAX_ANTHROPIC_CACHE_BREAKPOINTS) {
    const prefixMessages = messages.slice(0, -1);
    const prefixChars = prefixMessages.reduce(
      (sum, msg) => sum + estimatePayloadChars(msg.content),
      0
    );
    if (prefixChars >= minChars) {
      const targetIndices = new Set<number>();
      const penultimateIdx = messages.length - 2;
      targetIndices.add(penultimateIdx);
      breakpointsPlaced += 1;

      if (messages.length >= 6 && breakpointsPlaced < MAX_ANTHROPIC_CACHE_BREAKPOINTS) {
        const midIdx = Math.floor(penultimateIdx / 2);
        const midPrefixChars = messages
          .slice(0, midIdx + 1)
          .reduce((sum, msg) => sum + estimatePayloadChars(msg.content), 0);
        if (midIdx !== penultimateIdx && midPrefixChars >= minChars) {
          targetIndices.add(midIdx);
          breakpointsPlaced += 1;
        }
      }

      plannedMessages = messages.map((msg, index) =>
        targetIndices.has(index) ? attachBreakpointToMessage(msg) : msg
      );
    }
  }

  return {
    system: plannedSystem,
    messages: plannedMessages,
    ...(plannedTools !== undefined ? { tools: plannedTools } : {}),
    breakpointsPlaced,
  };
}
