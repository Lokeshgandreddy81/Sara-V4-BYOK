import React, { useEffect, useMemo, useState } from "react";
import { Check, KeyRound, Puzzle, Search } from "lucide-react";
import {
  MAX_INSTALLED_PLUGINS,
  PLUGIN_CATALOG,
  PLUGIN_CATEGORIES,
  getCatalogConnector,
  type CatalogPlugin,
  type PluginCategory,
  type UserConnectorStatus,
} from "@charan-interiors/contracts";
import { useChatAuth } from "../../../app/auth/useChatAuth";
import { CatalogLogo, fetchConnectors } from "../../customize/publicApi";
import { useInstalledPlugins } from "../state/pluginStore";

interface CustomizePluginsTabProps {
  searchQuery?: string;
  /** Opens Customize → Connectors so the user can connect what a plugin needs. */
  onOpenConnectors?: () => void;
  /** Starts a chat with a plugin's starter prompt. */
  onUsePrompt?: (prompt: string) => void;
  onPluginsCountChange?: (installedCount: number, totalCount: number) => void;
}

type Filter = "All" | "Installed" | PluginCategory;

const pillClass =
  "rounded-full border border-neutral-300 px-2 py-0.5 text-[10.5px] font-medium text-neutral-600";

function requirementStatus(
  plugin: CatalogPlugin,
  connectors: UserConnectorStatus | null
): Array<{ label: string; connected: boolean }> {
  const connectedIds = new Set(
    (connectors?.mcpServers ?? [])
      .filter((server) => !server.needsReconnect)
      .map((server) => server.catalogId)
  );
  const needs = plugin.connectorIds.map((id) => ({
    label: getCatalogConnector(id)?.name ?? id,
    connected: connectedIds.has(id),
  }));
  if (plugin.connectorMode === "any" && needs.some((need) => need.connected)) {
    // Alternatives: one connected tool satisfies the workflow; show only what is connected.
    needs.splice(0, needs.length, ...needs.filter((need) => need.connected));
  }
  if (plugin.usesWebSearch) {
    needs.push({ label: "Web search", connected: Boolean(connectors?.webSearch) });
  }
  return needs;
}

function PluginCard({
  plugin,
  installed,
  disabled,
  connectors,
  onToggle,
  onOpenConnectors,
  onUsePrompt,
}: {
  plugin: CatalogPlugin;
  installed: boolean;
  disabled: boolean;
  connectors: UserConnectorStatus | null;
  onToggle: () => void;
  onOpenConnectors?: (() => void) | undefined;
  onUsePrompt?: ((prompt: string) => void) | undefined;
}) {
  const needs = requirementStatus(plugin, connectors);
  const missing = needs.filter((need) => !need.connected);
  // "any" plugins list alternatives; until one is connected, any of them will do.
  const choosing = plugin.connectorMode === "any" && missing.length === needs.length;
  const missingConnectors = missing.filter((need) => need.label !== "Web search");
  const connectLabel = choosing
    ? [
        missingConnectors.map((need) => need.label).join(" or "),
        ...(missing.length > missingConnectors.length ? ["Web search"] : []),
      ].join(", ")
    : missing.map((need) => need.label).join(", ");
  return (
    <div className="flex flex-col rounded-2xl border border-neutral-200 bg-white p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2.5">
          <CatalogLogo id={plugin.id} name={plugin.name} category={plugin.category} />
          <div className="min-w-0">
            <h3 className="font-serif text-[16px] font-normal tracking-tight text-neutral-900">
              {plugin.name}
            </h3>
            <div className="mt-0.5 text-[11px] text-neutral-400">{plugin.category}</div>
          </div>
        </div>
        {installed && (
          <span className="inline-flex items-center gap-1 rounded-full bg-neutral-900 px-2.5 py-0.5 text-[10.5px] font-medium text-white">
            <Check size={10} /> Installed
          </span>
        )}
      </div>
      <p className="mt-2 text-[12px] leading-relaxed text-neutral-500">{plugin.description}</p>

      {needs.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-neutral-400">{choosing ? "Uses one of" : "Uses"}</span>
          {needs.map((need) => (
            <span
              key={need.label}
              className={
                need.connected
                  ? pillClass
                  : "rounded-full border border-dashed border-neutral-300 px-2 py-0.5 text-[10.5px] text-neutral-400"
              }
              title={need.connected ? "Connected" : "Not connected yet"}
            >
              {need.label}
            </span>
          ))}
        </div>
      )}

      {installed && plugin.starterPrompts.length > 0 && onUsePrompt && (
        <div className="mt-3 flex flex-col gap-1">
          {plugin.starterPrompts.slice(0, 2).map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => onUsePrompt(prompt)}
              className="cursor-pointer truncate rounded-lg bg-neutral-50 px-2.5 py-1.5 text-left text-[11.5px] text-neutral-700 hover:bg-neutral-100"
            >
              {prompt}
            </button>
          ))}
        </div>
      )}

      <div className="mt-auto flex items-center justify-between gap-2 pt-4">
        {missing.length > 0 && onOpenConnectors ? (
          <button
            type="button"
            onClick={onOpenConnectors}
            className="cursor-pointer text-[11.5px] text-neutral-500 underline-offset-2 hover:text-neutral-900 hover:underline"
          >
            Connect {connectLabel}
          </button>
        ) : (
          <span className="text-[11px] text-neutral-400">
            {needs.length === 0 ? "No connectors needed" : "Ready to use"}
          </span>
        )}
        <button
          type="button"
          disabled={disabled}
          onClick={onToggle}
          className={
            installed
              ? "shrink-0 cursor-pointer rounded-full border border-neutral-300 bg-white px-3.5 py-1 text-[11.5px] font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-50"
              : "shrink-0 cursor-pointer rounded-full border-0 bg-neutral-900 px-3.5 py-1 text-[11.5px] font-medium text-white hover:bg-neutral-800 disabled:cursor-default disabled:opacity-50"
          }
        >
          {installed ? "Uninstall" : "Install"}
        </button>
      </div>
    </div>
  );
}

