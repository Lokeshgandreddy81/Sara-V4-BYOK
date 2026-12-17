import { z } from "zod";
import {
  SIDE_CHAT_ORIGIN_MODES,
  SIDE_CHAT_QUESTION_MAX_CHARS,
  SIDE_CHAT_QUOTES_MAX,
  SIDE_CHAT_QUOTE_MAX_CHARS,
  SIDE_CHAT_ROLES,
  SIDE_CHAT_TURN_STATUSES,
} from "../types/sideChat.js";

export const SideChatOriginModeSchema = z.enum(SIDE_CHAT_ORIGIN_MODES);
export const SideChatRoleSchema = z.enum(SIDE_CHAT_ROLES);
export const SideChatTurnStatusSchema = z.enum(SIDE_CHAT_TURN_STATUSES);

export const SideChatTurnSchema = z
  .object({
    id: z.string().trim().min(1).max(160),
    role: SideChatRoleSchema,
    text: z.string().max(40_000),
    quotes: z
      .array(z.string().max(SIDE_CHAT_QUOTE_MAX_CHARS))
      .max(SIDE_CHAT_QUOTES_MAX)
      .optional(),
    anchorMessageId: z.string().trim().min(1).max(160).optional(),
    anchorPassage: z.string().max(SIDE_CHAT_QUOTE_MAX_CHARS).optional(),
    status: SideChatTurnStatusSchema.optional(),
    stopped: z.boolean().optional(),
    error: z.string().max(4_000).optional(),
    model: z.string().trim().min(1).max(200).optional(),
    at: z.string().trim().min(1).max(100),
  })
  .strict();

export const SideChatSlashCommandPayloadSchema = z
  .object({
    command: z.literal("side"),
    mode: z.literal("side"),
    question: z.string().max(SIDE_CHAT_QUESTION_MAX_CHARS),
    rawInput: z.string().max(SIDE_CHAT_QUESTION_MAX_CHARS + 64),
    quotes: z
      .array(z.string().max(SIDE_CHAT_QUOTE_MAX_CHARS))
      .max(SIDE_CHAT_QUOTES_MAX)
      .optional(),
    anchorMessageId: z.string().trim().min(1).max(160).optional(),
    anchorPassage: z.string().max(SIDE_CHAT_QUOTE_MAX_CHARS).optional(),
  })
  .strict();

export const SideChatProjectedMessageSchema = z
  .object({
    role: SideChatRoleSchema,
    content: z.string().max(40_000),
    messageId: z.string().trim().min(1).max(160).optional(),
    redacted: z.boolean().optional(),
  })
  .strict();

export const SideChatMetadataSchema = z
  .object({
    mode: z.literal("side"),
    threadId: z.string().trim().min(1).max(160),
    originMode: SideChatOriginModeSchema,
    question: z.string().max(SIDE_CHAT_QUESTION_MAX_CHARS),
    redactedHiddenSolutions: z.boolean(),
    projectedMessageCount: z.number().int().nonnegative().max(500),
    anchorMessageId: z.string().trim().min(1).max(160).optional(),
    anchorPassage: z.string().max(SIDE_CHAT_QUOTE_MAX_CHARS).optional(),
    turns: z.array(SideChatTurnSchema).max(100).optional(),
    redactedFields: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
  })
  .strict();
