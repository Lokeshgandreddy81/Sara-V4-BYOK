import React from "react";
import { Check, AlertCircle, Info, X } from "lucide-react";

export interface ChatToastItem {
  id: string;
  tone: "success" | "error" | "info";
  message: string;
}

interface ChatToastStackProps {
  toasts: ChatToastItem[];
  onDismiss: (id: string) => void;
}

export const ChatToastStack: React.FC<ChatToastStackProps> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      className="pointer-events-none fixed bottom-4 right-4 z-[140] flex max-w-[340px] flex-col gap-2"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          className={`pointer-events-auto flex items-center gap-2 rounded-[8px] border px-3 py-2 text-[12.5px] font-medium shadow-[0_8px_24px_-6px_rgba(0,0,0,0.16)] ${
            toast.tone === "error"
              ? "border-red-200 bg-red-50 text-red-700"
              : "border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-base,#ffffff)] text-[var(--text-strong,#161616)]"
          }`}
        >
          {toast.tone === "success" ? (
            <Check size={14} strokeWidth={2} className="shrink-0 text-emerald-700" />
          ) : toast.tone === "error" ? (
            <AlertCircle size={14} strokeWidth={2} className="shrink-0 text-red-700" />
          ) : (
            <Info size={14} strokeWidth={2} className="shrink-0 text-[var(--text-muted,#808080)]" />
          )}
          <span className="min-w-0 flex-1 truncate">{toast.message}</span>
          <button
            type="button"
            onClick={() => onDismiss(toast.id)}
            aria-label="Dismiss notification"
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded border-0 bg-transparent text-[var(--text-muted,#808080)] hover:text-[var(--text-strong,#161616)] cursor-pointer"
          >
            <X size={12} strokeWidth={1.75} />
          </button>
        </div>
      ))}
    </div>
  );
};
