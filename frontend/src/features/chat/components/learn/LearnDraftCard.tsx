import React, { useState } from "react";
import { Check, Copy, Loader2, Pencil } from "lucide-react";
import { estimateRuleTokens, type LearnDraftPayload, type LearnTarget } from "./learnParser";

export interface LearnDraftCardProps {
  draft: LearnDraftPayload;
  onSave?: (target: LearnTarget, draft: LearnDraftPayload, ruleText: string) => Promise<void>;
  onOpenTarget?: (target: LearnTarget) => void;
}

const TARGET_META: Record<LearnTarget, { shortLabel: string; hint: string }> = {
  instructions: {
    shortLabel: "Instructions",
    hint: "Always on across chats",
  },
  skill: {
    shortLabel: "Skill",
    hint: "Loaded when relevant",
  },
};

/**
 * Compact editorial capture card for `/learn`:
 * quote-rail rule text directly on the card canvas, quiet top-right Edit/Copy,
 * inline segmented target switcher, and a single crisp `Save` pill.
 */
export const LearnDraftCard: React.FC<LearnDraftCardProps> = ({
  draft,
  onSave,
  onOpenTarget,
}) => {
  const [target, setTarget] = useState<LearnTarget>(draft.recommendedTarget);
  const [ruleText, setRuleText] = useState(draft.rule);
  const [isEditing, setIsEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedTarget, setSavedTarget] = useState<LearnTarget | null>(null);
  const [error, setError] = useState<string | null>(null);

  const tokens = estimateRuleTokens(ruleText);
  const trimmedRule = ruleText.trim();
  const isSavedCurrent = savedTarget === target;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(trimmedRule);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  };

  const handleSave = async () => {
    if (!onSave || !trimmedRule || saving) return;
    setError(null);
    setSaving(true);
    try {
      await onSave(target, draft, trimmedRule);
      setSavedTarget(target);
      setIsEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save guidance.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="region"
      aria-label={`Reusable draft: ${draft.title}`}
      data-testid="learn-draft-card"
      className="mt-2.5 rounded-[16px] border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[color-mix(in_srgb,var(--surface-raised,#f7f8fa)_52%,var(--theme-bg-canvas,#fbfcfe))] px-5 py-4 sm:px-6 sm:py-5"
    >
      {/* Top bar: quiet meta left, Edit / Copy ghost controls right */}
      <div className="mb-2.5 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2 text-[11.5px] text-[var(--text-muted,#666c75)]">
          <span className="font-medium text-[var(--text-weak,#52525b)]">Reusable draft</span>
          <span aria-hidden="true" className="opacity-40">
            ·
          </span>
          <span className="tabular-nums" data-testid="learn-token-estimate">
            ~{tokens} tok
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            data-testid="learn-edit-toggle"
            onClick={() => setIsEditing((prev) => !prev)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-full border-0 bg-transparent px-2 py-0.5 text-[11.5px] font-medium text-[var(--text-muted,#666c75)] transition-colors hover:bg-[color-mix(in_srgb,var(--text-strong,#161616)_6%,transparent)] hover:text-[var(--text-strong,#161616)]"
          >
            <Pencil size={11} strokeWidth={1.9} aria-hidden="true" />
            <span>{isEditing ? "Done" : "Edit"}</span>
          </button>
          <button
            type="button"
            data-testid="learn-copy-button"
            onClick={() => void handleCopy()}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-full border-0 bg-transparent px-2 py-0.5 text-[11.5px] font-medium transition-colors hover:bg-[color-mix(in_srgb,var(--text-strong,#161616)_6%,transparent)] ${
              copied
                ? "text-[var(--sara-emerald-text,#047857)]"
                : "text-[var(--text-muted,#666c75)] hover:text-[var(--text-strong,#161616)]"
            }`}
          >
            {copied ? (
              <>
                <Check size={11.5} strokeWidth={2.3} aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy size={11} strokeWidth={1.9} aria-hidden="true" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Title + context line */}
      <h3 className="m-0 font-serif text-[20px] font-medium leading-[1.28] tracking-[-0.015em] text-[var(--text-strong,#161616)]">
        {draft.title}
      </h3>
      {draft.summary && (
        <p className="m-0 mt-1 text-[12.5px] leading-[1.48] text-[var(--text-muted,#666c75)]">
          {draft.summary}
        </p>
      )}

      {/* Editorial quote-rail rule directly on the card canvas */}
      <div className="mt-4">
        {isEditing ? (
          <textarea
            value={ruleText}
            onChange={(e) => {
              setRuleText(e.target.value);
              if (savedTarget) setSavedTarget(null);
            }}
            rows={4}
            aria-label="Edit reusable rule"
            data-testid="learn-rule-editor"
            className="w-full resize-y rounded-[10px] border border-[color-mix(in_srgb,var(--text-strong,#161616)_16%,transparent)] bg-[var(--surface-base,#ffffff)] px-3.5 py-2.5 text-[13.5px] leading-[1.58] text-[var(--text-strong,#161616)] outline-none focus:border-[var(--theme-focus-ring,#3b5cf6)]"
          />
        ) : (
          <blockquote
            data-testid="learn-rule-preview"
            className="m-0 whitespace-pre-wrap border-l-2 border-[color-mix(in_srgb,var(--text-strong,#161616)_22%,transparent)] py-0.5 pl-4 text-[13.5px] leading-[1.58] text-[var(--text-strong,#161616)]"
          >
            {ruleText}
          </blockquote>
        )}
      </div>

      {error && (
        <p role="alert" className="m-0 mt-3 text-[12px] text-[var(--sara-rose-text,#be123c)]">
          {error}
        </p>
      )}

      {/* Single compact footer: segmented target switcher + hint left, Save pill right */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div
            role="radiogroup"
            aria-label="Where to save"
            className="inline-flex items-center rounded-full bg-[color-mix(in_srgb,var(--text-strong,#161616)_6%,transparent)] p-[3px]"
          >
            {(["instructions", "skill"] as const).map((id) => {
              const isSelected = target === id;
              const isRec = draft.recommendedTarget === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  data-testid={`learn-target-${id}`}
                  onClick={() => {
                    setTarget(id);
                    setError(null);
                  }}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border-0 px-3 py-1 text-[11.5px] font-medium transition-all ${
                    isSelected
                      ? "bg-[var(--surface-base,#ffffff)] text-[var(--text-strong,#161616)] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                      : "bg-transparent text-[var(--text-muted,#666c75)] hover:text-[var(--text-strong,#161616)]"
                  }`}
                >
                  {isRec && (
                    <span
                      title="Recommended target"
                      className="size-[5px] rounded-full bg-[var(--sara-emerald-text,#059669)]"
                      aria-hidden="true"
                    />
                  )}
                  <span>{TARGET_META[id].shortLabel}</span>
                </button>
              );
            })}
          </div>

          <span className="text-[11.5px] text-[var(--text-muted,#666c75)]">
            {savedTarget && onOpenTarget ? (
              <button
                type="button"
                onClick={() => onOpenTarget(savedTarget)}
                className="cursor-pointer border-0 bg-transparent p-0 text-[11.5px] font-medium text-[var(--text-weak,#52525b)] underline underline-offset-2 transition-colors hover:text-[var(--text-strong,#161616)]"
              >
                Open {savedTarget === "instructions" ? "instructions" : "skills"}
              </button>
            ) : (
              TARGET_META[target].hint
            )}
          </span>
        </div>

        <button
          type="button"
          disabled={!onSave || !trimmedRule || saving || isSavedCurrent}
          data-testid="learn-save-button"
          onClick={() => void handleSave()}
          className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full border-0 px-4 py-1.5 text-[12px] font-medium transition-all disabled:cursor-default ${
            isSavedCurrent
              ? "bg-[var(--sara-emerald-bg,rgba(16,185,129,0.14))] text-[var(--sara-emerald-text,#047857)]"
              : "bg-[var(--text-strong,#161616)] text-[var(--surface-base,#ffffff)] hover:opacity-88 disabled:opacity-45"
          }`}
        >
          {saving ? (
            <>
              <Loader2 size={12.5} className="animate-spin" aria-hidden="true" />
              <span>Saving…</span>
            </>
          ) : isSavedCurrent ? (
            <>
              <Check size={12.5} strokeWidth={2.3} aria-hidden="true" />
              <span>Saved</span>
            </>
          ) : (
            <span>Save</span>
          )}
        </button>
      </div>
    </div>
  );
};
