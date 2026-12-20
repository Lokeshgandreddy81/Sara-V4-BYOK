/**
 * Deterministic prompt-cache breakpoint planner for Anthropic Messages API requests.
 *
 * Anthropic evaluates prompt cache prefixes strictly in the order: `tools` -> `system` -> `messages`,
 * with a hard limit of 4 `cache_control` breakpoints per request. Placing up to 3 ephemeral
 * breakpoints (final tool definition, system prompt, and final block of the penultimate message)
 * maximizes prefix reuse across multi-turn chats and multi-iteration swarm tool loops while
 * leaving headroom under Anthropic's 4-breakpoint cap.
 */

export interface AnthropicCacheControl {
  type: "ephemeral";
}

export const ANTHROPIC_EPHEMERAL_CACHE_CONTROL: AnthropicCacheControl = { type: "ephemeral" };

/**
 * Minimum character threshold before emitting `cache_control` blocks.
 * Anthropic ignores cache breakpoints below its model-specific token floor (1,024–4,096 tokens),
 * so gating at 1,024 chars (~256+ tokens) avoids mutating tiny prompts while always caching real
 * Sara system prompts, multi-tool swarm catalogs, and multi-turn histories.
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

function estimatePayloadChars(value: unknown): number {
  if (typeof value === "string") return value.length;
  try {
    return JSON.stringify(value).length;
  } catch {
    return 0;
  }
}

export function planAnthropicCacheBreakpoints<
  TTool extends Record<string, unknown> = Record<string, unknown>,
  TMessage extends AnthropicMessageLike = AnthropicMessageLike,
>(input: PlanAnthropicCacheInput<TTool, TMessage>): PlanAnthropicCacheOutput<TTool, TMessage> {
  const minChars = input.minChars ?? DEFAULT_MIN_CACHEABLE_CHARS;
  let breakpointsPlaced = 0;

  // 1. Tools breakpoint (last tool caches the entire tool schema catalog)
  let plannedTools: Array<TTool & { cache_control?: AnthropicCacheControl }> | undefined =
    input.tools;
  if (input.tools && input.tools.length > 0 && estimatePayloadChars(input.tools) >= minChars) {
    plannedTools = input.tools.map((tool, index) =>
      index === input.tools!.length - 1
        ? { ...tool, cache_control: ANTHROPIC_EPHEMERAL_CACHE_CONTROL }
        : tool
    );
    breakpointsPlaced += 1;
  }

  // 2. System prompt breakpoint
  let plannedSystem: AnthropicSystemPayload = input.system;
  if (input.system.trim().length >= minChars) {
    plannedSystem = [
      {
        type: "text",
        text: input.system,
        cache_control: ANTHROPIC_EPHEMERAL_CACHE_CONTROL,
      },
    ];
    breakpointsPlaced += 1;
  }

  // 3. Multi-turn message prefix breakpoint (penultimate message before the latest turn)
  let plannedMessages: TMessage[] = input.messages;
  if (input.messages.length >= 2) {
    const prefixMessages = input.messages.slice(0, -1);
    const prefixChars = prefixMessages.reduce(
      (sum, msg) => sum + estimatePayloadChars(msg.content),
      0
    );
    if (prefixChars >= minChars) {
      const targetIndex = input.messages.length - 2;
      plannedMessages = input.messages.map((msg, index) => {
        if (index !== targetIndex) return msg;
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
      });
      breakpointsPlaced += 1;
    }
  }

  return {
    system: plannedSystem,
    messages: plannedMessages,
    ...(plannedTools !== undefined ? { tools: plannedTools } : {}),
    breakpointsPlaced,
  };
}
