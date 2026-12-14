import type { SubagentPatchPreviewRecord } from "@charan-interiors/contracts";

const MAX_FILE_COMMENTS = 20;

/**
 * Follow-up sent to the child that produced a patch when the reviewer requests a revision:
 * the note plus the per-file review comments on that version.
 */
export function buildPatchRevisionPrompt(patch: SubagentPatchPreviewRecord, note: string): string {
  const version = patch.version ? ` (version ${patch.version})` : "";
  const fileComments = (patch.comments ?? [])
    .filter((comment) => comment.filePath)
    .slice(-MAX_FILE_COMMENTS)
    .map((comment) => `- ${comment.filePath}: ${comment.body}`);
  return [
    `The reviewer sent your patch${version} back for revision. Update your changes, then finish so a new version can be reviewed.`,
    `Reviewer note: ${note.trim()}`,
    ...(fileComments.length > 0 ? ["File comments:", ...fileComments] : []),
  ].join("\n");
}
