import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Plus, Users, X } from "lucide-react";
import { SharpSelectDropdown } from "./SharpSelectDropdown";
import {
  MODEL_REGISTRY,
  PROVIDER_CATALOG,
  TEAM_PRESET_MEMBER_TYPES,
  isProviderRetired,
  type CreateTeamPresetRequest,
  type ProviderId,
  type TeamPreset,
  type TeamPresetMemberType,
  type UpdateTeamPresetRequest,
} from "@charan-interiors/contracts";
import {
  ROUTABLE_PROVIDERS,
  TEAM_MEMBER_TYPE_LABELS,
  buildTeamPresetRequestFromDraft,
  createDefaultMemberDraft,
  createEmptyTeamPresetDraft,
  formatMemberRouteLabel,
  getCuratedModelsForProvider,
  teamPresetToDraft,
  type TeamPresetDraft,
  type TeamPresetMemberDraft,
} from "../state/teamPresets";

export interface ActiveTeamPresetPillProps {
  preset: TeamPreset;
  onClear: () => void;
}

/**
 * Compact composer-aligned pill showing the currently selected team preset
 * with member count, route tooltip, and a quick clear button.
 */
export const ActiveTeamPresetPill: React.FC<ActiveTeamPresetPillProps> = ({ preset, onClear }) => {
  const memberCount = preset.members.length;
  const routeSummary = preset.members
    .map((member) => `${member.name}: ${formatMemberRouteLabel(member)}`)
    .join(" · ");

  return (
    <div className="chat-composer-column mb-2 flex items-center justify-start">
      <div
        data-testid="active-team-preset-pill"
        title={routeSummary || preset.name}
        className="inline-flex min-w-0 max-w-full items-center gap-2 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.09))] bg-[var(--surface-base,#ffffff)] py-1 pl-2.5 pr-1.5 text-[12px] leading-4 text-[var(--text-weak,#5c5c5c)] shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
      >
        <Users
          size={13}
          strokeWidth={1.8}
          aria-hidden="true"
          className="shrink-0 text-[var(--text-muted,#808080)]"
        />
        <span className="shrink-0 text-[11px] font-medium text-[var(--text-muted,#808080)]">
          Team
        </span>
        <span className="truncate font-medium text-[var(--text-strong,#161616)]">
          {preset.name}
        </span>
        <span className="shrink-0 rounded-full bg-[var(--surface-inset,#f2f2f2)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--text-weak,#5c5c5c)] tabular-nums">
          {memberCount} {memberCount === 1 ? "member" : "members"}
        </span>
        <button
          type="button"
          onClick={onClear}
          data-testid="active-team-preset-clear"
          aria-label={`Clear team preset ${preset.name}`}
          title="Clear active team preset"
          className="inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-muted,#808080)] transition-colors hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
        >
          <X size={12} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};

/**
 * Shared state and validation logic for creating and editing team presets.
 */
function useTeamPresetEditor({
  error,
  onCreatePreset,
  onUpdatePreset,
}: {
  error: string | null;
  onCreatePreset: (input: CreateTeamPresetRequest) => Promise<boolean>;
  onUpdatePreset: (teamId: string, input: UpdateTeamPresetRequest) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<TeamPresetDraft | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  const openCreateForm = () => {
    setValidationError(null);
    setDraft(createEmptyTeamPresetDraft(null));
  };

  const openEditForm = (preset: TeamPreset) => {
    setValidationError(null);
    setDraft(teamPresetToDraft(preset));
  };

  const closeForm = () => {
    setDraft(null);
    setValidationError(null);
  };

  const updateMember = (index: number, patch: Partial<TeamPresetMemberDraft>) => {
    setDraft((previous) => {
      if (!previous) return previous;
      return {
        ...previous,
        members: previous.members.map((member, idx) =>
          idx === index ? { ...member, ...patch } : member
        ),
      };
    });
  };

  const toggleHandoffSource = (memberIndex: number, sourceId: string) => {
    setDraft((previous) => {
      if (!previous) return previous;
      return {
        ...previous,
        members: previous.members.map((member, idx) => {
          if (idx !== memberIndex) return member;
          const exists = member.handoffFrom.includes(sourceId);
          return {
            ...member,
            handoffFrom: exists
              ? member.handoffFrom.filter((id) => id !== sourceId)
              : [...member.handoffFrom, sourceId],
          };
        }),
      };
    });
  };

  const handleAddMember = () => {
    setDraft((previous) => {
      if (!previous || previous.members.length >= 12) return previous;
      return {
        ...previous,
        members: [...previous.members, createDefaultMemberDraft(previous.members.length)],
      };
    });
  };

  const handleRemoveMember = (index: number) => {
    setDraft((previous) => {
      if (!previous || previous.members.length <= 1) return previous;
      const removedId = previous.members[index]?.id;
      return {
        ...previous,
        members: previous.members
          .filter((_, idx) => idx !== index)
          .map((member) => ({
            ...member,
            handoffFrom: removedId
              ? member.handoffFrom.filter((id) => id !== removedId)
              : member.handoffFrom,
          })),
      };
    });
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    const built = buildTeamPresetRequestFromDraft(draft);
    if (!built.ok) {
      setValidationError(built.error);
      return;
    }
    setValidationError(null);
    const ok = draft.editingId
      ? await onUpdatePreset(draft.editingId, built.payload)
      : await onCreatePreset(built.payload);
    if (ok) {
      setDraft(null);
    }
  };

  useEffect(() => {
    if (!draft) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setDraft(null);
        setValidationError(null);
      }
    };
    document.addEventListener("keydown", handleKeyDown, true);
    return () => document.removeEventListener("keydown", handleKeyDown, true);
  }, [draft]);

  return {
    draft,
    setDraft,
    displayError: validationError ?? error,
    openCreateForm,
    openEditForm,
    closeForm,
    updateMember,
    toggleHandoffSource,
    handleAddMember,
    handleRemoveMember,
    handleSave,
  };
}

