import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Plus, RotateCcw, Sparkles, Trash2, X } from "lucide-react";
import {
  CURATED_MODEL_IDS,
  getModelMeta,
  PROMPT_GENIE_MAX_CUSTOM_PRESETS,
  PROMPT_GENIE_MAX_TEMPLATE_OVERRIDE_LENGTH,
  type PromptGenieBuiltInPresetId,
  type PromptGenieCustomPreset,
  type PromptGenieDefaultsResponse,
  type PromptGeniePreferences,
} from "@charan-interiors/contracts";
import { BUILTIN_PROMPT_GENIE_PRESETS } from "./PromptGenieControl";
import { fetchPromptGenieDefaults } from "../services/promptGenieApi";

const FALLBACK_DEFAULT_TEMPLATE =
  "Rewrite the user's rough draft into a clear, actionable prompt that preserves intent, adds explicit constraints and output structure, and never invents facts.";

export interface PromptGenieSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  preferences: PromptGeniePreferences;
  onSavePreferences: (next: PromptGeniePreferences) => Promise<void> | void;
}

function createCustomPresetId(name: string, existingIds: Set<string>): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32) || "preset";
  let candidate = base;
  let suffix = 2;
  while (existingIds.has(candidate)) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  return candidate;
}

export const PromptGenieSettingsModal: React.FC<PromptGenieSettingsModalProps> = ({
  isOpen,
  onClose,
  preferences,
  onSavePreferences,
}) => {
  const [defaults, setDefaults] = useState<PromptGenieDefaultsResponse | null>(null);
  const [defaultPresetId, setDefaultPresetId] = useState<PromptGenieBuiltInPresetId>(
    preferences.defaultPresetId === "custom" ? "balanced" : preferences.defaultPresetId
  );
  const [preferredModelId, setPreferredModelId] = useState<string | null>(
    preferences.preferredModelId ?? null
  );
  const [templateDraft, setTemplateDraft] = useState<string>(
    preferences.customSystemTemplate ?? ""
  );
  const [hasCustomTemplate, setHasCustomTemplate] = useState<boolean>(
    Boolean(preferences.customSystemTemplate?.trim())
  );
  const [customPresets, setCustomPresets] = useState<PromptGenieCustomPreset[]>(
    preferences.customPresets
  );

  // Add custom preset form state
  const [isAddingPreset, setIsAddingPreset] = useState(false);
  const [newPresetName, setNewPresetName] = useState("");
  const [newPresetDescription, setNewPresetDescription] = useState("");
  const [newPresetInstruction, setNewPresetInstruction] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Custom BYOK model dropdown state (no native OS <select>)
  const [isModelMenuOpen, setIsModelMenuOpen] = useState(false);
  const modelMenuRef = useRef<HTMLDivElement | null>(null);

  const chatModelOptions = useMemo(() => {
    return CURATED_MODEL_IDS.map((id) => ({ id, meta: getModelMeta(id) })).filter(
      (entry) => entry.meta.isChatModel
    );
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setDefaultPresetId(
      preferences.defaultPresetId === "custom" ? "balanced" : preferences.defaultPresetId
    );
    setPreferredModelId(preferences.preferredModelId ?? null);
    setCustomPresets(preferences.customPresets);
    const hasOverride = Boolean(preferences.customSystemTemplate?.trim());
    setHasCustomTemplate(hasOverride);
    setTemplateDraft(
      hasOverride
        ? (preferences.customSystemTemplate ?? "")
        : (defaults?.defaultTemplate ?? FALLBACK_DEFAULT_TEMPLATE)
    );
    setFormError(null);
    setIsAddingPreset(false);
    setIsModelMenuOpen(false);
  }, [defaults?.defaultTemplate, isOpen, preferences]);

  useEffect(() => {
    if (!isOpen) return;
    const controller = new AbortController();
    void fetchPromptGenieDefaults({ signal: controller.signal })
      .then((res) => {
        setDefaults(res);
        if (!preferences.customSystemTemplate?.trim()) {
          setTemplateDraft(res.defaultTemplate);
        }
      })
      .catch(() => {
        // Fallback template remains active if defaults endpoint is unreachable.
      });
    return () => controller.abort();
  }, [isOpen, preferences.customSystemTemplate]);

  // Capture-phase Escape closes model menu first, then modal.
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      if (isModelMenuOpen) {
        setIsModelMenuOpen(false);
      } else {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [isModelMenuOpen, isOpen, onClose]);

  useEffect(() => {
    if (!isModelMenuOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (modelMenuRef.current && !modelMenuRef.current.contains(event.target as Node)) {
        setIsModelMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [isModelMenuOpen]);

  if (!isOpen) return null;

  const canonicalDefaultTemplate = defaults?.defaultTemplate ?? FALLBACK_DEFAULT_TEMPLATE;

  const handleResetTemplate = () => {
    setHasCustomTemplate(false);
    setTemplateDraft(canonicalDefaultTemplate);
  };

  const handleAddCustomPreset = () => {
    const trimmedName = newPresetName.trim();
    const trimmedInstruction = newPresetInstruction.trim();
    if (!trimmedName || !trimmedInstruction) {
      setFormError("Custom preset requires both a name and an instruction.");
      return;
    }
    if (customPresets.length >= PROMPT_GENIE_MAX_CUSTOM_PRESETS) {
      setFormError(`You can save up to ${PROMPT_GENIE_MAX_CUSTOM_PRESETS} custom presets.`);
      return;
    }
    const existingIds = new Set(customPresets.map((item) => item.id));
    const nextPreset: PromptGenieCustomPreset = {
      id: createCustomPresetId(trimmedName, existingIds),
      name: trimmedName,
      description: newPresetDescription.trim(),
      instruction: trimmedInstruction,
    };
    setCustomPresets((prev) => [...prev, nextPreset]);
    setNewPresetName("");
    setNewPresetDescription("");
    setNewPresetInstruction("");
    setIsAddingPreset(false);
    setFormError(null);
  };

  const handleDeleteCustomPreset = (id: string) => {
    setCustomPresets((prev) => prev.filter((item) => item.id !== id));
  };

  const handleSave = async () => {
    setIsSaving(true);
    setFormError(null);
    try {
      const trimmedTemplate = templateDraft.trim();
      const customSystemTemplate =
        hasCustomTemplate && trimmedTemplate && trimmedTemplate !== canonicalDefaultTemplate.trim()
          ? trimmedTemplate
          : null;
      const selectedModelMeta = preferredModelId ? getModelMeta(preferredModelId) : null;
      const nextPreferences: PromptGeniePreferences = {
        defaultPresetId,
        defaultCustomPresetId: null,
        preferredModelId,
        preferredProviderId: selectedModelMeta?.provider ?? null,
        customSystemTemplate,
        customPresets,
      };
      await onSavePreferences(nextPreferences);
      onClose();
    } catch (error) {
      setFormError(
        error instanceof Error && error.message
          ? error.message
          : "Could not save Prompt Refine settings."
      );
    } finally {
      setIsSaving(false);
    }
  };

  const selectedModelLabel = preferredModelId
    ? getModelMeta(preferredModelId).name
    : "Use active chat model";

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-neutral-950/30 p-3 sm:p-4 backdrop-blur-[1px] animate-in fade-in duration-150"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="prompt-genie-settings-title"
        data-testid="prompt-genie-settings-modal"
        className="w-full max-w-[560px] max-h-[88vh] flex flex-col rounded-[8px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] shadow-[0_12px_36px_rgba(0,0,0,0.14)] overflow-hidden text-[var(--text-strong,#161616)]"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] px-5 py-3.5 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles size={15} strokeWidth={1.85} className="shrink-0 text-neutral-800" />
            <h2
              id="prompt-genie-settings-title"
              className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--text-strong,#161616)] truncate"
            >
              Prompt Refine Settings
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close Prompt Refine settings"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-[4px] border-0 bg-transparent text-[var(--text-muted,#808080)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] transition-colors cursor-pointer"
          >
            <X size={15} strokeWidth={1.9} />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {/* Default Preset */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-[12px] font-medium text-[var(--text-strong,#161616)]">
                Default Preset
              </h3>
              <span className="text-[11px] text-[var(--text-muted,#808080)]">
                Used for 1-click Refine upgrades
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              {BUILTIN_PROMPT_GENIE_PRESETS.map((preset) => {
                const isActive = defaultPresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`prompt-genie-default-preset-${preset.id}`}
                    aria-pressed={isActive}
                    onClick={() => setDefaultPresetId(preset.id)}
                    className={`rounded-[4px] border px-2.5 py-2 text-left transition-colors cursor-pointer ${
                      isActive
                        ? "border-neutral-900 bg-neutral-900 text-white"
                        : "border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-base,#ffffff)] text-[var(--text-strong,#161616)] hover:bg-[var(--surface-raised,#fafafa)]"
                    }`}
                  >
                    <div className="text-[12px] font-medium">{preset.label}</div>
                    <div
                      className={`mt-0.5 text-[10.5px] leading-[14px] line-clamp-2 ${
                        isActive ? "text-neutral-300" : "text-[var(--text-weak,#5c5c5c)]"
                      }`}
                    >
                      {preset.description}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* BYOK Fast-Model Selector */}
          <section className="space-y-1.5">
            <div className="flex items-center justify-between">
              <h3 className="text-[12px] font-medium text-[var(--text-strong,#161616)]">
                Upgrade Model (BYOK)
              </h3>
              <span className="text-[11px] text-[var(--text-muted,#808080)]">
                Uses your connected provider key
              </span>
            </div>
            <div className="relative" ref={modelMenuRef}>
              <button
                type="button"
                data-testid="prompt-genie-model-trigger"
                aria-haspopup="listbox"
                aria-expanded={isModelMenuOpen}
                onClick={() => setIsModelMenuOpen((prev) => !prev)}
                className="w-full flex items-center justify-between gap-2 rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-base,#ffffff)] px-3 py-2 text-[12.5px] text-[var(--text-strong,#161616)] hover:bg-[var(--surface-raised,#fafafa)] transition-colors cursor-pointer"
              >
                <span className="truncate">{selectedModelLabel}</span>
                <ChevronDown size={14} className="shrink-0 text-[var(--text-muted,#808080)]" />
              </button>

              {isModelMenuOpen && (
                <div
                  role="listbox"
                  aria-label="Prompt Refine model"
                  className="absolute left-0 right-0 top-full mt-1 max-h-52 overflow-y-auto rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-base,#ffffff)] p-1 shadow-[0_6px_20px_rgba(0,0,0,0.12)] z-30 space-y-0.5"
                >
                  <button
                    type="button"
                    role="option"
                    aria-selected={preferredModelId === null}
                    onClick={() => {
                      setPreferredModelId(null);
                      setIsModelMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between rounded-[3px] px-2.5 py-1.5 text-left text-[12px] border-0 cursor-pointer ${
                      preferredModelId === null
                        ? "bg-[var(--surface-inset,#f2f2f2)] font-medium text-[var(--text-strong,#161616)]"
                        : "bg-transparent text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)]"
                    }`}
                  >
                    <span>Use active chat model (default)</span>
                    {preferredModelId === null && <Check size={13} strokeWidth={2} />}
                  </button>

                  {chatModelOptions.map(({ id, meta }) => {
                    const isSelected = preferredModelId === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => {
                          setPreferredModelId(id);
                          setIsModelMenuOpen(false);
                        }}
                        className={`w-full flex items-center justify-between gap-2 rounded-[3px] px-2.5 py-1.5 text-left text-[12px] border-0 cursor-pointer ${
                          isSelected
                            ? "bg-[var(--surface-inset,#f2f2f2)] font-medium text-[var(--text-strong,#161616)]"
                            : "bg-transparent text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)]"
                        }`}
                      >
                        <span className="truncate">{meta.name}</span>
                        {isSelected && <Check size={13} strokeWidth={2} className="shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* Sara Default Prompt Template */}
          <section className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <h3 className="text-[12px] font-medium text-[var(--text-strong,#161616)]">
                  System Prompt Template
                </h3>
                {hasCustomTemplate && (
                  <span className="rounded-[3px] bg-[var(--surface-inset,#ededed)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-strong,#161616)]">
                    Customized
                  </span>
                )}
              </div>
              <button
                type="button"
                data-testid="prompt-genie-reset-template"
                onClick={handleResetTemplate}
                className="inline-flex items-center gap-1 rounded-[3px] border-0 bg-transparent px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] transition-colors cursor-pointer"
              >
                <RotateCcw size={11.5} strokeWidth={1.85} />
                <span>Reset to default</span>
              </button>
            </div>
            <textarea
              data-testid="prompt-genie-template-textarea"
              value={templateDraft}
              maxLength={PROMPT_GENIE_MAX_TEMPLATE_OVERRIDE_LENGTH}
              onChange={(e) => {
                setTemplateDraft(e.target.value);
                setHasCustomTemplate(true);
              }}
              rows={5}
              className="w-full rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-raised,#fafafa)] p-2.5 font-mono text-[11.5px] leading-[17px] text-[var(--text-strong,#161616)] focus:bg-[var(--surface-base,#ffffff)] focus:outline-none focus:ring-1 focus:ring-neutral-400 resize-y"
            />
            <div className="flex items-center justify-between text-[10.5px] text-[var(--text-muted,#808080)] tabular-nums">
              <span>Editable Sara meta-prompt used for every upgrade</span>
              <span>
                {templateDraft.length} / {PROMPT_GENIE_MAX_TEMPLATE_OVERRIDE_LENGTH}
              </span>
            </div>
          </section>

          {/* Custom Presets CRUD */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-[12px] font-medium text-[var(--text-strong,#161616)]">
                Custom Presets ({customPresets.length})
              </h3>
              {!isAddingPreset && customPresets.length < PROMPT_GENIE_MAX_CUSTOM_PRESETS && (
                <button
                  type="button"
                  data-testid="prompt-genie-new-preset-button"
                  onClick={() => {
                    setIsAddingPreset(true);
                    setFormError(null);
                  }}
                  className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-2 py-1 text-[11px] font-medium text-[var(--text-strong,#161616)] hover:bg-[var(--surface-raised,#fafafa)] transition-colors cursor-pointer"
                >
                  <Plus size={12} strokeWidth={2} />
                  <span>Add preset</span>
                </button>
              )}
            </div>

            {isAddingPreset && (
              <div className="rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] p-3 space-y-2">
                <input
                  type="text"
                  data-testid="prompt-genie-preset-name-input"
                  value={newPresetName}
                  maxLength={80}
                  onChange={(e) => setNewPresetName(e.target.value)}
                  placeholder="Preset name (e.g. Executive Brief)"
                  className="w-full rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-white px-2.5 py-1.5 text-[12px] text-[var(--text-strong,#161616)] focus:outline-none focus:ring-1 focus:ring-neutral-400"
                />
                <input
                  type="text"
                  value={newPresetDescription}
                  maxLength={240}
                  onChange={(e) => setNewPresetDescription(e.target.value)}
                  placeholder="Short description (optional)"
                  className="w-full rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-white px-2.5 py-1.5 text-[12px] text-[var(--text-strong,#161616)] focus:outline-none focus:ring-1 focus:ring-neutral-400"
                />
                <textarea
                  data-testid="prompt-genie-preset-instruction-input"
                  value={newPresetInstruction}
                  maxLength={2000}
                  rows={3}
                  onChange={(e) => setNewPresetInstruction(e.target.value)}
                  placeholder="Upgrade instruction (e.g. Structure as TL;DR, Risks, and Next Steps)"
                  className="w-full rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-white p-2 text-[12px] text-[var(--text-strong,#161616)] focus:outline-none focus:ring-1 focus:ring-neutral-400 resize-y"
                />
                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setIsAddingPreset(false);
                      setFormError(null);
                    }}
                    className="rounded-[4px] border-0 bg-transparent px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-inset,#ededed)] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    data-testid="prompt-genie-add-preset"
                    onClick={handleAddCustomPreset}
                    className="rounded-[4px] border-0 bg-neutral-900 px-2.5 py-1 text-[11.5px] font-medium text-white hover:bg-neutral-800 cursor-pointer"
                  >
                    Save preset
                  </button>
                </div>
              </div>
            )}

            {customPresets.length === 0 && !isAddingPreset ? (
              <p className="text-[11.5px] text-[var(--text-muted,#808080)]">
                No custom presets yet. Create one for recurring prompt styles.
              </p>
            ) : (
              <div className="space-y-1.5">
                {customPresets.map((preset) => (
                  <div
                    key={preset.id}
                    data-testid={`prompt-genie-saved-preset-${preset.id}`}
                    className="flex items-start justify-between gap-2 rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.09))] bg-[var(--surface-base,#ffffff)] px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="text-[12px] font-medium text-[var(--text-strong,#161616)] truncate">
                        {preset.name}
                      </div>
                      <div className="text-[11px] text-[var(--text-weak,#5c5c5c)] line-clamp-2">
                        {preset.instruction}
                      </div>
                    </div>
                    <button
                      type="button"
                      data-testid={`prompt-genie-delete-preset-${preset.id}`}
                      aria-label={`Delete preset ${preset.name}`}
                      onClick={() => handleDeleteCustomPreset(preset.id)}
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[3px] border-0 bg-transparent text-[var(--text-muted,#808080)] hover:bg-red-50 hover:text-red-700 transition-colors cursor-pointer"
                    >
                      <Trash2 size={13} strokeWidth={1.8} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {formError && (
            <p role="alert" className="text-[11.5px] font-medium text-red-700">
              {formError}
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-5 py-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-3 py-1.5 text-[12px] font-medium text-[var(--text-weak,#5c5c5c)] hover:text-[var(--text-strong,#161616)] transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            data-testid="prompt-genie-save-settings"
            disabled={isSaving}
            onClick={() => void handleSave()}
            className="rounded-[4px] border-0 bg-neutral-900 px-3.5 py-1.5 text-[12px] font-medium text-white hover:bg-neutral-800 disabled:opacity-50 transition-colors cursor-pointer"
          >
            {isSaving ? "Saving…" : "Save settings"}
          </button>
        </div>
      </div>
    </div>
  );
};
