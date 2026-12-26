import type { ChatProgressEvent } from "@charan-interiors/contracts";

/** Often enough to look continuous once the browser paces it, rarely enough to stay cheap. */
const SEND_EVERY_MS = 120;
const MAX_THOUGHT_CHARS = 12_000;
const MAX_RUN_CHARS = 60_000;

export interface ThoughtActivity {
  /** More of the model's reasoning. Starts a thought when none is open. */
  push(delta: string): void;
  /** The model moved on to text or a tool, or its turn ended. */
  end(): void;
}

let lastRunNumber = 0;

/**
 * Sends the model's reasoning to the reader as it is written: one `thought` activity for each
 * uninterrupted stretch of thinking.
 *
 * With `hideText` only the fact and length of the thinking are sent. Study modes need that,
 * because the model works out the answer to the question it is about to ask.
 */
export function createThoughtActivity(params: {
  onProgress?: ((event: ChatProgressEvent) => void) | undefined;
  hideText?: boolean | undefined;
  now?: (() => number) | undefined;
}): ThoughtActivity {
  const now = params.now ?? Date.now;
  lastRunNumber += 1;
  const run = `${now().toString(36)}-${lastRunNumber}`;
  let thoughts = 0;
  let runChars = 0;
  let open: { id: string; startedAt: number; chars: number } | null = null;
  let unsent = "";
  let lastSentAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const emit = (
    thought: NonNullable<typeof open>,
    fields: { status: "active" | "completed"; delta?: string; durationMs?: number }
  ) =>
    params.onProgress?.({
      type: "activity",
      id: thought.id,
      kind: "thought",
      summary: fields.status === "active" ? "Thinking" : "Thought",
      ...fields,
    });

  /** Keeps a half-written word back, so a placeholder for private data is never cut in two. */
  const takeUnsent = (everything: boolean): string => {
    const lastSpace = Math.max(unsent.lastIndexOf(" "), unsent.lastIndexOf("\n"));
    const end = everything || unsent.length - lastSpace > 80 ? unsent.length : lastSpace + 1;
    const ready = unsent.slice(0, end);
    unsent = unsent.slice(end);
    return ready;
  };

  const send = () => {
    clearTimeout(timer);
    timer = undefined;
    if (!open) return;
    const delta = takeUnsent(false);
    if (!delta) return;
    lastSentAt = now();
    emit(open, { status: "active", delta });
  };

  return {
    push(delta) {
      if (!delta || !params.onProgress) return;
      if (!open) {
        // Blank lines on their own are padding, not a thought.
        if (!delta.trim()) return;
        thoughts += 1;
        open = { id: `thought-${run}-${thoughts}`, startedAt: now(), chars: 0 };
        emit(open, { status: "active" });
      }
      if (params.hideText || open.chars >= MAX_THOUGHT_CHARS || runChars >= MAX_RUN_CHARS) return;
      open.chars += delta.length;
      runChars += delta.length;
      unsent += delta;
      const wait = lastSentAt + SEND_EVERY_MS - now();
      if (wait <= 0) send();
      else timer ??= setTimeout(send, wait);
    },
    end() {
      clearTimeout(timer);
      timer = undefined;
      if (!open) return;
      const thought = open;
      open = null;
      const delta = takeUnsent(true);
      emit(thought, {
        status: "completed",
        ...(delta ? { delta } : {}),
        durationMs: Math.max(0, now() - thought.startedAt),
      });
    },
  };
}
