import React from "react";
import { createPortal } from "react-dom";
import { AlertCircle, Check, LoaderCircle, Plus, X } from "lucide-react";
import { MAX_CUSTOM_INSTRUCTIONS_LENGTH } from "@charan-interiors/contracts";
import { fetchChatPreferences, saveChatPreferences } from "../services/chatPreferencesApi";
import { useModalFocusTrap } from "../hooks/useModalFocusTrap";

export interface CustomInstructionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId?: string;
}

interface InstructionTrait {
  id: string;
  label: string;
}

const INSTRUCTION_TRAITS: readonly InstructionTrait[] = [
  { id: "concise", label: "Concise" },
  { id: "step-by-step", label: "Step-by-step" },
  { id: "socratic", label: "Socratic" },
  { id: "diagrams", label: "Use diagrams" },
  { id: "first-principles", label: "First-principles" },
  { id: "code-examples", label: "Code examples" },
  { id: "candid", label: "Direct & candid" },
  { id: "encouraging", label: "Encouraging" },
] as const;

export interface ParsedCustomInstructions {
  enabled: boolean;
  nickname: string;
  occupation: string;
  traitsText: string;
  about: string;
  responseStyle: string;
}

const EMPTY_FIELDS: ParsedCustomInstructions = {
  enabled: true,
  nickname: "",
  occupation: "",
  traitsText: "",
  about: "",
  responseStyle: "",
};

const DISABLED_PREFIX = "[[SARA_CI_OFF]]";
const NICKNAME_HEADER = "What Sara should call you: ";
const OCCUPATION_HEADER = "Occupation: ";
const TRAITS_HEADER = "Traits: ";
const ABOUT_HEADER = "More about you:";
const RESPONSE_HEADER = "How to respond:";

