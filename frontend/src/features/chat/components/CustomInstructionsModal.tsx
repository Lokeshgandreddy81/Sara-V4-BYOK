import React from "react";
import { createPortal } from "react-dom";
import { AlertCircle, Check, LoaderCircle, X } from "lucide-react";
import { MAX_CUSTOM_INSTRUCTIONS_LENGTH } from "@charan-interiors/contracts";
import { fetchChatPreferences, saveChatPreferences } from "../services/chatPreferencesApi";
import { useModalFocusTrap } from "../hooks/useModalFocusTrap";

export interface CustomInstructionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId?: string;
}

export const CustomInstructionsModal: React.FC<CustomInstructionsModalProps> = ({
  isOpen,
  onClose,
  userId,
}) => {
  const [value, setValue] = React.useState("");
  const [savedValue, setSavedValue] = React.useState("");
  const [isLoading, setIsLoading] = React.useState(false);
  const [isSaving, setIsSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [justSaved, setJustSaved] = React.useState(false);
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);
  const dialogRef = React.useRef<HTMLDivElement>(null);
  const savedTimerRef = React.useRef<number | null>(null);
  useModalFocusTrap(isOpen, dialogRef, onClose);
  const currentUserIdRef = React.useRef(userId);
  currentUserIdRef.current = userId;

  const hasChanges = value !== savedValue;

  React.useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setIsLoading(true);
    setError(null);
    setJustSaved(false);
    void fetchChatPreferences(userId)
      .then((preferences) => {
        if (cancelled || currentUserIdRef.current !== userId) return;
        setValue(preferences.customInstructions);
        setSavedValue(preferences.customInstructions);
      })
      .catch((loadError: unknown) => {
        if (cancelled || currentUserIdRef.current !== userId) return;
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Could not load your custom instructions."
        );
      })
      .finally(() => {
        if (!cancelled && currentUserIdRef.current === userId) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, userId]);

  React.useEffect(() => {
    if (!isOpen) return;
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [isOpen, onClose]);

  React.useEffect(
    () => () => {
      if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
    },
    []
  );

  const handleSave = async () => {
    if (!hasChanges || isSaving || isLoading) return;
    setIsSaving(true);
    setError(null);
    try {
      const saved = await saveChatPreferences(value, userId);
      setValue(saved.customInstructions);
      setSavedValue(saved.customInstructions);
      setJustSaved(true);
      if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
      savedTimerRef.current = window.setTimeout(() => setJustSaved(false), 2400);
    } catch (saveError) {
      setError(
        saveError instanceof Error ? saveError.message : "Could not save your custom instructions."
      );
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  return createPortal(
    <div
      data-chat-surface="opencode"
      className="fixed inset-0 z-[130] flex items-center justify-center bg-neutral-950/40 p-4 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        aria-labelledby="custom-instructions-title"
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-[12px] bg-[var(--surface-base,#ffffff)] shadow-[0_0_0_0.5px_rgba(0,0,0,0.12),0_16px_40px_rgba(0,0,0,0.14)] animate-in zoom-in-95 duration-150"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-4 px-6 pt-6">
          <div className="min-w-0">
            <span className="inline-flex items-center rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--text-weak,#5c5c5c)]">
              Account preference
            </span>
            <h2
              id="custom-instructions-title"
              className="mt-2 font-serif text-[23px] leading-tight tracking-[-0.02em] text-neutral-950"
            >
              Custom instructions
            </h2>
            <p className="mt-1.5 max-w-lg text-[12.5px] leading-5 text-neutral-500">
              Tell Sara how you like to learn. These preferences apply to every chat in this account
              and never override safety, evidence, or tool rules.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close custom instructions"
            className="rounded-[6px] p-2 text-[var(--text-muted,#808080)] transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
          >
            <X size={18} />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          {error && (
            <div
              role="alert"
              className="mb-3 flex items-start gap-2 rounded-[8px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-3.5 py-2.5 text-[12px] leading-5 text-[var(--text-strong,#161616)]"
            >
              <AlertCircle size={14} className="mt-0.5 shrink-0 text-[var(--text-muted,#808080)]" />
              <span>{error}</span>
            </div>
          )}
          <label
            htmlFor="custom-instructions-textarea"
            className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-500"
          >
            How should Sara respond?
          </label>
          <textarea
            id="custom-instructions-textarea"
            ref={textareaRef}
            value={value}
            onChange={(event) => {
              setValue(event.target.value.slice(0, MAX_CUSTOM_INSTRUCTIONS_LENGTH));
              setJustSaved(false);
            }}
            disabled={isLoading}
            rows={8}
            maxLength={MAX_CUSTOM_INSTRUCTIONS_LENGTH}
            placeholder={
              "Examples:\n• Prefer concise answers, then offer a deeper explanation.\n• Use diagrams for system design questions.\n• Call me by my first name, Lokesh."
            }
            className="w-full resize-y rounded-[8px] border-[0.5px] border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-4 py-3 text-[13px] leading-6 text-[var(--text-strong,#161616)] outline-none transition-colors placeholder:text-[var(--text-muted,#808080)] focus:border-black/25 focus:bg-[var(--surface-base,#ffffff)] disabled:opacity-60"
          />
          <div className="mt-2 flex items-center justify-between gap-3 text-[11px] text-neutral-400">
            <span>Saved to your account, not this conversation.</span>
            <span className="shrink-0 tabular-nums">
              {value.length.toLocaleString()} / {MAX_CUSTOM_INSTRUCTIONS_LENGTH.toLocaleString()}
            </span>
          </div>
        </div>

        <footer className="flex items-center justify-between gap-3 border-t border-[var(--border-weak,rgba(0,0,0,0.08))] px-6 py-4">
          <span className="text-[11px] text-[var(--text-muted,#808080)]">
            {isLoading
              ? "Loading your preferences…"
              : justSaved
                ? "Saved."
                : hasChanges
                  ? "Unsaved changes"
                  : "Up to date"}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-[6px] border-0 bg-transparent px-3.5 py-2 text-[12px] font-medium text-[var(--text-weak,#5c5c5c)] transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={!hasChanges || isSaving || isLoading}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-[6px] border-0 bg-[var(--text-strong,#161616)] px-4 py-2 text-[12px] font-medium text-[var(--surface-base,#ffffff)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#808080)] focus-visible:ring-offset-2"
            >
              {isSaving ? (
                <LoaderCircle size={13} className="animate-spin" aria-hidden="true" />
              ) : justSaved ? (
                <Check size={13} aria-hidden="true" />
              ) : null}
              <span>{isSaving ? "Saving…" : justSaved ? "Saved" : "Save instructions"}</span>
            </button>
          </div>
        </footer>
      </div>
    </div>,
    document.body
  );
};
