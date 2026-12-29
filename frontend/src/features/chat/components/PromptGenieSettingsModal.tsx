import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ChevronRight, Plus, RotateCcw, Trash2, Upload, X } from "lucide-react";
import {
  CURATED_MODEL_IDS,
  getModelMeta,
  PROMPT_GENIE_MAX_CUSTOM_INSTRUCTION_LENGTH,
  PROMPT_GENIE_MAX_CUSTOM_PRESETS,
  PROMPT_GENIE_MAX_TEMPLATE_OVERRIDE_LENGTH,
  type PromptGenieCustomPreset,
  type PromptGenieDefaultsResponse,
  type PromptGeniePreferences,
  type PromptGeniePresetId,
} from "@charan-interiors/contracts";
import { BUILTIN_PROMPT_GENIE_PRESETS } from "./PromptGenieControl";
import { PromptRefineMarkdownPreview } from "./PromptRefineMarkdownPreview";
import { SharpSelectDropdown, type SharpSelectOption } from "./SharpSelectDropdown";
import { fetchPromptGenieDefaults } from "../services/promptGenieApi";
import {
  estimatePromptTokens,
  formatPresetPreviewSnippet,
  readMarkdownImportFile,
} from "../state/promptGenieMarkdownImport";
import {
  appendTasteRuleToTemplate,
  approvePromptGenieTasteSuggestion,
  clearPromptGenieTasteProfile,
  derivePromptGenieTasteSuggestions,
  dismissPromptGenieTasteSuggestion,
  loadPromptGenieTasteProfile,
  setPromptGenieTasteEnabled,
  type PromptGenieTasteProfile,
  type PromptGenieTasteSuggestion,
} from "../state/promptGenieTasteStorage";

const FALLBACK_DEFAULT_TEMPLATE =
  "Rewrite the user's rough draft into a clear, actionable prompt that preserves intent, adds explicit constraints and output structure, and never invents facts.";

type EditorMode = { kind: "template" } | { kind: "preset"; editingId: string | null };
type EditorTab = "write" | "preview";

export interface PromptGenieSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  preferences: PromptGeniePreferences;
  onSavePreferences: (next: PromptGeniePreferences) => Promise<void> | void;
  userId?: string | null;
  initialTasteProfile?: PromptGenieTasteProfile;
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

function resolveInitialDefaultPreset(prefs: PromptGeniePreferences): {
  presetId: PromptGeniePresetId;
  customPresetId: string | null;
} {
  if (prefs.defaultPresetId === "custom" && prefs.defaultCustomPresetId) {
    const exists = prefs.customPresets.some((p) => p.id === prefs.defaultCustomPresetId);
    if (exists) {
      return { presetId: "custom", customPresetId: prefs.defaultCustomPresetId };
    }
  }
  return {
    presetId: prefs.defaultPresetId === "custom" ? "balanced" : prefs.defaultPresetId,
    customPresetId: null,
  };
}