function hasTraitInText(traitsText: string, label: string): boolean {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|,\\s*)${escaped}(?:\\s*,|$)`, "i").test(traitsText.trim());
}

function toggleTraitInText(traitsText: string, label: string): string {
  const parts = traitsText
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  const idx = parts.findIndex((part) => part.toLowerCase() === label.toLowerCase());
  if (idx >= 0) {
    parts.splice(idx, 1);
    return parts.join(", ");
  }
  return [...parts, label].join(", ").slice(0, 400);
}

export function parseCustomInstructions(raw: string): ParsedCustomInstructions {
  let text = raw.replace(/\r\n/g, "\n").trim();
  let enabled = true;
  if (text === DISABLED_PREFIX) {
    return { ...EMPTY_FIELDS, enabled: false };
  }
  if (text.startsWith(`${DISABLED_PREFIX}\n`)) {
    enabled = false;
    text = text.slice(DISABLED_PREFIX.length + 1).trim();
  }
  if (!text) return { ...EMPTY_FIELDS, enabled };

  const hasStructuredHeader =
    text.startsWith(NICKNAME_HEADER) ||
    text.startsWith(OCCUPATION_HEADER) ||
    text.startsWith(TRAITS_HEADER) ||
    text.startsWith(ABOUT_HEADER) ||
    text.startsWith(RESPONSE_HEADER);

  if (!hasStructuredHeader) {
    return {
      ...EMPTY_FIELDS,
      enabled,
      responseStyle: enabled ? raw : text,
    };
  }

  let nickname = "";
  let occupation = "";
  let traitsText = "";
  let section: "none" | "about" | "response" = "none";
  const aboutLines: string[] = [];
  const responseLines: string[] = [];

  for (const line of text.split("\n")) {
    if (section === "none" && line.startsWith(NICKNAME_HEADER)) {
      nickname = line.slice(NICKNAME_HEADER.length).trim();
    } else if (section === "none" && line.startsWith(OCCUPATION_HEADER)) {
      occupation = line.slice(OCCUPATION_HEADER.length).trim();
    } else if (section === "none" && line.startsWith(TRAITS_HEADER)) {
      traitsText = line.slice(TRAITS_HEADER.length).trim();
    } else if (line.trim() === ABOUT_HEADER) {
      section = "about";
    } else if (line.trim() === RESPONSE_HEADER) {
      section = "response";
    } else if (section === "about") {
      aboutLines.push(line);
    } else if (section === "response") {
      responseLines.push(line);
    }
  }

  return {
    enabled,
    nickname,
    occupation,
    traitsText,
    about: aboutLines.join("\n").trim(),
    responseStyle: responseLines.join("\n").trim(),
  };
}

function serializeCustomInstructionsUnbounded(fields: ParsedCustomInstructions): string {
  const nickname = fields.nickname.trim();
  const occupation = fields.occupation.trim();
  const traitsText = fields.traitsText.trim();
  const about = fields.about.trim();
  const responseStyle = fields.responseStyle.trim();

  if (!nickname && !occupation && !traitsText && !about && !responseStyle) {
    return fields.enabled ? "" : DISABLED_PREFIX;
  }

  let body: string;
  if (!nickname && !occupation && !traitsText && !about && responseStyle) {
    body = responseStyle;
  } else {
    const parts: string[] = [];
    if (nickname) parts.push(`${NICKNAME_HEADER}${nickname}`);
    if (occupation) parts.push(`${OCCUPATION_HEADER}${occupation}`);
    if (traitsText) parts.push(`${TRAITS_HEADER}${traitsText}`);
    if (about) parts.push(`${ABOUT_HEADER}\n${about}`);
    if (responseStyle) parts.push(`${RESPONSE_HEADER}\n${responseStyle}`);
    body = parts.join("\n\n");
  }

  return fields.enabled ? body : `${DISABLED_PREFIX}\n${body}`;
}

export function serializeCustomInstructions(fields: ParsedCustomInstructions): string {
  return serializeCustomInstructionsUnbounded(fields).slice(0, MAX_CUSTOM_INSTRUCTIONS_LENGTH);
}

export const CustomInstructionsModal: React.FC<CustomInstructionsModalProps> = ({
  isOpen,
  onClose,
  userId,
}) => {
  const [fields, setFields] = React.useState<ParsedCustomInstructions>({ ...EMPTY_FIELDS });
  const [savedSerialized, setSavedSerialized] = React.useState("");
  const [isLoading, setIsLoading] = React.useState(false);
  const [isSaving, setIsSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [justSaved, setJustSaved] = React.useState(false);
  const nicknameRef = React.useRef<HTMLInputElement>(null);
  const dialogRef = React.useRef<HTMLDivElement>(null);
  const savedTimerRef = React.useRef<number | null>(null);
  useModalFocusTrap(isOpen, dialogRef, onClose);
  const currentUserIdRef = React.useRef(userId);
  currentUserIdRef.current = userId;

  const rawSerialized = React.useMemo(() => serializeCustomInstructionsUnbounded(fields), [fields]);
  const serialized = rawSerialized.slice(0, MAX_CUSTOM_INSTRUCTIONS_LENGTH);
  const charCount = rawSerialized.length;
  const overLimit = charCount > MAX_CUSTOM_INSTRUCTIONS_LENGTH;
  const nearLimit = charCount >= MAX_CUSTOM_INSTRUCTIONS_LENGTH * 0.8;
  const hasChanges = rawSerialized !== savedSerialized;
  const canSave = hasChanges && !overLimit && !isSaving && !isLoading;
  const hasAnyContent = Boolean(
    fields.nickname.trim() ||
    fields.occupation.trim() ||
    fields.traitsText.trim() ||
    fields.about.trim() ||
    fields.responseStyle.trim()
  );

  React.useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setIsLoading(true);
    setError(null);
    setJustSaved(false);
    void fetchChatPreferences(userId)
      .then((preferences) => {
        if (cancelled || currentUserIdRef.current !== userId) return;
        const parsed = parseCustomInstructions(preferences.customInstructions);
        setFields(parsed);
        setSavedSerialized(serializeCustomInstructionsUnbounded(parsed));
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

  const requestClose = React.useCallback(() => {
    if (isSaving) return;
    onClose();
  }, [isSaving, onClose]);

  React.useEffect(() => {
    if (!isOpen) return;
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        requestClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [isOpen, requestClose]);

  React.useEffect(() => {
    if (!isOpen || isLoading) return;
    const raf = window.requestAnimationFrame(() => {
      nicknameRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [isOpen, isLoading]);

  React.useEffect(
    () => () => {
      if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
    },
    []
  );

  const updateField = <K extends keyof ParsedCustomInstructions>(
    key: K,
    next: ParsedCustomInstructions[K]
  ) => {
    setFields((prev) => ({ ...prev, [key]: next }));
    setJustSaved(false);
  };

  const toggleTrait = (label: string) => {
    setFields((prev) => ({
      ...prev,
      traitsText: toggleTraitInText(prev.traitsText, label),
    }));
    setJustSaved(false);
  };

  const handleSave = async () => {
    if (!canSave) return;
    setIsSaving(true);
    setError(null);
    try {
      const saved = await saveChatPreferences(serialized, userId);
      const parsed = parseCustomInstructions(saved.customInstructions);
      setFields(parsed);
      setSavedSerialized(serializeCustomInstructionsUnbounded(parsed));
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

  const handleKeyDownSave = (event: React.KeyboardEvent) => {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && canSave) {
      event.preventDefault();
      void handleSave();
    }
  };

  if (!isOpen) return null;

  const fieldClass =
    "w-full rounded-[12px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-3.5 py-2.5 text-[13.5px] leading-5 text-[var(--text-strong,#161616)] outline-none transition-colors placeholder:text-[var(--text-muted,#737373)]/70 focus:border-[var(--text-strong,#161616)]/35 focus:bg-[var(--surface-base,#ffffff)] disabled:opacity-60";

  return createPortal(
    <div
      data-chat-surface="opencode"
      data-testid="custom-instructions-backdrop"
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/50 p-4 backdrop-blur-[3px] animate-in fade-in duration-150"
      onClick={requestClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        aria-labelledby="custom-instructions-title"
        data-testid="custom-instructions-modal"
        className="flex max-h-[88vh] w-full max-w-[580px] flex-col overflow-hidden rounded-[24px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] shadow-[0_24px_64px_rgba(0,0,0,0.32)] animate-in zoom-in-95 duration-150"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={handleKeyDownSave}
      >
        <header className="flex shrink-0 items-center justify-between gap-4 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] px-5 py-4 sm:px-6">
          <h2
            id="custom-instructions-title"
            className="text-[17px] font-semibold leading-6 tracking-[-0.015em] text-[var(--text-strong,#161616)]"
          >
            Custom instructions
          </h2>
          <button
            type="button"
            onClick={requestClose}
            disabled={isSaving}
            aria-label="Close custom instructions"
            className="-mr-1.5 inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-muted,#737373)] transition-colors hover:bg-[var(--surface-inset,rgba(0,0,0,0.06))] hover:text-[var(--text-strong,#161616)] disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.2))]"
          >
            <X size={17} strokeWidth={1.85} />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overflow-x-hidden scroll-py-4 px-5 py-4 sm:px-6">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-red-500/25 bg-red-500/10 px-3.5 py-2.5 text-[12.5px] leading-5 text-[var(--text-strong,#161616)]"
            >
              <AlertCircle size={15} className="mt-0.5 shrink-0 text-red-500" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {isLoading ? (
            <div className="space-y-4 py-2" aria-busy="true" aria-label="Loading instructions">
              <div className="h-10 animate-pulse rounded-[12px] bg-[var(--surface-inset,rgba(0,0,0,0.07))]" />
              <div className="h-10 animate-pulse rounded-[12px] bg-[var(--surface-inset,rgba(0,0,0,0.07))]" />
              <div className="h-20 animate-pulse rounded-[12px] bg-[var(--surface-inset,rgba(0,0,0,0.07))]" />
              <div className="h-24 animate-pulse rounded-[12px] bg-[var(--surface-inset,rgba(0,0,0,0.07))]" />
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="custom-instructions-nickname"
                    className="mb-1.5 block text-[13px] font-medium text-[var(--text-strong,#161616)]"
                  >
                    What should Sara call you?
                  </label>
                  <input
                    id="custom-instructions-nickname"
                    ref={nicknameRef}
                    type="text"
                    value={fields.nickname}
                    onChange={(event) => updateField("nickname", event.target.value.slice(0, 80))}
                    placeholder="Nickname"
                    className={fieldClass}
                  />
                </div>
                <div>
                  <label
                    htmlFor="custom-instructions-occupation"
                    className="mb-1.5 block text-[13px] font-medium text-[var(--text-strong,#161616)]"
                  >
                    What do you do?
                  </label>
                  <input
                    id="custom-instructions-occupation"
                    type="text"
                    value={fields.occupation}
                    onChange={(event) =>
                      updateField("occupation", event.target.value.slice(0, 120))
                    }
                    placeholder="Engineer, student, researcher…"
                    className={fieldClass}
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="custom-instructions-traits"
                  className="mb-1.5 block text-[13px] font-medium text-[var(--text-strong,#161616)]"
                >
                  What traits should Sara have?
                </label>
                <textarea
                  id="custom-instructions-traits"
                  value={fields.traitsText}
                  onChange={(event) => updateField("traitsText", event.target.value.slice(0, 400))}
                  rows={2}
                  placeholder="Describe or select traits"
                  className={`${fieldClass} resize-none leading-[1.5]`}
                />
                <div
                  role="group"
                  aria-label="Response traits"
                  className="mt-2 flex flex-wrap gap-1.5"
                >
                  {INSTRUCTION_TRAITS.map((trait) => {
                    const active = hasTraitInText(fields.traitsText, trait.label);
                    return (
                      <button
                        key={trait.id}
                        type="button"
                        aria-pressed={active}
                        disabled={isSaving}
                        data-testid={`instruction-trait-${trait.id}`}
                        onClick={() => toggleTrait(trait.label)}
                        className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.2))] ${
                          active
                            ? "border-[var(--text-strong,#161616)] bg-[var(--text-strong,#161616)] text-[var(--surface-base,#ffffff)]"
                            : "border-[var(--border-weak,rgba(0,0,0,0.12))] bg-transparent text-[var(--text-strong,#161616)]/80 hover:bg-[var(--surface-inset,rgba(0,0,0,0.05))] hover:text-[var(--text-strong,#161616)]"
                        }`}
                      >
                        {active ? (
                          <Check size={11.5} strokeWidth={2.5} aria-hidden="true" />
                        ) : (
                          <Plus
                            size={11.5}
                            strokeWidth={2}
                            className="opacity-65"
                            aria-hidden="true"
                          />
                        )}
                        <span>{trait.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label
                  htmlFor="custom-instructions-about"
                  className="mb-1.5 block text-[13px] font-medium text-[var(--text-strong,#161616)]"
                >
                  Anything else Sara should know about you?
                </label>
                <textarea
                  id="custom-instructions-about"
                  value={fields.about}
                  onChange={(event) => updateField("about", event.target.value.slice(0, 1_500))}
                  rows={2}
                  placeholder="Interests, values, tech stack, or preferences to keep in mind"
                  className={`${fieldClass} resize-none leading-[1.55]`}
                />
              </div>

              <div>
                <label
                  htmlFor="custom-instructions-textarea"
                  className="mb-1.5 block text-[13px] font-medium text-[var(--text-strong,#161616)]"
                >
                  How should Sara respond?
                </label>
                <textarea
                  id="custom-instructions-textarea"
                  value={fields.responseStyle}
                  onChange={(event) =>
                    updateField(
                      "responseStyle",
                      event.target.value.slice(0, MAX_CUSTOM_INSTRUCTIONS_LENGTH)
                    )
                  }
                  rows={2}
                  placeholder="Tone, depth, formatting rules, or things to avoid"
                  className={`${fieldClass} resize-none leading-[1.55]`}
                />
              </div>
              <div className="flex items-center justify-between gap-3 pt-1">
                <div className="min-w-0">
                  <span
                    id="custom-instructions-enabled-label"
                    className="block text-[13px] font-medium text-[var(--text-strong,#161616)]"
                  >
                    Enable for new chats
                  </span>
                  <span className="block text-[12px] text-[var(--text-muted,#737373)]">
                    {fields.enabled
                      ? "Applied automatically across all chats in this account."
                      : "Paused — your saved instructions are kept below."}
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={fields.enabled}
                  aria-labelledby="custom-instructions-enabled-label"
                  data-testid="custom-instructions-enabled-toggle"
                  disabled={isSaving}
                  onClick={() => updateField("enabled", !fields.enabled)}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-0 p-0.5 transition-colors disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.25))] focus-visible:ring-offset-2 ${
                    fields.enabled
                      ? "bg-[var(--text-strong,#161616)]"
                      : "bg-[var(--surface-inset,rgba(0,0,0,0.16))]"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none block h-5 w-5 rounded-full bg-[var(--surface-base,#ffffff)] shadow-sm transition-transform duration-150 ${
                      fields.enabled ? "translate-x-5" : "translate-x-0"
                    }`}
                  />
                </button>
              </div>
            </>
          )}
        </div>

        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-[var(--border-weak,rgba(0,0,0,0.08))] px-5 py-3.5 sm:px-6">
          <div className="flex items-center gap-3 text-[11.5px] text-[var(--text-muted,#737373)]">
            <span aria-live="polite" className="inline-flex items-center gap-1.5">
              {overLimit ? (
                <span className="tabular-nums text-red-500">
                  Too long ({charCount.toLocaleString()} /{" "}
                  {MAX_CUSTOM_INSTRUCTIONS_LENGTH.toLocaleString()})
                </span>
              ) : justSaved ? (
                <>
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                  <span>Saved</span>
                </>
              ) : hasChanges ? (
                <>
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true" />
                  <span>Unsaved changes</span>
                </>
              ) : (
                <span>Applies to every chat · ⌘↵ to save</span>
              )}
            </span>
            {!overLimit && nearLimit && (
              <span className="tabular-nums text-amber-500">
                {charCount.toLocaleString()} / {MAX_CUSTOM_INSTRUCTIONS_LENGTH.toLocaleString()}
              </span>
            )}
            {hasAnyContent && !isLoading && !isSaving && (
              <button
                type="button"
                data-testid="custom-instructions-clear"
                onClick={() => {
                  setFields((prev) => ({ ...EMPTY_FIELDS, enabled: prev.enabled }));
                  setJustSaved(false);
                  nicknameRef.current?.focus();
                }}
                className="cursor-pointer border-0 bg-transparent p-0 text-[11.5px] font-medium text-[var(--text-muted,#737373)] underline decoration-[var(--border-weak,rgba(0,0,0,0.25))] underline-offset-2 transition-colors hover:text-[var(--text-strong,#161616)]"
              >
                Clear all
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={requestClose}
              disabled={isSaving}
              className="cursor-pointer rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-transparent px-4 py-1.5 text-[13px] font-medium text-[var(--text-strong,#161616)] transition-colors hover:bg-[var(--surface-inset,rgba(0,0,0,0.05))] disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.2))]"
            >
              Cancel
            </button>
            <button
              type="button"
              data-testid="custom-instructions-save"
              onClick={() => void handleSave()}
              disabled={!canSave}
              className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border-0 bg-[var(--text-strong,#161616)] px-4 py-1.5 text-[13px] font-medium text-[var(--surface-base,#ffffff)] transition-all hover:opacity-90 disabled:cursor-not-allowed disabled:bg-[var(--surface-inset,rgba(0,0,0,0.08))] disabled:text-[var(--text-muted,#737373)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.25))] focus-visible:ring-offset-2"
            >
              {isSaving ? (
                <LoaderCircle size={13} className="animate-spin" aria-hidden="true" />
              ) : justSaved ? (
                <Check size={13} strokeWidth={2.2} aria-hidden="true" />
              ) : null}
              <span>{isSaving ? "Saving…" : justSaved ? "Saved" : "Save"}</span>
            </button>
          </div>
        </footer>
      </div>
    </div>,
    document.body
  );
};
