import React, { useEffect } from "react";
import { Check, ChevronDown, LoaderCircle, Lock, Settings2, X } from "lucide-react";
import { SaraLogoMark } from "../../benchmarks/publicApi";
import type { PromptGenieCustomPreset, PromptGeniePresetId } from "@charan-interiors/contracts";
import { formatPresetPreviewSnippet } from "../state/promptGenieMarkdownImport";
import type { DraftLintQuickFix, DraftLintResult } from "../state/promptGenieLint";

export interface BuiltInPromptGeniePresetOption {
  id: Exclude<PromptGeniePresetId, "custom">;
  label: string;
  description: string;
}

export const BUILTIN_PROMPT_GENIE_PRESETS: readonly BuiltInPromptGeniePresetOption[] = [
  {
    id: "balanced",
    label: "Balanced",
    description: "Clear goal, key context, and crisp output structure",
  },
  {
    id: "structured",
    label: "Structured",
    description: "Explicit objective, constraints, and section headings",
  },
  {
    id: "concise",
    label: "Concise",
    description: "Tight, high-signal prompt with zero filler",
  },
  {
    id: "code_spec",
    label: "Code Spec",
    description: "Engineering spec with files, edge cases, and tests",
  },
  {
    id: "swarm_ready",
    label: "Swarm Ready",
    description: "Parallel workstreams and handoff criteria for agents",
  },
];

export function resolvePromptGeniePresetLabel(
  presetId: PromptGeniePresetId,
  customPresetId: string | null,
  customPresets: readonly PromptGenieCustomPreset[]
): string {
  if (presetId === "custom" && customPresetId) {
    const match = customPresets.find((preset) => preset.id === customPresetId);
    if (match) return match.name;
  }
  const builtIn = BUILTIN_PROMPT_GENIE_PRESETS.find((preset) => preset.id === presetId);
  return builtIn?.label ?? "Balanced";
}

export interface PromptGenieControlProps {
  hasDraft: boolean;
  isUpgrading: boolean;
  activePresetId: PromptGeniePresetId;
  activeCustomPresetId: string | null;
  customPresets: readonly PromptGenieCustomPreset[];
  oneOffInstruction: string;
  includeAttachedContext?: boolean;
  attachedContextCount?: number;
  swarmContextActive?: boolean;
  activeTeamLabel?: string | null;
  lintResult?: DraftLintResult | null;
  lintDismissed?: boolean;
  lockedSegmentCount?: number;
  isMenuOpen: boolean;
  menuDirection: "up" | "down";
  menuRef: React.RefObject<HTMLDivElement | null>;
  onTriggerUpgrade: () => void;
  onCancelUpgrade: () => void;
  onToggleMenu: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onCloseMenu?: () => void;
  onSelectPreset: (presetId: PromptGeniePresetId, customPresetId?: string | null) => void;
  onChangeOneOffInstruction: (value: string) => void;
  onToggleIncludeAttachedContext?: (include: boolean) => void;
  onApplyLintFix?: (fix: DraftLintQuickFix) => void;
  onDismissLint?: () => void;
  onLockSelection?: () => void;
  onUpgradeWithCurrentOptions: () => void;
  onOpenSettings?: () => void;
}

