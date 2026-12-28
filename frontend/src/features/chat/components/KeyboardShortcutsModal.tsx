import React, { useEffect } from "react";
import { Keyboard, X } from "lucide-react";

interface KeyboardShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const SHORTCUT_GROUPS: Array<{
  title: string;
  items: Array<{ keys: string[]; label: string }>;
}> = [
  {
    title: "Session & Navigation",
    items: [
      { keys: ["⌘", "K"], label: "Quick switch session" },
      { keys: ["⌘", "N"], label: "Start new session" },
      { keys: ["⌘", "⇧", "S"], label: "Toggle sidebar" },
      { keys: ["⌘", "F"], label: "Find in thread" },
      { keys: ["⌘", "/"], label: "Keyboard shortcuts" },
    ],
  },
  {
    title: "Composer & Model",
    items: [
      { keys: ["↵"], label: "Send message" },
      { keys: ["⇧", "↵"], label: "Insert newline" },
      { keys: ["/"], label: "Slash commands" },
      { keys: ["@"], label: "Mention file or specialist" },
      { keys: ["Esc"], label: "Cancel / close popover" },
    ],
  },
];

const SLASH_COMMAND_SHORTCUTS: ReadonlyArray<{
  command: string;
  description: string;
}> = [
  { command: "/btw", description: "Quick side question" },
  { command: "/goal", description: "Run until goal finishes" },
  { command: "/compact", description: "Summarize context" },
  { command: "/schedule", description: "Recurring or timed prompt" },
  { command: "/browser", description: "Web & browser tasks" },
  { command: "/plan", description: "Plan before executing" },
  { command: "/grill-me", description: "Ask one focused question at a time before planning." },
  { command: "/teamwork", description: "Multi-agent swarm" },
  { command: "/learn", description: "Save reusable guidance" },
  { command: "/boost", description: "Deep thinking & verify" },
  { command: "/model", description: "Switch active model" },
  { command: "/review", description: "Review recent changes" },
  { command: "/diff", description: "Inspect file patches" },
];

export const KeyboardShortcutsModal: React.FC<KeyboardShortcutsModalProps> = ({
  isOpen,
  onClose,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/25 px-4 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        className="flex w-full max-w-[460px] flex-col overflow-hidden rounded-[12px] border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-base,#ffffff)] shadow-[0_18px_48px_-12px_rgba(0,0,0,0.22)]"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-weak,rgba(0,0,0,0.08))] px-4 py-3">
          <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--text-strong,#161616)]">
            <Keyboard size={15} strokeWidth={1.75} className="text-[var(--text-muted,#808080)]" />
            <span>Keyboard shortcuts</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts"
            className="flex h-7 w-7 items-center justify-center rounded-[6px] border-0 bg-transparent text-[var(--text-muted,#808080)] hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-[var(--text-strong,#161616)] cursor-pointer"
          >
            <X size={14} strokeWidth={1.75} />
          </button>
        </div>

        <div className="max-h-[80dvh] overflow-y-auto cool-scrollbar divide-y divide-[var(--border-weak,rgba(0,0,0,0.06))] px-4 py-2">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title} className="py-3">
              <p className="mb-2 text-[11px] font-medium uppercase tracking-[0.04em] text-[var(--text-muted,#808080)]">
                {group.title}
              </p>
              <div className="space-y-2">
                {group.items.map((item) => (
                  <div key={item.label} className="flex items-center justify-between gap-3">
                    <span className="text-[13px] text-[var(--text-weak,#5c5c5c)]">
                      {item.label}
                    </span>
                    <div className="flex items-center gap-1">
                      {item.keys.map((key) => (
                        <kbd
                          key={key}
                          className="inline-flex min-w-[22px] items-center justify-center rounded-[5px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-strong,#161616)]"
                        >
                          {key}
                        </kbd>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}

          <div className="py-3">
            <p className="mb-2 text-[11px] font-medium uppercase tracking-[0.04em] text-[var(--text-muted,#808080)]">
              Slash Commands
            </p>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {SLASH_COMMAND_SHORTCUTS.map((item) => (
                <div
                  key={item.command}
                  className="rounded-[8px] border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-1.5"
                >
                  <div className="font-mono text-[11.5px] font-medium text-[var(--text-strong,#161616)]">
                    {item.command}
                  </div>
                  <div className="mt-0.5 text-[11.5px] leading-[15px] text-[var(--text-weak,#5c5c5c)]">
                    {item.description}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
