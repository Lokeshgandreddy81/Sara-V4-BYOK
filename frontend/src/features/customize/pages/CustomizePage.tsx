import { useModelCatalog } from "../services/modelCatalog";
import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import {
  Search,
  ChevronDown,
  Eye,
  EyeOff,
  Trash2,
  ExternalLink,
  X,
  KeyRound,
  Check,
} from "lucide-react";
import {
  PROVIDER_CATALOG,
  ACTIVE_PROVIDER_IDS,
  PROVIDER_IDS,
  isProviderRetired,
  resolveLiveModelId,
  DEFAULT_MODEL_ID,
  providerAuthMethods,
  type ProviderId,
  type ModelMetadata,
} from "@charan-interiors/contracts";
import { CreatorLogo } from "../../benchmarks/publicApi";
import { useProviderKeys } from "../services/keyStore";
import { useChatAuth } from "../../../app/auth/useChatAuth";
import { ColorThemePicker } from "../../../app/theme/ColorThemePicker";

import { CustomizeSkillsTab } from "../../skills";
import { CustomizePluginsTab } from "../../plugins";
import { CustomizeIntroModal } from "../components/CustomizeIntroModal";
import { ConnectorsPanel } from "../components/ConnectorsPanel";
import { MemoryManagerPanel } from "../components/MemoryManagerPanel";
import { UsageBudgetPanel } from "../components/UsageBudgetPanel";
import { ProviderSignInRow } from "../components/ProviderSignIn";
import { useProviderOAuthReturn } from "../services/useProviderOAuthReturn";
import { readProviderOAuthReturn } from "../services/providerOAuth";
import { DIRECTORY_FILTER_SLOT_ID } from "../components/DirectoryToolbar";
import { useFeatureIntroModal } from "../../../app/hooks/useFeatureIntroModal";
import {
  LocalModelSettingsPanel,
  LOCAL_MODEL_CONFIG_CHANGED_EVENT,
  LOCAL_MODEL_STORAGE_KEY,
  loadLocalModelConfig,
  saveLocalModelConfig,
  type LocalModelConfig,
} from "../../chat/publicApi";

export type CustomizeCategory =
  "Skills" | "Connectors" | "Plugins" | "Providers" | "Memory" | "Usage" | "Themes";
export type CustomizeSubTab = "Yours" | "Discover";

export interface CustomizeScreenProps {
  initialCategory?: CustomizeCategory;
  onOpenConversation?: ((conversationId: string) => void) | undefined;
}