/**
 * The plugin directory: curated workflows that change how Sara works in chats, each listing
 * the connectors it uses. Installs are saved to the account and applied server-side.
 */
export const CustomizePluginsTab: React.FC<CustomizePluginsTabProps> = ({
  searchQuery = "",
  onOpenConnectors,
  onUsePrompt,
  onPluginsCountChange,
}) => {
  const { user, signIn } = useChatAuth();
  const userId = user?.uid;
  const { installed, error, saving, setPluginInstalled } = useInstalledPlugins(userId);
  const [connectors, setConnectors] = useState<UserConnectorStatus | null>(null);
  const [filter, setFilter] = useState<Filter>("All");
  const [query, setQuery] = useState("");

  useEffect(() => {
    onPluginsCountChange?.(installed.length, PLUGIN_CATALOG.length);
  }, [installed.length, onPluginsCountChange]);

  useEffect(() => {
    setConnectors(null);
    if (!userId) return;
    let cancelled = false;
    fetchConnectors(userId)
      .then((status) => {
        if (!cancelled) setConnectors(status);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const visible = useMemo(() => {
    const q = `${searchQuery} ${query}`.trim().toLowerCase();
    return PLUGIN_CATALOG.filter((plugin) => {
      if (filter === "Installed" && !installed.includes(plugin.id)) return false;
      if (filter !== "All" && filter !== "Installed" && plugin.category !== filter) return false;
      if (!q) return true;
      return `${plugin.name} ${plugin.description} ${plugin.category}`.toLowerCase().includes(q);
    });
  }, [filter, query, searchQuery, installed]);

  if (!userId) {
    return (
      <div className="mt-7 flex flex-col items-center justify-center rounded-3xl border-0 bg-neutral-50/60 p-10 text-center">
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-neutral-100 text-neutral-600">
          <KeyRound size={22} />
        </div>
        <h2 className="font-serif text-[20px] font-normal text-neutral-900">
          Sign in to install plugins
        </h2>
        <p className="mt-1 max-w-md text-[13px] text-neutral-500">
          Plugins are saved to your account and apply to all your chats.
        </p>
        <button
          type="button"
          onClick={() => void signIn()}
          className="mt-5 cursor-pointer rounded-full border-0 bg-neutral-900 px-4 py-1.5 text-[11.5px] font-medium text-white hover:bg-neutral-800"
        >
          Sign in
        </button>
      </div>
    );
  }

  const atLimit = installed.length >= MAX_INSTALLED_PLUGINS;
  const filters: Filter[] = ["All", "Installed", ...PLUGIN_CATEGORIES];

  return (
    <div className="mt-7 flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative w-full max-w-xs">
          <Search
            size={13}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search plugins"
            aria-label="Search plugins"
            className="h-9 w-full rounded-lg border-0 bg-neutral-100 pl-8 pr-3 text-[12.5px] text-neutral-800 outline-none"
          />
        </label>
        <div className="flex flex-wrap gap-1">
          {filters.map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setFilter(option)}
              aria-pressed={filter === option}
              className={`cursor-pointer rounded-full border-0 px-3 py-1 text-[11.5px] transition-colors ${
                filter === option
                  ? "bg-neutral-900 font-medium text-white"
                  : "text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900"
              }`}
            >
              {option}
            </button>
          ))}
        </div>
        <span className="ml-auto text-[11.5px] tabular-nums text-neutral-500">
          {installed.length}/{MAX_INSTALLED_PLUGINS} installed
        </span>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50/60 px-4 py-3 text-[12.5px] text-rose-700"
        >
          {error}
        </div>
      )}

      {visible.length === 0 ? (
        <div className="flex flex-col items-center rounded-3xl bg-neutral-50/60 p-10 text-center">
          <Puzzle size={22} className="mb-2 text-neutral-400" />
          <p className="text-[12.5px] text-neutral-500">No plugins match.</p>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((plugin) => {
            const isInstalled = installed.includes(plugin.id);
            return (
              <PluginCard
                key={plugin.id}
                plugin={plugin}
                installed={isInstalled}
                disabled={saving || (!isInstalled && atLimit)}
                connectors={connectors}
                onToggle={() => void setPluginInstalled(plugin.id, !isInstalled)}
                onOpenConnectors={onOpenConnectors}
                onUsePrompt={onUsePrompt}
              />
            );
          })}
        </div>
      )}
      <p className="text-[11px] text-neutral-400">
        Plugins add a workflow Sara follows in your chats and use connectors you connect with your
        own accounts. They never run code, and Sara still asks before any tool takes an action.
      </p>
    </div>
  );
};

export default CustomizePluginsTab;