export const PromptGenieControl: React.FC<PromptGenieControlProps> = ({
  hasDraft,
  isUpgrading,
  activePresetId,
  activeCustomPresetId,
  customPresets,
  oneOffInstruction,
  includeAttachedContext = true,
  attachedContextCount = 0,
  swarmContextActive = false,
  activeTeamLabel = null,
  lintResult = null,
  lintDismissed = false,
  lockedSegmentCount = 0,
  isMenuOpen,
  menuDirection,
  menuRef,
  onTriggerUpgrade,
  onCancelUpgrade,
  onToggleMenu,
  onCloseMenu,
  onSelectPreset,
  onChangeOneOffInstruction,
  onToggleIncludeAttachedContext,
  onApplyLintFix,
  onDismissLint,
  onLockSelection,
  onUpgradeWithCurrentOptions,
  onOpenSettings,
}) => {
  // Capture-phase Escape prevents leaking to useInThreadFind or exiting ChatWindow to /.
  useEffect(() => {
    if (!isMenuOpen || !onCloseMenu) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      event.stopPropagation();
      onCloseMenu();
    };
    window.addEventListener("keydown", handleEscape, true);
    return () => window.removeEventListener("keydown", handleEscape, true);
  }, [isMenuOpen, onCloseMenu]);

  const activeLabel = resolvePromptGeniePresetLabel(
    activePresetId,
    activeCustomPresetId,
    customPresets
  );
  const canUpgrade = hasDraft && !isUpgrading;
  const showLintSignal =
    !lintDismissed &&
    !isUpgrading &&
    lintResult?.status === "needs_clarity" &&
    lintResult.issues.length > 0;

  if (!hasDraft && !isUpgrading && !isMenuOpen) {
    return null;
  }

  return (
    <div className="relative shrink-0 inline-flex items-center" ref={menuRef}>
      <div
        className={`inline-flex h-[28px] items-center rounded-full border-0 transition-colors ${
          isUpgrading || isMenuOpen
            ? "bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-strong,#161616)]"
            : "bg-transparent text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)]"
        }`}
      >
        <button
          type="button"
          data-testid="chat-prompt-genie-trigger"
          disabled={!hasDraft && !isUpgrading}
          aria-busy={isUpgrading}
          aria-label={isUpgrading ? "Cancel prompt refine" : `Refine prompt (${activeLabel}, ⌘⇧U)`}
          title={
            isUpgrading
              ? "Refining prompt… Click to cancel"
              : showLintSignal
                ? `${lintResult?.issues[0]?.message ?? "Draft can be clarified"} · Refine (${activeLabel}, ⌘⇧U)`
                : hasDraft
                  ? `Refine · ${activeLabel} (⌘⇧U)`
                  : "Type a draft to refine (⌘⇧U)"
          }
          onClick={(e) => {
            e.stopPropagation();
            if (isUpgrading) {
              onCancelUpgrade();
            } else {
              onTriggerUpgrade();
            }
          }}
          className="relative h-[28px] w-[28px] inline-flex items-center justify-center rounded-l-full border-0 bg-transparent transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
        >
          {isUpgrading ? (
            <LoaderCircle size={13} strokeWidth={2} className="animate-spin shrink-0" />
          ) : (
            <SaraLogoMark size={14} color="currentColor" aria-hidden="true" />
          )}
          {showLintSignal && !isUpgrading && (
            <span
              data-testid="prompt-genie-lint-dot"
              aria-hidden="true"
              className="absolute top-1.5 right-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--text-strong,#161616)]"
            />
          )}
        </button>

        <button
          type="button"
          data-testid="chat-prompt-genie-menu-trigger"
          aria-haspopup="menu"
          aria-expanded={isMenuOpen}
          aria-label="Prompt Refine presets and options"
          title="Prompt Refine presets and one-off tweaks"
          onClick={onToggleMenu}
          className="h-[28px] w-[16px] -ml-1 inline-flex items-center justify-center rounded-r-full border-0 bg-transparent text-[var(--text-muted,#808080)] hover:text-[var(--text-strong,#161616)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
        >
          <ChevronDown size={11} strokeWidth={1.9} aria-hidden="true" />
        </button>
      </div>

      {isMenuOpen && (
        <div
          role="menu"
          data-testid="prompt-genie-menu"
          aria-label="Prompt Refine presets"
          onClick={(e) => e.stopPropagation()}
          className={`absolute right-0 w-72 rounded-[4px] bg-[var(--surface-base,#ffffff)] border-0 shadow-[0_0_0_0.5px_rgba(0,0,0,0.14),0_4px_14px_rgba(0,0,0,0.09)] p-1 z-50 text-[12px] select-none animate-in fade-in zoom-in-95 duration-100 max-md:fixed max-md:left-2 max-md:right-2 max-md:top-auto max-md:w-auto max-md:bottom-[calc(5rem+env(safe-area-inset-bottom))] max-md:mb-0 ${
            menuDirection === "up" ? "bottom-full mb-2" : "top-full mt-2"
          }`}
        >
          <div className="px-2 py-1 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[11px] font-medium uppercase tracking-[0.04em] text-[var(--text-muted,#808080)]">
                Prompt Refine
              </span>
              {swarmContextActive && (
                <span
                  data-testid="prompt-genie-swarm-badge"
                  title={activeTeamLabel ? `Structured for ${activeTeamLabel}` : "Swarm-structured"}
                  className="truncate rounded-[3px] bg-[var(--surface-inset,#f2f2f2)] px-1.5 py-0 text-[10px] font-medium text-[var(--text-strong,#161616)]"
                >
                  Swarm-structured
                </span>
              )}
            </div>
            <kbd className="shrink-0 rounded-[3px] border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-raised,#fafafa)] px-1 py-0 font-mono text-[9.5px] text-[var(--text-muted,#808080)]">
              ⌘⇧U
            </kbd>
          </div>

          <div className="space-y-0.5">
            {BUILTIN_PROMPT_GENIE_PRESETS.map((preset) => {
              const isActive = activePresetId === preset.id && !activeCustomPresetId;
              return (
                <button
                  key={preset.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={isActive}
                  data-testid={`prompt-genie-preset-${preset.id}`}
                  onClick={() => onSelectPreset(preset.id, null)}
                  className={`w-full text-left px-2 py-1.5 rounded-[3px] flex items-start justify-between gap-2 transition-colors cursor-pointer border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))] ${
                    isActive
                      ? "bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-strong,#161616)]"
                      : "text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)]"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-[12px] font-medium text-[var(--text-strong,#161616)]">
                      {preset.label}
                    </div>
                    <div className="text-[11px] text-[var(--text-weak,#5c5c5c)] leading-[15px]">
                      {preset.description}
                    </div>
                  </div>
                  {isActive && (
                    <Check
                      size={13}
                      strokeWidth={2}
                      className="shrink-0 mt-0.5 text-[var(--text-strong,#161616)]"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>

          {customPresets.length > 0 && (
            <>
              <div
                className="my-1 border-t border-[var(--border-weak,rgba(0,0,0,0.08))]"
                role="separator"
              />
              <div className="px-2 py-0.5 text-[10.5px] font-medium uppercase tracking-[0.04em] text-[var(--text-muted,#808080)]">
                Your Presets
              </div>
              <div className="space-y-0.5 max-h-32 overflow-y-auto">
                {customPresets.map((preset) => {
                  const isActive =
                    activePresetId === "custom" && activeCustomPresetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={isActive}
                      data-testid={`prompt-genie-custom-preset-${preset.id}`}
                      onClick={() => onSelectPreset("custom", preset.id)}
                      className={`w-full text-left px-2 py-1.5 rounded-[3px] flex items-start justify-between gap-2 transition-colors cursor-pointer border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))] ${
                        isActive
                          ? "bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-strong,#161616)]"
                          : "text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)]"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-[12px] font-medium text-[var(--text-strong,#161616)] truncate">
                          {preset.name}
                        </div>
                        <div className="text-[11px] text-[var(--text-weak,#5c5c5c)] leading-[15px] truncate">
                          {formatPresetPreviewSnippet(
                            preset.description,
                            preset.instruction,
                            preset.name
                          )}
                        </div>
                      </div>
                      {isActive && (
                        <Check
                          size={13}
                          strokeWidth={2}
                          className="shrink-0 mt-0.5 text-[var(--text-strong,#161616)]"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {showLintSignal && lintResult && (
            <>
              <div
                className="my-1.5 border-t border-[var(--border-weak,rgba(0,0,0,0.08))]"
                role="separator"
              />
              <div data-testid="prompt-genie-lint-panel" className="px-2 py-1 space-y-1.5">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-[10.5px] font-medium uppercase tracking-[0.04em] text-amber-700">
                    Pre-flight check
                  </span>
                  {onDismissLint && (
                    <button
                      type="button"
                      data-testid="prompt-genie-lint-dismiss"
                      aria-label="Dismiss pre-flight hint"
                      onClick={onDismissLint}
                      className="inline-flex h-4 w-4 items-center justify-center rounded-[3px] border-0 bg-transparent text-[var(--text-muted,#808080)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] cursor-pointer"
                    >
                      <X size={11} strokeWidth={2} />
                    </button>
                  )}
                </div>
                <p className="text-[11px] leading-[15px] text-[var(--text-weak,#5c5c5c)]">
                  {lintResult.issues[0]?.message}
                </p>
                {onApplyLintFix && lintResult.quickFixes.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {lintResult.quickFixes.map((fix) => (
                      <button
                        key={fix.id}
                        type="button"
                        data-testid={`prompt-genie-lint-fix-${fix.id}`}
                        title={fix.summary}
                        onClick={() => onApplyLintFix(fix)}
                        className="inline-flex h-6 items-center rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-2 text-[10.5px] font-medium text-[var(--text-strong,#161616)] hover:bg-[var(--surface-inset,#f2f2f2)] transition-colors cursor-pointer"
                      >
                        {fix.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          <div
            className="my-1.5 border-t border-[var(--border-weak,rgba(0,0,0,0.08))]"
            role="separator"
          />

          <div className="px-1.5 pb-1 space-y-1.5">
            {onToggleIncludeAttachedContext && (
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={includeAttachedContext}
                data-testid="prompt-genie-context-toggle"
                onClick={() => onToggleIncludeAttachedContext(!includeAttachedContext)}
                className="w-full flex items-center justify-between gap-2 rounded-[3px] border-0 bg-transparent px-1.5 py-1 text-left text-[11.5px] text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <span
                    aria-hidden="true"
                    className={`inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] border transition-colors ${
                      includeAttachedContext
                        ? "border-neutral-900 bg-neutral-900 text-white"
                        : "border-[var(--border-weak,rgba(0,0,0,0.25))] bg-white text-transparent"
                    }`}
                  >
                    <Check size={10} strokeWidth={2.5} />
                  </span>
                  <span className="truncate">Include attached context</span>
                </span>
                {attachedContextCount > 0 && (
                  <span className="shrink-0 rounded-[3px] bg-[var(--surface-inset,#f2f2f2)] px-1.5 py-0 text-[10px] font-medium tabular-nums text-[var(--text-weak,#5c5c5c)]">
                    {attachedContextCount}
                  </span>
                )}
              </button>
            )}

            {(onLockSelection || lockedSegmentCount > 0) && (
              <div className="flex items-center justify-between gap-2 px-1.5 py-0.5">
                {onLockSelection ? (
                  <button
                    type="button"
                    data-testid="prompt-genie-lock-selection"
                    onClick={onLockSelection}
                    title="Wrap selected draft text in [[lock]]...[[/lock]] so Prompt Refine preserves it byte-for-byte"
                    className="inline-flex items-center gap-1.5 rounded-[3px] border-0 bg-transparent px-1 py-0.5 text-[11px] font-medium text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] transition-colors cursor-pointer"
                  >
                    <Lock size={11} strokeWidth={2} aria-hidden="true" />
                    <span>Lock selection</span>
                  </button>
                ) : (
                  <span />
                )}
                {lockedSegmentCount > 0 && (
                  <span
                    data-testid="prompt-genie-locked-badge"
                    className="inline-flex items-center gap-1 rounded-[3px] bg-[var(--surface-inset,#f2f2f2)] px-1.5 py-0 text-[10px] font-medium tabular-nums text-[var(--text-strong,#161616)]"
                  >
                    <Lock size={9.5} strokeWidth={2.2} aria-hidden="true" />
                    <span>Locked ({lockedSegmentCount})</span>
                  </span>
                )}
              </div>
            )}

            <label className="block">
              <span className="sr-only">One-off upgrade instruction</span>
              <input
                type="text"
                data-testid="prompt-genie-tweak-input"
                value={oneOffInstruction}
                maxLength={400}
                onChange={(e) => onChangeOneOffInstruction(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    e.stopPropagation();
                    if (canUpgrade) onUpgradeWithCurrentOptions();
                  }
                }}
                placeholder="One-off tweak (e.g. ask 3 clarifying Qs)…"
                className="w-full rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-raised,#fafafa)] px-2 py-1 text-[11.5px] text-[var(--text-strong,#161616)] placeholder:text-[var(--text-muted,#808080)] focus:bg-[var(--surface-base,#ffffff)] focus:outline-none focus:ring-1 focus:ring-neutral-400"
              />
            </label>

            <div className="flex items-center justify-between gap-1.5">
              {onOpenSettings ? (
                <button
                  type="button"
                  data-testid="prompt-genie-open-settings"
                  onClick={() => onOpenSettings()}
                  className="inline-flex items-center gap-1 rounded-[3px] border-0 bg-transparent px-1.5 py-1 text-[11.5px] font-medium text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] transition-colors cursor-pointer"
                >
                  <Settings2 size={12} strokeWidth={1.75} aria-hidden="true" />
                  <span>Customize Refine…</span>
                </button>
              ) : (
                <span />
              )}

              <button
                type="button"
                data-testid="prompt-genie-popover-upgrade"
                disabled={!canUpgrade}
                onClick={() => onUpgradeWithCurrentOptions()}
                className="inline-flex items-center rounded-[4px] border-0 bg-neutral-900 px-2.5 py-1 text-[11.5px] font-medium text-white hover:bg-neutral-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <span>Upgrade</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
