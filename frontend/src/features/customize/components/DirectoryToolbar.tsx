import React from "react";

/**
 * Filter pills and result count shared by the Connectors and Plugins directories, aligned with the
 * centered directory column. Search lives in the Customize page's top bar.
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
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 pb-1">
      <div className="-mx-1 flex min-w-0 flex-1 items-center gap-1 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none] sm:flex-wrap sm:overflow-visible [&::-webkit-scrollbar]:hidden">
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

      <span className="shrink-0 whitespace-nowrap text-[11.5px] tabular-nums text-neutral-500">
        {count}
      </span>
    </div>
  );
}
