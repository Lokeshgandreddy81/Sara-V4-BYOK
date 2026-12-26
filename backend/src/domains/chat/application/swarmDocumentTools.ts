import {
  createDocumentTools,
  MAX_DOCUMENT_READ_CHARS,
  usableDocuments,
  type ChatDocument,
  type DocumentPageRead,
  type DocumentPassage,
} from "./documentTools.js";
import type { SwarmToolDefinition, SwarmToolExecutionResult } from "./swarmWorkspaceTools.js";

const LIST_LABEL = "attached documents";

function pageText({ pageNumber, text, nextOffset }: DocumentPageRead): string {
  const cut =
    nextOffset === undefined
      ? ""
      : `\n[Cut here. Read on with startPage ${pageNumber}, offset ${nextOffset}.]`;
  return `[Page ${pageNumber}]\n${text}${cut}`;
}

/** `Lease.pdf#page=3-5`, the form in which a document is cited. */
function citationOf(document: string, pages: readonly DocumentPageRead[]): string {
  const first = pages[0]!.pageNumber;
  const last = pages.at(-1)!.pageNumber;
  return `${document}#page=${first}${last > first ? `-${last}` : ""}`;
}

const passageText = ({ document, pageNumber, text }: DocumentPassage) =>
  `[${document}#page=${pageNumber}]\n${text}`;

function activityLabel(toolName: string, { document, query }: Record<string, unknown>): string {
  if (toolName === "search_documents" && typeof query === "string") {
    return `Searching for ${query.slice(0, 72)}`;
  }
  return typeof document === "string"
    ? `Reading ${document.slice(0, 72)}`
    : `Listing ${LIST_LABEL}`;
}

/**
 * The attached documents as Teamwork tools. An assignment quotes only the start of them, so a
 * specialist reads the rest itself.
 */
export function createSwarmDocumentTools(
  documents: readonly ChatDocument[]
): SwarmToolDefinition[] {
  if (usableDocuments(documents).length === 0) return [];
  const { definitions, readPages, search, execute } = createDocumentTools(documents);
  const failed = (name: string, error: string): SwarmToolExecutionResult => ({
    status: "failed",
    sourceLabel: name,
    excerpt: error,
    errorCode: "not_found",
  });
  const run = async (
    name: string,
    input: Record<string, unknown>
  ): Promise<SwarmToolExecutionResult> => {
    if (name === "list_documents") {
      const { content } = (await execute(name, input))!;
      return { status: "ok", sourceLabel: LIST_LABEL, excerpt: content };
    }
    if (name === "search_documents") {
      const found = await search(input);
      return found.error === undefined
        ? {
            status: "ok",
            sourceLabel: LIST_LABEL,
            excerpt: found.passages.map(passageText).join("\n\n") || "No passage has these words.",
          }
        : failed(name, found.error);
    }
    const read = await readPages(input);
    return read.error === undefined
      ? {
          status: "ok",
          sourceLabel: citationOf(read.document, read.pages),
          excerpt: read.pages.map(pageText).join("\n\n"),
        }
      : failed(name, read.error);
  };
  return definitions.map(({ name, description, input_schema }) => ({
    name,
    capabilityId: "workspace_files",
    readOnly: true,
    // The pages limit themselves. This leaves room for the lines between them.
    maxOutputChars: MAX_DOCUMENT_READ_CHARS + 2_000,
    activityLabel: (input) => activityLabel(name, input),
    description,
    inputSchema: input_schema,
    execute: (input) => run(name, input),
  }));
}