const SlidersFilterIcon: React.FC<{ size?: number; className?: string }> = ({
  size = 15,
  className = "text-neutral-800",
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
  >
    <line x1="3" y1="2" x2="3" y2="14" />
    <circle cx="3" cy="5" r="1.8" fill="white" stroke="currentColor" strokeWidth="1.5" />
    <line x1="8" y1="2" x2="8" y2="14" />
    <circle cx="8" cy="11" r="1.8" fill="white" stroke="currentColor" strokeWidth="1.5" />
    <line x1="13" y1="2" x2="13" y2="14" />
    <circle cx="13" cy="7" r="1.8" fill="white" stroke="currentColor" strokeWidth="1.5" />
  </svg>
);

// Retired providers remain in the contract for legacy credential cleanup, not discovery.
const PROVIDER_ORDER: readonly ProviderId[] = ACTIVE_PROVIDER_IDS;

const PROVIDER_LOGO_CREATOR: Record<ProviderId, string> = {
  anthropic: "anthropic",
  openai: "openai",
  google: "google",
  deepseek: "deepseek",
  kimi: "kimi",
  qwen: "qwen",
  xai: "xai",
  openrouter: "openrouter",
  groq: "groq",
  mistral: "mistral",
  together: "together",
  fireworks: "fireworks",
  perplexity: "perplexity",
  cohere: "cohere",
  nebius: "nebius",
  novita: "novita",
  nvidia: "nvidia",
  cloudflare: "cloudflare",
  ollama: "ollama",
  "github-models": "github",
  azure: "microsoft",
  "google-vertex": "google",
  "amazon-bedrock": "amazon",
  custom: "openrouter",
};

export const CustomizeScreen: React.FC<CustomizeScreenProps> = ({
  initialCategory = "Providers",
  onOpenConversation,
}) => {
  const { isOpen: isIntroOpen, closeIntro: handleCloseIntro } = useFeatureIntroModal("customize");
  const { user, signIn } = useChatAuth();
  const userId = user?.uid;
  const currentUserIdRef = useRef<string | undefined>(userId);
  currentUserIdRef.current = userId;
  const [activeCategory, setActiveCategory] = useState<CustomizeCategory>(initialCategory);
  const [isLocalModelsExpanded, setIsLocalModelsExpanded] = useState(false);
  const [localModelConfig, setLocalModelConfig] = useState<LocalModelConfig>(() =>
    loadLocalModelConfig()
  );
  const handleChangeLocalModelConfig = useCallback((next: LocalModelConfig) => {
    setLocalModelConfig(saveLocalModelConfig(next));
  }, []);
  useEffect(() => {
    const syncFromStorage = () => {
      setLocalModelConfig(loadLocalModelConfig());
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === LOCAL_MODEL_STORAGE_KEY) {
        syncFromStorage();
      }
    };
    const handleLocalEvent = (event: Event) => {
      const detail = (event as CustomEvent<LocalModelConfig>).detail;
      if (detail) {
        setLocalModelConfig(detail);
      } else {
        syncFromStorage();
      }
    };
    window.addEventListener("storage", handleStorage);
    window.addEventListener(LOCAL_MODEL_CONFIG_CHANGED_EVENT, handleLocalEvent);
    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener(LOCAL_MODEL_CONFIG_CHANGED_EVENT, handleLocalEvent);
    };
  }, []);
  const [subTab, setSubTab] = useState<CustomizeSubTab>("Discover");
  // A provider sign-in return opens that provider's card, so its progress is visible.
  const [expandedProviderId, setExpandedProviderId] = useState<ProviderId | null>(() =>
    typeof window !== "undefined" && readProviderOAuthReturn(window.location.search)
      ? "openrouter"
      : "anthropic"
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [providerStatusFilter, setProviderStatusFilter] = useState<
    "all" | "connected" | "unconnected"
  >("all");
  const [isAddMenuOpen, setIsAddMenuOpen] = useState(false);
  const [vaultAlertDismissed, setVaultAlertDismissed] = useState(false);

  const {
    baseUrls,
    customModelId,
    customModelProvider,
    connectedCount,
    unavailableProviders,
    providerStatusUnavailable,
    discoveredModelsByProvider,
    providerAvailabilityByProvider,
    verifyAndFetchModels,
    testProviderModel,
    setProviderKey,
    setProviderEndpoint,
    setCustomModel,
    setCustomProvider,
    deleteProviderKey,
    hasKey,
    hasAccountKey,
    providerConnections,
    refreshAccountProviders,
  } = useProviderKeys();
  const providerSignIn = useProviderOAuthReturn(userId, async (provider) => {
    await refreshAccountProviders();
    setExpandedProviderId(provider);
  });

  const [draftKeys, setDraftKeys] = useState<Partial<Record<ProviderId, string>>>({});
  const [draftUrls, setDraftUrls] = useState<Partial<Record<ProviderId, string>>>({});
  const [revealedMap, setRevealedMap] = useState<Partial<Record<ProviderId, boolean>>>({});
  const [draftOwnerId, setDraftOwnerId] = useState<string | null>(userId ?? null);
  const [isSavingMap, setIsSavingMap] = useState<Partial<Record<ProviderId, boolean>>>({});
  const [saveErrorMap, setSaveErrorMap] = useState<Partial<Record<ProviderId, string>>>({});
  const [selectedModelMap, setSelectedModelMap] = useState<Partial<Record<ProviderId, string>>>({});
  const [providerVerifyState, setProviderVerifyState] = useState<
    Partial<
      Record<
        ProviderId,
        {
          loading: boolean;
          valid: boolean | null;
          error: string | null;
        }
      >
    >
  >({});
  const [googleModelAccess, setGoogleModelAccess] = useState<{
    loading: boolean;
    available: Record<string, boolean> | null;
    error: string | null;
  }>({ loading: false, available: null, error: null });
  const [googleModelsModalOpen, setGoogleModelsModalOpen] = useState(false);
  const [googleModelsSearch, setGoogleModelsSearch] = useState("");
  useEffect(() => {
    if (!googleModelsModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setGoogleModelsModalOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [googleModelsModalOpen]);
  const [googleModelTests, setGoogleModelTests] = useState<
    Record<string, { loading: boolean; ok: boolean | null; message: string | null }>
  >({});
  const [providerModelTests, setProviderModelTests] = useState<
    Partial<Record<ProviderId, { loading: boolean; ok: boolean | null; message: string | null }>>
  >({});
  const [openModelDropdownId, setOpenModelDropdownId] = useState<ProviderId | null>(null);
  const [customProviderDropdownOpen, setCustomProviderDropdownOpen] = useState(false);
  const hasCurrentDrafts = draftOwnerId === (userId ?? null);
  const visibleDraftKeys = hasCurrentDrafts ? draftKeys : {};
  const visibleDraftUrls = hasCurrentDrafts ? draftUrls : {};
  const visibleRevealedMap = hasCurrentDrafts ? revealedMap : {};
  const visibleIsSavingMap = hasCurrentDrafts ? isSavingMap : {};
  const visibleSaveErrorMap = hasCurrentDrafts ? saveErrorMap : {};

  useEffect(() => {
    setDraftOwnerId(userId ?? null);
    setDraftKeys({});
    setDraftUrls({});
    setRevealedMap({});
    setIsSavingMap({});
    setSaveErrorMap({});
    setSelectedModelMap({});
    setOpenModelDropdownId(null);
    setGoogleModelAccess({ loading: false, available: null, error: null });
    setGoogleModelTests({});
    setProviderVerifyState({});
    setProviderModelTests({});
  }, [userId]);

  // Skills synchronization
  const [skillsCount, setSkillsCount] = useState<number>(0);
  const [directoryCount, setDirectoryCount] = useState<number>(0);
  const handleSkillsCountChange = useCallback((yoursCount: number, discoverCount: number) => {
    setSkillsCount(yoursCount);
    setDirectoryCount(discoverCount);
  }, []);
  const [isSkillCreatorOpen, setIsSkillCreatorOpen] = useState(false);
  const skillFileInputRef = useRef<HTMLInputElement>(null);

  // Plugins synchronization
  const [pluginsInstalledCount, setPluginsInstalledCount] = useState(0);
  const handlePluginsCountChange = useCallback((installed: number) => {
    setPluginsInstalledCount(installed);
  }, []);

  // Filter menu state
  const [isFilterMenuOpen, setIsFilterMenuOpen] = useState(false);
  const [selectedSkillCategory, setSelectedSkillCategory] = useState<string>("All");
  const [skillCategories, setSkillCategories] = useState<Array<{ id: string; name: string }>>([
    { id: "productivity", name: "Productivity" },
    { id: "engineering", name: "Engineering" },
    { id: "development", name: "Development" },
    { id: "data-analysis", name: "Data Analysis" },
    { id: "architecture", name: "Architecture" },
    { id: "database", name: "Database" },
    { id: "documentation", name: "Documentation" },
    { id: "python", name: "Python" },
    { id: "research", name: "Research" },
    { id: "writing", name: "Writing" },
  ]);
  const [skillScopeFilter, setSkillScopeFilter] = useState<string>("all");
  const [skillSortBy, setSkillSortBy] = useState<"popular" | "name" | "newest">("popular");

  const hasActiveFilters =
    activeCategory === "Skills"
      ? selectedSkillCategory !== "All" || skillScopeFilter !== "all" || skillSortBy !== "popular"
      : Boolean(searchQuery) || providerStatusFilter !== "all";

  const resetFilters = () => {
    if (activeCategory === "Skills") {
      setSelectedSkillCategory("All");
      setSkillScopeFilter("all");
      setSkillSortBy("popular");
    } else {
      setSearchQuery("");
      setProviderStatusFilter("all");
    }
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest("[data-model-dropdown]")) {
        setOpenModelDropdownId(null);
      }
      if (!target.closest("[data-provider-dropdown]")) {
        setCustomProviderDropdownOpen(false);
      }
      if (!target.closest("[data-filter-dropdown]")) {
        setIsFilterMenuOpen(false);
      }
      if (!target.closest("#customize-add-options") && !target.closest("[data-add-button]")) {
        setIsAddMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    setActiveCategory(initialCategory);
  }, [initialCategory]);

  const handleSaveProvider = async (providerId: ProviderId) => {
    if (isProviderRetired(providerId)) return;
    const requestUserId = userId ?? null;
    if (currentUserIdRef.current !== userId || draftOwnerId !== requestUserId) return;
    const rawKey = visibleDraftKeys[providerId] ?? "";
    const rawUrl = visibleDraftUrls[providerId] ?? baseUrls[providerId];
    // An emptied endpoint field is an explicit clear (`""`), not a no-op.
    const endpointOnlyUpdate = !rawKey.trim() && hasKey(providerId) && rawUrl !== undefined;
    if (!rawKey.trim() && !endpointOnlyUpdate) return;
    // Moving a saved key to a new endpoint needs the key typed again; resetting does not.
    const withoutSlash = (url: string) => url.trim().replace(/\/+$/, "");
    const { name: providerName, defaultBaseUrl } = PROVIDER_CATALOG[providerId];
    if (
      endpointOnlyUpdate &&
      withoutSlash(rawUrl ?? "") &&
      withoutSlash(rawUrl ?? "") !== withoutSlash(defaultBaseUrl) &&
      withoutSlash(rawUrl ?? "") !== withoutSlash(baseUrls[providerId] ?? "")
    ) {
      setSaveErrorMap((prev) => ({
        ...prev,
        [providerId]: `Enter your ${providerName} API key again to change the endpoint.`,
      }));
      return;
    }

    setIsSavingMap((prev) =>
      currentUserIdRef.current === userId ? { ...prev, [providerId]: true } : prev
    );
    try {
      if (rawKey.trim()) await setProviderKey(providerId, rawKey.trim(), rawUrl);
      else await setProviderEndpoint(providerId, rawUrl ?? "");
      if (currentUserIdRef.current !== userId) return;

      setSaveErrorMap((prev) => {
        if (currentUserIdRef.current !== userId) return prev;
        const next = { ...prev };
        delete next[providerId];
        return next;
      });
      setDraftKeys((prev) => {
        if (currentUserIdRef.current !== userId) return prev;
        const next = { ...prev };
        delete next[providerId];
        return next;
      });
      setDraftUrls((prev) => {
        if (currentUserIdRef.current !== userId) return prev;
        const next = { ...prev };
        delete next[providerId];
        return next;
      });

      try {
        await handleVerifyProviderModels(providerId);
      } catch {
        // Diagnostic verification should never roll back saved credentials.
      }
    } catch (error) {
      if (currentUserIdRef.current !== userId) return;
      setSaveErrorMap((prev) =>
        currentUserIdRef.current === userId
          ? {
              ...prev,
              [providerId]:
                error instanceof Error ? error.message : "Could not save provider settings.",
            }
          : prev
      );
    } finally {
      setIsSavingMap((prev) =>
        currentUserIdRef.current === userId ? { ...prev, [providerId]: false } : prev
      );
    }
  };

  const handleTestProviderModel = async (providerId: ProviderId, modelId: string) => {
    if (isProviderRetired(providerId)) return;
    if (currentUserIdRef.current !== userId || !modelId.trim()) return;
    const requestUserId = userId;
    const draftKey = visibleDraftKeys[providerId]?.trim();
    const draftUrl = visibleDraftUrls[providerId]?.trim() || baseUrls[providerId]?.trim();
    setProviderModelTests((prev) => ({
      ...prev,
      [providerId]: { loading: true, ok: null, message: null },
    }));
    try {
      const result = await testProviderModel(providerId, modelId, {
        ...(draftKey ? { apiKey: draftKey } : {}),
        ...(draftUrl ? { baseUrl: draftUrl } : {}),
      });
      if (currentUserIdRef.current !== requestUserId) return;
      setProviderModelTests((prev) => ({
        ...prev,
        [providerId]: { loading: false, ok: result.ok, message: result.message },
      }));
    } catch (error) {
      if (currentUserIdRef.current !== requestUserId) return;
      setProviderModelTests((prev) => ({
        ...prev,
        [providerId]: {
          loading: false,
          ok: false,
          message: error instanceof Error ? error.message : "Could not test this model.",
        },
      }));
    }
  };

  const handleVerifyProviderModels = async (providerId: ProviderId) => {
    if (isProviderRetired(providerId)) return;
    if (providerId === "google") {
      await handleCheckGoogleModelAccess();
      return;
    }
    if (currentUserIdRef.current !== userId) return;
    const requestUserId = userId;
    const draftKey = visibleDraftKeys[providerId]?.trim();
    const draftUrl = visibleDraftUrls[providerId]?.trim() || baseUrls[providerId]?.trim();
    setProviderVerifyState((prev) => ({
      ...prev,
      [providerId]: { loading: true, valid: null, error: null },
    }));
    try {
      const result = await verifyAndFetchModels(providerId, {
        ...(draftKey ? { apiKey: draftKey } : {}),
        ...(draftUrl ? { baseUrl: draftUrl } : {}),
      });
      if (currentUserIdRef.current !== requestUserId) return;
      setProviderVerifyState((prev) => ({
        ...prev,
        [providerId]: { loading: false, valid: result.valid, error: null },
      }));
    } catch (error) {
      if (currentUserIdRef.current !== requestUserId) return;
      setProviderVerifyState((prev) => ({
        ...prev,
        [providerId]: {
          loading: false,
          valid: false,
          error:
            error instanceof Error
              ? error.message
              : `Could not verify ${PROVIDER_CATALOG[providerId].name} key.`,
        },
      }));
    }
  };

  const handleCheckGoogleModelAccess = async (modelId?: string) => {
    if (currentUserIdRef.current !== userId) return;
    const requestUserId = userId;
    const draftKey = visibleDraftKeys.google?.trim();
    const keyOption = draftKey ? { apiKey: draftKey } : {};
    if (modelId) {
      setGoogleModelTests((previous) => ({
        ...previous,
        [modelId]: { loading: true, ok: null, message: null },
      }));
    }
    setGoogleModelAccess((previous) =>
      modelId
        ? { ...previous, loading: true, error: null }
        : { loading: true, available: null, error: null }
    );
    try {
      if (modelId) {
        const result = await testProviderModel("google", modelId, keyOption);
        if (currentUserIdRef.current !== requestUserId) return;
        setGoogleModelTests((previous) => ({
          ...previous,
          [modelId]: { loading: false, ok: result.ok, message: result.message },
        }));
        setGoogleModelAccess((previous) => ({ ...previous, loading: false }));
        return;
      }
      const { available } = await verifyAndFetchModels("google", keyOption);
      if (currentUserIdRef.current !== requestUserId) return;
      setGoogleModelAccess({ loading: false, available, error: null });
    } catch (error) {
      if (currentUserIdRef.current !== requestUserId) return;
      if (modelId) {
        setGoogleModelTests((previous) => ({
          ...previous,
          [modelId]: {
            loading: false,
            ok: false,
            message: error instanceof Error ? error.message : "Could not test this model.",
          },
        }));
      }
      setGoogleModelAccess({
        loading: false,
        available: null,
        error: error instanceof Error ? error.message : "Could not check Google model access.",
      });
    }
  };

  const handleRemoveProvider = async (providerId: ProviderId) => {
    const requestUserId = userId ?? null;
    if (currentUserIdRef.current !== userId || draftOwnerId !== requestUserId) return;
    setIsSavingMap((prev) =>
      currentUserIdRef.current === userId ? { ...prev, [providerId]: true } : prev
    );
    try {
      await deleteProviderKey(providerId);
      if (currentUserIdRef.current !== userId) return;
      if (providerId === "google") {
        setGoogleModelAccess({ loading: false, available: null, error: null });
        setGoogleModelTests({});
      }
      setProviderVerifyState((prev) => {
        const next = { ...prev };
        delete next[providerId];
        return next;
      });
      setDraftKeys((prev) => {
        if (currentUserIdRef.current !== userId) return prev;
        const next = { ...prev };
        delete next[providerId];
        return next;
      });
      setDraftUrls((prev) => {
        if (currentUserIdRef.current !== userId) return prev;
        const next = { ...prev };
        delete next[providerId];
        return next;
      });
      setSaveErrorMap((prev) => {
        if (currentUserIdRef.current !== userId) return prev;
        const next = { ...prev };
        delete next[providerId];
        return next;
      });
    } catch (error) {
      if (currentUserIdRef.current !== userId) return;
      setSaveErrorMap((prev) =>
        currentUserIdRef.current === userId
          ? {
              ...prev,
              [providerId]:
                error instanceof Error ? error.message : "Could not remove provider key.",
            }
          : prev
      );
    } finally {
      setIsSavingMap((prev) =>
        currentUserIdRef.current === userId ? { ...prev, [providerId]: false } : prev
      );
    }
  };

  const handleDiscardDraft = (providerId: ProviderId) => {
    if (currentUserIdRef.current !== userId) return;
    setDraftKeys((prev) => {
      if (currentUserIdRef.current !== userId) return prev;
      const next = { ...prev };
      delete next[providerId];
      return next;
    });
    setDraftUrls((prev) => {
      if (currentUserIdRef.current !== userId) return prev;
      const next = { ...prev };
      delete next[providerId];
      return next;
    });
    setSaveErrorMap((prev) => {
      if (currentUserIdRef.current !== userId) return prev;
      const next = { ...prev };
      delete next[providerId];
      return next;
    });
  };

  const { models: catalogModels, failed: catalogFailed } = useModelCatalog();
  const filteredProviders = useMemo(() => {
    const providerIds =
      subTab === "Yours"
        ? PROVIDER_IDS.filter((id) => hasKey(id) || unavailableProviders.includes(id))
        : PROVIDER_ORDER;
    return providerIds
      .map((id) => PROVIDER_CATALOG[id])
      .filter((provider) => {
        const hasSavedProvider = hasKey(provider.id) || unavailableProviders.includes(provider.id);
        if (providerStatusFilter === "connected" && !hasSavedProvider) {
          return false;
        }
        if (providerStatusFilter === "unconnected" && hasSavedProvider) {
          return false;
        }
        if (!searchQuery.trim()) return true;
        const q = searchQuery.toLowerCase().trim();
        const models = catalogModels.filter((model) => model.provider === provider.id);
        return (
          provider.name.toLowerCase().includes(q) ||
          provider.tagline.toLowerCase().includes(q) ||
          provider.envKeyName.toLowerCase().includes(q) ||
          provider.keySample.toLowerCase().includes(q) ||
          (provider.id === "custom" && customModelId.toLowerCase().includes(q)) ||
          models.some(
            (m: ModelMetadata) =>
              m.name.toLowerCase().includes(q) ||
              m.id.toLowerCase().includes(q) ||
              m.upstreamModelId.toLowerCase().includes(q) ||
              (m.tag && m.tag.toLowerCase().includes(q)) ||
              (m.description && m.description.toLowerCase().includes(q))
          )
        );
      });
  }, [
    catalogModels,
    subTab,
    hasKey,
    unavailableProviders,
    searchQuery,
    customModelId,
    providerStatusFilter,
  ]);

  // Handle switching tabs smoothly
  useEffect(() => {
    if (subTab === "Yours") {
      const firstConnected = PROVIDER_IDS.find(
        (id) => hasKey(id) || unavailableProviders.includes(id)
      );
      setExpandedProviderId(firstConnected || null);
    } else {
      setExpandedProviderId((curr) => {
        if (curr && PROVIDER_ORDER.includes(curr)) return curr;
        return "anthropic";
      });
    }
  }, [subTab, hasKey, unavailableProviders]);

  // If search filters out the currently expanded provider, select first matching or null
  useEffect(() => {
    if (expandedProviderId && !filteredProviders.some((p) => p.id === expandedProviderId)) {
      setExpandedProviderId(filteredProviders[0]?.id || null);
    }
  }, [filteredProviders, expandedProviderId]);

  return (
    <div className="flex-1 w-full h-full min-w-0 bg-[var(--surface-base)] text-[var(--text-strong)] flex flex-col font-sans select-none overflow-y-auto overflow-x-hidden">
      <div className="w-full px-4 sm:px-8 md:px-10 lg:px-12 max-md:px-4 pt-2 md:pt-8 pb-12 flex flex-col min-w-0">
        {/* Title in Editorial Serif font matching design (hidden for floating Themes quick-pick) */}
        {activeCategory !== "Themes" && (
        <div className="flex flex-wrap items-start justify-between gap-3 max-md:pl-11">
          <div className="min-w-0">
            <h1 className="text-[26px] sm:text-[28px] md:text-[30px] font-serif text-[var(--text-strong)] font-normal tracking-tight truncate">
              {activeCategory === "Providers"
                ? "AI Providers & BYOK"
                : activeCategory === "Skills"
                  ? "Skills"
                  : activeCategory === "Memory"
                    ? "Memory"
                    : activeCategory === "Usage"
                      ? "Usage"
                      : activeCategory}
            </h1>
            <p className="mt-1 text-[13px] text-[var(--text-muted)]">
              {activeCategory === "Providers"
                ? "Bring your own API keys for frontier reasoning, coding, and multimodal intelligence."
                : activeCategory === "Skills"
                  ? "Extend model capabilities with specialized tools, workflows, and domain intelligence."
                  : activeCategory === "Memory"
                    ? ""
                    : activeCategory === "Usage"
                      ? ""
                      : activeCategory === "Plugins"
                          ? "Executable multi-step workflows that run with connectors from your own accounts."
                          : "Bring your own web search key and MCP servers. Sara uses them with your credentials."}
            </p>
          </div>
        </div>
        )}

        {/* Navigation & Controls Toolbar */}
        {activeCategory !== "Memory" &&
          activeCategory !== "Usage" &&
          activeCategory !== "Themes" && (
            <div className="mt-5 md:mt-6 flex flex-wrap items-center justify-between gap-3 w-full">
              {/* Left: Category tabs & segment toggle */}
              <div className="flex flex-wrap items-center gap-2 max-w-full">
                {/* Category tabs */}
                <div className="flex flex-wrap items-center gap-1">
                  {(["Skills", "Connectors", "Plugins", "Providers"] as CustomizeCategory[]).map(
                    (cat) => {
                      const isActive = activeCategory === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => {
                            setActiveCategory(cat);
                            setSearchQuery("");
                          }}
                          className={`text-[11px] sm:text-[12px] transition-colors cursor-pointer flex items-center gap-1.5 border-0 rounded-full px-3 py-1 ${
                            isActive
                              ? "bg-neutral-700 text-white font-medium"
                              : "text-neutral-600 hover:text-neutral-900 hover:bg-neutral-100 font-normal"
                          }`}
                        >
                          <span>{cat}</span>
                          {cat === "Providers" && connectedCount > 0 && (
                            <span
                              className={`text-[10px] px-1.5 py-0.2 rounded-full font-semibold ${
                                isActive ? "bg-white/20 text-white" : "bg-neutral-700 text-white"
                              }`}
                            >
                              {connectedCount}
                            </span>
                          )}
                          {cat === "Plugins" && pluginsInstalledCount > 0 && (
                            <span
                              className={`text-[10px] px-1.5 py-0.2 rounded-full font-semibold ${
                                isActive
                                  ? "bg-white/20 text-white"
                                  : "bg-neutral-200 text-neutral-700"
                              }`}
                            >
                              {pluginsInstalledCount}
                            </span>
                          )}
                        </button>
                      );
                    }
                  )}
                </div>

                {/* Sub-tab segmented control: Yours | Discover */}
                {(activeCategory === "Skills" || activeCategory === "Providers") && (
                  <>
                    <div className="w-[1px] h-4 bg-neutral-200 mx-1 sm:mx-3 shrink-0 hidden sm:block" />
                    <div
                      className="bg-neutral-100 p-0.5 rounded-full inline-flex items-center border-0"
                      role="tablist"
                      aria-label="Provider views"
                    >
                      {(["Yours", "Discover"] as CustomizeSubTab[]).map((tab) => {
                        const isActive = subTab === tab;
                        const countBadge =
                          activeCategory === "Skills"
                            ? tab === "Yours"
                              ? skillsCount
                              : directoryCount
                            : tab === "Yours"
                              ? connectedCount
                              : PROVIDER_ORDER.length;
                        return (
                          <button
                            key={tab}
                            type="button"
                            role="tab"
                            aria-selected={isActive}
                            onClick={() => setSubTab(tab)}
                            className={`text-[11px] transition-colors cursor-pointer flex items-center gap-1.5 border-0 px-3 py-1 rounded-full ${
                              isActive
                                ? "bg-neutral-700 text-white font-medium"
                                : "text-neutral-600 hover:text-neutral-900 hover:bg-neutral-200/60 font-normal"
                            }`}
                          >
                            <span>{tab}</span>
                            <span
                              className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                                isActive
                                  ? "bg-white/20 text-white"
                                  : "bg-neutral-200 text-neutral-700 font-medium"
                              }`}
                            >
                              {countBadge}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>

              {/* Right: Search, Filter icon, + Add button */}
              <div className="flex min-w-0 items-center gap-2 sm:gap-2.5 w-full max-md:w-full sm:w-auto">
                {/* Search Input */}
                <div className="relative flex-1 sm:flex-initial flex items-center min-w-0 max-md:flex-1">
                  <Search
                    size={14}
                    className="absolute left-2.5 text-neutral-400 pointer-events-none"
                  />
                  <input
                    type="search"
                    name="customize-search"
                    autoComplete="off"
                    aria-label={
                      activeCategory === "Providers"
                        ? "Search providers, models, or tags"
                        : activeCategory === "Skills"
                          ? "Search skills by name, description, or capabilities"
                          : activeCategory === "Plugins"
                            ? "Search plugins"
                            : "Search connectors"
                    }
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={
                      activeCategory === "Providers"
                        ? "Search providers, models, or tags"
                        : activeCategory === "Skills"
                          ? "Search skills by name, description, or capabilities"
                          : activeCategory === "Plugins"
                            ? "Search plugins"
                            : "Search connectors"
                    }
                    className="h-10 sm:h-9 pl-8 pr-7 w-full sm:w-56 md:w-72 max-md:!w-full text-[13px] text-neutral-900 placeholder-neutral-500 bg-neutral-50 rounded-xl outline-none focus:ring-2 focus:ring-neutral-900/40 transition-shadow"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      aria-label="Clear search"
                      className="absolute right-2 text-neutral-500 hover:text-neutral-800 min-h-[36px] min-w-[36px] flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/40 rounded-lg"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>

                {(activeCategory === "Connectors" || activeCategory === "Plugins") && (
                  // The directory's filter dropdown renders here (DirectoryToolbar portal).
                  <div
                    id={DIRECTORY_FILTER_SLOT_ID}
                    key={activeCategory}
                    className="flex shrink-0 items-center"
                  />
                )}

                {(activeCategory === "Providers" || activeCategory === "Skills") && (
                  <>
                    {/* Filter Sliders Button with Popover */}
                    <div className="relative shrink-0" data-filter-dropdown>
                      <button
                        type="button"
                        aria-label="Filter"
                        title="Filter options"
                        onClick={() => setIsFilterMenuOpen((v) => !v)}
                        className={`w-10 h-10 sm:w-8 sm:h-8 shrink-0 rounded-lg flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/40 relative ${
                          isFilterMenuOpen || hasActiveFilters
                            ? "bg-neutral-700 text-white shadow-xs"
                            : "text-neutral-700 hover:text-neutral-950 hover:bg-neutral-100/80"
                        }`}
                      >
                        <SlidersFilterIcon
                          size={15}
                          className={
                            isFilterMenuOpen || hasActiveFilters ? "text-white" : "text-neutral-800"
                          }
                        />
                        {hasActiveFilters && !isFilterMenuOpen && (
                          <span className="w-1.5 h-1.5 rounded-full bg-neutral-950 absolute top-1 right-1 ring-2 ring-white" />
                        )}
                      </button>

                      {isFilterMenuOpen && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="absolute right-0 top-full mt-2 w-80 rounded-2xl bg-white p-4 shadow-[0_16px_40px_-12px_rgba(0,0,0,0.2)] ring-1 ring-neutral-200/80 z-40 animate-in fade-in zoom-in-95 duration-100 text-[13px] text-neutral-700 select-none max-h-[85vh] overflow-y-auto"
                        >
                          <div className="flex items-center justify-between pb-3 border-b border-neutral-100">
                            <span className="font-semibold text-[13.5px] text-neutral-900">
                              {activeCategory === "Skills" ? "Filter Skills" : "Filter Providers"}
                            </span>
                            {hasActiveFilters && (
                              <button
                                type="button"
                                onClick={resetFilters}
                                className="text-[11.5px] text-neutral-500 hover:text-neutral-900 cursor-pointer"
                              >
                                Reset all
                              </button>
                            )}
                          </div>

                          {activeCategory === "Skills" ? (
                            <div className="space-y-4 pt-3">
                              {/* Category selection */}
                              <div>
                                <span className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wider block mb-2">
                                  Category
                                </span>
                                <div className="flex flex-wrap gap-1.5">
                                  {["All", ...skillCategories.map((c) => c.name)].map((cat) => {
                                    const isSelected = selectedSkillCategory === cat;
                                    return (
                                      <button
                                        key={cat}
                                        type="button"
                                        onClick={() => setSelectedSkillCategory(cat)}
                                        className={`px-2.5 py-1 rounded-lg text-[11.5px] transition-colors cursor-pointer ${
                                          isSelected
                                            ? "bg-neutral-700 text-white font-medium shadow-2xs"
                                            : "bg-neutral-100 hover:bg-neutral-200/70 text-neutral-700 font-normal"
                                        }`}
                                      >
                                        {cat}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>

                              {/* Scope selection */}
                              <div>
                                <span className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wider block mb-2">
                                  Source / Visibility
                                </span>
                                <div className="grid grid-cols-2 gap-1.5">
                                  {[
                                    { id: "all", label: "All scopes" },
                                    { id: "builtin", label: "Built-in" },
                                    { id: "org", label: "Organization" },
                                    { id: "user", label: "Personal" },
                                  ].map((item) => {
                                    const isSelected = skillScopeFilter === item.id;
                                    return (
                                      <button
                                        key={item.id}
                                        type="button"
                                        onClick={() => setSkillScopeFilter(item.id)}
                                        className={`px-2.5 py-1.5 rounded-lg text-[12px] text-left transition-colors cursor-pointer ${
                                          isSelected
                                            ? "bg-neutral-700 text-white font-medium"
                                            : "bg-neutral-100 hover:bg-neutral-200/70 text-neutral-700"
                                        }`}
                                      >
                                        {item.label}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>

                              {/* Sort selection */}
                              <div>
                                <span className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wider block mb-2">
                                  Sort By
                                </span>
                                <div className="flex items-center gap-1.5 bg-neutral-100 p-0.5 rounded-lg text-[12px]">
                                  {[
                                    { id: "popular", label: "Most popular" },
                                    { id: "name", label: "Name (A–Z)" },
                                    { id: "newest", label: "Newest" },
                                  ].map((item) => {
                                    const isSelected = skillSortBy === item.id;
                                    return (
                                      <button
                                        key={item.id}
                                        type="button"
                                        onClick={() =>
                                          setSkillSortBy(item.id as "popular" | "name" | "newest")
                                        }
                                        className={`flex-1 py-1 px-2 rounded-md transition-colors text-center cursor-pointer ${
                                          isSelected
                                            ? "bg-white text-neutral-950 font-medium shadow-xs"
                                            : "text-neutral-500 hover:text-neutral-900"
                                        }`}
                                      >
                                        {item.label}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            </div>
                          ) : (
                            /* Providers Filter */
                            <div className="space-y-4 pt-3">
                              <div>
                                <span className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wider block mb-2">
                                  Quick Presets
                                </span>
                                <div className="flex flex-wrap gap-1.5">
                                  {["All", "Reasoning", "Vision", "Fast", "Free"].map((tag) => (
                                    <button
                                      key={tag}
                                      type="button"
                                      onClick={() => {
                                        setSearchQuery(tag === "All" ? "" : tag.toLowerCase());
                                        setIsFilterMenuOpen(false);
                                      }}
                                      className="px-2.5 py-1 rounded-lg text-[11.5px] bg-neutral-100 hover:bg-neutral-200/70 text-neutral-700 cursor-pointer"
                                    >
                                      {tag}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            </div>
                          )}

                          <div className="pt-3 mt-4 border-t border-neutral-100 flex items-center justify-end">
                            <button
                              type="button"
                              onClick={() => setIsFilterMenuOpen(false)}
                              className="px-3.5 py-1.5 rounded-xl bg-neutral-700 hover:bg-neutral-800 text-white text-[12px] font-medium transition-colors cursor-pointer"
                            >
                              Done
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Add Button with Chevron Dropdown */}
                    <div className="relative shrink-0" data-add-button>
                      <button
                        type="button"
                        aria-expanded={isAddMenuOpen}
                        aria-controls="customize-add-options"
                        onClick={() => setIsAddMenuOpen((v) => !v)}
                        className="h-8 bg-neutral-700 text-white hover:bg-neutral-800 text-[11px] font-medium px-3 rounded-full flex items-center gap-1 transition-colors cursor-pointer border-0"
                      >
                        <span>Add</span>
                        <ChevronDown
                          size={13}
                          strokeWidth={1.75}
                          className={`text-white/80 transition-transform ${isAddMenuOpen ? "rotate-180" : ""}`}
                        />
                      </button>

                      {isAddMenuOpen && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          id="customize-add-options"
                          className="absolute right-0 top-full mt-2 w-52 rounded-2xl bg-white p-2 shadow-[0_16px_40px_-12px_rgba(0,0,0,0.2)] ring-1 ring-neutral-200/80 z-40 animate-in fade-in zoom-in-95 duration-100 text-[13.5px] text-neutral-700 select-none"
                        >
                          {activeCategory === "Skills" ? (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setIsAddMenuOpen(false);
                                  setIsSkillCreatorOpen(true);
                                }}
                                className="flex min-h-[40px] w-full items-center rounded-xl px-3.5 text-left font-medium transition-colors hover:bg-neutral-100 hover:text-neutral-950 focus-visible:outline-none focus-visible:bg-neutral-100"
                              >
                                Create custom skill
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setIsAddMenuOpen(false);
                                  skillFileInputRef.current?.click();
                                }}
                                className="flex min-h-[40px] w-full items-center rounded-xl px-3.5 text-left transition-colors hover:bg-neutral-100 hover:text-neutral-950 focus-visible:outline-none focus-visible:bg-neutral-100"
                              >
                                Import skill (.md, .pdf, .zip)
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setIsAddMenuOpen(false);
                                  setActiveCategory("Providers");
                                }}
                                className="flex min-h-[40px] w-full items-center rounded-xl px-3.5 text-left font-medium transition-colors hover:bg-neutral-100 hover:text-neutral-950 focus-visible:outline-none focus-visible:bg-neutral-100"
                              >
                                Connect API key
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

        {/* Main Content Area */}
        {activeCategory === "Providers" ? (
          <div className="mt-8 flex flex-col gap-4">
            {/* Quick status filter strip & live count */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-2">
              <div className="inline-flex items-center gap-1 bg-neutral-100 p-0.5 rounded-full select-none border-0">
                {(
                  [
                    { id: "all", label: "All providers" },
                    { id: "connected", label: "Connected" },
                    { id: "unconnected", label: "Not connected" },
                  ] as const
                ).map((opt) => {
                  const isActive = providerStatusFilter === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setProviderStatusFilter(opt.id)}
                      className={`px-3 py-1 rounded-full text-[11px] font-medium transition-colors duration-150 cursor-pointer border-0 ${
                        isActive
                          ? "bg-neutral-700 text-white"
                          : "text-neutral-600 hover:text-neutral-900 hover:bg-neutral-200/60"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2">
                <span className="text-[11px] text-neutral-500 whitespace-nowrap">
                  Showing {filteredProviders.length} of {PROVIDER_ORDER.length} providers
                </span>
                {(searchQuery || providerStatusFilter !== "all") && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery("");
                      setProviderStatusFilter("all");
                    }}
                    className="px-2.5 py-1 rounded-full text-[11px] font-medium text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 transition-colors cursor-pointer border-0"
                  >
                    Reset filters
                  </button>
                )}
              </div>
            </div>

            {providerStatusUnavailable && (
              <div
                role="status"
                className="mb-4 rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm text-neutral-700"
              >
                Provider status could not be refreshed. Showing the last known connections; retry
                when your connection is available.
              </div>
            )}
            {!userId && (
              <div
                role="status"
                className="inline-flex w-fit max-w-full items-center gap-2.5 self-start rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-2 text-[12.5px] leading-snug text-neutral-600"
              >
                <KeyRound size={14} className="shrink-0 text-neutral-500" aria-hidden="true" />
                <span>
                  <strong className="font-medium text-neutral-900">
                    Sign in to connect your own key.
                  </strong>{" "}
                  Keys need an account and are stored encrypted in your vault.
                </span>
                <button
                  type="button"
                  onClick={() => void signIn()}
                  className="shrink-0 cursor-pointer rounded-full border border-neutral-300 px-2.5 py-0.5 text-[12px] font-medium text-neutral-900 hover:bg-white"
                >
                  Sign in
                </button>
              </div>
            )}
            {unavailableProviders.length > 0 && !vaultAlertDismissed && (
              <div
                role="alert"
                className="inline-flex w-fit max-w-full items-center gap-2.5 self-start rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-2 text-[12.5px] leading-snug text-neutral-600"
              >
                <KeyRound size={14} className="shrink-0 text-neutral-500" aria-hidden="true" />
                <span>
                  <strong className="font-medium text-neutral-900">
                    Some saved keys need attention.
                  </strong>{" "}
                  The vault could not open keys for{" "}
                  {unavailableProviders.map((id) => PROVIDER_CATALOG[id].name).join(", ")}. Re-enter
                  and save those keys to restore access.
                </span>
                <button
                  type="button"
                  onClick={() => setVaultAlertDismissed(true)}
                  aria-label="Dismiss key attention notice"
                  className="ml-1 inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-neutral-400 transition-colors hover:bg-neutral-200/60 hover:text-neutral-900"
                >
                  <X size={13} />
                </button>
              </div>
            )}

            {/* Empty State: When "Yours" tab has zero connected keys */}
            {subTab === "Yours" && connectedCount === 0 && (
              <div className="flex flex-col items-center justify-center p-12 text-center bg-neutral-50/60 rounded-3xl border-0">
                <div className="w-12 h-12 rounded-2xl bg-neutral-100 flex items-center justify-center text-neutral-600 mb-3">
                  <KeyRound size={22} />
                </div>
                <h3 className="text-[16px] font-semibold text-neutral-900">
                  No connected API keys yet
                </h3>
                <p className="mt-1 text-[13px] text-neutral-500 max-w-md">
                  Connect an API key from Anthropic, OpenAI, Google, DeepSeek, Kimi, Qwen, xAI, or
                  OpenRouter to start using BYOK frontier models.
                </p>
                <button
                  type="button"
                  onClick={() => setSubTab("Discover")}
                  className="mt-5 px-4 py-1.5 rounded-full bg-neutral-900 text-white text-[11px] font-medium hover:bg-neutral-800 transition-colors cursor-pointer border-0"
                >
                  Explore {PROVIDER_ORDER.length} available providers
                </button>
              </div>
            )}

            {/* Empty State: Search Query returned no matches */}
            {filteredProviders.length === 0 && (subTab === "Discover" || connectedCount > 0) && (
              <div className="flex flex-col items-center justify-center p-10 text-center bg-neutral-50/60 rounded-3xl border-0">
                <Search size={22} className="text-neutral-400 mb-2.5" />
                <h3 className="text-[15px] font-medium text-neutral-900">
                  No providers or models matching &ldquo;{searchQuery}&rdquo;
                </h3>
                <p className="mt-1 text-[12.5px] text-neutral-500">
                  Try searching by provider name, model tag, or model ID.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setProviderStatusFilter("all");
                  }}
                  className="mt-4 px-3.5 py-1.5 rounded-full bg-neutral-900 text-white text-[11px] font-medium hover:bg-neutral-800 transition-colors cursor-pointer border-0"
                >
                  Clear filters
                </button>
              </div>
            )}

            {catalogFailed && (
              <p role="status">
                Showing curated models. Reopen Customize to retry loading all models.
              </p>
            )}
            {/* Flat provider list */}
            <div className="mx-auto flex w-full max-w-7xl flex-col gap-3.5">
              {/* Local Models (Browser-Direct) — styled identically to provider rows */}
              <section
                aria-label="Local models"
                data-testid="providers-local-models-section"
                className="w-full rounded-2xl bg-white transition-colors hover:bg-neutral-50/50"
              >
                <div className="provider-row-header grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 py-3 sm:gap-x-6 sm:px-5 sm:py-3.5">
                  <button
                    type="button"
                    aria-expanded={isLocalModelsExpanded}
                    onClick={() => setIsLocalModelsExpanded((prev) => !prev)}
                    className="flex min-w-0 items-center gap-3 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-300 focus-visible:ring-offset-2 rounded-lg"
                  >
                    <CreatorLogo creator="ollama" size={24} title="Local Models" />
                    <span className="min-w-0 text-[14px] font-medium text-neutral-900 max-lg:whitespace-normal max-lg:break-words lg:truncate sm:text-[14.5px]">
                      Local Models
                    </span>
                  </button>

                  <span className="provider-row-status flex items-center justify-self-end gap-2 whitespace-nowrap text-[12px] text-neutral-600 select-none sm:text-[12.5px]">
                    <span>
                      {localModelConfig.enabled
                        ? `Connected · ${localModelConfig.model || "Local"}`
                        : "Not connected"}
                    </span>
                  </span>

                  <div className="provider-row-actions col-span-2 flex shrink-0 items-center justify-end gap-4 sm:col-span-1">
                    <span className="text-[12px] text-neutral-400 select-none">
                      Ollama / LM Studio
                    </span>
                    <button
                      type="button"
                      aria-label={`${isLocalModelsExpanded ? "Collapse" : "Edit"} Local Models settings`}
                      onClick={() => setIsLocalModelsExpanded((prev) => !prev)}
                      className="rounded-lg p-1 text-neutral-400 hover:text-neutral-800 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-300"
                    >
                      <ChevronDown
                        size={16}
                        className={`transition-transform duration-200 ${
                          isLocalModelsExpanded ? "rotate-180" : ""
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {isLocalModelsExpanded && (
                  <div className="px-4 pb-4 pt-1 sm:px-5 sm:pb-5 sm:pt-2">
                    <LocalModelSettingsPanel
                      variant="provider"
                      config={localModelConfig}
                      onChange={handleChangeLocalModelConfig}
                    />
                  </div>
                )}
              </section>

              {filteredProviders.map((provider) => {
                const isRetired = isProviderRetired(provider.id);
                const isUnreadable = unavailableProviders.includes(provider.id);
                const isConnected = hasKey(provider.id) || isUnreadable;
                const isAccountConnected = hasAccountKey(provider.id);
                // Saved keys stay in the vault and are never shown again.
                const savedKey = "";
                const currentInput =
                  visibleDraftKeys[provider.id] !== undefined
                    ? visibleDraftKeys[provider.id]!
                    : savedKey;
                const savedEndpoint = baseUrls[provider.id] || provider.defaultBaseUrl;
                const currentUrl =
                  visibleDraftUrls[provider.id] !== undefined
                    ? visibleDraftUrls[provider.id]!
                    : savedEndpoint;
                const isRevealed = Boolean(visibleRevealedMap[provider.id]);
                const isSaving = Boolean(visibleIsSavingMap[provider.id]);
                const endpointChanged =
                  visibleDraftUrls[provider.id] !== undefined &&
                  visibleDraftUrls[provider.id]!.trim() !== savedEndpoint;
                const hasKeyDraft =
                  visibleDraftKeys[provider.id] !== undefined &&
                  visibleDraftKeys[provider.id]!.trim() !== savedKey;
                const hasUnsavedDraft = hasKeyDraft || endpointChanged;
                const canSaveProvider =
                  !isRetired && Boolean(currentInput.trim() || (isConnected && endpointChanged));
                const saveError = visibleSaveErrorMap[provider.id];
                const models = catalogModels.filter((model) => model.provider === provider.id);

                return (
                  <section
                    key={provider.id}
                    className="w-full rounded-2xl bg-white transition-colors hover:bg-neutral-50/50"
                  >
                    {/* Provider, connection state, and controls stay aligned across rows. */}
                    <div className="provider-row-header grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 py-3 sm:gap-x-6 sm:px-5 sm:py-3.5">
                      <button
                        type="button"
                        aria-expanded={expandedProviderId === provider.id}
                        onClick={() =>
                          setExpandedProviderId((current) =>
                            current === provider.id ? null : provider.id
                          )
                        }
                        className="flex min-w-0 items-center gap-3 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-300 focus-visible:ring-offset-2 rounded-lg"
                      >
                        <CreatorLogo
                          creator={PROVIDER_LOGO_CREATOR[provider.id]}
                          size={24}
                          title={provider.name}
                        />
                        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                          <span className="min-w-0 text-[14px] font-medium text-neutral-900 max-lg:whitespace-normal max-lg:break-words lg:truncate sm:text-[14.5px]">
                            {provider.name}
                          </span>
                          {isRetired ? (
                            <span className="rounded-full border border-neutral-300 px-2 py-0.5 text-[10px] font-medium text-neutral-600">
                              Retired
                            </span>
                          ) : hasUnsavedDraft ? (
                            <span className="text-[11px] font-medium text-neutral-900 select-none">
                              Unsaved
                            </span>
                          ) : null}
                        </div>
                      </button>

                      {/* Provider status occupies a consistent, centered column. */}
                      <span className="provider-row-status flex items-center justify-self-end gap-2 whitespace-nowrap text-[12px] text-neutral-600 select-none sm:text-[12.5px]">
                        <span>
                          {isRetired
                            ? "Retired"
                            : isAccountConnected
                              ? "Connected"
                              : isConnected
                                ? "Session"
                                : "Not connected"}
                        </span>
                      </span>

                      <div className="provider-row-actions col-span-2 flex shrink-0 items-center justify-end gap-4 sm:col-span-1">
                        {!isRetired && (
                          <a
                            href={provider.docsUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-md py-1 text-[12px] text-neutral-500 transition-colors hover:text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-300"
                            title={`Get ${provider.name} API key`}
                          >
                            <span>Get key</span>
                            <ExternalLink size={11} />
                          </a>
                        )}

                        <button
                          type="button"
                          aria-label={`${expandedProviderId === provider.id ? "Collapse" : "Edit"} ${provider.name} settings`}
                          onClick={() =>
                            setExpandedProviderId((current) =>
                              current === provider.id ? null : provider.id
                            )
                          }
                          className="rounded-lg p-1 text-neutral-400 hover:text-neutral-800 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-300"
                        >
                          <ChevronDown
                            size={16}
                            className={`transition-transform duration-200 ${
                              expandedProviderId === provider.id ? "rotate-180" : ""
                            }`}
                          />
                        </button>
                      </div>
                    </div>

                    {/* Expanded Area - Zero Inset Containers, Zero Visible Borders, Minimal Dead Text, Models Dropdown */}
                    {expandedProviderId === provider.id && (
                      <div className="px-4 pb-4 pt-1 sm:px-5 sm:pb-5 sm:pt-2">
                        {isRetired && (
                          <p
                            role="status"
                            className="mb-4 rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-2.5 text-[12px] leading-5 text-neutral-700"
                          >
                            GitHub Models was retired. This saved key can no longer be used. Remove
                            it below.
                          </p>
                        )}
                        <div className="grid max-w-7xl grid-cols-1 gap-x-8 gap-y-5 lg:grid-cols-2">
                          <div className="min-w-0">
                            {providerAuthMethods(provider.id).includes("oauth_pkce") && (
                              <ProviderSignInRow
                                provider={provider.id}
                                userId={userId}
                                connection={providerConnections[provider.id]}
                                hasSavedKey={isAccountConnected}
                                busy={
                                  providerSignIn.provider === provider.id && providerSignIn.busy
                                }
                                notice={
                                  providerSignIn.provider === provider.id
                                    ? providerSignIn.notice
                                    : null
                                }
                                onSignIn={() => void signIn()}
                              />
                            )}
                            <label
                              htmlFor={`provider-key-${provider.id}`}
                              className="mb-2 block text-[12px] font-medium text-neutral-700"
                            >
                              {provider.name} API key
                            </label>
                            <div className="flex w-full min-w-0 items-center gap-2">
                              <div className="relative flex-1">
                                <input
                                  id={`provider-key-${provider.id}`}
                                  name={`provider-key-${provider.id}`}
                                  autoComplete="new-password"
                                  type={isRevealed ? "text" : "password"}
                                  disabled={isRetired}
                                  value={currentInput}
                                  onChange={(e) => {
                                    if (currentUserIdRef.current !== userId) return;
                                    const value = e.target.value;
                                    if (provider.id === "google") {
                                      setGoogleModelAccess({
                                        loading: false,
                                        available: null,
                                        error: null,
                                      });
                                      setGoogleModelTests({});
                                    }
                                    setDraftKeys((prev) =>
                                      currentUserIdRef.current === userId
                                        ? { ...prev, [provider.id]: value }
                                        : prev
                                    );
                                  }}
                                  placeholder={
                                    isRetired
                                      ? isUnreadable
                                        ? "Saved key cannot be read"
                                        : "Provider retired"
                                      : isAccountConnected && !currentInput
                                        ? "••••••••••••••••"
                                        : provider.keyPlaceholder || `Paste ${provider.name} key`
                                  }
                                  className="w-full h-10 px-3 pr-8 bg-neutral-100 text-[12.5px] font-mono text-neutral-900 rounded-xl outline-none placeholder:font-sans placeholder:text-neutral-400 focus:bg-neutral-150/60 focus-visible:ring-2 focus-visible:ring-neutral-300 transition-colors border-0"
                                />
                                {!isRetired && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (currentUserIdRef.current !== userId) return;
                                      setRevealedMap((prev) =>
                                        currentUserIdRef.current === userId
                                          ? { ...prev, [provider.id]: !prev[provider.id] }
                                          : prev
                                      );
                                    }}
                                    aria-label={isRevealed ? "Hide API key" : "Show API key"}
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700 cursor-pointer"
                                  >
                                    {isRevealed ? <EyeOff size={14} /> : <Eye size={14} />}
                                  </button>
                                )}
                              </div>

                              <button
                                type="button"
                                onClick={() => handleSaveProvider(provider.id)}
                                disabled={isRetired || isSaving || !canSaveProvider}
                                aria-busy={isSaving}
                                style={
                                  canSaveProvider && !isSaving
                                    ? undefined
                                    : {
                                        backgroundColor: "var(--color-neutral-200)",
                                        color: "var(--color-neutral-500)",
                                        boxShadow: "none",
                                      }
                                }
                                className="inline-flex h-10 min-w-[112px] shrink-0 items-center justify-center gap-2 rounded-xl bg-neutral-700 px-4 text-[12.5px] font-medium text-white transition-colors hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 focus-visible:ring-offset-2 disabled:cursor-not-allowed"
                              >
                                {!isSaving &&
                                  (isConnected && endpointChanged && !currentInput.trim() ? (
                                    <Check size={14} strokeWidth={1.8} aria-hidden="true" />
                                  ) : (
                                    <KeyRound size={14} strokeWidth={1.8} aria-hidden="true" />
                                  ))}
                                {isSaving
                                  ? "Saving..."
                                  : isConnected && endpointChanged && !currentInput.trim()
                                    ? "Save endpoint"
                                    : isConnected
                                      ? "Update"
                                      : "Connect"}
                              </button>

                              {hasUnsavedDraft && (
                                <button
                                  type="button"
                                  onClick={() => handleDiscardDraft(provider.id)}
                                  className="h-11 px-2.5 text-[12px] text-neutral-500 hover:text-neutral-900 rounded-xl hover:bg-neutral-100 transition-colors cursor-pointer border-0 shrink-0"
                                >
                                  Discard
                                </button>
                              )}

                              {isConnected && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveProvider(provider.id)}
                                  disabled={isSaving}
                                  title="Disconnect key"
                                  className="h-11 w-11 text-neutral-400 hover:text-rose-700 rounded-xl hover:bg-rose-50 transition-colors cursor-pointer border-0 flex items-center justify-center shrink-0"
                                >
                                  <Trash2 size={14} />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Models & Live Verification */}
                          <div className="min-w-0 flex flex-col gap-4" hidden={isRetired}>
                            {provider.id !== "google" &&
                              (() => {
                                const verifyState = providerVerifyState[provider.id];
                                const testState = providerModelTests[provider.id];
                                const discovered = discoveredModelsByProvider[provider.id] ?? [];
                                const isAgentModelList =
                                  PROVIDER_CATALOG[provider.id].modelListKind === "agent";
                                const probeModelId =
                                  provider.id === "custom"
                                    ? customModelId.trim() || discovered[0]?.id || ""
                                    : resolveLiveModelId(
                                        selectedModelMap[provider.id] ||
                                          models[0]?.id ||
                                          discovered[0]?.id ||
                                          ""
                                      );
                                return (
                                  <div className="flex flex-col gap-2">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <span className="text-[12px] font-medium text-neutral-700">
                                        Live provider verification
                                      </span>
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            void handleVerifyProviderModels(provider.id)
                                          }
                                          disabled={Boolean(verifyState?.loading)}
                                          className="inline-flex h-8 items-center justify-center rounded-lg bg-neutral-100 px-3 text-[11.5px] font-medium text-neutral-800 transition-colors hover:bg-neutral-200 disabled:cursor-wait disabled:opacity-60"
                                        >
                                          {verifyState?.loading
                                            ? isAgentModelList
                                              ? "Listing…"
                                              : "Verifying…"
                                            : isAgentModelList
                                              ? "List Agent API models"
                                              : "Verify key & list models"}
                                        </button>
                                        {probeModelId && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              void handleTestProviderModel(
                                                provider.id,
                                                probeModelId
                                              )
                                            }
                                            disabled={Boolean(testState?.loading)}
                                            className="inline-flex h-8 items-center justify-center rounded-lg border border-neutral-200 bg-white px-2.5 text-[11.5px] font-medium text-neutral-700 transition-colors hover:bg-neutral-50 disabled:cursor-wait disabled:opacity-60"
                                          >
                                            {testState?.loading ? "Testing…" : "Test response"}
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                    {verifyState?.error && (
                                      <p
                                        role="status"
                                        className="m-0 text-[11.5px] leading-5 text-rose-700"
                                      >
                                        {verifyState.error}
                                      </p>
                                    )}
                                    {isAgentModelList && (
                                      <p className="m-0 text-[11.5px] leading-5 text-neutral-500">
                                        Perplexity’s Agent API list does not confirm that a model
                                        works with Sara’s chat-completions endpoint.
                                        {discovered.length > 0 &&
                                          " Use Test response to check a listed model."}
                                      </p>
                                    )}
                                    {verifyState?.valid && (
                                      <p
                                        role="status"
                                        className={`m-0 text-[11.5px] leading-5 ${
                                          isAgentModelList ? "text-neutral-700" : "text-emerald-800"
                                        }`}
                                      >
                                        {isAgentModelList
                                          ? `Listed ${discovered.length} model${discovered.length === 1 ? "" : "s"} from Perplexity’s Agent API.`
                                          : `Verified live against ${provider.name} · ${discovered.length} ${discovered.length === 1 ? "model" : "models"} returned.`}
                                      </p>
                                    )}
                                    {testState?.message && (
                                      <p
                                        role="status"
                                        className={`m-0 text-[11.5px] leading-5 ${
                                          testState.ok ? "text-emerald-800" : "text-amber-800"
                                        }`}
                                      >
                                        {testState.message}
                                      </p>
                                    )}
                                    {provider.id === "custom" && discovered.length > 0 && (
                                      <div className="flex flex-wrap gap-1.5 pt-1">
                                        {discovered.slice(0, 12).map((item) => (
                                          <button
                                            key={item.id}
                                            type="button"
                                            onClick={() => {
                                              setCustomProvider("custom");
                                              setCustomModel(item.id);
                                            }}
                                            className={`rounded-lg border px-2 py-1 text-[11px] font-mono transition-colors cursor-pointer ${
                                              customModelId === item.id
                                                ? "border-neutral-700 bg-neutral-700 text-white"
                                                : "border-neutral-200 bg-neutral-50 text-neutral-700 hover:bg-neutral-100"
                                            }`}
                                          >
                                            {item.id}
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}
                            {provider.id === "google" &&
                              (() => {
                                const listedCount = googleModelAccess.available
                                  ? models.filter(
                                      (model) => googleModelAccess.available?.[model.id]
                                    ).length
                                  : 0;
                                const q = googleModelsSearch.trim().toLowerCase();
                                const modalModels = q
                                  ? models.filter(
                                      (m) =>
                                        m.name.toLowerCase().includes(q) ||
                                        m.id.toLowerCase().includes(q)
                                    )
                                  : models;
                                return (
                                  <div className="flex flex-col gap-2">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <div className="flex items-center gap-2">
                                        <span className="text-[12.5px] font-medium text-[var(--text-strong)]">
                                          Models
                                        </span>
                                        {googleModelAccess.available && (
                                          <span
                                            role="status"
                                            className="rounded-full bg-[var(--surface-inset)] px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-[var(--text-weak)]"
                                          >
                                            {listedCount} / {models.length}
                                          </span>
                                        )}
                                      </div>
                                      <div className="flex items-center gap-1.5">
                                        {googleModelAccess.available && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setGoogleModelsSearch("");
                                              setGoogleModelsModalOpen(true);
                                            }}
                                            className="inline-flex h-7 items-center justify-center rounded-full border-0 bg-[var(--text-strong)] px-3 text-[11.5px] font-medium text-[var(--surface-base)] transition-opacity hover:opacity-90 cursor-pointer"
                                          >
                                            View models
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          onClick={() => void handleCheckGoogleModelAccess()}
                                          disabled={googleModelAccess.loading}
                                          className="inline-flex h-7 items-center justify-center rounded-full border-0 bg-[var(--surface-inset)] px-3 text-[11.5px] font-medium text-[var(--text-strong)] transition-colors hover:bg-[var(--border-weak)] disabled:cursor-wait disabled:opacity-60 cursor-pointer"
                                        >
                                          {googleModelAccess.loading
                                            ? "Checking…"
                                            : googleModelAccess.available
                                              ? "Refresh"
                                              : "Check access"}
                                        </button>
                                      </div>
                                    </div>

                                    {!googleModelAccess.available && !googleModelAccess.error && (
                                      <p className="m-0 text-[12px] text-[var(--text-muted)]">
                                        Check which models your key can access.
                                      </p>
                                    )}

                                    {googleModelAccess.error && (
                                      <p role="status" className="m-0 text-[12px] text-rose-600">
                                        {googleModelAccess.error}
                                      </p>
                                    )}

                                    {googleModelsModalOpen && googleModelAccess.available && (
                                      <div
                                        role="dialog"
                                        aria-modal="true"
                                        aria-label="Google Gemini models"
                                        onClick={() => setGoogleModelsModalOpen(false)}
                                        className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 px-4 backdrop-blur-[1px]"
                                      >
                                        <div
                                          onClick={(e) => e.stopPropagation()}
                                          className="w-full max-w-[560px] overflow-hidden rounded-xl border border-[var(--theme-picker-border)] bg-[var(--theme-picker-bg)] text-[var(--text-strong)] shadow-[0_18px_54px_rgba(0,0,0,0.28)]"
                                        >
                                          <div className="flex items-center gap-2 border-b border-[var(--border-weak)] px-3.5 py-2.5">
                                            <Search
                                              size={14}
                                              className="shrink-0 text-[var(--text-muted)]"
                                            />
                                            <input
                                              type="text"
                                              autoFocus
                                              value={googleModelsSearch}
                                              onChange={(e) =>
                                                setGoogleModelsSearch(e.target.value)
                                              }
                                              placeholder="Filter Gemini models..."
                                              aria-label="Filter Gemini models"
                                              className="h-7 flex-1 border-0 bg-transparent text-[13.5px] text-[var(--text-strong)] placeholder:text-[var(--text-muted)] outline-none"
                                            />
                                            <span className="shrink-0 text-[11px] tabular-nums text-[var(--text-muted)]">
                                              {listedCount} / {models.length}
                                            </span>
                                            <button
                                              type="button"
                                              aria-label="Close models dialog"
                                              onClick={() => setGoogleModelsModalOpen(false)}
                                              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-muted)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)] cursor-pointer"
                                            >
                                              <X size={13} />
                                            </button>
                                          </div>

                                          <div className="max-h-[400px] overflow-y-auto p-1.5 cool-scrollbar">
                                            {modalModels.length === 0 ? (
                                              <div className="px-3 py-8 text-center text-[12.5px] text-[var(--text-muted)]">
                                                No matching models
                                              </div>
                                            ) : (
                                              modalModels.map((model) => {
                                                const listed =
                                                  googleModelAccess.available?.[model.id];
                                                const result = googleModelTests[model.id];
                                                return (
                                                  <div
                                                    key={model.id}
                                                    className="rounded-lg px-2.5 py-2 transition-colors hover:bg-[var(--theme-picker-row-hover)]"
                                                  >
                                                    <div className="flex min-w-0 items-center justify-between gap-3">
                                                      <span
                                                        className={`min-w-0 truncate text-[13px] ${
                                                          listed
                                                            ? "text-[var(--text-strong)]"
                                                            : "text-[var(--text-muted)]"
                                                        }`}
                                                      >
                                                        {model.name}
                                                      </span>
                                                      <div className="flex shrink-0 items-center gap-2">
                                                        {!listed && (
                                                          <span className="text-[11px] text-[var(--text-muted)]">
                                                            Not listed
                                                          </span>
                                                        )}
                                                        <button
                                                          type="button"
                                                          onClick={() =>
                                                            void handleCheckGoogleModelAccess(
                                                              model.id
                                                            )
                                                          }
                                                          disabled={
                                                            !listed || Boolean(result?.loading)
                                                          }
                                                          className="rounded-full border-0 bg-transparent px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)] disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer"
                                                        >
                                                          {result?.loading ? "Testing…" : "Test"}
                                                        </button>
                                                      </div>
                                                    </div>
                                                    {result?.message && (
                                                      <p
                                                        role="status"
                                                        className={`m-0 mt-1 text-[11px] leading-4 ${
                                                          result.ok
                                                            ? "text-[var(--text-weak)]"
                                                            : "text-rose-500"
                                                        }`}
                                                      >
                                                        {result.message}
                                                      </p>
                                                    )}
                                                  </div>
                                                );
                                              })
                                            )}
                                          </div>

                                          <div className="flex items-center justify-between border-t border-[var(--border-weak)] bg-[var(--surface-raised)] px-3.5 py-2 text-[11px] text-[var(--text-muted)]">
                                            <span>Esc to close</span>
                                            <span>Tests use a small amount of quota</span>
                                          </div>
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}
                            {/* Google lists and tests each model above, so it has no picker here. */}
                            {provider.id !== "custom" &&
                              provider.id !== "google" &&
                              models.length > 0 &&
                              (() => {
                                const selectedModelId = resolveLiveModelId(
                                  selectedModelMap[provider.id] || models[0]?.id || DEFAULT_MODEL_ID
                                );
                                const currentModel =
                                  models.find((m) => m.id === selectedModelId) || models[0];
                                const isDropdownOpen = openModelDropdownId === provider.id;

                                return (
                                  <div
                                    className="relative flex flex-col items-start gap-2"
                                    data-model-dropdown
                                  >
                                    <span className="text-[12px] font-medium text-neutral-700 shrink-0 select-none">
                                      Model
                                    </span>
                                    <div className="relative w-full">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setOpenModelDropdownId((curr) =>
                                            curr === provider.id ? null : provider.id
                                          )
                                        }
                                        className="w-full h-10 px-3 bg-neutral-100 hover:bg-neutral-150/70 text-[12.5px] text-neutral-800 rounded-xl outline-none cursor-pointer flex items-center justify-between transition-colors select-none border-0 focus-visible:ring-2 focus-visible:ring-neutral-300"
                                      >
                                        <span className="truncate">
                                          {currentModel?.name}
                                          {currentModel?.contextWindowTokens
                                            ? ` • ${Math.round(currentModel.contextWindowTokens / 1000)}k`
                                            : ""}
                                        </span>
                                        <ChevronDown
                                          size={13}
                                          className={`text-neutral-400 transition-transform duration-200 shrink-0 ml-1.5 ${
                                            isDropdownOpen ? "rotate-180" : ""
                                          }`}
                                        />
                                      </button>

                                      {/* Custom Neat Dropdown Menu (No OS Native Blue Popup!) */}
                                      {isDropdownOpen && (
                                        <div className="absolute left-0 top-full mt-1.5 w-full max-h-60 overflow-y-auto bg-white rounded-xl shadow-[0_8px_30px_rgba(0,0,0,0.08),0_1px_3px_rgba(0,0,0,0.04)] p-1 z-30 animate-in fade-in duration-100 border border-neutral-100/60">
                                          {models.map((m) => {
                                            const isSelected = m.id === currentModel?.id;
                                            return (
                                              <button
                                                key={m.id}
                                                type="button"
                                                onClick={() => {
                                                  setSelectedModelMap((prev) => ({
                                                    ...prev,
                                                    [provider.id]: m.id,
                                                  }));
                                                  setOpenModelDropdownId(null);
                                                }}
                                                className={`w-full px-3 py-2 text-left rounded-lg flex items-center justify-between text-[12.5px] cursor-pointer transition-colors border-0 ${
                                                  isSelected
                                                    ? "bg-neutral-100/90 text-neutral-900 font-medium"
                                                    : "text-neutral-600 hover:text-neutral-900 hover:bg-neutral-50"
                                                }`}
                                              >
                                                <span className="truncate mr-2">{m.name}</span>
                                                <div className="flex items-center gap-2 shrink-0">
                                                  <span className="text-[11px] font-mono text-neutral-400">
                                                    {m.contextWindowTokens
                                                      ? `${Math.round(m.contextWindowTokens / 1000)}k`
                                                      : m.tag || ""}
                                                  </span>
                                                  {(() => {
                                                    const avail =
                                                      providerAvailabilityByProvider[provider.id];
                                                    if (!avail) return null;
                                                    return (
                                                      <span
                                                        className={`text-[10px] font-medium ${
                                                          avail[m.id]
                                                            ? "text-emerald-700"
                                                            : "text-neutral-400"
                                                        }`}
                                                      >
                                                        {avail[m.id]
                                                          ? "Listed for key"
                                                          : "Not listed"}
                                                      </span>
                                                    );
                                                  })()}
                                                  {isSelected && (
                                                    <Check size={13} className="text-neutral-900" />
                                                  )}
                                                </div>
                                              </button>
                                            );
                                          })}
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                );
                              })()}

                            {/* Custom Provider (OpenRouter) Minimal Controls */}
                            {provider.id === "custom" && (
                              <div className="flex flex-col gap-2 pt-1">
                                {isProviderRetired(customModelProvider) && (
                                  <p
                                    role="alert"
                                    className="m-0 text-[11.5px] leading-5 text-rose-700"
                                  >
                                    {PROVIDER_CATALOG[customModelProvider].name} was retired. Choose
                                    an active provider before using this model ID.
                                  </p>
                                )}
                                <span className="text-[12px] font-medium text-neutral-700">
                                  OpenRouter model
                                </span>
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-[12px] text-neutral-400 shrink-0 select-none">
                                    Model ID
                                  </span>
                                  <input
                                    type="text"
                                    name="custom-provider-model-id"
                                    autoComplete="off"
                                    aria-label="OpenRouter model ID"
                                    value={customModelId}
                                    onChange={(e) => setCustomModel(e.target.value)}
                                    placeholder="openai/gpt-4o-mini"
                                    className="h-9 flex-1 min-w-[180px] max-w-sm px-3 bg-neutral-100 text-[12px] font-mono text-neutral-800 rounded-xl outline-none border-0"
                                  />
                                  <span className="text-[12px] text-neutral-400 shrink-0 select-none">
                                    via
                                  </span>
                                  <div className="relative" data-provider-dropdown>
                                    <button
                                      type="button"
                                      onClick={() => setCustomProviderDropdownOpen((v) => !v)}
                                      className="h-9 px-3 bg-neutral-100 hover:bg-neutral-150/70 text-[12px] text-neutral-800 rounded-xl outline-none cursor-pointer flex items-center gap-1.5 border-0"
                                    >
                                      <span>
                                        {PROVIDER_CATALOG[customModelProvider].name}
                                        {isProviderRetired(customModelProvider) ? " (retired)" : ""}
                                      </span>
                                      <ChevronDown
                                        size={12}
                                        className={`text-neutral-400 transition-transform ${
                                          customProviderDropdownOpen ? "rotate-180" : ""
                                        }`}
                                      />
                                    </button>
                                    {customProviderDropdownOpen && (
                                      <div className="absolute left-0 top-full mt-1 w-44 bg-white rounded-xl shadow-[0_8px_30px_rgba(0,0,0,0.08),0_1px_3px_rgba(0,0,0,0.04)] p-1 z-30 border border-neutral-100/60 animate-in fade-in duration-100">
                                        {PROVIDER_ORDER.map((providerId) => {
                                          const isSelected = providerId === customModelProvider;
                                          return (
                                            <button
                                              key={providerId}
                                              type="button"
                                              onClick={() => {
                                                setCustomProvider(providerId);
                                                setCustomProviderDropdownOpen(false);
                                              }}
                                              className={`w-full px-2.5 py-1.5 text-left rounded-lg text-[12px] cursor-pointer flex items-center justify-between border-0 ${
                                                isSelected
                                                  ? "bg-neutral-100 font-medium text-neutral-900"
                                                  : "text-neutral-600 hover:text-neutral-900 hover:bg-neutral-50"
                                              }`}
                                            >
                                              <span>{PROVIDER_CATALOG[providerId].name}</span>
                                              {isSelected && (
                                                <Check size={12} className="text-neutral-900" />
                                              )}
                                            </button>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>
                                </div>

                                <div className="text-[11px] text-neutral-400">
                                  <span className="select-none">Preset:</span>{" "}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (currentUserIdRef.current !== userId) return;
                                      setDraftUrls((prev) =>
                                        currentUserIdRef.current === userId
                                          ? { ...prev, custom: "https://openrouter.ai/api/v1" }
                                          : prev
                                      );
                                    }}
                                    className="hover:text-neutral-900 cursor-pointer"
                                  >
                                    OpenRouter
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* Endpoint override; account-scoped providers start open because it is required */}
                            <details
                              className="group pt-0.5"
                              open={provider.requiresBaseUrl || undefined}
                            >
                              <summary className="flex items-center gap-1 text-[12px] font-medium text-neutral-600 hover:text-neutral-900 cursor-pointer select-none [&::-webkit-details-marker]:hidden">
                                <span>API endpoint</span>
                                {provider.requiresBaseUrl && (
                                  <span className="rounded-full border-[0.5px] border-neutral-300 px-1.5 text-[10px] font-medium text-neutral-600">
                                    Required
                                  </span>
                                )}
                                <ChevronDown
                                  size={11}
                                  className="transition-transform group-open:rotate-180"
                                />
                              </summary>

                              <div className="pt-2 flex items-center gap-2">
                                <input
                                  name={`provider-endpoint-${provider.id}`}
                                  autoComplete="url"
                                  type="url"
                                  disabled={isRetired}
                                  value={currentUrl}
                                  onChange={(event) => {
                                    if (currentUserIdRef.current !== userId) return;
                                    const value = event.target.value;
                                    setDraftUrls((prev) =>
                                      currentUserIdRef.current === userId
                                        ? { ...prev, [provider.id]: value }
                                        : prev
                                    );
                                  }}
                                  placeholder={provider.defaultBaseUrl}
                                  aria-label={`${provider.name} API endpoint`}
                                  className="h-8 flex-1 px-3 bg-neutral-100 text-[12px] font-mono text-neutral-800 rounded-lg outline-none border-0"
                                />
                                {currentUrl !== provider.defaultBaseUrl && (
                                  <button
                                    type="button"
                                    disabled={isRetired}
                                    onClick={() => {
                                      if (currentUserIdRef.current !== userId) return;
                                      setDraftUrls((prev) =>
                                        currentUserIdRef.current === userId
                                          ? { ...prev, [provider.id]: provider.defaultBaseUrl }
                                          : prev
                                      );
                                    }}
                                    className="text-[11.5px] text-neutral-400 hover:text-neutral-800 cursor-pointer"
                                  >
                                    Reset
                                  </button>
                                )}
                              </div>
                              <p className="pt-1.5 text-[11px] text-neutral-400">
                                {provider.requiresBaseUrl
                                  ? `${provider.name} endpoints are per account: replace ACCOUNT_ID with your own before saving. `
                                  : ""}
                                Use a public HTTPS endpoint. Local and private network endpoints are
                                blocked. Changing the endpoint of a saved key needs the key entered
                                again.
                              </p>
                            </details>
                          </div>
                          {saveError && (
                            <div className="lg:col-span-2 flex items-center justify-between text-[12px] text-rose-700">
                              <span>{saveError}</span>
                              <button
                                type="button"
                                onClick={() =>
                                  setSaveErrorMap((prev) => {
                                    const next = { ...prev };
                                    delete next[provider.id];
                                    return next;
                                  })
                                }
                                aria-label="Dismiss error"
                                className="text-rose-400 hover:text-rose-700 p-0.5 cursor-pointer"
                              >
                                <X size={13} />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          </div>
        ) : activeCategory === "Plugins" ? (
          <CustomizePluginsTab
            searchQuery={searchQuery}
            onOpenConnectors={() => {
              setActiveCategory("Connectors");
              setSearchQuery("");
            }}
            onPluginsCountChange={handlePluginsCountChange}
          />
        ) : activeCategory === "Connectors" ? (
          <ConnectorsPanel
            userId={userId}
            searchQuery={searchQuery}
            onSignIn={() => void signIn()}
          />
        ) : activeCategory === "Memory" ? (
          <MemoryManagerPanel
            userId={userId}
            searchQuery={searchQuery}
            onSignIn={() => void signIn()}
          />
        ) : activeCategory === "Usage" ? (
          <UsageBudgetPanel
            userId={userId}
            onSignIn={() => void signIn()}
            onOpenConversation={onOpenConversation}
          />
        ) : activeCategory === "Themes" ? (
          <div className="fixed inset-0 z-40 flex items-center justify-center px-4 pointer-events-none">
            <div className="pointer-events-auto w-full max-w-[600px]">
              <ColorThemePicker />
            </div>
          </div>
        ) : (
          <CustomizeSkillsTab
            subTab={subTab}
            onSubTabChange={setSubTab}
            searchQuery={searchQuery}
            onResetSearch={() => setSearchQuery("")}
            onSkillsCountChange={handleSkillsCountChange}
            fileInputRef={skillFileInputRef}
            isCreatorOpen={isSkillCreatorOpen}
            setIsCreatorOpen={setIsSkillCreatorOpen}
            selectedCategory={selectedSkillCategory}
            onCategoryChange={setSelectedSkillCategory}
            scopeFilter={skillScopeFilter}
            onScopeFilterChange={setSkillScopeFilter}
            sortBy={skillSortBy}
            onSortByChange={setSkillSortBy}
            onCategoriesLoaded={setSkillCategories}
          />
        )}
      </div>

      {/* First-Time Welcome Intro Modal */}
      <CustomizeIntroModal isOpen={isIntroOpen} onClose={handleCloseIntro} />
    </div>
  );
};

export default CustomizeScreen;
