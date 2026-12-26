/** Said in place of what couldn't be loaded, so that it doesn't look empty. */
export function LoadFailed({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="text-[12.5px] leading-5 text-[var(--text-weak,#5c5c5c)]">
      <p className="m-0">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-2 cursor-pointer rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-3 py-1 text-[12px] font-medium text-[var(--text-strong,#161616)] hover:bg-[var(--surface-inset,#f2f2f2)]"
      >
        Try again
      </button>
    </div>
  );
}
