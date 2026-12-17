import {
  AppendNoteHighlightInputSchema,
  SESSION_NOTES_CONFLICT_MESSAGE,
  SESSION_NOTES_TOOL_NAMES,
  UpsertSessionNoteInputSchema,
  type NoteHighlight,
  type SessionNote,
  type SessionNotesMetadata,
  type SessionNotesToolName,
} from "@charan-interiors/contracts";
import { SessionNotesStore, sessionNotesStore } from "./sessionNotesStore.js";

export interface SessionNotesAnthropicToolDefinition {
  name: SessionNotesToolName;
  description: string;
  input_schema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export function isSessionNotesToolName(name: string): name is SessionNotesToolName {
  return (SESSION_NOTES_TOOL_NAMES as readonly string[]).includes(name);
}

export function composeSessionNotesSystemPrompt(topic?: string): string {
  const topicLine = topic?.trim()
    ? `Active session notes topic: "${topic.trim()}". Organize notes clearly around this topic.`
    : "Capture and refine structured, concise Markdown study notes for the current conversation.";
  return [
    "You are Sara's Session Notes assistant.",
    topicLine,
    "Use `upsert_session_note` to create or update the conversation's structured Markdown note (with clean `#`/`##` headings, fenced code blocks, LaTeX math, tables, and a `## Key Takeaways` section). Set `append: true` when adding a new section without replacing earlier notes.",
    "Use `append_note_highlight` to pin concise concept highlights, key formulas, or takeaways onto the active note.",
    "Keep notes faithful to the verified discussion; do not invent facts, citations, or unverified claims.",
  ].join("\n\n");
}

export function getSessionNotesToolDefinitions(): SessionNotesAnthropicToolDefinition[] {
  return [
    {
      name: "upsert_session_note",
      description:
        "Create or update the structured Markdown session note for the current conversation, preserving atomic revision tracking and extracting structured concept highlights.",
      input_schema: {
        type: "object",
        properties: {
          noteId: {
            type: "string",
            description: "Optional existing note ID to update.",
          },
          title: {
            type: "string",
            description: "Concise title for the session note.",
          },
          content: {
            type: "string",
            description:
              "Structured Markdown content (headings, lists, fenced code, LaTeX math, callouts).",
          },
          topic: {
            type: "string",
            description: "Optional topic label.",
          },
          append: {
            type: "boolean",
            description:
              "When true, appends content as a new paragraph to the existing note instead of replacing it.",
          },
          expectedRevision: {
            type: ["string", "null"],
            description:
              "Optional expected SHA-256 revision hex (or null) for optimistic concurrency checks.",
          },
          highlights: {
            type: "array",
            description: "Optional explicit highlights to attach to the note.",
            items: {
              type: "object",
              properties: {
                text: { type: "string" },
                label: { type: "string" },
                source: { type: "string" },
                section: { type: "string" },
              },
              required: ["text"],
            },
          },
        },
        required: ["title", "content"],
      },
    },
    {
      name: "append_note_highlight",
      description:
        "Pin a concise concept highlight or key takeaway onto the conversation's session note and optionally append it as a callout in the note Markdown.",
      input_schema: {
        type: "object",
        properties: {
          noteId: {
            type: "string",
            description: "Optional target note ID.",
          },
          text: {
            type: "string",
            description: "Concise highlight or takeaway text.",
          },
          label: {
            type: "string",
            description: "Optional short category badge (e.g. Key Idea, Formula, Caveat).",
          },
          source: {
            type: "string",
            description: "Optional source label.",
          },
          section: {
            type: "string",
            description: "Optional section heading where this highlight belongs.",
          },
          appendToMarkdown: {
            type: "boolean",
            description: "When true (default), also appends the highlight callout to the Markdown.",
          },
        },
        required: ["text"],
      },
    },
  ];
}

export interface SessionNotesToolContext {
  conversationId: string;
  store?: SessionNotesStore | undefined;
  now?: number | undefined;
}

export interface SessionNotesToolExecutionResult {
  content: string;
  isError?: boolean | undefined;
  note?: SessionNote | undefined;
  highlight?: NoteHighlight | undefined;
  metadata?: SessionNotesMetadata | undefined;
}

export async function executeSessionNotesTool(
  toolName: SessionNotesToolName,
  rawInput: Record<string, unknown>,
  context: SessionNotesToolContext
): Promise<SessionNotesToolExecutionResult> {
  const store = context.store ?? sessionNotesStore;
  const now = context.now ?? Date.now();

  if (toolName === "upsert_session_note") {
    const parsed = UpsertSessionNoteInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        isError: true,
        content: `Invalid upsert_session_note input: ${parsed.error.issues
          .map((i) => `${i.path.join(".") || "input"}: ${i.message}`)
          .join("; ")}`,
      };
    }

    const outcome = await store.upsertNote(context.conversationId, parsed.data, now);
    if (outcome.status === "conflict") {
      return {
        isError: true,
        note: outcome.note,
        content: JSON.stringify({
          ok: false,
          status: "conflict",
          message: SESSION_NOTES_CONFLICT_MESSAGE,
          currentRevision: outcome.note.revision,
        }),
      };
    }

    const metadata = store.getActiveMetadataForConversation(
      context.conversationId,
      outcome.note.topic
    );
    return {
      note: outcome.note,
      metadata,
      content: JSON.stringify({
        ok: true,
        status: "saved",
        note: outcome.note,
        metadata,
      }),
    };
  }

  // append_note_highlight
  const parsed = AppendNoteHighlightInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      isError: true,
      content: `Invalid append_note_highlight input: ${parsed.error.issues
        .map((i) => `${i.path.join(".") || "input"}: ${i.message}`)
        .join("; ")}`,
    };
  }

  const result = await store.appendHighlight(context.conversationId, parsed.data, now);
  const metadata = store.getActiveMetadataForConversation(
    context.conversationId,
    result.note.topic
  );
  return {
    note: result.note,
    highlight: result.highlight,
    metadata,
    content: JSON.stringify({
      ok: true,
      deduplicated: result.deduplicated,
      highlight: result.highlight,
      note: result.note,
      metadata,
    }),
  };
}
