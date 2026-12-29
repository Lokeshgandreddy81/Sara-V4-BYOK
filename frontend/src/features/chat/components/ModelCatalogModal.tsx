import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, ChevronRight, Search, X } from "lucide-react";
import {
  getChatModels,
  getModelMeta,
  PROVIDER_CATALOG,
  PROVIDER_IDS,
  isProviderRetired,
  type ProviderId,
} from "@charan-interiors/contracts";
import { useModelCatalog, type DiscoveredProviderModel } from "../../customize/publicApi";
import type { AiModelId, AiModelOption } from "./chatTypes";
import { useModalFocusTrap } from "../hooks/useModalFocusTrap";

function formatCatalogTokenLimit(tokens: number): string {
  if (tokens >= 1_000_000) {
    return `${(tokens / 1_000_000).toFixed(1).replace(/\.?0+$/, "")}M`;
  }
  if (tokens >= 1_000) return `${Math.round(tokens / 1_000)}K`;
  return tokens.toLocaleString();
}

export function stripFreeSuffix(name: string): string {
  return name.replace(/\s*\(free\)\s*$/i, "").trim();
}

export function isCatalogModelFree(metadata: ReturnType<typeof getModelMeta>): boolean {
  return (
    metadata.isFree === true ||
    metadata.upstreamModelId.endsWith(":free") ||
    metadata.upstreamModelId === "openrouter/free" ||
    (metadata.pricing?.inputUsdPerMillion === 0 && metadata.pricing?.outputUsdPerMillion === 0)
  );
}

export function describeModelCapabilities(metadata: ReturnType<typeof getModelMeta>): string {
  return [
    metadata.inputModalities?.includes("image") ? "Images" : "Text",
    metadata.contextWindowTokens
      ? formatCatalogTokenLimit(metadata.contextWindowTokens)
      : undefined,
    metadata.supportsReasoning ? "Reasoning" : undefined,
    metadata.supportsTools ? "Tools" : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
}

interface ModelCatalogModalProps {
  selectedModel: AiModelId;
  selectedCustomModel?: string;
  selectedCustomProvider?: ProviderId;
  hasKey: (provider: ProviderId) => boolean;
  hasAccessToFreeModels?: boolean;
  discoveredModelsByProvider?: Partial<Record<ProviderId, DiscoveredProviderModel[]>>;
  googleModelAvailability: Record<string, boolean> | null;
  isCheckingGoogleModels: boolean;
  modalRef: React.RefObject<HTMLElement | null>;
  closeButtonRef: React.RefObject<HTMLButtonElement | null>;
  onSelectModel: (modelId: AiModelId) => void;
  onSelectDiscoveredModel?: (providerId: ProviderId, upstreamModelId: string) => void;
  /** Opens provider key settings from an unconnected provider's section. */
  onConnectProvider?: (providerId: ProviderId) => void;
  /** Keys need an account, so a signed-out picker asks people to sign in first. */
  signedIn?: boolean;
  onClose: () => void;
}

export type ModelTypeFilter = "all" | "free" | "paid";
export type ProviderFilter = "all" | ProviderId;
type CatalogFilter = ModelTypeFilter | "connected";

export interface ProviderFilterOption {
  id: ProviderId;
  label: string;
  connected: boolean;
}

const MODEL_FILTER_OPTIONS: ReadonlyArray<{ id: ModelTypeFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "free", label: "Free" },
  { id: "paid", label: "Paid" },
];

