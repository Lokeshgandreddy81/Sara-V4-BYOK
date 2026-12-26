import React, { useEffect, useRef, useState } from "react";
import { CalendarClock, Check, X } from "lucide-react";
import { getProviderChatRequestConfig } from "../../customize/publicApi";
import {
  createScheduledTask,
  ScheduledCredentialRequiredError,
  type TaskFrequency,
} from "../../scheduled";
import { useModalFocusTrap } from "../hooks/useModalFocusTrap";
import { SharpSelectDropdown } from "./SharpSelectDropdown";

interface QuickScheduleModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId?: string | null;
  conversationId?: string | null;
  initialPrompt?: string;
  selectedModel: string;
  onOpenScheduledTab?: () => void;
}

export const QuickScheduleModal: React.FC<QuickScheduleModalProps> = ({
  isOpen,
  onClose,
  userId,
  conversationId = null,
  initialPrompt = "",
  selectedModel,
  onOpenScheduledTab,
}) => {
  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState(initialPrompt);
  const [frequency, setFrequency] = useState<TaskFrequency>("daily");
  const [time, setTime] = useState("09:00");
  const [runInCurrentChat, setRunInCurrentChat] = useState(Boolean(conversationId));
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<"active" | "paused" | null>(null);
  const [error, setError] = useState("");
  // Set when no saved key exists: the task can only be saved paused.
  const [needsSavedKey, setNeedsSavedKey] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocusTrap(isOpen, dialogRef, onClose);

  useEffect(() => {
    if (!isOpen) return;
    setPrompt(initialPrompt);
    const derivedTitle = initialPrompt.trim().slice(0, 48) || "Scheduled chat run";
    setTitle(derivedTitle);
    setSaving(false);
    setSaved(null);
    setError("");
    setNeedsSavedKey(false);
    setRunInCurrentChat(Boolean(conversationId));
  }, [isOpen, initialPrompt, conversationId]);

  if (!isOpen) return null;

  const saveTask = async (isActive: boolean) => {
    if (!userId) {
      setError("Sign in to save a recurring schedule.");
      return;
    }
    const cleanPrompt = prompt.trim();
    const cleanTitle = title.trim() || cleanPrompt.slice(0, 48) || "Scheduled prompt";
    if (!cleanPrompt) {
      setError("Enter a prompt for this scheduled run.");
      return;
    }
    const providerConfig = getProviderChatRequestConfig(selectedModel, userId);
    if (selectedModel === "custom-model" && !providerConfig.customModelFields.customModel) {
      setError("Set a custom model ID in Customize → Providers before scheduling it.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      await createScheduledTask(
        userId,
        {
          title: cleanTitle,
          prompt: cleanPrompt,
          icon: "Clock",
          frequency,
          time,
          timezone,
          ...(frequency === "weekly" ? { dayOfWeek: new Date().getDay() } : {}),
          ...(frequency === "monthly" ? { dayOfMonth: new Date().getDate() } : {}),
          isActive,
          model: selectedModel,
          ...providerConfig.customModelFields,
          effort: "Medium",
          notifications: "Important updates",
          startInNewChat: !(runInCurrentChat && conversationId),
          ...(runInCurrentChat && conversationId ? { conversationId } : {}),
        },
        providerConfig.headers
      );
      setSaved(isActive ? "active" : "paused");
      setNeedsSavedKey(false);
    } catch (err) {
      setNeedsSavedKey(isActive && err instanceof ScheduledCredentialRequiredError);
      setError(err instanceof Error ? err.message : "Could not create scheduled task.");
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void saveTask(true);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-schedule-title"
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/25 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        className="w-full max-w-md rounded-[12px] border-0 bg-[var(--surface-base,#ffffff)] p-5 shadow-[0_0_0_0.5px_rgba(0,0,0,0.12),0_16px_40px_rgba(0,0,0,0.14)] text-[var(--text-strong,#161616)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <CalendarClock size={18} className="text-[var(--text-weak,#5c5c5c)]" />
            <h2
              id="quick-schedule-title"
              className="font-serif text-xl font-medium text-[var(--text-strong,#161616)]"
            >
              Schedule prompt
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close schedule modal"
            className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] text-[var(--text-muted,#808080)] hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-[var(--text-strong,#161616)] border-0 bg-transparent"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3 text-xs">
          <label className="block space-y-1">
            <span className="font-medium text-[var(--text-weak,#5c5c5c)]">Name</span>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Daily architecture digest"
              className="w-full rounded-[6px] border-[0.5px] border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-3 py-2 text-xs text-[var(--text-strong,#161616)] focus:border-black/25 focus:bg-[var(--surface-base,#ffffff)] focus:outline-none"
            />
          </label>
          <label className="block space-y-1">
            <span className="font-medium text-[var(--text-weak,#5c5c5c)]">Prompt</span>
            <textarea
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="What should Sara run automatically?"
              className="w-full resize-none rounded-[6px] border-[0.5px] border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-3 py-2 text-xs text-[var(--text-strong,#161616)] focus:border-black/25 focus:bg-[var(--surface-base,#ffffff)] focus:outline-none"
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <div className="block space-y-1">
              <span className="font-medium text-[var(--text-weak,#5c5c5c)]">Cadence</span>
              <SharpSelectDropdown
                ariaLabel="Cadence"
                testId="quick-schedule-cadence-select"
                value={frequency}
                options={[
                  { value: "daily", label: "Daily" },
                  { value: "weekdays", label: "Weekdays" },
                  { value: "weekly", label: "Weekly" },
                  { value: "monthly", label: "Monthly" },
                ]}
                onChange={(next) => setFrequency(next as TaskFrequency)}
              />
            </div>
            <label className="block space-y-1">
              <span className="font-medium text-[var(--text-weak,#5c5c5c)]">Time</span>
              <input
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className="w-full rounded-[6px] border-[0.5px] border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-2 text-xs text-[var(--text-strong,#161616)] tabular-nums focus:border-black/25 focus:bg-[var(--surface-base,#ffffff)] focus:outline-none"
              />
            </label>
          </div>
          {conversationId && (
            <label className="flex items-center gap-2 text-xs text-[var(--text-weak,#5c5c5c)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={runInCurrentChat}
                onChange={(e) => setRunInCurrentChat(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-[var(--border-weak,rgba(0,0,0,0.2))] accent-[var(--text-strong,#161616)]"
              />
              <span>Post scheduled runs in this conversation</span>
            </label>
          )}
          {error && (
            <p className="text-xs font-medium text-red-700" role="alert">
              {error}
            </p>
          )}
          {saved && (
            <p
              className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700"
              role="status"
            >
              <Check size={13} />
              <span>
                {saved === "paused"
                  ? "Saved paused. Save your key in Customize → Providers, then turn it on in Scheduled."
                  : "Scheduled run created."}
              </span>
            </p>
          )}
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-weak,rgba(0,0,0,0.08))]">
            {onOpenScheduledTab ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenScheduledTab();
                }}
                className="text-xs font-medium text-[var(--text-weak,#5c5c5c)] hover:text-[var(--text-strong,#161616)] border-0 bg-transparent p-0"
              >
                Open Scheduled tab
              </button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-[6px] border-[0.5px] border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-[var(--text-strong,#161616)]"
              >
                Close
              </button>
              {needsSavedKey && !saved && (
                <button
                  type="button"
                  onClick={() => void saveTask(false)}
                  disabled={saving}
                  className="rounded-[6px] border-[0.5px] border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-strong,#161616)] hover:bg-[var(--surface-inset,#f2f2f2)] disabled:opacity-50"
                >
                  Save paused
                </button>
              )}
              <button
                type="submit"
                disabled={saving || Boolean(saved)}
                className="rounded-[6px] bg-[var(--text-strong,#161616)] px-4 py-1.5 text-xs font-medium text-[var(--surface-base,#ffffff)] hover:bg-neutral-800 disabled:opacity-50 border-0"
              >
                {saving
                  ? "Saving…"
                  : saved === "paused"
                    ? "Saved"
                    : saved
                      ? "Scheduled"
                      : "Create schedule"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
