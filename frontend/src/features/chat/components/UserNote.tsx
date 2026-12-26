/** Something the user said while Sara was working, inside the answer it was part of. */
export function UserNote({ text, isWaiting = false }: { text: string; isWaiting?: boolean }) {
  return (
    <div
      data-testid="chat-user-note"
      data-state={isWaiting ? "waiting" : "read"}
      className="my-4 ml-auto flex w-fit max-w-[min(82%,64ch)] flex-col items-end gap-1"
    >
      <span className="sr-only">You said:</span>
      <div className="max-h-64 max-w-full overflow-y-auto whitespace-pre-wrap break-words rounded-[8px] border border-[var(--border-weak,rgba(0,0,0,0.06))] bg-[var(--surface-inset,#f2f2f2)] px-3.5 py-2.5 text-[14px] leading-[1.55] text-[var(--text-strong,#161616)]">
        {text}
      </div>
      {isWaiting && (
        <div role="status" className="text-[12px] leading-4 text-[var(--text-muted,#808080)]">
          Sara will read this after the current step
        </div>
      )}
    </div>
  );
}