export function ProviderFilterDropdown({
  value,
  options,
  onChange,
  size = "sm",
  showConnectionStatus = true,
}: {
  value: ProviderFilter;
  options: readonly ProviderFilterOption[];
  onChange: (next: ProviderFilter) => void;
  size?: "sm" | "md";
  showConnectionStatus?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopImmediatePropagation();
        event.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  const normalizedValue: ProviderFilter =
    value !== "all" && isOpenRouterProvider(value) ? "openrouter" : value;
  const activeOption = options.find((opt) => opt.id === normalizedValue);
  const allLabel = size === "md" ? "All providers" : "Providers";
  const activeLabel = activeOption?.label ?? allLabel;
  const connectedOptions = options.filter((opt) => opt.connected);
  const unconnectedOptions = options.filter((opt) => !opt.connected);

  const renderOption = (opt: ProviderFilterOption) => {
    const isSelected = opt.id === normalizedValue;
    return (
      <button
        key={opt.id}
        type="button"
        role="option"
        aria-selected={isSelected}
        onClick={() => {
          onChange(opt.id);
          setOpen(false);
        }}
        className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-[2px] border-0 px-2.5 py-1.5 text-left text-[11.5px] transition-colors ${
          isSelected
            ? "bg-[var(--surface-inset,#f2f2f2)] font-medium text-[var(--text-strong,#161616)]"
            : "bg-transparent font-normal text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--theme-picker-row-hover,var(--surface-raised))] hover:text-[var(--text-strong,#161616)]"
        }`}
      >
        <span className="truncate">{opt.label}</span>
        <span className="flex shrink-0 items-center gap-1.5">
          {showConnectionStatus && opt.connected && (
            <span className="text-[10px] font-medium text-emerald-700">Connected</span>
          )}
          {isSelected && (
            <Check size={12} strokeWidth={2} className="shrink-0 text-[var(--text-strong)]" />
          )}
        </span>
      </button>
    );
  };

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        data-testid="provider-filter-dropdown"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Filter provider: ${activeOption?.label ?? "All providers"}`}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        className={`inline-flex cursor-pointer items-center justify-between gap-1.5 rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-raised,#fafafa)] text-[var(--text-strong,#161616)] transition-colors hover:border-[var(--text-muted,#808080)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--text-muted,#808080)] ${
          size === "md"
            ? "h-9 min-w-[136px] max-w-[190px] px-2.5 text-[12.5px] font-medium"
            : "h-6 max-w-[126px] px-2 text-[11px] font-medium"
        }`}
      >
        <span className="truncate">{activeLabel}</span>
        <ChevronDown
          size={size === "md" ? 13 : 11}
          aria-hidden="true"
          className={`shrink-0 text-[var(--text-muted,#808080)] transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Filter models by provider"
          onClick={(e) => e.stopPropagation()}
          className={`cool-scrollbar absolute right-0 top-[calc(100%+4px)] z-[120] max-h-[292px] overflow-y-auto rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--theme-picker-bg,var(--surface-base,#ffffff))] p-0.5 shadow-[0_10px_28px_rgba(0,0,0,0.22)] ${
            size === "md" ? "min-w-[206px]" : "min-w-[172px]"
          }`}
        >
          <button
            type="button"
            role="option"
            aria-selected={normalizedValue === "all"}
            onClick={() => {
              onChange("all");
              setOpen(false);
            }}
            className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-[2px] border-0 px-2.5 py-1.5 text-left text-[11.5px] transition-colors ${
              normalizedValue === "all"
                ? "bg-[var(--surface-inset,#f2f2f2)] font-medium text-[var(--text-strong,#161616)]"
                : "bg-transparent font-normal text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--theme-picker-row-hover,var(--surface-raised))] hover:text-[var(--text-strong,#161616)]"
            }`}
          >
            <span>All providers</span>
            {normalizedValue === "all" && (
              <Check size={12} strokeWidth={2} className="shrink-0 text-[var(--text-strong)]" />
            )}
          </button>
          {connectedOptions.map(renderOption)}
          {connectedOptions.length > 0 && unconnectedOptions.length > 0 && (
            <div className="my-1 mx-1.5 border-t border-[var(--border-weak,rgba(0,0,0,0.08))]" />
          )}
          {unconnectedOptions.map(renderOption)}
        </div>
      )}
    </div>
  );
}

