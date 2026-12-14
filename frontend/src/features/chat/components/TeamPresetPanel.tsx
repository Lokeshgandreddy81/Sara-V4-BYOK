import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import {
  PROVIDER_CATALOG,
  TEAM_PRESET_MEMBER_TYPES,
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
  const [draft, setDraft] = useState<TeamPresetDraft | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  const activePreset = presets.find((preset) => preset.id === activePresetId) ?? null;

  const openCreateForm = () => {
    setExpanded(true);
    setValidationError(null);
    setDraft(createEmptyTeamPresetDraft(null));
  };

  const openEditForm = (preset: TeamPreset) => {
    setExpanded(true);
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
    if (!draft || busy) return;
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

  const displayError = validationError ?? error;

  useEffect(() => {
    if (!draft) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setDraft(null);
        setValidationError(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [draft]);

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
            {!draft && (
              <button
                type="button"
                data-testid="team-preset-new-button"
                disabled={busy}
                onClick={openCreateForm}
                className="cursor-pointer rounded border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-card,#ffffff)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-strong,#171717)] hover:bg-[var(--surface-inset,#ededed)] disabled:opacity-50"
              >
                + New
              </button>
            )}
          </div>

          {displayError && (
            <div
              role="alert"
              data-testid="team-preset-error"
              className="mb-2 rounded border border-red-300 bg-red-50 px-2 py-1 text-[10.5px] text-red-700"
            >
              {displayError}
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
                        ? "border-[var(--text-strong,#171717)] bg-[var(--surface-card,#ffffff)]"
                        : "border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-card,#ffffff)]"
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
                            ? "border-0 bg-[var(--text-strong,#171717)] text-white"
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
                        className="cursor-pointer border-0 bg-transparent p-0 text-red-600 hover:underline"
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
      {draft &&
        (() => {
          const modalNode = (
            <div
              role="dialog"
              aria-modal="true"
              aria-label={draft.editingId ? "Edit team preset" : "New team preset"}
              onClick={closeForm}
              className="fixed inset-0 z-[120] flex items-center justify-center bg-black/25 p-4 backdrop-blur-[1px]"
            >
              <form
                onSubmit={(event) => void handleSave(event)}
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
                    onClick={closeForm}
                    aria-label="Close team modal"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-muted,#808080)] hover:bg-neutral-100 hover:text-[var(--text-strong,#161616)] cursor-pointer"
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
                        className="mt-1 h-8 w-full rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-card,#ffffff)] px-2.5 text-[12.5px] text-[var(--text-strong,#171717)] focus:border-neutral-900 focus:outline-none"
                      />
                    </label>
                    <label className="block text-[11.5px] font-medium text-[var(--text-weak,#5c5c5c)]">
                      Description (optional)
                      <input
                        type="text"
                        data-testid="team-preset-description-input"
                        value={draft.description}
                        onChange={(event) =>
                          setDraft((prev) =>
                            prev ? { ...prev, description: event.target.value } : prev
                          )
                        }
                        placeholder="When to use this team"
                        className="mt-1 h-8 w-full rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-card,#ffffff)] px-2.5 text-[12.5px] text-[var(--text-strong,#171717)] focus:border-neutral-900 focus:outline-none"
                      />
                    </label>
                  </div>

                  <div className="space-y-2.5">
                    {draft.members.map((member, index) => {
                      const providerModels = member.providerId
                        ? getCuratedModelsForProvider(member.providerId)
                        : [];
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
                                onClick={() => handleRemoveMember(index)}
                                className="cursor-pointer border-0 bg-transparent p-0 text-[11px] text-red-600 hover:underline"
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
                                onChange={(event) =>
                                  updateMember(index, { id: event.target.value })
                                }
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
                                onChange={(event) =>
                                  updateMember(index, { name: event.target.value })
                                }
                                placeholder="Name"
                                className="mt-1 h-8 w-full rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-white px-2.5 text-[12px] text-[var(--text-strong,#161616)] focus:border-neutral-900 focus:outline-none"
                              />
                            </label>
                          </div>

                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <label className="block text-[11px] text-[var(--text-muted,#808080)]">
                              Archetype
                              <select
                                aria-label={`Member ${index + 1} type`}
                                data-testid={`team-member-type-${index}`}
                                value={member.typeName}
                                onChange={(event) =>
                                  updateMember(index, {
                                    typeName: event.target.value as TeamPresetMemberType,
                                  })
                                }
                                className="mt-1 h-8 w-full rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-white px-2 text-[12px] text-[var(--text-strong,#161616)] focus:border-neutral-900 focus:outline-none"
                              >
                                {TEAM_PRESET_MEMBER_TYPES.map((typeName) => (
                                  <option key={typeName} value={typeName}>
                                    {TEAM_MEMBER_TYPE_LABELS[typeName]}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label className="block text-[11px] text-[var(--text-muted,#808080)]">
                              Role
                              <input
                                type="text"
                                aria-label={`Member ${index + 1} role`}
                                data-testid={`team-member-role-${index}`}
                                value={member.role}
                                onChange={(event) =>
                                  updateMember(index, { role: event.target.value })
                                }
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
                              onChange={(event) =>
                                updateMember(index, { objective: event.target.value })
                              }
                              placeholder="Objective"
                              className="mt-1 h-8 w-full rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-white px-2.5 text-[12px] text-[var(--text-strong,#161616)] focus:border-neutral-900 focus:outline-none"
                            />
                          </label>

                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <label className="block text-[11px] text-[var(--text-muted,#808080)]">
                              Provider
                              <select
                                aria-label={`Member ${index + 1} provider`}
                                data-testid={`team-member-provider-${index}`}
                                value={member.providerId}
                                onChange={(event) => {
                                  const nextProvider = event.target.value as "" | ProviderId;
                                  updateMember(index, {
                                    providerId: nextProvider,
                                    modelId: "",
                                    customModel: "",
                                  });
                                }}
                                className="mt-1 h-8 w-full rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-white px-2 text-[12px] text-[var(--text-strong,#161616)] focus:border-neutral-900 focus:outline-none"
                              >
                                <option value="">Inherit provider</option>
                                {ROUTABLE_PROVIDERS.map((providerId) => (
                                  <option key={providerId} value={providerId}>
                                    {PROVIDER_CATALOG[providerId].name}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label className="block text-[11px] text-[var(--text-muted,#808080)]">
                              Model
                              <select
                                aria-label={`Member ${index + 1} model`}
                                data-testid={`team-member-model-${index}`}
                                value={member.modelId}
                                onChange={(event) =>
                                  updateMember(index, {
                                    modelId: event.target.value,
                                    ...(event.target.value !== "custom-model"
                                      ? { customModel: "" }
                                      : {}),
                                  })
                                }
                                className="mt-1 h-8 w-full rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-white px-2 text-[12px] text-[var(--text-strong,#161616)] focus:border-neutral-900 focus:outline-none"
                              >
                                <option value="">
                                  {member.providerId ? "Choose a model" : "Lead's model"}
                                </option>
                                {providerModels.map((model) => (
                                  <option key={model.id} value={model.id}>
                                    {model.name}
                                  </option>
                                ))}
                                {member.providerId && (
                                  <option value="custom-model">Custom model…</option>
                                )}
                              </select>
                            </label>
                          </div>

                          {member.modelId === "custom-model" && (
                            <input
                              type="text"
                              aria-label={`Member ${index + 1} custom model ID`}
                              data-testid={`team-member-custom-model-${index}`}
                              value={member.customModel}
                              onChange={(event) =>
                                updateMember(index, { customModel: event.target.value })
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
                                        onChange={() => toggleHandoffSource(index, other.id)}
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
                      onClick={handleAddMember}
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
                    onClick={closeForm}
                    className="h-8 cursor-pointer rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-white px-3.5 text-[12px] font-medium text-[var(--text-weak,#5c5c5c)] hover:text-[var(--text-strong,#161616)]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    data-testid="team-preset-save"
                    disabled={busy}
                    className="h-8 cursor-pointer rounded-[4px] border-0 bg-[var(--text-strong,#171717)] px-4 text-[12px] font-medium text-white hover:bg-neutral-800 disabled:opacity-50"
                  >
                    {draft.editingId ? "Update team" : "Save team"}
                  </button>
                </div>
              </form>
            </div>
          );
          return typeof document !== "undefined"
            ? createPortal(modalNode, document.body)
            : modalNode;
        })()}
    </section>
  );
};
