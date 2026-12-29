import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";

/** The Customize top bar renders an empty element with this id beside its search field. */
export const DIRECTORY_FILTER_SLOT_ID = "customize-directory-filter";

/**
 * The filter for the Connectors directory: a compact dropdown that sits beside
 * the search field in the Customize top bar (rendered there through a portal), so the list
 * itself starts right at the top. Without the slot (tests, other hosts) it renders in place.
 */
export function DirectoryToolbar<Option extends string>({
  options,
  active,
  onSelect,
  count,
}: {
  options: readonly Option[];
  active: Option;
  onSelect: (option: Option) => void;
  count: React.ReactNode;
}) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSlot(document.getElementById(DIRECTORY_FILTER_SLOT_ID));
  }, []);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const filtered = active !== options[0];
  const dropdown = (
    <div ref={root} className="relative shrink-0">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Filter: ${active}`}
        onClick={() => setOpen((value) => !value)}
        className={`inline-flex h-10 max-w-[12rem] cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.1))] px-3 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.2))] sm:h-9 ${
          filtered
            ? "bg-[var(--text-strong,#161616)] text-[var(--surface-base,#ffffff)]"
            : "bg-[var(--surface-base,#ffffff)] text-[var(--text-weak,#525252)] hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)]"
        }`}
      >
        <span className="truncate">{active}</span>
        <ChevronDown size={14} className="shrink-0 opacity-70" />
      </button>
      {open && (
        <div
          role="listbox"
          aria-label="Filter"
          className="absolute right-0 top-full z-40 mt-2 max-h-[70vh] w-60 overflow-y-auto rounded-2xl bg-[var(--surface-base,#ffffff)] p-1.5 text-[13px] text-[var(--text-weak,#5c5c5c)] shadow-[0_16px_40px_-12px_rgba(0,0,0,0.28)] ring-1 ring-[var(--border-weak,rgba(0,0,0,0.12))]"
        >
          <div className="px-2.5 pt-1.5 pb-2 text-[11.5px] tabular-nums text-[var(--text-muted,#808080)]">
            {count}
          </div>
          {options.map((option) => (
            <button
              key={option}
              type="button"
              role="option"
              aria-selected={active === option}
              onClick={() => {
                onSelect(option);
                setOpen(false);
              }}
              className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border-0 bg-transparent px-2.5 py-1.5 text-left text-[12.5px] hover:bg-[var(--surface-inset,#ededed)] ${
                active === option
                  ? "font-medium text-[var(--text-strong,#161616)]"
                  : "text-[var(--text-weak,#525252)]"
              }`}
            >
              <span className="truncate">{option}</span>
              {active === option && <Check size={13} className="shrink-0" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );

  return slot ? createPortal(dropdown, slot) : <div className="flex justify-end">{dropdown}</div>;
}
