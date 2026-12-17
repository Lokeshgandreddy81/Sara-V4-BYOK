import { z } from "zod";
import { hasLoneSurrogates } from "../types/sessionNotes.js";

export const NoteRevisionSchema = z
  .string()
  .regex(/^[a-f0-9]{64}$/, "Revision must be a 64-character lowercase SHA-256 hex digest.")
  .nullable();

const SafeNoteTextSchema = z
  .string()
  .max(200_000)
  .refine((value) => !hasLoneSurrogates(value), {
    message: "Note text must not contain lone UTF-16 surrogates.",
  });

export const NoteHighlightSchema = z.object({
  id: z.string().trim().min(1).max(120),
  text: z
    .string()
    .trim()
    .min(1)
    .max(4_000)
    .refine((value) => !hasLoneSurrogates(value), {
      message: "Highlight text must not contain lone UTF-16 surrogates.",
    }),
  label: z.string().trim().min(1).max(120).optional(),
  source: z.string().trim().min(1).max(200).optional(),
  section: z.string().trim().min(1).max(200).optional(),
  createdAt: z.number().int().nonnegative(),
});

export const NoteSnapshotSchema = z.object({
  text: SafeNoteTextSchema,
  revision: NoteRevisionSchema,
});

export const NoteSaveResultSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("saved"),
    revision: NoteRevisionSchema,
  }),
  z.object({
    status: z.literal("conflict"),
  }),
]);

export const SessionNoteSchema = z.object({
  id: z.string().trim().min(1).max(120),
  conversationId: z.string().trim().min(1).max(250),
  title: z.string().trim().min(1).max(200),
  content: SafeNoteTextSchema,
  highlights: z.array(NoteHighlightSchema).max(200).default([]),
  topic: z.string().trim().min(1).max(200).optional(),
  revision: NoteRevisionSchema,
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
});

export const UpsertSessionNoteInputSchema = z.object({
  noteId: z.string().trim().min(1).max(120).optional(),
  title: z.string().trim().min(1).max(200),
  content: SafeNoteTextSchema,
  topic: z.string().trim().min(1).max(200).optional(),
  append: z.boolean().optional().default(false),
  expectedRevision: NoteRevisionSchema.optional(),
  highlights: z
    .array(
      z.object({
        text: z
          .string()
          .trim()
          .min(1)
          .max(4_000)
          .refine((value) => !hasLoneSurrogates(value), {
            message: "Highlight text must not contain lone UTF-16 surrogates.",
          }),
        label: z.string().trim().min(1).max(120).optional(),
        source: z.string().trim().min(1).max(200).optional(),
        section: z.string().trim().min(1).max(200).optional(),
      })
    )
    .max(50)
    .optional(),
});

export const AppendNoteHighlightInputSchema = z.object({
  noteId: z.string().trim().min(1).max(120).optional(),
  text: z
    .string()
    .trim()
    .min(1)
    .max(4_000)
    .refine((value) => !hasLoneSurrogates(value), {
      message: "Highlight text must not contain lone UTF-16 surrogates.",
    }),
  label: z.string().trim().min(1).max(120).optional(),
  source: z.string().trim().min(1).max(200).optional(),
  section: z.string().trim().min(1).max(200).optional(),
  appendToMarkdown: z.boolean().optional().default(true),
});

export const SessionNotesSlashCommandPayloadSchema = z.object({
  command: z.literal("notes"),
  topic: z.string().trim().min(1).max(200).optional(),
});

export const SessionNotesMetadataSchema = z.object({
  mode: z.literal("notes"),
  activeNoteId: z.string().trim().min(1).max(120).optional(),
  title: z.string().trim().min(1).max(200).optional(),
  topic: z.string().trim().min(1).max(200).optional(),
  highlightCount: z.number().int().nonnegative().optional(),
  sectionCount: z.number().int().nonnegative().optional(),
  revision: NoteRevisionSchema.optional(),
  updatedAt: z.number().int().nonnegative().optional(),
});

/** Save the conversation's notes; `expectedRevision` is the revision the draft was based on. */
export const SaveConversationNoteRequestSchema = z.object({
  content: z.string().max(200_000),
  expectedRevision: NoteRevisionSchema,
});

/** "Add to Notes": append selected tutor text as a new paragraph. */
export const AppendConversationNoteRequestSchema = z.object({
  text: z.string().trim().min(1).max(20_000),
});

export const ConversationNoteSchema = z.object({
  content: z.string(),
  revision: NoteRevisionSchema,
  updatedAt: z.number().int().nonnegative().nullable(),
});

export type SaveConversationNoteRequest = z.infer<typeof SaveConversationNoteRequestSchema>;
export type AppendConversationNoteRequest = z.infer<typeof AppendConversationNoteRequestSchema>;
export type ConversationNote = z.infer<typeof ConversationNoteSchema>;
