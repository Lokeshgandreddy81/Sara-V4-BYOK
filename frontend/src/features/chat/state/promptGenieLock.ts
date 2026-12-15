import { PROMPT_GENIE_MAX_LOCKED_SEGMENTS } from "@charan-interiors/contracts";

export const PROMPT_GENIE_LOCK_OPEN = "[[lock]]";
export const PROMPT_GENIE_LOCK_CLOSE = "[[/lock]]";

const LOCK_BLOCK_PATTERN = /\[\[lock\]\]([\s\S]*?)\[\[\/lock\]\]/g;

export function extractLockedSegments(draft: string): string[] {
  const segments: string[] = [];
  if (!draft) return segments;
  LOCK_BLOCK_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null = LOCK_BLOCK_PATTERN.exec(draft);
  while (match !== null && segments.length < PROMPT_GENIE_MAX_LOCKED_SEGMENTS) {
    const inner = match[1];
    if (inner && inner.trim().length > 0) {
      segments.push(inner);
    }
    match = LOCK_BLOCK_PATTERN.exec(draft);
  }
  return segments;
}

export function stripLockDelimiters(draft: string): string {
  if (!draft) return "";
  return draft.replace(LOCK_BLOCK_PATTERN, "$1");
}

export function wrapSelectionWithLock(
  draft: string,
  start: number,
  end: number
): { nextDraft: string; selectionStart: number; selectionEnd: number; changed: boolean } {
  const safeStart = Math.max(0, Math.min(start, draft.length));
  const safeEnd = Math.max(safeStart, Math.min(end, draft.length));
  if (safeEnd <= safeStart) {
    return { nextDraft: draft, selectionStart: safeStart, selectionEnd: safeEnd, changed: false };
  }

  const selected = draft.slice(safeStart, safeEnd);
  if (!selected.trim()) {
    return { nextDraft: draft, selectionStart: safeStart, selectionEnd: safeEnd, changed: false };
  }

  // Already wrapped inside [[lock]]...[[/lock]]
  const before = draft.slice(0, safeStart);
  const after = draft.slice(safeEnd);
  if (selected.startsWith(PROMPT_GENIE_LOCK_OPEN) && selected.endsWith(PROMPT_GENIE_LOCK_CLOSE)) {
    return { nextDraft: draft, selectionStart: safeStart, selectionEnd: safeEnd, changed: false };
  }
  if (before.endsWith(PROMPT_GENIE_LOCK_OPEN) && after.startsWith(PROMPT_GENIE_LOCK_CLOSE)) {
    return { nextDraft: draft, selectionStart: safeStart, selectionEnd: safeEnd, changed: false };
  }

  const wrapped = `${PROMPT_GENIE_LOCK_OPEN}${selected}${PROMPT_GENIE_LOCK_CLOSE}`;
  const nextDraft = `${before}${wrapped}${after}`;
  return {
    nextDraft,
    selectionStart: safeStart + PROMPT_GENIE_LOCK_OPEN.length,
    selectionEnd: safeStart + PROMPT_GENIE_LOCK_OPEN.length + selected.length,
    changed: true,
  };
}
