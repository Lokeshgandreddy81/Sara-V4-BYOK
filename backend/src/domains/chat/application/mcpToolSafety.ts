import type { McpToolBinding } from "./subagentExternalAdapters.js";

/** What the name of a tool that only reads begins with. */
const READING = new Set(
  "browse count describe fetch find get inspect list lookup read retrieve search show view".split(
    " "
  )
);
/** Words that stand for a change wherever they are, as in `get_or_create_customer`. */
const WRITING = new Set(
  "add append cancel clear create delete drop edit insert modify publish remove rename replace reset send set update upload upsert write".split(
    " "
  )
);

/** `createJiraIssue` and `create_jira_issue` have the same words. */
const wordsOf = (name: string): string[] =>
  name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/** The words of a tool's name without the name of its service, which some put in front. */
function ownWords(server: string, tool: string): string[] {
  const words = wordsOf(tool);
  for (const service of [wordsOf(server), [wordsOf(server).join("")]]) {
    if (service[0] && service.every((word, index) => words[index] === word)) {
      return words.slice(service.length);
    }
  }
  return words;
}

/**
 * Whether a connector tool is known to only read, so that it may run while nobody is asked. When
 * its server says nothing about that, the name has to begin with a word for reading.
 */
export function isReadingTool({
  origin,
  isReadOnly,
}: Pick<McpToolBinding, "origin" | "isReadOnly">): boolean {
  if (!origin || isReadOnly === false) return false;
  const [verb = "", ...others] = ownWords(origin.server, origin.tool);
  if (WRITING.has(verb)) return false;
  return isReadOnly || (READING.has(verb) && !others.some((word) => WRITING.has(word)));
}
