import React, { useState } from "react";

// Histories open on the newest full page. The roster stays in launch order.
export function useSwarmHistory<T>(
  scope: string,
  label: string,
  items: readonly T[],
  size: number,
  newestFirst = true
) {
  const [selection, setSelection] = useState({ scope, index: 0 });
  const pages = Math.max(1, Math.ceil(items.length / size));
  const index = selection.scope === scope ? Math.min(selection.index, pages - 1) : 0;
  const end = newestFirst
    ? items.length - index * size
    : Math.min(items.length, (index + 1) * size);
  const start = newestFirst ? Math.max(0, end - size) : index * size;
  const buttonClass =
    "rounded-full px-2.5 py-1 text-[12px] font-medium text-neutral-700 hover:bg-neutral-100 disabled:opacity-40 disabled:hover:bg-transparent";
  return {
    items: items.slice(start, end),
    controls:
      pages > 1 ? (
        <nav
          aria-label={label}
          className="mt-2 flex flex-wrap items-center justify-between gap-1 border-t border-neutral-100 pt-1"
        >
          <button
            type="button"
            className={buttonClass}
            disabled={index === 0}
            onClick={() => setSelection({ scope, index: index - 1 })}
          >
            {newestFirst ? "Newer" : "Previous"}
          </button>
          <span aria-live="polite" className="text-[12px] tabular-nums text-neutral-500">
            {start + 1}–{end} of {items.length}
          </span>
          <button
            type="button"
            className={buttonClass}
            disabled={index === pages - 1}
            onClick={() => setSelection({ scope, index: index + 1 })}
          >
            {newestFirst ? "Older" : "Next"}
          </button>
        </nav>
      ) : null,
  };
}
