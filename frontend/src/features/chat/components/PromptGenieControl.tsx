import React from "react";
import { Check, ChevronDown, LoaderCircle, Settings2 } from "lucide-react";
import type { PromptGenieCustomPreset, PromptGeniePresetId } from "@charan-interiors/contracts";
import { formatPresetPreviewSnippet } from "../state/promptGenieMarkdownImport";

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
  isMenuOpen: boolean;
  menuDirection: "up" | "down";
  menuRef: React.RefObject<HTMLDivElement | null>;
  onTriggerUpgrade: () => void;
  onCancelUpgrade: () => void;
  onToggleMenu: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onSelectPreset: (presetId: PromptGeniePresetId, customPresetId?: string | null) => void;
  onChangeOneOffInstruction: (value: string) => void;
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
  isMenuOpen,
  menuDirection,
  menuRef,
  onTriggerUpgrade,
  onCancelUpgrade,
  onToggleMenu,
  onSelectPreset,
  onChangeOneOffInstruction,
  onUpgradeWithCurrentOptions,
  onOpenSettings,
}) => {
  const activeLabel = resolvePromptGeniePresetLabel(
    activePresetId,
    activeCustomPresetId,
    customPresets
  );
  const canUpgrade = hasDraft && !isUpgrading;

  return (
    <div className="relative shrink-0 inline-flex items-center" ref={menuRef}>
      <div
        className={`inline-flex h-[28px] items-center rounded-[6px] transition-colors ${
          isUpgrading || isMenuOpen
            ? "bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-strong,#161616)]"
            : "text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)]"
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
          className="h-[28px] inline-flex items-center gap-1.5 rounded-l-[6px] pl-2.5 pr-1 text-[12.5px] leading-[20px] font-[440] transition-colors cursor-pointer border-0 bg-transparent disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
        >
          {isUpgrading && (
            <LoaderCircle size={13} strokeWidth={2} className="animate-spin shrink-0" />
          )}
          <span>{isUpgrading ? "Cancel" : "Refine"}</span>
        </button>

        <button
          type="button"
          data-testid="chat-prompt-genie-menu-trigger"
          aria-haspopup="menu"
          aria-expanded={isMenuOpen}
          aria-label="Prompt Refine presets and options"
          title="Prompt Refine presets and one-off tweaks"
          onClick={onToggleMenu}
          className="h-[28px] w-[20px] inline-flex items-center justify-center rounded-r-[6px] border-0 bg-transparent text-[var(--text-muted,#808080)] hover:text-[var(--text-strong,#161616)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
        >
          <ChevronDown size={12} strokeWidth={1.9} aria-hidden="true" />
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
          <div className="px-2 py-1 flex items-center justify-between">
            <span className="text-[11px] font-medium uppercase tracking-[0.04em] text-[var(--text-muted,#808080)]">
              Prompt Refine
            </span>
            <kbd className="rounded-[3px] border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-raised,#fafafa)] px-1 py-0 font-mono text-[9.5px] text-[var(--text-muted,#808080)]">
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

          <div
            className="my-1.5 border-t border-[var(--border-weak,rgba(0,0,0,0.08))]"
            role="separator"
          />

          <div className="px-1.5 pb-1 space-y-1.5">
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