export const PromptGenieSettingsModal: React.FC<PromptGenieSettingsModalProps> = ({
  isOpen,
  onClose,
  preferences,
  onSavePreferences,
  userId = null,
  initialTasteProfile,
}) => {
  const initialDefault = resolveInitialDefaultPreset(preferences);
  const [defaults, setDefaults] = useState<PromptGenieDefaultsResponse | null>(null);
  const [defaultPresetId, setDefaultPresetId] = useState<PromptGeniePresetId>(
    initialDefault.presetId
  );
  const [defaultCustomPresetId, setDefaultCustomPresetId] = useState<string | null>(
    initialDefault.customPresetId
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

  // Side-by-side right editor panel mode (null = compact settings view)
  const [editorMode, setEditorMode] = useState<EditorMode | null>(null);
  const [editorTab, setEditorTab] = useState<EditorTab>("write");
  const [importedFileLabel, setImportedFileLabel] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  // Add / edit custom preset form state
  const [presetNameDraft, setPresetNameDraft] = useState("");
  const [presetDescriptionDraft, setPresetDescriptionDraft] = useState("");
  const [presetInstructionDraft, setPresetInstructionDraft] = useState("");
  const [lastDeletedPreset, setLastDeletedPreset] = useState<{
    preset: PromptGenieCustomPreset;
    index: number;
    wasDefault: boolean;
  } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [tasteProfile, setTasteProfile] = useState<PromptGenieTasteProfile>(
    () => initialTasteProfile ?? loadPromptGenieTasteProfile(userId)
  );

  const templateFileInputRef = useRef<HTMLInputElement | null>(null);
  const presetFileInputRef = useRef<HTMLInputElement | null>(null);
  const templateTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const presetNameInputRef = useRef<HTMLInputElement | null>(null);
  const defaultTemplateRef = useRef<string>(FALLBACK_DEFAULT_TEMPLATE);
  const hasEditedTemplateRef = useRef(false);

  const modelDropdownOptions = useMemo<SharpSelectOption[]>(() => {
    const curated = CURATED_MODEL_IDS.map((id) => ({ id, meta: getModelMeta(id) }))
      .filter((entry) => entry.meta.isChatModel)
      .map(({ id, meta }) => ({ value: id, label: meta.name }));
    return [{ value: "", label: "Use active chat model (default)" }, ...curated];
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const nextDefault = resolveInitialDefaultPreset(preferences);
    setDefaultPresetId(nextDefault.presetId);
    setDefaultCustomPresetId(nextDefault.customPresetId);
    setPreferredModelId(preferences.preferredModelId ?? null);
    setCustomPresets(preferences.customPresets);
    const hasOverride = Boolean(preferences.customSystemTemplate?.trim());
    hasEditedTemplateRef.current = hasOverride;
    setHasCustomTemplate(hasOverride);
    setTemplateDraft(
      hasOverride ? (preferences.customSystemTemplate ?? "") : defaultTemplateRef.current
    );
    setFormError(null);
    setShowDiscardConfirm(false);
    setLastDeletedPreset(null);
    setEditorMode(null);
    setEditorTab("write");
    setImportedFileLabel(null);
    setIsDraggingFile(false);
    setTasteProfile(initialTasteProfile ?? loadPromptGenieTasteProfile(userId));
  }, [initialTasteProfile, isOpen, preferences, userId]);

  useEffect(() => {
    if (!isOpen) return;
    const controller = new AbortController();
    void fetchPromptGenieDefaults({ signal: controller.signal })
      .then((res) => {
        setDefaults(res);
        defaultTemplateRef.current = res.defaultTemplate;
        if (!preferences.customSystemTemplate?.trim() && !hasEditedTemplateRef.current) {
          setTemplateDraft(res.defaultTemplate);
        }
      })
      .catch(() => {
        // Fallback template remains active if defaults endpoint is unreachable.
      });
    return () => controller.abort();
  }, [isOpen, preferences.customSystemTemplate]);

  const canonicalDefaultTemplate = defaults?.defaultTemplate ?? FALLBACK_DEFAULT_TEMPLATE;

  const normalizedDraftCustomTemplate = useMemo(() => {
    const trimmed = templateDraft.trim();
    if (hasCustomTemplate && trimmed && trimmed !== canonicalDefaultTemplate.trim()) {
      return trimmed;
    }
    return null;
  }, [canonicalDefaultTemplate, hasCustomTemplate, templateDraft]);

  const hasUnappliedPresetDraft = useMemo(() => {
    if (editorMode?.kind !== "preset") return false;
    if (!editorMode.editingId) {
      return Boolean(
        presetNameDraft.trim() || presetDescriptionDraft.trim() || presetInstructionDraft.trim()
      );
    }
    const original = customPresets.find((item) => item.id === editorMode.editingId);
    if (!original) return false;
    return (
      presetNameDraft.trim() !== original.name ||
      presetDescriptionDraft.trim() !== (original.description ?? "") ||
      presetInstructionDraft.trim() !== original.instruction
    );
  }, [customPresets, editorMode, presetDescriptionDraft, presetInstructionDraft, presetNameDraft]);

  const isDirty = useMemo(() => {
    const baseDefault = resolveInitialDefaultPreset(preferences);
    if (defaultPresetId !== baseDefault.presetId) return true;
    if ((defaultCustomPresetId ?? null) !== (baseDefault.customPresetId ?? null)) return true;
    if ((preferredModelId ?? null) !== (preferences.preferredModelId ?? null)) return true;
    if ((normalizedDraftCustomTemplate ?? null) !== (preferences.customSystemTemplate ?? null)) {
      return true;
    }
    if (JSON.stringify(customPresets) !== JSON.stringify(preferences.customPresets)) return true;
    if (hasUnappliedPresetDraft) return true;
    return false;
  }, [
    customPresets,
    defaultCustomPresetId,
    defaultPresetId,
    hasUnappliedPresetDraft,
    normalizedDraftCustomTemplate,
    preferences,
    preferredModelId,
  ]);

  const requestClose = useCallback(() => {
    if (isDirty) {
      setShowDiscardConfirm(true);
      return;
    }
    onClose();
  }, [isDirty, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      if (showDiscardConfirm) {
        setShowDiscardConfirm(false);
      } else {
        requestClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [isOpen, requestClose, showDiscardConfirm]);

  useEffect(() => {
    if (!editorMode || editorTab !== "write") return;
    const frame = window.requestAnimationFrame(() => {
      if (editorMode.kind === "template") {
        templateTextareaRef.current?.focus();
      } else {
        presetNameInputRef.current?.focus();
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [editorMode, editorTab]);

  if (!isOpen) return null;

  const isEditorOpen = editorMode !== null;

  const resolveUpdatedPresets = (
    editingId: string | null
  ): { ok: true; nextPresets: PromptGenieCustomPreset[] } | { ok: false; error: string } => {
    const trimmedName = presetNameDraft.trim();
    const trimmedInstruction = presetInstructionDraft.trim();
    if (!trimmedName || !trimmedInstruction) {
      return { ok: false, error: "Custom preset requires both a name and an instruction." };
    }
    if (editingId) {
      return {
        ok: true,
        nextPresets: customPresets.map((item) =>
          item.id === editingId
            ? {
                ...item,
                name: trimmedName,
                description: presetDescriptionDraft.trim(),
                instruction: trimmedInstruction,
              }
            : item
        ),
      };
    }
    if (customPresets.length >= PROMPT_GENIE_MAX_CUSTOM_PRESETS) {
      return {
        ok: false,
        error: `You can save up to ${PROMPT_GENIE_MAX_CUSTOM_PRESETS} custom presets.`,
      };
    }
    const existingIds = new Set(customPresets.map((item) => item.id));
    const nextPreset: PromptGenieCustomPreset = {
      id: createCustomPresetId(trimmedName, existingIds),
      name: trimmedName,
      description: presetDescriptionDraft.trim(),
      instruction: trimmedInstruction,
    };
    return { ok: true, nextPresets: [...customPresets, nextPreset] };
  };

  const commitUnappliedPresetBeforeSwitch = (): boolean => {
    if (editorMode?.kind !== "preset" || !hasUnappliedPresetDraft) return true;
    const resolved = resolveUpdatedPresets(editorMode.editingId);
    if (!resolved.ok) {
      setFormError(resolved.error);
      return false;
    }
    setCustomPresets(resolved.nextPresets);
    setPresetNameDraft("");
    setPresetDescriptionDraft("");
    setPresetInstructionDraft("");
    return true;
  };

  const handleOpenTemplateEditor = () => {
    if (!commitUnappliedPresetBeforeSwitch()) return;
    setFormError(null);
    setImportedFileLabel(null);
    setEditorTab("write");
    setEditorMode({ kind: "template" });
  };

  const handleOpenNewPresetEditor = () => {
    if (!commitUnappliedPresetBeforeSwitch()) return;
    setFormError(null);
    setImportedFileLabel(null);
    setPresetNameDraft("");
    setPresetDescriptionDraft("");
    setPresetInstructionDraft("");
    setEditorTab("write");
    setEditorMode({ kind: "preset", editingId: null });
  };

  const handleOpenEditPresetEditor = (preset: PromptGenieCustomPreset) => {
    if (editorMode?.kind === "preset" && editorMode.editingId === preset.id) return;
    if (!commitUnappliedPresetBeforeSwitch()) return;
    setFormError(null);
    setImportedFileLabel(null);
    setPresetNameDraft(preset.name);
    setPresetDescriptionDraft(preset.description ?? "");
    setPresetInstructionDraft(preset.instruction);
    setEditorTab("write");
    setEditorMode({ kind: "preset", editingId: preset.id });
  };

  const handleDiscardPresetDraft = () => {
    setPresetNameDraft("");
    setPresetDescriptionDraft("");
    setPresetInstructionDraft("");
    setImportedFileLabel(null);
    setEditorTab("write");
    setEditorMode(null);
    setFormError(null);
  };

  const handleResetTemplate = () => {
    hasEditedTemplateRef.current = false;
    setHasCustomTemplate(false);
    setTemplateDraft(canonicalDefaultTemplate);
    setImportedFileLabel(null);
    setFormError(null);
  };

  const handleControlledTextChange = (
    rawValue: string,
    maxChars: number,
    applyValue: (clamped: string) => void
  ) => {
    if (rawValue.length > maxChars) {
      applyValue(rawValue.slice(0, maxChars));
      setFormError(
        `Text exceeded the ${maxChars.toLocaleString("en-US")}-character limit (${rawValue.length.toLocaleString("en-US")} chars) and was trimmed to ${maxChars.toLocaleString("en-US")}.`
      );
      return;
    }
    applyValue(rawValue);
    if (formError) setFormError(null);
  };

  const handleImportMarkdownFile = async (
    file: File | undefined | null,
    target: "template" | "preset"
  ) => {
    if (!file) return;
    setFormError(null);
    const maxChars =
      target === "template"
        ? PROMPT_GENIE_MAX_TEMPLATE_OVERRIDE_LENGTH
        : PROMPT_GENIE_MAX_CUSTOM_INSTRUCTION_LENGTH;
    const result = await readMarkdownImportFile(file, maxChars);
    if (!result.ok) {
      setFormError(result.error);
      return;
    }

    if (target === "template") {
      hasEditedTemplateRef.current = true;
      setHasCustomTemplate(true);
      setTemplateDraft(result.content);
      setImportedFileLabel(result.fileName);
    } else {
      setPresetInstructionDraft(result.content);
      if (!presetNameDraft.trim()) {
        setPresetNameDraft(result.suggestedName);
      }
      setImportedFileLabel(result.fileName);
    }
  };

  const handleApplyPresetDraft = (): boolean => {
    const editingId = editorMode?.kind === "preset" ? editorMode.editingId : null;
    const result = resolveUpdatedPresets(editingId);
    if (!result.ok) {
      setFormError(result.error);
      return false;
    }

    setCustomPresets(result.nextPresets);
    setPresetNameDraft("");
    setPresetDescriptionDraft("");
    setPresetInstructionDraft("");
    setImportedFileLabel(null);
    setEditorMode(null);
    setEditorTab("write");
    setFormError(null);
    return true;
  };

  const handleDeleteCustomPreset = (id: string) => {
    const targetIndex = customPresets.findIndex((item) => item.id === id);
    const deletedItem = targetIndex >= 0 ? customPresets[targetIndex] : undefined;
    const wasDefault = defaultPresetId === "custom" && defaultCustomPresetId === id;
    if (deletedItem) {
      setLastDeletedPreset({ preset: deletedItem, index: targetIndex, wasDefault });
    }
    setCustomPresets((prev) => prev.filter((item) => item.id !== id));
    if (wasDefault) {
      setDefaultPresetId("balanced");
      setDefaultCustomPresetId(null);
    }
    if (editorMode?.kind === "preset" && editorMode.editingId === id) {
      handleDiscardPresetDraft();
    }
  };

  const handleUndoDeleteCustomPreset = () => {
    if (!lastDeletedPreset) return;
    const { preset, index, wasDefault } = lastDeletedPreset;
    setCustomPresets((prev) => {
      if (prev.some((item) => item.id === preset.id)) return prev;
      const next = [...prev];
      next.splice(Math.min(index, next.length), 0, preset);
      return next;
    });
    if (wasDefault) {
      setDefaultPresetId("custom");
      setDefaultCustomPresetId(preset.id);
    }
    setLastDeletedPreset(null);
  };

  const handleSave = async () => {
    setFormError(null);
    let presetsToSave = customPresets;
    if (
      editorMode?.kind === "preset" &&
      (presetNameDraft.trim() || presetInstructionDraft.trim() || presetDescriptionDraft.trim())
    ) {
      const resolved = resolveUpdatedPresets(editorMode.editingId);
      if (!resolved.ok) {
        setFormError(resolved.error);
        return;
      }
      presetsToSave = resolved.nextPresets;
      setCustomPresets(presetsToSave);
    }

    const customDefaultStillExists =
      defaultPresetId === "custom" &&
      Boolean(defaultCustomPresetId) &&
      presetsToSave.some((p) => p.id === defaultCustomPresetId);

    setIsSaving(true);
    try {
      const selectedModelMeta = preferredModelId ? getModelMeta(preferredModelId) : null;
      const nextPreferences: PromptGeniePreferences = {
        defaultPresetId: customDefaultStillExists
          ? "custom"
          : defaultPresetId === "custom"
            ? "balanced"
            : defaultPresetId,
        defaultCustomPresetId: customDefaultStillExists ? defaultCustomPresetId : null,
        preferredModelId,
        preferredProviderId: selectedModelMeta?.provider ?? null,
        customSystemTemplate: normalizedDraftCustomTemplate,
        customPresets: presetsToSave,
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

  const tasteSuggestions = derivePromptGenieTasteSuggestions(tasteProfile);

  const handleToggleTasteLearning = () => {
    const next = setPromptGenieTasteEnabled(userId, !tasteProfile.enabled);
    setTasteProfile(next);
  };

  const handleClearTasteMemory = () => {
    const cleared = clearPromptGenieTasteProfile(userId);
    setTasteProfile(cleared);
  };

  const handleApproveTasteSuggestion = (
    suggestion: PromptGenieTasteSuggestion,
    openEditor: boolean
  ) => {
    const baseTemplate = templateDraft.trim() ? templateDraft : canonicalDefaultTemplate;
    const updatedTemplate = appendTasteRuleToTemplate(baseTemplate, suggestion.ruleText);
    hasEditedTemplateRef.current = true;
    setHasCustomTemplate(true);
    setTemplateDraft(updatedTemplate);
    const nextProfile = approvePromptGenieTasteSuggestion(userId, suggestion.id);
    setTasteProfile(nextProfile);
    if (openEditor) {
      setEditorTab("write");
      setEditorMode({ kind: "template" });
    }
  };

  const handleDismissTasteSuggestion = (suggestionId: string) => {
    const nextProfile = dismissPromptGenieTasteSuggestion(userId, suggestionId);
    setTasteProfile(nextProfile);
  };

  const isCustomTemplateActive =
    hasCustomTemplate && templateDraft.trim() !== canonicalDefaultTemplate.trim();
  const templateCharCount = templateDraft.length;
  const templateTokenEstimate = estimatePromptTokens(templateDraft);
  const presetCharCount = presetInstructionDraft.length;
  const presetTokenEstimate = estimatePromptTokens(presetInstructionDraft);

  const activeCustomDefaultPreset =
    defaultPresetId === "custom" && defaultCustomPresetId
      ? customPresets.find((preset) => preset.id === defaultCustomPresetId)
      : undefined;
  const activeBuiltInPreset =
    defaultPresetId !== "custom"
      ? BUILTIN_PROMPT_GENIE_PRESETS.find((preset) => preset.id === defaultPresetId)
      : undefined;

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-neutral-950/30 p-3 sm:p-4 backdrop-blur-[1px] animate-in fade-in duration-150"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="prompt-genie-settings-title"
        data-testid="prompt-genie-settings-modal"
        className={`w-full ${
          isEditorOpen ? "max-w-[980px]" : "max-w-[580px]"
        } h-[min(545px,85vh)] flex flex-col rounded-[8px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] shadow-[0_12px_36px_rgba(0,0,0,0.14)] overflow-hidden text-[var(--text-strong,#161616)] transition-[max-width] duration-200 ease-out`}
      >
        {/* Compact Modal Header */}
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] px-4 py-2.5 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {isEditorOpen && (
              <button
                type="button"
                aria-label="Back to settings"
                onClick={() => {
                  setEditorMode(null);
                  setFormError(null);
                }}
                className="min-[920px]:hidden inline-flex h-6 items-center gap-1 rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-2 text-[11px] font-medium text-[var(--text-weak,#5c5c5c)] hover:text-[var(--text-strong,#161616)] cursor-pointer"
              >
                <ArrowLeft size={12} strokeWidth={1.9} />
                <span>Back</span>
              </button>
            )}
            <h2
              id="prompt-genie-settings-title"
              className="text-[13.5px] font-semibold tracking-[-0.01em] text-[var(--text-strong,#161616)] truncate"
            >
              Prompt Refine Settings
            </h2>
          </div>

          <button
            type="button"
            aria-label="Close Prompt Refine settings"
            onClick={requestClose}
            className="flex h-6 w-6 items-center justify-center rounded-[4px] border-0 bg-transparent text-[var(--text-muted,#808080)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] transition-colors cursor-pointer"
          >
            <X size={14.5} strokeWidth={1.9} />
          </button>
        </div>

        {/* Unsaved Changes Confirmation Strip */}
        {showDiscardConfirm && (
          <div
            data-testid="prompt-genie-discard-banner"
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50/90 px-4 py-1.5 text-[11.5px] text-amber-950 shrink-0"
          >
            <span className="font-medium">Discard unsaved changes?</span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setShowDiscardConfirm(false)}
                className="rounded-[4px] border border-amber-500/35 bg-[var(--surface-base,#ffffff)] px-2 py-0.5 text-[11px] font-medium text-amber-500 hover:bg-amber-500/10 cursor-pointer"
              >
                Keep editing
              </button>
              <button
                type="button"
                data-testid="prompt-genie-confirm-discard"
                onClick={() => {
                  setShowDiscardConfirm(false);
                  onClose();
                }}
                className="rounded-[4px] border-0 bg-[var(--text-strong,#171717)] px-2 py-0.5 text-[11px] font-medium text-[var(--surface-base,#ffffff)] hover:opacity-90 cursor-pointer"
              >
                Discard
              </button>
            </div>
          </div>
        )}

        {/* Unified Split-Pane Body */}
        <div className="flex-1 min-h-0 flex flex-col min-[920px]:flex-row overflow-hidden">
          {/* Left Settings Column */}
          <div
            data-testid="prompt-genie-settings-left-pane"
            className={`${
              isEditorOpen
                ? "hidden min-[920px]:flex min-[920px]:w-[430px] shrink-0 border-r border-[var(--border-weak,rgba(0,0,0,0.08))]"
                : "flex w-full"
            } flex-col min-h-0 overflow-hidden transition-[width] duration-200 ease-out`}
          >
            <div className="flex-1 overflow-y-auto px-4 py-3 divide-y divide-[var(--border-weak,rgba(0,0,0,0.07))]">
              {/* Section 1: Default Preset */}
              <section className="pb-2.5 space-y-1.5">
                <h3 className="text-[12px] font-medium text-[var(--text-strong,#161616)]">
                  Default Preset
                </h3>

                <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Default preset">
                  {BUILTIN_PROMPT_GENIE_PRESETS.map((preset) => {
                    const isActive =
                      defaultPresetId === preset.id && defaultCustomPresetId === null;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        role="radio"
                        aria-checked={isActive}
                        data-testid={`prompt-genie-default-preset-${preset.id}`}
                        onClick={() => {
                          setDefaultPresetId(preset.id);
                          setDefaultCustomPresetId(null);
                        }}
                        className={`h-[26px] rounded-[4px] border px-2 text-[11px] font-medium transition-colors cursor-pointer ${
                          isActive
                            ? "border-[var(--text-strong,#171717)] bg-[var(--text-strong,#171717)] text-[var(--surface-base,#ffffff)]"
                            : "border-[var(--border-weak,rgba(0,0,0,0.11))] bg-[var(--surface-base,#ffffff)] text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)]"
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                <p className="text-[11px] leading-[15px] text-[var(--text-muted,#808080)] truncate">
                  {activeCustomDefaultPreset
                    ? `Custom: ${activeCustomDefaultPreset.name}`
                    : (activeBuiltInPreset?.description ?? "")}
                </p>
              </section>

              {/* Section 2: Upgrade Model */}
              <section className="py-2.5 space-y-1.5">
                <h3 className="text-[12px] font-medium text-[var(--text-strong,#161616)]">
                  Upgrade Model
                </h3>
                <SharpSelectDropdown
                  value={preferredModelId ?? ""}
                  options={modelDropdownOptions}
                  onChange={(nextValue) => setPreferredModelId(nextValue ? nextValue : null)}
                  ariaLabel="Prompt Refine model"
                  testId="prompt-genie-model-trigger"
                />
              </section>

              {/* Section 3: System Prompt */}
              <section className="py-2.5 space-y-1.5">
                <h3 className="text-[12px] font-medium text-[var(--text-strong,#161616)]">
                  System Prompt
                </h3>
                <button
                  type="button"
                  data-testid="prompt-genie-open-template-editor"
                  aria-expanded={editorMode?.kind === "template"}
                  onClick={handleOpenTemplateEditor}
                  className={`w-full rounded-[5px] border px-3 py-2 text-left transition-colors cursor-pointer ${
                    editorMode?.kind === "template"
                      ? "border-neutral-900 bg-[var(--surface-raised,#fafafa)]"
                      : "border-[var(--border-weak,rgba(0,0,0,0.11))] bg-[var(--surface-base,#ffffff)] hover:bg-[var(--surface-raised,#fafafa)]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[12px] font-medium text-[var(--text-strong,#161616)] truncate">
                        Sara Meta-Prompt
                      </span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[9.5px] font-medium shrink-0 ${
                          isCustomTemplateActive
                            ? "bg-[var(--text-strong,#171717)] text-[var(--surface-base,#ffffff)]"
                            : "bg-[var(--surface-inset,#f0f0f0)] text-[var(--text-weak,#5c5c5c)]"
                        }`}
                      >
                        {isCustomTemplateActive ? "Customized" : "Default"}
                      </span>
                    </div>
                    <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[var(--text-weak,#5c5c5c)] shrink-0">
                      <span>{editorMode?.kind === "template" ? "Editing" : "Edit"}</span>
                      <ChevronRight size={12.5} strokeWidth={1.85} />
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] leading-[15px] text-[var(--text-muted,#808080)] truncate">
                    {templateDraft.trim() || canonicalDefaultTemplate}
                  </p>
                </button>
              </section>

              {/* Section 4: Custom Presets */}
              <section className="pt-2.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-baseline gap-1.5">
                    <h3 className="text-[12px] font-medium text-[var(--text-strong,#161616)]">
                      Custom Presets
                    </h3>
                    <span className="text-[10.5px] text-[var(--text-muted,#808080)] tabular-nums">
                      {customPresets.length}/{PROMPT_GENIE_MAX_CUSTOM_PRESETS}
                    </span>
                  </div>
                  {customPresets.length < PROMPT_GENIE_MAX_CUSTOM_PRESETS && (
                    <button
                      type="button"
                      data-testid="prompt-genie-new-preset-button"
                      onClick={handleOpenNewPresetEditor}
                      className="inline-flex h-6 items-center gap-1 rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-2 text-[11px] font-medium text-[var(--text-strong,#161616)] hover:bg-[var(--surface-raised,#fafafa)] transition-colors cursor-pointer"
                    >
                      <Plus size={11} strokeWidth={2} />
                      <span>Add</span>
                    </button>
                  )}
                </div>

                {lastDeletedPreset && (
                  <div
                    data-testid="prompt-genie-delete-undo-banner"
                    className="flex items-center justify-between gap-2 rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-1 text-[11px] text-[var(--text-weak,#5c5c5c)]"
                  >
                    <span className="truncate">
                      Removed &ldquo;{lastDeletedPreset.preset.name}&rdquo;
                    </span>
                    <button
                      type="button"
                      data-testid="prompt-genie-undo-delete-preset"
                      onClick={handleUndoDeleteCustomPreset}
                      className="rounded-[3px] border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-base,#ffffff)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--text-strong,#161616)] hover:bg-[var(--surface-inset,#efefef)] cursor-pointer shrink-0"
                    >
                      Undo
                    </button>
                  </div>
                )}

                {customPresets.length === 0 ? (
                  <div className="rounded-[5px] border border-dashed border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)]/50 px-3 py-2 text-[11px] leading-[15px] text-[var(--text-muted,#808080)]">
                    No custom presets yet.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {customPresets.map((preset) => {
                      const isEditingThis =
                        editorMode?.kind === "preset" && editorMode.editingId === preset.id;
                      const isDefaultThis =
                        defaultPresetId === "custom" && defaultCustomPresetId === preset.id;
                      return (
                        <div
                          key={preset.id}
                          data-testid={`prompt-genie-saved-preset-${preset.id}`}
                          className={`group rounded-[5px] border px-3 py-2 transition-colors ${
                            isEditingThis
                              ? "border-neutral-900 bg-[var(--surface-raised,#fafafa)]"
                              : "border-[var(--border-weak,rgba(0,0,0,0.11))] bg-[var(--surface-base,#ffffff)] hover:bg-[var(--surface-raised,#fafafa)]"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <button
                                type="button"
                                data-testid={`prompt-genie-edit-preset-${preset.id}`}
                                onClick={() => handleOpenEditPresetEditor(preset)}
                                className="min-w-0 truncate text-left border-0 bg-transparent p-0 text-[12px] font-medium text-[var(--text-strong,#161616)] cursor-pointer"
                              >
                                {preset.name}
                              </button>
                              <button
                                type="button"
                                role="radio"
                                aria-checked={isDefaultThis}
                                data-testid={`prompt-genie-default-custom-${preset.id}`}
                                onClick={() => {
                                  if (isDefaultThis) {
                                    setDefaultPresetId("balanced");
                                    setDefaultCustomPresetId(null);
                                  } else {
                                    setDefaultPresetId("custom");
                                    setDefaultCustomPresetId(preset.id);
                                  }
                                }}
                                className={`rounded-full px-1.5 py-0.5 text-[9.5px] font-medium transition-colors cursor-pointer shrink-0 ${
                                  isDefaultThis
                                    ? "border border-[var(--text-strong,#171717)] bg-[var(--text-strong,#171717)] text-[var(--surface-base,#ffffff)]"
                                    : "border border-transparent bg-[var(--surface-inset,#f0f0f0)] text-[var(--text-weak,#5c5c5c)] hover:text-[var(--text-strong,#161616)]"
                                }`}
                              >
                                {isDefaultThis ? "Default" : "Set default"}
                              </button>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleOpenEditPresetEditor(preset)}
                                className="inline-flex items-center gap-0.5 rounded-[4px] border-0 bg-transparent px-1 py-0.5 text-[11px] font-medium text-[var(--text-weak,#5c5c5c)] hover:text-[var(--text-strong,#161616)] cursor-pointer"
                              >
                                <span>{isEditingThis ? "Editing" : "Edit"}</span>
                                <ChevronRight size={12} strokeWidth={1.85} />
                              </button>
                              <button
                                type="button"
                                data-testid={`prompt-genie-delete-preset-${preset.id}`}
                                aria-label={`Delete preset ${preset.name}`}
                                onClick={() => handleDeleteCustomPreset(preset.id)}
                                className="flex h-5 w-5 items-center justify-center rounded-[4px] border-0 bg-transparent text-[var(--text-muted,#808080)] hover:bg-red-50 hover:text-red-700 transition-colors cursor-pointer"
                              >
                                <Trash2 size={12} strokeWidth={1.8} />
                              </button>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleOpenEditPresetEditor(preset)}
                            className="mt-0.5 w-full text-left border-0 bg-transparent p-0 text-[11px] leading-[15px] text-[var(--text-muted,#808080)] truncate cursor-pointer"
                          >
                            {formatPresetPreviewSnippet(
                              preset.description,
                              preset.instruction,
                              preset.name
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Section 5: Learned Taste Memory (Explicit User Approval) */}
              <section data-testid="prompt-genie-taste-section" className="pt-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[12px] font-medium text-[var(--text-strong,#161616)]">
                    Learned Rules
                  </h3>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={tasteProfile.enabled}
                      data-testid="prompt-genie-taste-toggle"
                      onClick={handleToggleTasteLearning}
                      className={`inline-flex h-6 items-center rounded-[4px] border px-2 text-[10.5px] font-medium transition-colors cursor-pointer ${
                        tasteProfile.enabled
                          ? "border-[var(--text-strong,#171717)] bg-[var(--text-strong,#171717)] text-[var(--surface-base,#ffffff)]"
                          : "border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] text-[var(--text-weak,#5c5c5c)]"
                      }`}
                    >
                      {tasteProfile.enabled ? "Learning on" : "Paused"}
                    </button>
                    <button
                      type="button"
                      data-testid="prompt-genie-taste-clear"
                      onClick={handleClearTasteMemory}
                      className="inline-flex h-6 items-center rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-2 text-[10.5px] font-medium text-[var(--text-weak,#5c5c5c)] hover:text-[var(--text-strong,#161616)] transition-colors cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                {tasteSuggestions.length === 0 ? (
                  <p className="text-[11px] leading-[15px] text-[var(--text-muted,#808080)]">
                    {tasteProfile.enabled
                      ? "Signals stay local to this account. Suggestions appear after repeated patterns and require approval."
                      : "Learning is paused. Resume anytime to collect local edit signals."}
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {tasteSuggestions.map((suggestion) => (
                      <div
                        key={suggestion.id}
                        data-testid={`prompt-genie-taste-suggestion-${suggestion.id}`}
                        className="rounded-[5px] border border-[var(--border-weak,rgba(0,0,0,0.11))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-2 space-y-1.5"
                      >
                        <div className="text-[11.5px] font-medium text-[var(--text-strong,#161616)]">
                          {suggestion.title}
                        </div>
                        <p className="text-[11px] leading-[15px] text-[var(--text-weak,#5c5c5c)]">
                          {suggestion.rationale}
                        </p>
                        <div className="flex flex-wrap items-center gap-1">
                          <button
                            type="button"
                            data-testid={`prompt-genie-taste-approve-${suggestion.id}`}
                            onClick={() => handleApproveTasteSuggestion(suggestion, false)}
                            className="rounded-[4px] border-0 bg-neutral-900 px-2 py-0.5 text-[10.5px] font-medium text-white hover:bg-neutral-800 cursor-pointer"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            data-testid={`prompt-genie-taste-edit-${suggestion.id}`}
                            onClick={() => handleApproveTasteSuggestion(suggestion, true)}
                            className="rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-strong,#161616)] hover:bg-[var(--surface-inset,#f2f2f2)] cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            data-testid={`prompt-genie-taste-dismiss-${suggestion.id}`}
                            onClick={() => handleDismissTasteSuggestion(suggestion.id)}
                            className="rounded-[4px] border-0 bg-transparent px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--text-muted,#808080)] hover:text-[var(--text-strong,#161616)] cursor-pointer"
                          >
                            Dismiss
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {formError && !isEditorOpen && (
                <p role="alert" className="pt-2 text-[11px] font-medium text-red-700">
                  {formError}
                </p>
              )}
            </div>

            {/* Compact Left Column Footer */}
            <div className="flex items-center justify-between gap-2 border-t border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-4 py-2.5 shrink-0">
              <div className="min-w-0">
                {isDirty && (
                  <span
                    data-testid="prompt-genie-unsaved-indicator"
                    className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-900"
                  >
                    Unsaved
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={requestClose}
                  className="rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-weak,#5c5c5c)] hover:text-[var(--text-strong,#161616)] transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  data-testid="prompt-genie-save-settings"
                  disabled={isSaving}
                  onClick={() => void handleSave()}
                  className="rounded-[4px] border-0 bg-neutral-900 px-3 py-1 text-[11.5px] font-medium text-white hover:bg-neutral-800 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {isSaving ? "Saving…" : "Save settings"}
                </button>
              </div>
            </div>
          </div>

          {/* Right Editor Panel */}
          {isEditorOpen && (
            <section
              data-testid="prompt-genie-right-editor-pane"
              aria-label={
                editorMode.kind === "template"
                  ? "System Prompt Template editor"
                  : "Custom Preset editor"
              }
              onDragOver={(e) => {
                e.preventDefault();
                if (!isDraggingFile) setIsDraggingFile(true);
              }}
              onDragLeave={(e) => {
                if (e.currentTarget === e.target) setIsDraggingFile(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setIsDraggingFile(false);
                const droppedFile = e.dataTransfer.files?.[0];
                void handleImportMarkdownFile(
                  droppedFile,
                  editorMode.kind === "template" ? "template" : "preset"
                );
              }}
              className={`flex-1 min-w-0 min-h-0 flex flex-col bg-[var(--surface-base,#ffffff)] transition-colors ${
                isDraggingFile
                  ? "ring-2 ring-inset ring-neutral-900/25 bg-[var(--surface-raised,#fafafa)]"
                  : ""
              }`}
            >
              {/* Compact Right Subheader */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] px-4 py-2 shrink-0">
                <span className="text-[12px] font-semibold text-[var(--text-strong,#161616)] truncate">
                  {editorMode.kind === "template"
                    ? "System Prompt"
                    : editorMode.editingId
                      ? "Edit Preset"
                      : "New Preset"}
                </span>

                <div className="flex items-center gap-1.5 shrink-0">
                  <div
                    role="tablist"
                    aria-label="Editor view mode"
                    className="inline-flex rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.11))] bg-[var(--surface-raised,#fafafa)] p-0.5"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={editorTab === "write"}
                      data-testid="prompt-genie-editor-write-tab"
                      onClick={() => setEditorTab("write")}
                      className={`rounded-[3px] px-2 py-0.5 text-[10.5px] font-medium transition-colors border-0 cursor-pointer ${
                        editorTab === "write"
                          ? "bg-[var(--surface-base,#ffffff)] text-[var(--text-strong,#161616)] shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                          : "bg-transparent text-[var(--text-muted,#808080)] hover:text-[var(--text-strong,#161616)]"
                      }`}
                    >
                      Write
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={editorTab === "preview"}
                      data-testid="prompt-genie-editor-preview-tab"
                      onClick={() => setEditorTab("preview")}
                      className={`rounded-[3px] px-2 py-0.5 text-[10.5px] font-medium transition-colors border-0 cursor-pointer ${
                        editorTab === "preview"
                          ? "bg-[var(--surface-base,#ffffff)] text-[var(--text-strong,#161616)] shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                          : "bg-transparent text-[var(--text-muted,#808080)] hover:text-[var(--text-strong,#161616)]"
                      }`}
                    >
                      Preview
                    </button>
                  </div>

                  <input
                    ref={templateFileInputRef}
                    type="file"
                    data-testid="prompt-genie-template-md-input"
                    accept=".md,.markdown,text/markdown,text/plain"
                    className="sr-only"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.currentTarget.value = "";
                      void handleImportMarkdownFile(file, "template");
                    }}
                  />
                  <input
                    ref={presetFileInputRef}
                    type="file"
                    data-testid="prompt-genie-preset-md-input"
                    accept=".md,.markdown,text/markdown,text/plain"
                    className="sr-only"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.currentTarget.value = "";
                      void handleImportMarkdownFile(file, "preset");
                    }}
                  />

                  <button
                    type="button"
                    data-testid={
                      editorMode.kind === "template"
                        ? "prompt-genie-import-template-md"
                        : "prompt-genie-import-preset-md"
                    }
                    onClick={() => {
                      if (editorMode.kind === "template") {
                        templateFileInputRef.current?.click();
                      } else {
                        presetFileInputRef.current?.click();
                      }
                    }}
                    className="inline-flex h-6 items-center gap-1 rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-2 text-[11px] font-medium text-[var(--text-strong,#161616)] hover:bg-[var(--surface-raised,#fafafa)] transition-colors cursor-pointer"
                  >
                    <Upload size={11} strokeWidth={1.9} />
                    <span>Import .md</span>
                  </button>

                  {editorMode.kind === "template" && (
                    <button
                      type="button"
                      data-testid="prompt-genie-reset-template"
                      onClick={handleResetTemplate}
                      className="inline-flex h-6 items-center gap-1 rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-2 text-[11px] font-medium text-[var(--text-weak,#5c5c5c)] hover:text-[var(--text-strong,#161616)] transition-colors cursor-pointer"
                    >
                      <RotateCcw size={11} strokeWidth={1.85} />
                      <span>Reset</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Right Panel Body */}
              {editorMode.kind === "template" ? (
                <>
                  <div className="flex-1 min-h-0 flex flex-col p-3.5 gap-2">
                    {editorTab === "write" ? (
                      <textarea
                        ref={templateTextareaRef}
                        data-testid="prompt-genie-template-textarea"
                        value={templateDraft}
                        onChange={(e) =>
                          handleControlledTextChange(
                            e.target.value,
                            PROMPT_GENIE_MAX_TEMPLATE_OVERRIDE_LENGTH,
                            (clamped) => {
                              hasEditedTemplateRef.current = true;
                              setTemplateDraft(clamped);
                              setHasCustomTemplate(true);
                            }
                          )
                        }
                        placeholder="Write instructions or drop a .md file…"
                        className="flex-1 min-h-[200px] w-full rounded-[5px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)]/50 p-3 font-mono text-[12px] leading-[18px] text-[var(--text-strong,#161616)] !outline-none focus:bg-[var(--surface-base,#ffffff)] focus:border-neutral-400 focus:ring-2 focus:ring-neutral-900/10 resize-none"
                      />
                    ) : (
                      <div
                        data-testid="prompt-genie-markdown-preview"
                        className="flex-1 min-h-[200px] overflow-y-auto rounded-[5px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] p-3.5"
                      >
                        <PromptRefineMarkdownPreview source={templateDraft} />
                      </div>
                    )}

                    {formError && (
                      <p role="alert" className="text-[11px] font-medium text-red-700 shrink-0">
                        {formError}
                      </p>
                    )}
                  </div>

                  {/* Unified Matching Footer */}
                  <div className="flex items-center justify-between gap-2 border-t border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-4 py-2.5 shrink-0">
                    <span className="text-[11px] text-[var(--text-muted,#808080)] tabular-nums truncate">
                      {importedFileLabel ? `${importedFileLabel} · ` : ""}
                      {templateCharCount.toLocaleString("en-US")} /{" "}
                      {PROMPT_GENIE_MAX_TEMPLATE_OVERRIDE_LENGTH.toLocaleString("en-US")} chars · ~
                      {templateTokenEstimate.toLocaleString("en-US")}t
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setEditorMode(null)}
                        className="rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-weak,#5c5c5c)] hover:text-[var(--text-strong,#161616)] cursor-pointer"
                      >
                        Done
                      </button>
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => void handleSave()}
                        className="min-[920px]:hidden rounded-[4px] border-0 bg-neutral-900 px-3 py-1 text-[11.5px] font-medium text-white hover:bg-neutral-800 disabled:opacity-50 cursor-pointer"
                      >
                        {isSaving ? "Saving…" : "Save settings"}
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex-1 min-h-0 flex flex-col p-3.5 gap-2">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 shrink-0">
                      <input
                        ref={presetNameInputRef}
                        type="text"
                        aria-label="Preset name"
                        data-testid="prompt-genie-preset-name-input"
                        value={presetNameDraft}
                        maxLength={80}
                        onChange={(e) => setPresetNameDraft(e.target.value)}
                        placeholder="Preset name"
                        className="w-full h-8 rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-2.5 text-[12px] text-[var(--text-strong,#161616)] !outline-none focus:border-neutral-400 focus:ring-2 focus:ring-neutral-900/10"
                      />
                      <input
                        type="text"
                        aria-label="Short description"
                        data-testid="prompt-genie-preset-description-input"
                        value={presetDescriptionDraft}
                        maxLength={240}
                        onChange={(e) => setPresetDescriptionDraft(e.target.value)}
                        placeholder="Short description (optional)"
                        className="w-full h-8 rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-2.5 text-[12px] text-[var(--text-strong,#161616)] !outline-none focus:border-neutral-400 focus:ring-2 focus:ring-neutral-900/10"
                      />
                    </div>

                    {editorTab === "write" ? (
                      <textarea
                        aria-label="Upgrade instruction"
                        data-testid="prompt-genie-preset-instruction-input"
                        value={presetInstructionDraft}
                        onChange={(e) =>
                          handleControlledTextChange(
                            e.target.value,
                            PROMPT_GENIE_MAX_CUSTOM_INSTRUCTION_LENGTH,
                            setPresetInstructionDraft
                          )
                        }
                        placeholder="Write instructions or drop a .md file…"
                        className="flex-1 min-h-[180px] w-full rounded-[5px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)]/50 p-3 font-mono text-[12px] leading-[18px] text-[var(--text-strong,#161616)] !outline-none focus:bg-[var(--surface-base,#ffffff)] focus:border-neutral-400 focus:ring-2 focus:ring-neutral-900/10 resize-none"
                      />
                    ) : (
                      <div
                        data-testid="prompt-genie-markdown-preview"
                        className="flex-1 min-h-[180px] overflow-y-auto rounded-[5px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] p-3.5"
                      >
                        <PromptRefineMarkdownPreview source={presetInstructionDraft} />
                      </div>
                    )}

                    {formError && (
                      <p role="alert" className="text-[11px] font-medium text-red-700 shrink-0">
                        {formError}
                      </p>
                    )}
                  </div>

                  {/* Unified Matching Footer */}
                  <div className="flex items-center justify-between gap-2 border-t border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-4 py-2.5 shrink-0">
                    <span className="text-[11px] text-[var(--text-muted,#808080)] tabular-nums truncate">
                      {importedFileLabel ? `${importedFileLabel} · ` : ""}
                      {presetCharCount.toLocaleString("en-US")} /{" "}
                      {PROMPT_GENIE_MAX_CUSTOM_INSTRUCTION_LENGTH.toLocaleString("en-US")} chars · ~
                      {presetTokenEstimate.toLocaleString("en-US")}t
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        data-testid="prompt-genie-discard-preset-draft"
                        onClick={handleDiscardPresetDraft}
                        className="rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-weak,#5c5c5c)] hover:text-[var(--text-strong,#161616)] cursor-pointer"
                      >
                        Discard draft
                      </button>
                      <button
                        type="button"
                        data-testid="prompt-genie-add-preset"
                        onClick={handleApplyPresetDraft}
                        className="rounded-[4px] border-0 bg-neutral-900 px-3 py-1 text-[11.5px] font-medium text-white hover:bg-neutral-800 cursor-pointer"
                      >
                        {editorMode.editingId ? "Update list" : "Add to list"}
                      </button>
                    </div>
                  </div>
                </>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
