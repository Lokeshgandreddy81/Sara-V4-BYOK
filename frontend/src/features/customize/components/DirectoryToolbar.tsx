import React from "react";
import { Search } from "lucide-react";

/**
 * Search, result count and filter pills shared by the Connectors and Plugins directories, so the
 * two pages line up. The pills scroll sideways on narrow screens instead of wrapping into rows.
 */
export function DirectoryToolbar<Option extends string>({
  searchLabel,
  query,
  onQueryChange,
  options,
  active,
  onSelect,
  count,
}: {
  searchLabel: string;
  query: string;
  onQueryChange: (value: string) => void;
  options: readonly Option[];
  active: Option;
  onSelect: (option: Option) => void;
  count: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center gap-3">
        <label className="relative w-full max-w-xs">
          <Search
            size={13}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder={searchLabel}
            aria-label={searchLabel}
            className="h-9 w-full rounded-lg border-0 bg-neutral-100 pl-8 pr-3 text-[12.5px] text-neutral-800 outline-none"
          />
        </label>
        <span className="ml-auto shrink-0 text-[11.5px] tabular-nums text-neutral-500">
          {count}
        </span>
      </div>
      <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none] sm:flex-wrap sm:overflow-visible [&::-webkit-scrollbar]:hidden">
        {options.map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => onSelect(option)}
            aria-pressed={active === option}
            className={`shrink-0 cursor-pointer whitespace-nowrap rounded-full border-0 px-3 py-1 text-[11.5px] transition-colors ${
              active === option
                ? "bg-neutral-900 font-medium text-white"
                : "text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900"
            }`}
          >
            {option}
          </button>
        ))}
      </div>
    </div>
  );
}