export function ModelFilterDropdown({
  value,
  onChange,
  size = "sm",
}: {
  value: ModelTypeFilter;
  onChange: (next: ModelTypeFilter) => void;
  size?: "sm" | "md";
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopImmediatePropagation();
        event.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  const activeLabel = MODEL_FILTER_OPTIONS.find((opt) => opt.id === value)?.label ?? "All";

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        data-testid="model-filter-dropdown"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Filter models: ${activeLabel}`}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        className={`inline-flex cursor-pointer items-center justify-between gap-2 rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-raised,#fafafa)] text-[var(--text-strong,#161616)] transition-colors hover:border-[var(--text-muted,#808080)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--text-muted,#808080)] ${
          size === "md"
            ? "h-9 min-w-[92px] px-2.5 text-[12.5px] font-medium"
            : "h-6 min-w-[78px] px-2 text-[11px] font-medium"
        }`}
      >
        <span>{activeLabel}</span>
        <ChevronDown
          size={size === "md" ? 13 : 11}
          aria-hidden="true"
          className={`shrink-0 text-[var(--text-muted,#808080)] transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Filter models by type"
          onClick={(e) => e.stopPropagation()}
          className="absolute right-0 top-[calc(100%+4px)] z-[120] min-w-[112px] overflow-hidden rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--theme-picker-bg,var(--surface-base,#ffffff))] p-0.5 shadow-[0_10px_28px_rgba(0,0,0,0.22)]"
        >
          {MODEL_FILTER_OPTIONS.map((opt) => {
            const isSelected = opt.id === value;
            return (
              <button
                key={opt.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(opt.id);
                  setOpen(false);
                }}
                className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-[2px] border-0 px-2.5 py-1.5 text-left text-[11.5px] transition-colors ${
                  isSelected
                    ? "bg-[var(--surface-inset,#f2f2f2)] font-medium text-[var(--text-strong,#161616)]"
                    : "bg-transparent font-normal text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--theme-picker-row-hover,var(--surface-raised))] hover:text-[var(--text-strong,#161616)]"
                }`}
              >
                <span>{opt.label}</span>
                {isSelected && (
                  <Check size={12} strokeWidth={2} className="shrink-0 text-[var(--text-strong)]" />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface ProviderSection {
  id: string;
  label: string;
  connected: boolean;
  isFree?: boolean;
  providerId?: ProviderId;
  models: AiModelOption[];
  discoveredModels: DiscoveredProviderModel[];
  /** Tracks which provider key supplied each merged live model (e.g. custom vs openrouter). */
  discoveredSourceById?: Partial<Record<string, ProviderId>>;
  /** The user's configured custom model id when it runs on this section's provider. */
  customModelId?: string;
  /**
   * Unconnected providers start folded while browsing so connected ones stay on screen; a
   * search always shows its matches.
   */
  collapsed: boolean;
}

const OPENROUTER_MERGED_PROVIDERS: readonly ProviderId[] = ["openrouter", "custom"];

function isOpenRouterProvider(providerId: ProviderId): boolean {
  return providerId === "openrouter" || providerId === "custom";
}

function modelMatchesFilter(model: AiModelOption, filter: CatalogFilter): boolean {
  const isFree = isCatalogModelFree(getModelMeta(model.id));
  if (filter === "free") return isFree;
  if (filter === "paid") return !isFree;
  return true;
}

function discoveredMatchesFilter(item: DiscoveredProviderModel, filter: CatalogFilter): boolean {
  const isFree = item.isFree ?? item.id.endsWith(":free");
  if (filter === "free") return isFree;
  if (filter === "paid") return !isFree;
  return true;
}

function normalizeCatalogProvider(provider: ProviderId): ProviderId {
  return isOpenRouterProvider(provider) ? "openrouter" : provider;
}

function getProviderDisplayLabel(providerId: ProviderId): string {
  return providerId === "openrouter"
    ? "OpenRouter"
    : (PROVIDER_CATALOG[providerId]?.name ?? providerId);
}

/**
 * Returns the deduplicated provider families available in the catalog picker, ordered with
 * connected providers first and `OpenRouter` merged into a single entry.
 */
export function buildModelCatalogProviderOptions({
  catalogModels = getChatModels(),
  hasKey,
  hasAccessToFreeModels,
  customModel,
}: {
  catalogModels?: AiModelOption[];
  hasKey: (provider: ProviderId) => boolean;
  hasAccessToFreeModels?: boolean;
  customModel?: { modelId: string; provider: ProviderId } | undefined;
}): ProviderFilterOption[] {
  const freeReady = hasAccessToFreeModels ?? hasKey("custom");
  const activeCatalogModels = catalogModels.filter(
    (model) => !isProviderRetired(getModelMeta(model.id).provider) && model.id !== "custom-model"
  );
  const configuredCustomModelId = customModel?.modelId.trim();
  const isProviderConnected = (providerId: ProviderId): boolean =>
    providerId === "openrouter"
      ? hasKey("openrouter") || hasKey("custom") || freeReady
      : hasKey(providerId);
  const providerOrder = [
    ...new Set([
      ...activeCatalogModels.map((model) =>
        normalizeCatalogProvider(getModelMeta(model.id).provider)
      ),
      ...(configuredCustomModelId && customModel && !isProviderRetired(customModel.provider)
        ? [normalizeCatalogProvider(customModel.provider)]
        : []),
      ...(hasKey("openrouter") || hasKey("custom") || freeReady ? (["openrouter"] as const) : []),
    ]),
  ];
  const catalogRank = (provider: ProviderId) => PROVIDER_IDS.indexOf(provider);
  return providerOrder
    .sort(
      (a, b) =>
        (isProviderConnected(a) ? 0 : 1) - (isProviderConnected(b) ? 0 : 1) ||
        catalogRank(a) - catalogRank(b)
    )
    .map((id) => ({
      id,
      label: getProviderDisplayLabel(id),
      connected: isProviderConnected(id),
    }));
}

/**
 * Searchable, provider-grouped model catalog matching OpenCode's catalog hierarchy
 * and the composer model dropdown's availability metadata.
 */
export function buildModelCatalogSections({
  catalogModels = getChatModels(),
  hasKey,
  hasAccessToFreeModels,
  discoveredModelsByProvider,
  customModel,
  selectedModel,
  query,
  filter,
  providerFilter = "all",
}: {
  catalogModels?: AiModelOption[];
  hasKey: (provider: ProviderId) => boolean;
  hasAccessToFreeModels?: boolean;
  discoveredModelsByProvider?: Partial<Record<ProviderId, DiscoveredProviderModel[]>>;
  customModel?: { modelId: string; provider: ProviderId } | undefined;
  /** Keeps the section holding the current selection open. */
  selectedModel?: AiModelId | undefined;
  query: string;
  filter: CatalogFilter;
  providerFilter?: ProviderFilter;
}): ProviderSection[] {
  const freeReady = hasAccessToFreeModels ?? hasKey("custom");
  const normalizedQuery = query.trim().toLowerCase();
  const normalizedProviderFilter: ProviderFilter =
    providerFilter !== "all" ? normalizeCatalogProvider(providerFilter) : "all";
  const matchesQuery = (model: AiModelOption, providerLabel: string) => {
    if (!normalizedQuery) return true;
    const meta = getModelMeta(model.id);
    const haystack = [
      model.name,
      model.id,
      meta.upstreamModelId,
      providerLabel,
      describeModelCapabilities(meta),
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(normalizedQuery);
  };
  const matchesDiscoveredQuery = (item: DiscoveredProviderModel, providerLabel: string) => {
    if (!normalizedQuery) return true;
    return [item.id, item.name, providerLabel].join(" ").toLowerCase().includes(normalizedQuery);
  };

  const sections: ProviderSection[] = [];
  // Merge legacy `custom` (curated OpenRouter free/low-cost entries + custom IDs) and
  // `openrouter` (full catalog) into a single OpenRouter section so models never duplicate.
  const activeCatalogModels = catalogModels.filter(
    (model) => !isProviderRetired(getModelMeta(model.id).provider) && model.id !== "custom-model"
  );
  const configuredCustomModelId = customModel?.modelId.trim();
  const providerOrder = [
    ...new Set([
      ...activeCatalogModels.map((model) =>
        normalizeCatalogProvider(getModelMeta(model.id).provider)
      ),
      ...(configuredCustomModelId && customModel && !isProviderRetired(customModel.provider)
        ? [normalizeCatalogProvider(customModel.provider)]
        : []),
      ...(hasKey("openrouter") || hasKey("custom") || freeReady ? (["openrouter"] as const) : []),
    ]),
  ];
  const isProviderConnected = (providerId: ProviderId): boolean =>
    providerId === "openrouter"
      ? hasKey("openrouter") || hasKey("custom") || freeReady
      : hasKey(providerId);
  const catalogRank = (provider: ProviderId) => PROVIDER_IDS.indexOf(provider);
  const sortedProviders = providerOrder.sort(
    (a, b) =>
      (isProviderConnected(a) ? 0 : 1) - (isProviderConnected(b) ? 0 : 1) ||
      catalogRank(a) - catalogRank(b)
  );
  const selectedProvider =
    selectedModel && selectedModel !== "custom-model"
      ? normalizeCatalogProvider(getModelMeta(selectedModel).provider)
      : customModel
        ? normalizeCatalogProvider(customModel.provider)
        : undefined;

  for (const providerId of sortedProviders) {
    if (normalizedProviderFilter !== "all" && providerId !== normalizedProviderFilter) continue;
    const isOpenRouter = providerId === "openrouter";
    const connected = isProviderConnected(providerId);
    if (filter === "connected" && !connected) continue;
    const providerLabel = getProviderDisplayLabel(providerId);
    const searchLabel = isOpenRouter ? "OpenRouter Free" : providerLabel;
    const memberProviders: readonly ProviderId[] = isOpenRouter
      ? OPENROUTER_MERGED_PROVIDERS
      : [providerId];

    // Curated free models lead the OpenRouter section so recommended entries stay at the top.
    // Deduplicate by upstreamModelId so a curated `custom` entry and its generated `openrouter/*`
    // mirror never both appear.
    const seenCatalogUpstreamIds = new Set<string>();
    const providerModels = activeCatalogModels
      .filter((model) => memberProviders.includes(getModelMeta(model.id).provider))
      .sort((a, b) => {
        const aMeta = getModelMeta(a.id);
        const bMeta = getModelMeta(b.id);
        const aFree = isCatalogModelFree(aMeta) ? 0 : 1;
        const bFree = isCatalogModelFree(bMeta) ? 0 : 1;
        if (aFree !== bFree) return aFree - bFree;
        if (isOpenRouter) {
          const aCustom = aMeta.provider === "custom" ? 0 : 1;
          const bCustom = bMeta.provider === "custom" ? 0 : 1;
          return aCustom - bCustom;
        }
        return 0;
      })
      .filter((model) => {
        const upstreamId = getModelMeta(model.id).upstreamModelId.trim().toLowerCase();
        if (seenCatalogUpstreamIds.has(upstreamId)) return false;
        seenCatalogUpstreamIds.add(upstreamId);
        return true;
      });
    const models = providerModels.filter(
      (model) => modelMatchesFilter(model, filter) && matchesQuery(model, searchLabel)
    );
    // Live models that are already catalog entries show once, as the catalog entry, even
    // when the search or filter hides that entry.
    const catalogUpstreamIds = seenCatalogUpstreamIds;
    const discoveredModels: DiscoveredProviderModel[] = [];
    const discoveredSourceById: Partial<Record<string, ProviderId>> = {};
    const seenDiscoveredIds = new Set<string>();
    if (connected) {
      for (const memberId of memberProviders) {
        if (!hasKey(memberId) && !(memberId === "custom" && freeReady)) continue;
        if (PROVIDER_CATALOG[memberId]?.modelListKind === "agent") continue;
        for (const item of discoveredModelsByProvider?.[memberId] ?? []) {
          const normalizedItemId = item.id.trim().toLowerCase();
          if (
            catalogUpstreamIds.has(normalizedItemId) ||
            seenDiscoveredIds.has(normalizedItemId) ||
            !discoveredMatchesFilter(item, filter) ||
            !matchesDiscoveredQuery(item, searchLabel)
          ) {
            continue;
          }
          seenDiscoveredIds.add(normalizedItemId);
          discoveredSourceById[item.id] = memberId;
          discoveredModels.push(item);
        }
      }
    }
    const normalizedCustomModelId = configuredCustomModelId?.toLowerCase();
    const sectionCustomModelId =
      configuredCustomModelId &&
      normalizedCustomModelId &&
      customModel &&
      memberProviders.includes(customModel.provider) &&
      !catalogUpstreamIds.has(normalizedCustomModelId) &&
      !seenDiscoveredIds.has(normalizedCustomModelId) &&
      filter !== "free" &&
      filter !== "paid" &&
      matchesDiscoveredQuery(
        { id: configuredCustomModelId, name: configuredCustomModelId },
        `${providerLabel} custom`
      )
        ? configuredCustomModelId
        : undefined;
    if (models.length === 0 && discoveredModels.length === 0 && !sectionCustomModelId) continue;
    sections.push({
      id: providerId,
      label: providerLabel,
      connected,
      providerId,
      models,
      discoveredModels,
      ...(Object.keys(discoveredSourceById).length > 0 ? { discoveredSourceById } : {}),
      ...(sectionCustomModelId ? { customModelId: sectionCustomModelId } : {}),
      collapsed:
        normalizedProviderFilter === "all" &&
        !connected &&
        !normalizedQuery &&
        providerId !== selectedProvider &&
        filter !== "free",
    });
  }

  return sections;
}

export function ModelCatalogModal({
  selectedModel,
  selectedCustomModel,
  selectedCustomProvider,
  hasKey,
  hasAccessToFreeModels,
  discoveredModelsByProvider,
  googleModelAvailability,
  isCheckingGoogleModels: _isCheckingGoogleModels,
  modalRef,
  closeButtonRef,
  onSelectModel,
  onSelectDiscoveredModel,
  onConnectProvider,
  signedIn = true,
  onClose,
}: ModelCatalogModalProps) {
  const { models: catalogModels, failed } = useModelCatalog();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<CatalogFilter>("all");
  const [providerFilter, setProviderFilter] = useState<ProviderFilter>("all");
  const [expandedSections, setExpandedSections] = useState<ReadonlySet<string>>(() => new Set());
  const toggleSection = (sectionId: string) =>
    setExpandedSections((current) => {
      const next = new Set(current);
      if (next.has(sectionId)) next.delete(sectionId);
      else next.add(sectionId);
      return next;
    });
  useModalFocusTrap(true, modalRef, onClose);

  const customModelEntry = useMemo(
    () =>
      selectedCustomModel?.trim() && selectedCustomProvider
        ? { modelId: selectedCustomModel, provider: selectedCustomProvider }
        : undefined,
    [selectedCustomModel, selectedCustomProvider]
  );

  const providerOptions = useMemo(
    () =>
      buildModelCatalogProviderOptions({
        catalogModels,
        hasKey,
        hasAccessToFreeModels,
        customModel: customModelEntry,
      }),
    [catalogModels, customModelEntry, hasAccessToFreeModels, hasKey]
  );

  const effectiveProviderFilter: ProviderFilter =
    providerFilter !== "all" && providerOptions.some((opt) => opt.id === providerFilter)
      ? providerFilter
      : "all";

  const sections = useMemo(
    () =>
      buildModelCatalogSections({
        catalogModels,
        hasKey,
        hasAccessToFreeModels,
        discoveredModelsByProvider,
        customModel: customModelEntry,
        selectedModel,
        query,
        filter,
        providerFilter: effectiveProviderFilter,
      }),
    [
      catalogModels,
      customModelEntry,
      discoveredModelsByProvider,
      effectiveProviderFilter,
      filter,
      hasAccessToFreeModels,
      hasKey,
      query,
      selectedModel,
    ]
  );

  const selectedProviderLabel =
    effectiveProviderFilter !== "all"
      ? (providerOptions.find((opt) => opt.id === effectiveProviderFilter)?.label ??
        getProviderDisplayLabel(effectiveProviderFilter))
      : undefined;
  const hasActiveFilters =
    effectiveProviderFilter !== "all" || filter !== "all" || query.trim().length > 0;
  const emptyMessage = query.trim()
    ? `No models match “${query.trim()}”.`
    : selectedProviderLabel && (filter === "free" || filter === "paid")
      ? `No ${filter} models under ${selectedProviderLabel}.`
      : filter === "free" || filter === "paid"
        ? `No ${filter} models available.`
        : selectedProviderLabel
          ? `No models available under ${selectedProviderLabel}.`
          : "No models available.";

  const modalContent = (
    <div
      data-chat-surface="opencode"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs animate-in fade-in duration-150"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="model-catalog-title"
        tabIndex={-1}
        className="flex max-h-[min(80vh,720px)] w-full max-w-2xl flex-col overflow-hidden rounded-[12px] border-0 bg-[var(--surface-base,#ffffff)] shadow-[0_0_0_0.5px_rgba(0,0,0,0.12),0_16px_40px_rgba(0,0,0,0.14)] animate-in zoom-in-95 duration-150"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="shrink-0 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] px-5 pt-4 pb-3 sm:px-6">
          <div className="flex items-center justify-between gap-3">
            <h2
              id="model-catalog-title"
              className="font-serif text-lg font-normal tracking-tight text-[var(--text-strong,#161616)]"
            >
              Models
            </h2>
            <button
              ref={closeButtonRef}
              type="button"
              aria-label="Close model catalog"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-[6px] border-0 text-[var(--text-muted,#808080)] transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))] cursor-pointer"
            >
              <X size={17} />
            </button>
          </div>

          {failed && (
            <p role="status" className="mt-1.5 text-[11px] text-[var(--text-muted)]">
              Curated models only.
            </p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search
                size={14}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted,#808080)]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search models or providers…"
                aria-label="Search models or providers"
                className="h-9 w-full rounded-[8px] border-[0.5px] border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] pl-8 pr-3 text-[13px] text-[var(--text-strong,#161616)] placeholder:text-[var(--text-muted,#808080)] outline-none transition-colors focus:border-black/25 focus:bg-[var(--surface-base,#ffffff)]"
              />
            </div>
            <ProviderFilterDropdown
              value={effectiveProviderFilter}
              options={providerOptions}
              onChange={setProviderFilter}
              size="md"
            />
            <ModelFilterDropdown
              value={filter === "connected" ? "all" : filter}
              onChange={(next) => setFilter(next)}
              size="md"
            />
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 cool-scrollbar sm:px-6">
          {sections.length === 0 ? (
            <div className="py-12 text-center text-sm text-neutral-500">
              <p className="m-0">{emptyMessage}</p>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setProviderFilter("all");
                    setFilter("all");
                  }}
                  className="mt-3 cursor-pointer rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-1 text-[12px] font-medium text-[var(--text-strong,#161616)] transition-colors hover:border-[var(--text-muted,#808080)]"
                >
                  Clear filters
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {sections.map((section) => {
                const isFolded = section.collapsed && !expandedSections.has(section.id);
                const modelCount =
                  section.models.length +
                  section.discoveredModels.length +
                  (section.customModelId ? 1 : 0);
                return (
                  <section key={section.id} aria-label={`${section.label} models`}>
                    <div className="flex items-center justify-between gap-2 px-2.5 pb-1.5">
                      {section.collapsed ? (
                        <button
                          type="button"
                          onClick={() => toggleSection(section.id)}
                          aria-expanded={!isFolded}
                          aria-label={`${isFolded ? "Show" : "Hide"} ${section.label} models`}
                          className="flex min-w-0 items-center gap-1 rounded-[4px] border-0 bg-transparent p-0 text-[11px] font-semibold uppercase tracking-wider text-neutral-500 transition-colors hover:text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))] cursor-pointer"
                        >
                          <ChevronRight
                            size={12}
                            aria-hidden="true"
                            className={`shrink-0 transition-transform ${isFolded ? "" : "rotate-90"}`}
                          />
                          <span className="truncate">{section.label}</span>
                          <span className="rounded-full bg-[var(--surface-inset,#f2f2f2)] px-1.5 text-[10px] font-medium normal-case tracking-normal tabular-nums text-neutral-500">
                            {modelCount}
                          </span>
                        </button>
                      ) : (
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                          {section.label}
                        </span>
                      )}
                      {!section.connected && section.providerId && onConnectProvider ? (
                        <button
                          type="button"
                          onClick={() => onConnectProvider(section.providerId!)}
                          aria-label={
                            signedIn
                              ? `Connect ${section.label} key`
                              : `Sign in to connect a ${section.label} key`
                          }
                          className="rounded-full border-[0.5px] border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-strong,#161616)] transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))] cursor-pointer"
                        >
                          {signedIn ? "Connect key" : "Sign in to connect"}
                        </button>
                      ) : section.connected ? (
                        <span className="text-[10.5px] font-medium text-emerald-700">
                          Connected
                        </span>
                      ) : (
                        <span className="text-[10.5px] font-medium text-neutral-400">
                          Key required
                        </span>
                      )}
                    </div>
                    {!isFolded && (
                      <div className="space-y-1">
                        {section.models.map((model) => {
                          const isSelected = model.id === selectedModel;
                          const googleModelNotListed =
                            section.providerId === "google" &&
                            googleModelAvailability?.[model.id] === false;
                          return (
                            <button
                              key={model.id}
                              type="button"
                              onClick={() => onSelectModel(model.id)}
                              disabled={googleModelNotListed}
                              aria-label={
                                googleModelNotListed ? `${model.name}, not listed` : model.name
                              }
                              className={`flex w-full items-center justify-between gap-3 rounded-[6px] border-0 px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))] ${
                                isSelected
                                  ? "bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-strong,#161616)] font-medium"
                                  : "text-[var(--text-strong,#161616)] hover:bg-[var(--surface-raised,#fafafa)]"
                              } ${
                                googleModelNotListed
                                  ? "cursor-not-allowed opacity-55 hover:bg-transparent"
                                  : "cursor-pointer"
                              }`}
                            >
                              <span className="min-w-0">
                                <span className="block truncate text-[13px] font-semibold leading-snug text-[var(--text-strong,#161616)]">
                                  {stripFreeSuffix(model.name)}
                                </span>
                                <span className="mt-0.5 block truncate text-[11px] font-normal text-[var(--text-muted,#808080)]">
                                  {googleModelNotListed
                                    ? "Not listed"
                                    : describeModelCapabilities(getModelMeta(model.id))}
                                </span>
                              </span>
                              <span className="flex shrink-0 items-center gap-2">
                                {googleModelAvailability?.[model.id] === true &&
                                  section.providerId === "google" && (
                                    <span className="text-[10.5px] font-medium text-emerald-700">
                                      Listed
                                    </span>
                                  )}
                                {isSelected && !googleModelNotListed && (
                                  <Check size={15} className="shrink-0 text-[var(--text-strong,#161616)]" />
                                )}
                              </span>
                            </button>
                          );
                        })}
                        {onSelectDiscoveredModel &&
                          section.providerId &&
                          section.discoveredModels.map((item) => {
                            const sourceProviderId =
                              section.discoveredSourceById?.[item.id] ?? section.providerId!;
                            const isLiveSelected =
                              selectedModel === "custom-model" &&
                              selectedCustomProvider === sourceProviderId &&
                              selectedCustomModel === item.id;
                            return (
                              <button
                                key={`live:${sourceProviderId}:${item.id}`}
                                type="button"
                                onClick={() => onSelectDiscoveredModel(sourceProviderId, item.id)}
                                className={`flex w-full items-center justify-between gap-3 rounded-[6px] border-0 px-2.5 py-2 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))] ${
                                  isLiveSelected
                                    ? "bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-strong,#161616)] font-medium"
                                    : "text-[var(--text-strong,#161616)] hover:bg-[var(--surface-raised,#fafafa)]"
                                }`}
                              >
                                <span className="min-w-0">
                                  <span className="block truncate text-[12.5px] font-medium text-neutral-900">
                                    {stripFreeSuffix(item.name)}
                                  </span>
                                  <span className="mt-0.5 block truncate font-mono text-[10.5px] text-neutral-400">
                                    {item.id}
                                  </span>
                                </span>
                                <span className="flex shrink-0 items-center gap-2">
                                  <span className="text-[10px] font-medium text-emerald-700">
                                    Live
                                  </span>
                                  {isLiveSelected && (
                                    <Check size={15} className="shrink-0 text-[var(--text-strong,#161616)]" />
                                  )}
                                </span>
                              </button>
                            );
                          })}
                        {section.customModelId && (
                          <button
                            type="button"
                            onClick={() => onSelectModel("custom-model")}
                            aria-label={`${section.customModelId}, custom model`}
                            className={`flex w-full items-center justify-between gap-3 rounded-[6px] border-0 px-2.5 py-2 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))] ${
                              selectedModel === "custom-model"
                                ? "bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-strong,#161616)] font-medium"
                                : "text-[var(--text-strong,#161616)] hover:bg-[var(--surface-raised,#fafafa)]"
                            }`}
                          >
                            <span className="min-w-0">
                              <span className="block truncate font-mono text-[12.5px] font-medium text-neutral-900">
                                {section.customModelId}
                              </span>
                            </span>
                            <span className="flex shrink-0 items-center gap-2">
                              <span className="rounded-full border-[0.5px] border-[var(--border-weak,rgba(0,0,0,0.12))] px-1.5 text-[10px] font-medium text-neutral-600">
                                Custom
                              </span>
                              {selectedModel === "custom-model" && (
                                <Check size={15} className="shrink-0 text-neutral-950" />
                              )}
                            </span>
                          </button>
                        )}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(modalContent, document.body) : modalContent;
}