/**
 * Shared portal modal for creating or editing a mixed-model team preset.
 */
function TeamPresetEditorModal({
  draft,
  setDraft,
  busy,
  displayError,
  onClose,
  onSave,
  onUpdateMember,
  onToggleHandoffSource,
  onAddMember,
  onRemoveMember,
}: {
  draft: TeamPresetDraft;
  setDraft: React.Dispatch<React.SetStateAction<TeamPresetDraft | null>>;
  busy: boolean;
  displayError: string | null;
  onClose: () => void;
  onSave: (event: React.FormEvent) => Promise<void>;
  onUpdateMember: (index: number, patch: Partial<TeamPresetMemberDraft>) => void;
  onToggleHandoffSource: (memberIndex: number, sourceId: string) => void;
  onAddMember: () => void;
  onRemoveMember: (index: number) => void;
}) {
  const modalNode = (
    <div
      data-chat-surface="opencode"
      role="dialog"
      aria-modal="true"
      aria-label={draft.editingId ? "Edit team preset" : "New team preset"}
      onClick={onClose}
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/25 p-4 backdrop-blur-[1px]"
    >
      <form
        onSubmit={(event) => {
          if (!busy) void onSave(event);
          else event.preventDefault();
        }}
        onClick={(event) => event.stopPropagation()}
        data-testid="team-preset-form"
        className="flex max-h-[88vh] w-full max-w-[560px] flex-col overflow-hidden rounded-[8px] bg-[var(--surface-base,#ffffff)] shadow-[0_0_0_0.5px_rgba(0,0,0,0.14),0_20px_50px_rgba(0,0,0,0.18)]"
      >
        <div className="flex items-center justify-between border-b border-[var(--border-weak,rgba(0,0,0,0.08))] px-5 py-3.5">
          <div>
            <h2 className="text-[14.5px] font-semibold text-[var(--text-strong,#161616)]">
              {draft.editingId ? "Edit team preset" : "New team preset"}
            </h2>
            <p className="mt-0.5 text-[11.5px] text-[var(--text-muted,#808080)]">
              Mixed-model role presets for reusable swarm runs
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close team modal"
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-muted,#808080)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong,#161616)]"
          >
            <X size={15} strokeWidth={1.85} aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-5 py-4">
          {displayError && (
            <div
              role="alert"
              data-testid="team-preset-error"
              className="rounded-[4px] border border-red-300 bg-red-50 px-3 py-2 text-[12px] text-red-700"
            >
              {displayError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-[11.5px] font-medium text-[var(--text-weak,#5c5c5c)]">
              Team name
              <input
                type="text"
                data-testid="team-preset-name-input"
                value={draft.name}
                onChange={(event) =>
                  setDraft((prev) => (prev ? { ...prev, name: event.target.value } : prev))
                }
                placeholder="e.g. Research & Review Squad"
                className="mt-1 h-8 w-full rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-base)] px-2.5 text-[12.5px] text-[var(--text-strong,#171717)] placeholder:text-[var(--text-muted,#808080)] focus:border-[var(--text-strong)] focus:outline-none"
              />
            </label>
            <label className="block text-[11.5px] font-medium text-[var(--text-weak,#5c5c5c)]">
              Description (optional)
              <input
                type="text"
                data-testid="team-preset-description-input"
                value={draft.description}
                onChange={(event) =>
                  setDraft((prev) => (prev ? { ...prev, description: event.target.value } : prev))
                }
                placeholder="When to use this team"
                className="mt-1 h-8 w-full rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-base)] px-2.5 text-[12.5px] text-[var(--text-strong,#171717)] placeholder:text-[var(--text-muted,#808080)] focus:border-[var(--text-strong)] focus:outline-none"
              />
            </label>
          </div>

          <div className="space-y-2.5">
            {draft.members.map((member, index) => {
              const providerModels = member.providerId
                ? getCuratedModelsForProvider(member.providerId)
                : [];
              const isRetiredProvider = Boolean(
                member.providerId && isProviderRetired(member.providerId)
              );
              const retiredModelId =
                isRetiredProvider &&
                member.modelId &&
                member.modelId !== "custom-model" &&
                !providerModels.some((model) => model.id === member.modelId)
                  ? member.modelId
                  : null;
              const otherMembers = draft.members.filter((_, idx) => idx !== index);
              return (
                <div
                  key={index}
                  data-testid={`team-member-card-${index}`}
                  className="space-y-2.5 rounded-[6px] border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-raised,#fafafa)] p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold text-[var(--text-strong,#161616)]">
                      Member {index + 1}
                    </span>
                    {draft.members.length > 1 && (
                      <button
                        type="button"
                        data-testid={`team-member-remove-${index}`}
                        onClick={() => onRemoveMember(index)}
                        className="cursor-pointer border-0 bg-transparent p-0 text-[11px] text-red-700 hover:underline"
                      >
                        Remove
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <label className="block text-[11px] text-[var(--text-muted,#808080)]">
                      ID
                      <input
                        type="text"
                        aria-label={`Member ${index + 1} ID`}
                        data-testid={`team-member-id-${index}`}
                        value={member.id}
                        onChange={(event) => onUpdateMember(index, { id: event.target.value })}
                        placeholder="id (e.g. researcher)"
                        className="mt-1 h-8 w-full rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-white px-2.5 text-[12px] text-[var(--text-strong,#161616)] focus:border-neutral-900 focus:outline-none"
                      />
                    </label>
                    <label className="block text-[11px] text-[var(--text-muted,#808080)]">
                      Name
                      <input
                        type="text"
                        aria-label={`Member ${index + 1} name`}
                        data-testid={`team-member-name-${index}`}
                        value={member.name}
                        onChange={(event) => onUpdateMember(index, { name: event.target.value })}
                        placeholder="Name"
                        className="mt-1 h-8 w-full rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-white px-2.5 text-[12px] text-[var(--text-strong,#161616)] focus:border-neutral-900 focus:outline-none"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <label className="block text-[11px] text-[var(--text-muted,#808080)]">
                      Archetype
                      <SharpSelectDropdown
                        ariaLabel={`Member ${index + 1} type`}
                        testId={`team-member-type-${index}`}
                        value={member.typeName}
                        options={TEAM_PRESET_MEMBER_TYPES.map((typeName) => ({
                          value: typeName,
                          label: TEAM_MEMBER_TYPE_LABELS[typeName],
                        }))}
                        onChange={(nextValue) =>
                          onUpdateMember(index, {
                            typeName: nextValue as TeamPresetMemberType,
                          })
                        }
                      />
                    </label>
                    <label className="block text-[11px] text-[var(--text-muted,#808080)]">
                      Role
                      <input
                        type="text"
                        aria-label={`Member ${index + 1} role`}
                        data-testid={`team-member-role-${index}`}
                        value={member.role}
                        onChange={(event) => onUpdateMember(index, { role: event.target.value })}
                        placeholder="Role"
                        className="mt-1 h-8 w-full rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-white px-2.5 text-[12px] text-[var(--text-strong,#161616)] focus:border-neutral-900 focus:outline-none"
                      />
                    </label>
                  </div>

                  <label className="block text-[11px] text-[var(--text-muted,#808080)]">
                    Objective
                    <input
                      type="text"
                      aria-label={`Member ${index + 1} objective`}
                      data-testid={`team-member-objective-${index}`}
                      value={member.objective}
                      onChange={(event) => onUpdateMember(index, { objective: event.target.value })}
                      placeholder="Objective"
                      className="mt-1 h-8 w-full rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-white px-2.5 text-[12px] text-[var(--text-strong,#161616)] focus:border-neutral-900 focus:outline-none"
                    />
                  </label>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <label className="block text-[11px] text-[var(--text-muted,#808080)]">
                      Provider
                      <SharpSelectDropdown
                        ariaLabel={`Member ${index + 1} provider`}
                        testId={`team-member-provider-${index}`}
                        value={member.providerId}
                        options={[
                          { value: "", label: "Inherit provider" },
                          ...(isRetiredProvider && member.providerId
                            ? [
                                {
                                  value: member.providerId,
                                  label: `${PROVIDER_CATALOG[member.providerId].name} (retired)`,
                                },
                              ]
                            : []),
                          ...ROUTABLE_PROVIDERS.map((providerId) => ({
                            value: providerId,
                            label: PROVIDER_CATALOG[providerId].name,
                          })),
                        ]}
                        onChange={(nextValue) => {
                          const nextProvider = nextValue as "" | ProviderId;
                          onUpdateMember(index, {
                            providerId: nextProvider,
                            modelId: "",
                            customModel: "",
                          });
                        }}
                      />
                    </label>
                    <label className="block text-[11px] text-[var(--text-muted,#808080)]">
                      Model
                      <SharpSelectDropdown
                        ariaLabel={`Member ${index + 1} model`}
                        testId={`team-member-model-${index}`}
                        value={member.modelId}
                        options={[
                          {
                            value: "",
                            label: member.providerId ? "Choose a model" : "Lead's model",
                          },
                          ...(retiredModelId
                            ? [
                                {
                                  value: retiredModelId,
                                  label: `${MODEL_REGISTRY[retiredModelId]?.name ?? retiredModelId} (retired)`,
                                },
                              ]
                            : []),
                          ...providerModels.map((model) => ({
                            value: model.id,
                            label: model.name,
                          })),
                          ...(member.providerId
                            ? [{ value: "custom-model", label: "Custom model…" }]
                            : []),
                        ]}
                        onChange={(nextValue) =>
                          onUpdateMember(index, {
                            modelId: nextValue,
                            ...(nextValue !== "custom-model" ? { customModel: "" } : {}),
                          })
                        }
                      />
                    </label>
                  </div>

                  {member.modelId === "custom-model" && (
                    <input
                      type="text"
                      aria-label={`Member ${index + 1} custom model ID`}
                      data-testid={`team-member-custom-model-${index}`}
                      value={member.customModel}
                      onChange={(event) =>
                        onUpdateMember(index, { customModel: event.target.value })
                      }
                      placeholder="Upstream model ID (e.g. gpt-4o-mini)"
                      className="h-8 w-full rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-white px-2.5 text-[12px] text-[var(--text-strong,#161616)] focus:border-neutral-900 focus:outline-none"
                    />
                  )}

                  {otherMembers.length > 0 && (
                    <div className="pt-0.5">
                      <div className="text-[11px] text-[var(--text-muted,#808080)]">
                        Handoff from:
                      </div>
                      <div className="mt-1 flex flex-wrap gap-2">
                        {otherMembers.map((other) => {
                          const checked = member.handoffFrom.includes(other.id);
                          return (
                            <label
                              key={other.id}
                              className="inline-flex cursor-pointer items-center gap-1.5 text-[11.5px] text-[var(--text-weak,#5c5c5c)]"
                            >
                              <input
                                type="checkbox"
                                data-testid={`team-member-handoff-${index}-${other.id}`}
                                checked={checked}
                                onChange={() => onToggleHandoffSource(index, other.id)}
                              />
                              <span>{other.name || other.id}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {draft.members.length < 12 && (
            <button
              type="button"
              data-testid="team-preset-add-member"
              onClick={onAddMember}
              className="h-8 w-full cursor-pointer rounded-[4px] border border-dashed border-[var(--border-weak,rgba(0,0,0,0.18))] bg-transparent text-[12px] font-medium text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-inset,#ededed)]"
            >
              + Add member
            </button>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-5 py-3">
          <button
            type="button"
            data-testid="team-preset-cancel"
            onClick={onClose}
            className="h-8 cursor-pointer rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-white px-3.5 text-[12px] font-medium text-[var(--text-weak,#5c5c5c)] hover:text-[var(--text-strong,#161616)]"
          >
            Cancel
          </button>
          <button
            type="submit"
            data-testid="team-preset-save"
            disabled={busy}
            className="h-8 cursor-pointer rounded-[4px] border-0 bg-[var(--text-strong,#171717)] px-4 text-[12px] font-medium text-[var(--surface-base,#ffffff)] hover:opacity-90 disabled:opacity-50"
          >
            {draft.editingId ? "Update team" : "Save team"}
          </button>
        </div>
      </form>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(modalNode, document.body) : modalNode;
}

export interface TeamPresetPanelProps {
  presets: readonly TeamPreset[];
  activePresetId: string | null;
  busy?: boolean;
  error?: string | null;
  onSelectPreset: (presetId: string | null) => void;
  onCreatePreset: (input: CreateTeamPresetRequest) => Promise<boolean>;
  onUpdatePreset: (teamId: string, input: UpdateTeamPresetRequest) => Promise<boolean>;
  onDeletePreset: (teamId: string) => Promise<boolean>;
}

/**
 * Compact sidebar panel for managing reusable multi-agent team presets
 * with per-role provider/model routing and handoff dependencies.
 */
export const TeamPresetPanel: React.FC<TeamPresetPanelProps> = ({
  presets,
  activePresetId,
  busy = false,
  error = null,
  onSelectPreset,
  onCreatePreset,
  onUpdatePreset,
  onDeletePreset,
}) => {
  const [expanded, setExpanded] = useState(false);
  const editor = useTeamPresetEditor({ error, onCreatePreset, onUpdatePreset });
  const activePreset = presets.find((preset) => preset.id === activePresetId) ?? null;

  const openCreateForm = () => {
    setExpanded(true);
    editor.openCreateForm();
  };

  const openEditForm = (preset: TeamPreset) => {
    setExpanded(true);
    editor.openEditForm(preset);
  };

  return (
    <section aria-label="Team presets" className="mb-2.5" data-testid="team-preset-panel">
      <button
        type="button"
        data-testid="team-preset-toggle"
        onClick={() => setExpanded((previous) => !previous)}
        aria-expanded={expanded}
        className="flex w-full cursor-pointer items-center justify-between border-0 bg-transparent px-2 py-1 text-[11px] font-medium uppercase tracking-[0.04em] text-[var(--text-muted,#808080)] hover:text-[var(--text-strong,#161616)]"
      >
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <span>Teams</span>
          {activePreset ? (
            <span
              data-testid="team-preset-active-badge"
              className="max-w-[110px] truncate rounded-full bg-[var(--accent-soft,rgba(24,24,27,0.08))] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-strong,#171717)] normal-case"
              title={`Active team: ${activePreset.name}`}
            >
              {activePreset.name}
            </span>
          ) : (
            <span className="rounded-full bg-[var(--surface-inset,#ededed)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-weak,#5c5c5c)] tabular-nums normal-case">
              {presets.length}
            </span>
          )}
        </span>
        <span>{expanded ? "−" : "+"}</span>
      </button>

      {expanded && (
        <div className="mx-1 rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-2 py-2 text-[11px]">
          <div className="mb-1.5 flex items-center justify-between gap-1.5">
            <span className="text-[10.5px] text-[var(--text-muted,#808080)]">
              Mixed-model role presets
            </span>
            {!editor.draft && (
              <button
                type="button"
                data-testid="team-preset-new-button"
                disabled={busy}
                onClick={openCreateForm}
                className="cursor-pointer rounded border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-strong,#171717)] hover:bg-[var(--surface-inset,#ededed)] disabled:opacity-50"
              >
                + New
              </button>
            )}
          </div>

          {editor.displayError && (
            <div
              role="alert"
              data-testid="team-preset-error"
              className="mb-2 rounded border border-red-300 bg-red-50 px-2 py-1 text-[10.5px] text-red-700"
            >
              {editor.displayError}
            </div>
          )}

          {presets.length === 0 ? (
            <div className="py-1 text-[10.5px] text-[var(--text-muted,#808080)]">
              No saved teams yet. Create one to route roles across providers.
            </div>
          ) : (
            <ul className="space-y-1.5">
              {presets.map((preset) => {
                const isActive = preset.id === activePresetId;
                return (
                  <li
                    key={preset.id}
                    data-testid={`team-preset-row-${preset.id}`}
                    className={`rounded border px-2 py-1.5 ${
                      isActive
                        ? "border-[var(--text-strong,#171717)] bg-[var(--surface-base)]"
                        : "border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base)]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1">
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium text-[var(--text-strong,#171717)]">
                          {preset.name}
                        </div>
                        <div className="text-[10px] text-[var(--text-muted,#808080)]">
                          {preset.members.length}{" "}
                          {preset.members.length === 1 ? "member" : "members"}
                        </div>
                      </div>
                      <button
                        type="button"
                        data-testid={`team-preset-select-${preset.id}`}
                        disabled={busy}
                        onClick={() => onSelectPreset(isActive ? null : preset.id)}
                        className={`shrink-0 cursor-pointer rounded px-1.5 py-0.5 text-[10px] font-medium ${
                          isActive
                            ? "border-0 bg-[var(--text-strong,#171717)] text-[var(--surface-base,#ffffff)]"
                            : "border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-transparent text-[var(--text-strong,#171717)] hover:bg-[var(--surface-inset,#ededed)]"
                        }`}
                      >
                        {isActive ? "Active" : "Use"}
                      </button>
                    </div>
                    <div className="mt-1 space-y-0.5">
                      {preset.members.slice(0, 3).map((member) => (
                        <div
                          key={member.id}
                          className="truncate text-[9.5px] text-[var(--text-weak,#5c5c5c)]"
                        >
                          <span className="font-medium">{member.name}</span>:{" "}
                          {formatMemberRouteLabel(member)}
                        </div>
                      ))}
                      {preset.members.length > 3 && (
                        <div className="text-[9.5px] text-[var(--text-muted,#808080)]">
                          +{preset.members.length - 3} more
                        </div>
                      )}
                    </div>
                    <div className="mt-1 flex items-center gap-2 border-t border-[var(--border-weak,rgba(0,0,0,0.06))] pt-1 text-[10px]">
                      <button
                        type="button"
                        data-testid={`team-preset-edit-${preset.id}`}
                        disabled={busy}
                        onClick={() => openEditForm(preset)}
                        className="cursor-pointer border-0 bg-transparent p-0 text-[var(--text-weak,#5c5c5c)] hover:underline"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        data-testid={`team-preset-delete-${preset.id}`}
                        disabled={busy}
                        onClick={() => void onDeletePreset(preset.id)}
                        className="cursor-pointer border-0 bg-transparent p-0 text-red-700 hover:underline"
                      >
                        Delete
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
      {editor.draft && (
        <TeamPresetEditorModal
          draft={editor.draft}
          setDraft={editor.setDraft}
          busy={busy}
          displayError={editor.displayError}
          onClose={editor.closeForm}
          onSave={editor.handleSave}
          onUpdateMember={editor.updateMember}
          onToggleHandoffSource={editor.toggleHandoffSource}
          onAddMember={editor.handleAddMember}
          onRemoveMember={editor.handleRemoveMember}
        />
      )}
    </section>
  );
};

export interface TeamsWorkspaceViewProps extends TeamPresetPanelProps {
  onBack: () => void;
}

/**
 * Full-page workspace screen opened from the primary navigation rail so users
 * can create unlimited mixed-model teams, configure routing, and connect them.
 */
export const TeamsWorkspaceView: React.FC<TeamsWorkspaceViewProps> = ({
  presets,
  activePresetId,
  busy = false,
  error = null,
  onSelectPreset,
  onCreatePreset,
  onUpdatePreset,
  onDeletePreset,
  onBack,
}) => {
  const editor = useTeamPresetEditor({ error, onCreatePreset, onUpdatePreset });

  return (
    <main
      data-testid="teams-workspace-view"
      className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-white text-neutral-900"
    >
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-neutral-100 pl-14 pr-5 sm:pl-16 sm:pr-8">
        <button
          type="button"
          data-testid="teams-back-to-chat"
          onClick={onBack}
          className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border-0 bg-transparent px-2.5 text-[12px] font-medium text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
        >
          <ArrowLeft size={16} strokeWidth={1.8} aria-hidden="true" />
          Back to chat
        </button>

        <button
          type="button"
          data-testid="team-preset-new-button"
          disabled={busy}
          onClick={editor.openCreateForm}
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border-0 bg-[var(--text-strong,#171717)] px-3.5 text-[12px] font-medium text-[var(--surface-base,#ffffff)] transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          <Plus size={14} strokeWidth={2} aria-hidden="true" />
          <span>New team</span>
        </button>
      </header>

      <section className="mx-auto w-full max-w-[920px] px-5 pb-12 pt-9 sm:px-8 sm:pt-11">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-4 border-b border-neutral-100 pb-6">
          <div>
            <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">
              <Users size={14} strokeWidth={1.8} aria-hidden="true" />
              Multi-agent presets
            </div>
            <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.02em] text-[var(--text-strong,#161616)]">
              Teams
            </h1>
            <p className="mt-1.5 text-[13px] leading-5 text-[var(--text-weak,#5c5c5c)]">
              Create reusable specialist teams with custom provider/model routes, then connect one
              here or from the composer <span className="font-mono text-[12px]">+</span> menu.
            </p>
          </div>
          <span className="mb-0.5 shrink-0 rounded-full bg-[var(--surface-raised,#fafafa)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-weak,#5c5c5c)] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.08)] tabular-nums">
            {presets.length} {presets.length === 1 ? "team" : "teams"}
          </span>
        </div>

        {editor.displayError && !editor.draft && (
          <div
            role="alert"
            data-testid="team-preset-error"
            className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[12.5px] text-red-700"
          >
            {editor.displayError}
          </div>
        )}

        {presets.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-6 py-14 text-center">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-white text-[var(--text-muted,#808080)]">
              <Users size={18} strokeWidth={1.7} aria-hidden="true" />
            </div>
            <h2 className="text-[14px] font-semibold text-[var(--text-strong,#161616)]">
              No teams created yet
            </h2>
            <p className="mt-1 max-w-md text-[12.5px] leading-5 text-[var(--text-weak,#5c5c5c)]">
              Build as many teams as you need with dedicated roles, models, and handoff chains, then
              attach any team to a conversation whenever you want.
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={editor.openCreateForm}
              className="mt-4 inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border-0 bg-[var(--text-strong,#171717)] px-4 text-[12px] font-medium text-[var(--surface-base,#ffffff)] transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              <Plus size={14} strokeWidth={2} aria-hidden="true" />
              <span>Create first team</span>
            </button>
          </div>
        ) : (
          <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {presets.map((preset) => {
              const isActive = preset.id === activePresetId;
              const memberCount = preset.members.length;
              return (
                <li
                  key={preset.id}
                  data-testid={`team-preset-row-${preset.id}`}
                  className={`flex flex-col justify-between rounded-xl border p-4 transition-colors ${
                    isActive
                      ? "border-[var(--text-strong,#171717)] bg-[var(--surface-base,#ffffff)] shadow-[0_2px_10px_rgba(0,0,0,0.04)]"
                      : "border-[var(--border-weak,rgba(0,0,0,0.09))] bg-[var(--surface-base,#ffffff)] hover:border-[rgba(0,0,0,0.18)]"
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <h2 className="truncate text-[14.5px] font-semibold text-[var(--text-strong,#161616)]">
                            {preset.name}
                          </h2>
                          <span className="shrink-0 rounded-full bg-[var(--surface-inset,#f2f2f2)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-weak,#5c5c5c)] tabular-nums">
                            {memberCount} {memberCount === 1 ? "member" : "members"}
                          </span>
                        </div>
                        {preset.description && (
                          <p className="mt-1 line-clamp-2 text-[12px] leading-4 text-[var(--text-weak,#5c5c5c)]">
                            {preset.description}
                          </p>
                        )}
                      </div>

                      <button
                        type="button"
                        data-testid={`team-preset-select-${preset.id}`}
                        disabled={busy}
                        onClick={() => onSelectPreset(isActive ? null : preset.id)}
                        className={`shrink-0 cursor-pointer rounded-full px-3 py-1 text-[11.5px] font-medium transition-colors disabled:opacity-50 ${
                          isActive
                            ? "border-0 bg-[var(--text-strong,#171717)] text-[var(--surface-base,#ffffff)] hover:opacity-90"
                            : "border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-transparent text-[var(--text-strong,#161616)] hover:bg-[var(--surface-inset,#f2f2f2)]"
                        }`}
                      >
                        {isActive ? "Active" : "Use"}
                      </button>
                    </div>

                    <ul className="mt-3 space-y-1.5 border-t border-neutral-100 pt-3">
                      {preset.members.map((member) => (
                        <li
                          key={member.id}
                          className="flex items-center justify-between gap-2 text-[11.5px]"
                        >
                          <span className="min-w-0 truncate font-medium text-[var(--text-strong,#161616)]">
                            {member.name}
                            <span className="ml-1.5 font-normal text-[var(--text-muted,#808080)]">
                              ({member.role})
                            </span>
                          </span>
                          <span className="shrink-0 truncate text-[11px] text-[var(--text-weak,#5c5c5c)]">
                            {formatMemberRouteLabel(member)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-neutral-100 pt-2.5 text-[11.5px]">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        data-testid={`team-preset-edit-${preset.id}`}
                        disabled={busy}
                        onClick={() => editor.openEditForm(preset)}
                        className="cursor-pointer border-0 bg-transparent p-0 font-medium text-[var(--text-weak,#5c5c5c)] hover:text-[var(--text-strong,#161616)] hover:underline"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        data-testid={`team-preset-delete-${preset.id}`}
                        disabled={busy}
                        onClick={() => void onDeletePreset(preset.id)}
                        className="cursor-pointer border-0 bg-transparent p-0 font-medium text-red-700 hover:underline"
                      >
                        Delete
                      </button>
                    </div>
                    {isActive && (
                      <button
                        type="button"
                        onClick={onBack}
                        className="cursor-pointer border-0 bg-transparent p-0 text-[11px] font-medium text-[var(--text-strong,#161616)] hover:underline"
                      >
                        Open in chat →
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {editor.draft && (
        <TeamPresetEditorModal
          draft={editor.draft}
          setDraft={editor.setDraft}
          busy={busy}
          displayError={editor.displayError}
          onClose={editor.closeForm}
          onSave={editor.handleSave}
          onUpdateMember={editor.updateMember}
          onToggleHandoffSource={editor.toggleHandoffSource}
          onAddMember={editor.handleAddMember}
          onRemoveMember={editor.handleRemoveMember}
        />
      )}
    </main>
  );
};
