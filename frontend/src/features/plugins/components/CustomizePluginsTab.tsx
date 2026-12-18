import React, { useEffect, useMemo, useState } from "react";
import { KeyRound, Puzzle } from "lucide-react";
import {
  MAX_INSTALLED_PLUGINS,
  PLUGIN_CATALOG,
  PLUGIN_CATEGORIES,
  catalogIdForServer,
  getCatalogConnector,
  type CatalogPlugin,
  type PluginCategory,
  type UserConnectorStatus,
} from "@charan-interiors/contracts";
import { useChatAuth } from "../../../app/auth/useChatAuth";
import { CatalogLogo, DirectoryToolbar, fetchConnectors } from "../../customize/publicApi";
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

function requirementStatus(
  plugin: CatalogPlugin,
  connectors: UserConnectorStatus | null
): Array<{ label: string; connected: boolean; blocked?: boolean }> {
  const connectedIds = new Set(
    (connectors?.mcpServers ?? [])
      .filter((server) => !server.needsReconnect)
      .map((server) => catalogIdForServer(server))
  );
  const needs = plugin.connectorIds.map((id) => {
    const connector = getCatalogConnector(id);
    return {
      label: connector?.name ?? id,
      connected: connectedIds.has(id),
      // The service hasn't approved Sara for sign-in, so offering "Connect" would only fail.
      ...(connector?.needsVendorApproval ? { blocked: true } : {}),
    };
  });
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
  disabledReason,
  connectors,
  onToggle,
  onOpenConnectors,
  onUsePrompt,
}: {
  plugin: CatalogPlugin;
  installed: boolean;
  disabled: boolean;
  disabledReason?: string | undefined;
  connectors: UserConnectorStatus | null;
  onToggle: () => void;
  onOpenConnectors?: (() => void) | undefined;
  onUsePrompt?: ((prompt: string) => void) | undefined;
}) {
  const needs = requirementStatus(plugin, connectors);
  const unmet = needs.filter((need) => !need.connected);
  const missing = unmet.filter((need) => !need.blocked);
  const blocked = unmet.filter((need) => need.blocked);
  // "any" plugins list alternatives; until one is connected, any of them will do.
  const choosing = plugin.connectorMode === "any" && unmet.length === needs.length;
  const missingConnectors = missing.filter((need) => need.label !== "Web search");
  const connectLabel = choosing
    ? [
        missingConnectors.map((need) => need.label).join(" or "),
        ...(missing.length > missingConnectors.length ? ["Web search"] : []),
      ].join(", ")
    : missing.map((need) => need.label).join(", ");
  return (
    <section className="w-full rounded-2xl bg-white transition-colors hover:bg-neutral-50/50">
      <div className="provider-row-header grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 py-3 sm:gap-x-6 sm:px-5 sm:py-3.5">
        <div className="flex min-w-0 items-center gap-3">
          <CatalogLogo id={plugin.id} name={plugin.name} category={plugin.category} size={24} />
          <div className="min-w-0">
            <div className="truncate text-[14px] font-medium text-neutral-900 sm:text-[14.5px]">
              {plugin.name}
            </div>
            <div className="truncate text-[11.5px] text-neutral-400">
              {plugin.category} · {plugin.description}
            </div>
          </div>
        </div>

        <span className="provider-row-status flex items-center justify-self-end gap-2 whitespace-nowrap text-[12px] text-neutral-600 select-none sm:text-[12.5px]">
          {installed ? "Installed" : "Not installed"}
        </span>

        <div className="provider-row-actions col-span-2 flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 sm:col-span-1 sm:flex-nowrap sm:justify-end sm:whitespace-nowrap">
          <span className="min-w-0 truncate text-[12px] text-neutral-500 sm:text-[12.5px]">
            {missing.length > 0 && onOpenConnectors ? (
              <button
                type="button"
                onClick={onOpenConnectors}
                title={`Connect ${connectLabel}`}
                className="max-w-full cursor-pointer truncate border-0 bg-transparent p-0 text-[12px] text-neutral-500 underline-offset-2 hover:text-neutral-900 hover:underline"
              >
                Connect {connectLabel}
              </button>
            ) : blocked.length > 0 ? (
              <span title="The service hasn't approved Sara for sign-in yet.">
                Waiting on {blocked.map((need) => need.label).join(", ")} approval
              </span>
            ) : (
              <span>{needs.length === 0 ? "No connectors needed" : "Ready"}</span>
            )}
          </span>
          <div className="flex shrink-0 items-center gap-2">
            {installed && plugin.starterPrompts.length > 0 && onUsePrompt && (
              <button
                type="button"
                onClick={() => onUsePrompt(plugin.starterPrompts[0])}
                className="shrink-0 cursor-pointer rounded-full border-0 bg-neutral-100 px-3 py-1 text-[11.5px] font-medium text-neutral-800 hover:bg-neutral-200"
              >
                Use
              </button>
            )}
            <button
              type="button"
              disabled={disabled}
              title={disabledReason}
              onClick={onToggle}
              className={
                installed
                  ? "shrink-0 cursor-pointer rounded-full border border-neutral-300 bg-white px-3.5 py-1 text-[11.5px] font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-50"
                  : "shrink-0 cursor-pointer rounded-full border-0 bg-neutral-700 px-3.5 py-1 text-[11.5px] font-medium text-white hover:bg-neutral-800 disabled:cursor-default disabled:opacity-50"
              }
            >
              {installed ? "Uninstall" : "Install"}
            </button>
          </div>
        </div>
      </div>
    </section>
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
  const { installed, loading, error, saving, setPluginInstalled } = useInstalledPlugins(userId);
  const [connectors, setConnectors] = useState<UserConnectorStatus | null>(null);
  const [filter, setFilter] = useState<Filter>("All");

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
    const q = searchQuery.trim().toLowerCase();
    return PLUGIN_CATALOG.filter((plugin) => {
      if (filter === "Installed" && !installed.includes(plugin.id)) return false;
      if (filter !== "All" && filter !== "Installed" && plugin.category !== filter) return false;
      if (!q) return true;
      return `${plugin.name} ${plugin.description} ${plugin.category}`.toLowerCase().includes(q);
    });
  }, [filter, searchQuery, installed]);

  if (!userId) {
    return (
      <div className="mx-auto mt-8 flex w-full max-w-7xl flex-col items-center justify-center rounded-3xl border-0 bg-neutral-50/60 p-10 text-center">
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
          className="mt-5 cursor-pointer rounded-full border-0 bg-neutral-700 px-4 py-1.5 text-[11.5px] font-medium text-white hover:bg-neutral-800"
        >
          Sign in
        </button>
      </div>
    );
  }

  const atLimit = installed.length >= MAX_INSTALLED_PLUGINS;
  const filters: Filter[] = ["All", "Installed", ...PLUGIN_CATEGORIES];

  return (
    <div className="mx-auto mt-8 flex w-full max-w-7xl flex-col gap-4">
      <DirectoryToolbar
        options={filters}
        active={filter}
        onSelect={setFilter}
        count={`${installed.length}/${MAX_INSTALLED_PLUGINS} installed`}
      />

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
        <div className="flex w-full flex-col gap-3.5">
          {visible.map((plugin) => {
            const isInstalled = installed.includes(plugin.id);
            const blockedByLimit = !isInstalled && atLimit;
            return (
              <PluginCard
                key={plugin.id}
                plugin={plugin}
                installed={isInstalled}
                disabled={loading || saving || blockedByLimit}
                disabledReason={
                  blockedByLimit
                    ? `You can install up to ${MAX_INSTALLED_PLUGINS} plugins.`
                    : undefined
                }
                connectors={connectors}
                onToggle={() => void setPluginInstalled(plugin.id, !isInstalled)}
                onOpenConnectors={onOpenConnectors}
                onUsePrompt={onUsePrompt}
              />
            );
          })}
        </div>
      )}
      <p className="max-w-2xl px-4 text-[11px] leading-relaxed text-neutral-400 sm:px-5">
        Plugins add a workflow Sara follows in your chats and use connectors you connect with your
        own accounts. They never run code, and Sara still asks before any tool takes an action.
      </p>
    </div>
  );
};

export default CustomizePluginsTab;
