import React, { useCallback, useEffect, useState } from "react";
import { Check, ChevronDown, ChevronRight } from "lucide-react";
import {
  WEB_SEARCH_SERVICES,
  getCatalogPlugin,
  type UserConnectorStatus,
} from "@charan-interiors/contracts";
import { fetchConnectors } from "../../customize/publicApi";
import { fetchInstalledPlugins } from "../../plugins";
import {
  formatSkillTitle,
  getSkills,
  needsReview,
  openSkillReview,
  setConversationSkills,
  type SkillItem,
} from "../../skills";
import {
  WEB_SEARCH_OFF_KEY,
  setConnectorDisabledForChat,
  setPluginDisabledForChat,
  useChatToolSelection,
} from "../state/chatToolSelection";

export type ComposerToolCategory = "Skills" | "Plugins" | "Connectors";

interface ComposerToolMenusProps {
  userId: string | undefined;
  conversationId: string | undefined;
  enabledSkills: readonly SkillItem[];
  onSkillsChange: (skills: SkillItem[]) => void;
  onOpenCustomizeTab?: ((category: ComposerToolCategory) => void) | undefined;
  onNavigate: () => void;
}

const rowClass =
  "w-full max-lg:min-h-[44px] lg:!min-h-0 text-left px-2.5 py-1.5 rounded-[6px] flex items-center justify-between gap-2 transition-colors cursor-pointer border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]";

interface ToolItem {
  id: string;
  label: string;
  hint?: string | undefined;
  on: boolean;
  /** It is off until the user has looked at it. */
  needsReview?: boolean;
}

function SectionHeader({
  title,
  summary,
  open,
  onToggle,
}: {
  title: string;
  summary: string;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      data-testid={`plus-menu-${title.toLowerCase()}-trigger`}
      aria-expanded={open}
      onClick={onToggle}
      className={`${rowClass} ${
        open
          ? "bg-[var(--surface-inset,#f2f2f2)]"
          : "bg-transparent hover:bg-[var(--surface-raised,#fafafa)]"
      }`}
    >
      <span className="text-[12px] font-normal text-[var(--text-strong,#161616)]">{title}</span>
      <span className="flex shrink-0 items-center gap-1 text-[11px] tabular-nums text-[var(--text-muted,#808080)]">
        {summary}
        {open ? (
          <ChevronDown size={13} strokeWidth={1.75} aria-hidden="true" />
        ) : (
          <ChevronRight size={13} strokeWidth={1.75} aria-hidden="true" />
        )}
      </span>
    </button>
  );
}

