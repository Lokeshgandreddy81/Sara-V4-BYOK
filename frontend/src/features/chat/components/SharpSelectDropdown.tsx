import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

export interface SharpSelectOption {
  value: string;
  label: string;
}

export interface SharpSelectDropdownProps {
  value: string;
  options: SharpSelectOption[];
  onChange: (value: string) => void;
  ariaLabel: string;
  testId: string;
  size?: "sm" | "md";
  className?: string;
}

/**
 * Custom sharp-edged select menu that matches Sara's workspace styling and avoids native OS blue highlights.
 */
export const SharpSelectDropdown: React.FC<SharpSelectDropdownProps> = ({
  value,
  options,
  onChange,
  ariaLabel,
  testId,
  size = "md",
  className = "",
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        event.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [open]);

  const activeLabel = options.find((opt) => opt.value === value)?.label ?? options[0]?.label ?? "";
  const buttonSizing = size === "sm" ? "h-7 px-2 text-[11px]" : "h-8 px-2 text-[12px]";
  const optionSizing = size === "sm" ? "py-1 text-[11px]" : "py-1.5 text-[12px]";

  return (
    <div
      ref={rootRef}
      className={`relative ${size === "sm" ? "min-w-[160px]" : "mt-1"} ${className}`}
    >
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        data-testid={testId}
        onClick={() => setOpen((prev) => !prev)}
        className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] text-left text-[var(--text-strong,#161616)] hover:border-neutral-400 focus:border-neutral-900 focus:outline-none ${buttonSizing}`}
      >
        <span className="truncate">{activeLabel}</span>
        <ChevronDown
          size={12}
          strokeWidth={1.8}
          aria-hidden="true"
          className={`shrink-0 text-[var(--text-muted,#808080)] transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>
      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className="absolute left-0 right-0 top-[calc(100%+4px)] z-50 max-h-56 overflow-y-auto rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-base,#ffffff)] p-1 shadow-[0_8px_24px_rgba(0,0,0,0.12)]"
        >
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value || "__empty__"}
                type="button"
                role="option"
                aria-selected={isSelected}
                data-option-value={opt.value}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-[3px] border-0 px-2 text-left transition-colors focus:outline-none ${optionSizing} ${
                  isSelected
                    ? "bg-[var(--surface-inset,#f2f2f2)] font-medium text-[var(--text-strong,#161616)]"
                    : "bg-transparent text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)]"
                }`}
              >
                <span className="truncate">{opt.label}</span>
                {isSelected && (
                  <Check
                    size={12}
                    strokeWidth={2}
                    aria-hidden="true"
                    className="shrink-0 text-[var(--text-strong,#161616)]"
                  />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
