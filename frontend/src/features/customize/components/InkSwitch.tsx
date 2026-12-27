import React from "react";

interface InkSwitchProps {
  checked: boolean;
  onToggle: () => void;
  label: string;
  disabled?: boolean;
}

export const InkSwitch: React.FC<InkSwitchProps> = ({ checked, onToggle, label, disabled }) => (
  // Buttons grow to 46px on phones (index.css), so the track is a span inside the touch target.
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    disabled={disabled}
    onClick={onToggle}
    className="inline-flex shrink-0 items-center justify-end rounded-full border-0 bg-transparent p-0 cursor-pointer disabled:opacity-50"
  >
    <span
      aria-hidden="true"
      className={`inline-flex h-[22px] w-[40px] items-center rounded-full transition-colors ${
        checked ? "bg-[var(--text-strong)]" : "bg-[var(--border-weak)]"
      }`}
    >
      <span
        className={`inline-block h-[18px] w-[18px] rounded-full bg-[var(--surface-base)] shadow-xs transition-transform ${
          checked ? "translate-x-[20px]" : "translate-x-[2px]"
        }`}
      />
    </span>
  </button>
);