function ItemList({
  title,
  items,
  loading,
  error,
  emptyText,
  onToggleItem,
  onBrowse,
}: {
  title: string;
  items: readonly ToolItem[];
  loading: boolean;
  error: string | null;
  emptyText: string;
  onToggleItem: (item: ToolItem) => void;
  onBrowse?: (() => void) | undefined;
}) {
  return (
    <div role="group" aria-label={title} className="mb-0.5 space-y-0.5 pl-2">
      {loading && items.length === 0 ? (
        <p className="px-2.5 py-1.5 text-[11px] text-[var(--text-muted,#808080)]">Loading…</p>
      ) : items.length === 0 ? (
        <p className="px-2.5 py-1.5 text-[11px] text-[var(--text-muted,#808080)]">{emptyText}</p>
      ) : (
        items.map((item) => (
          <button
            key={item.id}
            type="button"
            role={item.needsReview ? "menuitem" : "menuitemcheckbox"}
            aria-checked={item.needsReview ? undefined : item.on}
            title={item.hint}
            onClick={() => onToggleItem(item)}
            className={`${rowClass} bg-transparent hover:bg-[var(--surface-raised,#fafafa)]`}
          >
            <span
              className={`min-w-0 truncate text-[12px] ${
                item.on || item.needsReview
                  ? "text-[var(--text-strong,#161616)]"
                  : "text-[var(--text-muted,#808080)] line-through decoration-[var(--border-weak,rgba(0,0,0,0.25))]"
              }`}
            >
              {item.label}
            </span>
            {item.needsReview ? (
              <span className="shrink-0 rounded-full bg-[var(--surface-inset,#f2f2f2)] px-2 py-0.5 text-[11px] text-[var(--text-strong,#161616)]">
                Review
              </span>
            ) : (
              <span
                aria-hidden="true"
                className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${
                  item.on
                    ? "bg-[var(--text-strong,#161616)] text-[var(--surface-base,#ffffff)]"
                    : "border border-[var(--border-weak,rgba(0,0,0,0.2))]"
                }`}
              >
                {item.on && <Check size={10} strokeWidth={3} />}
              </span>
            )}
          </button>
        ))
      )}
      {error && <p className="px-2.5 py-1 text-[11px] text-rose-700">{error}</p>}
      {onBrowse && (
        <button
          type="button"
          onClick={onBrowse}
          className={`${rowClass} bg-transparent text-[11px] text-[var(--text-muted,#808080)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)]`}
        >
          {items.length === 0 ? `Browse ${title.toLowerCase()}` : `Manage ${title.toLowerCase()}`}
        </button>
      )}
    </div>
  );
}

/**
 * Skills, Plugins and Connectors rows for the composer's + menu. Each lists what the user has
 * installed and lets them switch it on or off for this chat. Skills are saved on the chat itself;
 * plugins and connectors stay installed on the account and are only left out of this chat's
 * requests while switched off.
 */
export function ComposerToolMenus({
  userId,
  conversationId,
  enabledSkills,
  onSkillsChange,
  onOpenCustomizeTab,
  onNavigate,
}: ComposerToolMenusProps) {
  const [open, setOpen] = useState<ComposerToolCategory | null>(null);
  const selection = useChatToolSelection(conversationId);

  const [skills, setSkills] = useState<SkillItem[] | null>(null);
  const [plugins, setPlugins] = useState<string[] | null>(null);
  const [connectors, setConnectors] = useState<UserConnectorStatus | null>(null);
  const [errors, setErrors] = useState<Partial<Record<ComposerToolCategory, string | null>>>({});

  const fail = useCallback((category: ComposerToolCategory, error: unknown, fallback: string) => {
    setErrors((prev) => ({
      ...prev,
      [category]: error instanceof Error && error.message ? error.message : fallback,
    }));
  }, []);

  // Everything is loaded once the menu is first shown, so the counts are right before a row opens.
  useEffect(() => {
    setSkills(null);
    setPlugins(null);
    setConnectors(null);
    setErrors({});
    if (!userId) return;
    let cancelled = false;
    void getSkills({ scope: "user" }, userId)
      .then((list) => !cancelled && setSkills(list))
      .catch((error: unknown) => !cancelled && fail("Skills", error, "Could not load skills."));
    void fetchInstalledPlugins(userId)
      .then((ids) => !cancelled && setPlugins(ids))
      .catch((error: unknown) => !cancelled && fail("Plugins", error, "Could not load plugins."));
    void fetchConnectors(userId)
      .then((status) => !cancelled && setConnectors(status))
      .catch(
        (error: unknown) => !cancelled && fail("Connectors", error, "Could not load connectors.")
      );
    return () => {
      cancelled = true;
    };
  }, [userId, fail]);

  if (!userId) return null;

  const enabledSkillIds = new Set(enabledSkills.map((skill) => skill.id));
  const skillItems: ToolItem[] = (skills ?? []).map((skill) => ({
    id: skill.id,
    label: formatSkillTitle(skill.name),
    hint: skill.description,
    on: enabledSkillIds.has(skill.id) && !needsReview(skill),
    needsReview: needsReview(skill),
  }));
  const pluginItems: ToolItem[] = (plugins ?? []).flatMap((id) => {
    const plugin = getCatalogPlugin(id);
    return plugin
      ? [
          {
            id,
            label: plugin.name,
            hint: plugin.description,
            on: !selection.disabledPluginIds.includes(id),
          },
        ]
      : [];
  });
  const connectorItems: ToolItem[] = [
    ...(connectors?.webSearch
      ? [
          {
            id: WEB_SEARCH_OFF_KEY,
            label: `Web search · ${WEB_SEARCH_SERVICES[connectors.webSearch.service].name}`,
            on: !selection.disabledConnectors.includes(WEB_SEARCH_OFF_KEY),
          },
        ]
      : []),
    ...(connectors?.mcpServers ?? [])
      // A server whose sign-in expired cannot be used until it is reconnected.
      .filter((server) => !server.needsReconnect)
      .map((server) => ({
        id: server.name,
        label: server.name,
        hint: server.url,
        on: !selection.disabledConnectors.includes(server.name),
      })),
  ];

  const toggleSkill = async (item: ToolItem) => {
    const available = skills ?? [];
    const target = available.find((skill) => skill.id === item.id);
    if (!target) return;
    const previous = [...enabledSkills];
    const next = item.on ? previous.filter((skill) => skill.id !== item.id) : [...previous, target];
    setErrors((prev) => ({ ...prev, Skills: null }));
    onSkillsChange(next);
    try {
      const saved = await setConversationSkills(
        conversationId || "guest-chat",
        next.map((skill) => skill.id),
        { userId, localSkills: next }
      );
      onSkillsChange(saved);
    } catch (error) {
      onSkillsChange(previous);
      fail("Skills", error, "Could not update skills.");
    }
  };

  const sections: Array<{
    category: ComposerToolCategory;
    items: ToolItem[];
    loading: boolean;
    emptyText: string;
    onToggleItem: (item: ToolItem) => void;
  }> = [
    {
      category: "Skills",
      items: skillItems,
      loading: skills === null && !errors.Skills,
      emptyText: "No skills yet.",
      onToggleItem: (item) => {
        if (!item.needsReview) return void toggleSkill(item);
        onNavigate();
        openSkillReview(item.id);
      },
    },
    {
      category: "Plugins",
      items: pluginItems,
      loading: plugins === null && !errors.Plugins,
      emptyText: "No plugins installed.",
      onToggleItem: (item) => setPluginDisabledForChat(conversationId, item.id, item.on),
    },
    {
      category: "Connectors",
      items: connectorItems,
      loading: connectors === null && !errors.Connectors,
      emptyText: "Nothing connected.",
      onToggleItem: (item) => setConnectorDisabledForChat(conversationId, item.id, item.on),
    },
  ];

  return (
    <>
      {sections.map(({ category, items, loading, emptyText, onToggleItem }) => {
        const onCount = items.filter((item) => item.on).length;
        const isOpen = open === category;
        return (
          <div key={category}>
            <SectionHeader
              title={category}
              summary={loading ? "…" : `${onCount}/${items.length}`}
              open={isOpen}
              onToggle={() => setOpen(isOpen ? null : category)}
            />
            {isOpen && (
              <ItemList
                title={category}
                items={items}
                loading={loading}
                error={errors[category] ?? null}
                emptyText={emptyText}
                onToggleItem={onToggleItem}
                onBrowse={
                  onOpenCustomizeTab
                    ? () => {
                        onNavigate();
                        onOpenCustomizeTab(category);
                      }
                    : undefined
                }
              />
            )}
          </div>
        );
      })}
    </>
  );
}
