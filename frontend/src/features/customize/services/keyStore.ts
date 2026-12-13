import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  MODEL_REGISTRY,
  PROVIDER_IDS,
  PROVIDER_CATALOG,
  getModelMeta,
  type ProviderId,
} from "@charan-interiors/contracts";
import { useChatAuth } from "../../../app/auth/useChatAuth";
import { authenticatedChatFetch } from "../../../app/api/chatApi";

const KEYS_STORAGE_KEY = "openedup_byok_keys_v1";
const URLS_STORAGE_KEY = "openedup_byok_urls_v2";
const LEGACY_URLS_STORAGE_KEY = "openedup_byok_urls_v1";
const CUSTOM_MODEL_STORAGE_KEY = "openedup_byok_custom_model_v1";
const CUSTOM_PROVIDER_STORAGE_KEY = "openedup_byok_custom_provider_v1";
const SYNC_BEACON_KEY = "openedup_byok_sync_beacon_v1";
const SYNC_EVENT = "openedup-byok-sync";

export interface DiscoveredProviderModel {
  id: string;
  name: string;
}

export interface ProviderModelsCheckResult {
  valid: boolean;
  provider: ProviderId;
  available: Record<string, boolean>;
  discoveredModels: DiscoveredProviderModel[];
}

export type StoredKeysMap = Partial<Record<ProviderId, string>>;
export type StoredUrlsMap = Partial<Record<ProviderId, string>>;
type StoredUrlGroups = Record<string, StoredUrlsMap>;

async function getCredentialError(response: Response, fallback: string): Promise<Error> {
  try {
    const payload = (await response.json()) as { error?: unknown };
    if (typeof payload.error === "string" && payload.error.trim()) {
      return new Error(payload.error);
    }
  } catch {
    // Keep the stable fallback for non-JSON or empty responses.
  }
  return new Error(fallback);
}

const ANONYMOUS_URL_SCOPE = "__anonymous__";

function getUrlScope(userId?: string | null): string {
  return userId || ANONYMOUS_URL_SCOPE;
}

/**
 * Legacy endpoint settings were browser-wide. Keep those settings in the anonymous
 * scope during migration so one signed-in account cannot inherit another account's
 * endpoint override.
 */
export function migrateStoredUrlGroups(
  currentValue: unknown,
  legacyValue: unknown
): StoredUrlGroups {
  const groups: StoredUrlGroups = {};
  if (currentValue && typeof currentValue === "object" && !Array.isArray(currentValue)) {
    for (const [scope, value] of Object.entries(currentValue)) {
      if (!value || typeof value !== "object" || Array.isArray(value)) continue;
      const urls: StoredUrlsMap = {};
      for (const [provider, endpoint] of Object.entries(value)) {
        if (provider in PROVIDER_CATALOG && typeof endpoint === "string" && endpoint.trim()) {
          urls[provider as ProviderId] = endpoint.trim();
        }
      }
      groups[scope] = urls;
    }
  }

  if (
    Object.keys(groups).length === 0 &&
    legacyValue &&
    typeof legacyValue === "object" &&
    !Array.isArray(legacyValue)
  ) {
    const anonymousUrls: StoredUrlsMap = {};
    for (const [provider, endpoint] of Object.entries(legacyValue)) {
      if (provider in PROVIDER_CATALOG && typeof endpoint === "string" && endpoint.trim()) {
        anonymousUrls[provider as ProviderId] = endpoint.trim();
      }
    }
    if (Object.keys(anonymousUrls).length > 0) groups[ANONYMOUS_URL_SCOPE] = anonymousUrls;
  }

  return groups;
}

export function getUrlsForUser(groups: StoredUrlGroups, userId?: string | null): StoredUrlsMap {
  return { ...(groups[getUrlScope(userId)] ?? {}) };
}

let memoryKeys: StoredKeysMap = {};
const legacyKeysToImport: StoredKeysMap = {};

export function purgeSensitiveKeysFromPersistentStorage(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(KEYS_STORAGE_KEY);
  } catch {
    /* ignore restricted storage environments */
  }
  try {
    window.sessionStorage?.removeItem?.(KEYS_STORAGE_KEY);
  } catch {
    /* ignore restricted storage environments */
  }
}

if (typeof window !== "undefined") {
  try {
    const raw = window.localStorage.getItem(KEYS_STORAGE_KEY);
    if (raw) {
      const legacy = JSON.parse(raw);
      if (legacy && typeof legacy === "object" && !Array.isArray(legacy)) {
        for (const [k, v] of Object.entries(legacy)) {
          if (k in PROVIDER_CATALOG && typeof v === "string" && v.trim().length > 0) {
            const trimmed = v.trim();
            legacyKeysToImport[k as ProviderId] = trimmed;
            memoryKeys[k as ProviderId] = trimmed;
          }
        }
      }
    }
  } catch {
    /* malformed legacy key cache */
  }
  // Ensure sensitive API keys are immediately purged from persistent browser storage
  purgeSensitiveKeysFromPersistentStorage();
}

let activeAccountUserId: string | undefined;
const cachedAccountProvidersByUser = new Map<string, ProviderId[]>();
const unavailableProvidersByUser = new Map<string, ProviderId[]>();
const providerStatusUnavailableByUser = new Map<string, boolean>();
const freeModelsAvailableByUser = new Map<string, boolean>();
const discoveredModelsByUser = new Map<
  string,
  Partial<Record<ProviderId, DiscoveredProviderModel[]>>
>();
const availabilityByUser = new Map<string, Partial<Record<ProviderId, Record<string, boolean>>>>();
const pendingCredentialsFetches = new Map<string, Promise<ProviderId[]>>();

/** Discovery cache scope for signed-out keys; it cannot collide with an account id. */
const SIGNED_OUT_DISCOVERY_SCOPE = "\u0000signed-out";

function discoveryScope(userId: string | null | undefined): string {
  return userId || SIGNED_OUT_DISCOVERY_SCOPE;
}

/** Live model discovery and catalog availability last verified for an account (or signed out). */
export function getProviderDiscovery(userId: string | null | undefined): {
  discoveredModelsByProvider: Partial<Record<ProviderId, DiscoveredProviderModel[]>>;
  providerAvailabilityByProvider: Partial<Record<ProviderId, Record<string, boolean>>>;
} {
  const scope = discoveryScope(userId);
  return {
    discoveredModelsByProvider: discoveredModelsByUser.get(scope) ?? {},
    providerAvailabilityByProvider: availabilityByUser.get(scope) ?? {},
  };
}

/** A changed or removed key makes that provider's live model discovery stale. */
export function invalidateProviderDiscovery(
  userId: string | null | undefined,
  provider: ProviderId
): void {
  dropProviderEntry(discoveredModelsByUser, discoveryScope(userId), provider);
  dropProviderEntry(availabilityByUser, discoveryScope(userId), provider);
}

function dropProviderEntry<T>(
  cache: Map<string, Partial<Record<ProviderId, T>>>,
  userId: string,
  provider: ProviderId
): void {
  const entries = cache.get(userId);
  if (!entries || !(provider in entries)) return;
  const next = { ...entries };
  delete next[provider];
  cache.set(userId, next);
}

/** Keep only https endpoints for known providers from the account's credential list. */
function parseAccountBaseUrls(value: unknown): StoredUrlsMap | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const urls: StoredUrlsMap = {};
  for (const [provider, endpoint] of Object.entries(value)) {
    if (
      provider in PROVIDER_CATALOG &&
      typeof endpoint === "string" &&
      /^https:\/\//i.test(endpoint.trim())
    ) {
      urls[provider as ProviderId] = endpoint.trim();
    }
  }
  return urls;
}
const pendingCapabilityFetches = new Map<string, Promise<boolean>>();

export function fetchAccountCredentialRequest(
  userId: string,
  input: RequestInfo | URL,
  init: RequestInit = {},
  fetchCredentials: typeof authenticatedChatFetch = authenticatedChatFetch
): Promise<Response> {
  return fetchCredentials(input, init, userId);
}

function notifySync(includeCrossTab = true): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(SYNC_EVENT));
  if (includeCrossTab) {
    try {
      window.localStorage.setItem(SYNC_BEACON_KEY, String(Date.now()));
    } catch {
      /* ignore storage quota or private browsing errors */
    }
  }
}

export async function fetchFreeModelsCapability(
  userId?: string,
  fetchCredentials: typeof authenticatedChatFetch = authenticatedChatFetch
): Promise<boolean> {
  if (!userId) return false;
  if (freeModelsAvailableByUser.has(userId)) {
    return freeModelsAvailableByUser.get(userId) === true;
  }
  const pending = pendingCapabilityFetches.get(userId);
  if (pending) return pending;

  const request = (async () => {
    try {
      const response = await fetchAccountCredentialRequest(
        userId,
        "/api/credentials/capabilities",
        {},
        fetchCredentials
      );
      if (!response.ok) return false;
      const payload = (await response.json().catch(() => null)) as {
        freeModelsAvailable?: unknown;
      } | null;
      const available = payload?.freeModelsAvailable === true;
      freeModelsAvailableByUser.set(userId, available);
      if (activeAccountUserId === userId && typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent(SYNC_EVENT));
      }
      return available;
    } catch {
      return false;
    } finally {
      pendingCapabilityFetches.delete(userId);
    }
  })();

  pendingCapabilityFetches.set(userId, request);
  return request;
}

export interface ProviderModelTestResult {
  modelId: string;
  ok: boolean;
  message: string;
}

interface ModelCheckOptions {
  userId?: string;
  apiKey?: string;
  baseUrl?: string;
  fetchCredentials?: typeof authenticatedChatFetch;
  /** Transport for signed-out probes; defaults to `fetch`. */
  fetchPublic?: typeof fetch;
}

const withoutTrailingSlash = (url: string) => url.trim().replace(/\/+$/, "");

/**
 * Posts a live model check. Signed-in checks go to the account route, which may use the vault.
 * Signed-out checks send only the in-memory key to the public probe, which the server locks to
 * the provider's catalog endpoint; a custom endpoint is refused here before any request.
 */
async function postModelCheck(
  provider: ProviderId,
  extraBody: Record<string, string>,
  options: ModelCheckOptions
): Promise<Response> {
  const path = `/${encodeURIComponent(provider)}/models/check`;
  const apiKey = options.apiKey?.trim();
  const baseUrl = options.baseUrl?.trim();
  const post = (body: Record<string, string>): RequestInit => ({
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (options.userId) {
    return fetchAccountCredentialRequest(
      options.userId,
      `/api/credentials${path}`,
      post({ ...extraBody, ...(apiKey ? { apiKey } : {}), ...(baseUrl ? { baseUrl } : {}) }),
      options.fetchCredentials ?? authenticatedChatFetch
    );
  }
  const { name, defaultBaseUrl } = PROVIDER_CATALOG[provider];
  const key = apiKey || memoryKeys[provider]?.trim();
  if (!key) throw new Error(`Add your ${name} API key first.`);
  const endpoint = baseUrl || getStoredBaseUrls(null)[provider]?.trim();
  if (endpoint && withoutTrailingSlash(endpoint) !== withoutTrailingSlash(defaultBaseUrl)) {
    throw new Error("Sign in to verify a key against a custom endpoint.");
  }
  return (options.fetchPublic ?? fetch)(
    `/api/public/credentials${path}`,
    post({ ...extraBody, apiKey: key })
  );
}

export async function verifyAndFetchProviderModels(
  provider: ProviderId,
  options: ModelCheckOptions = {}
): Promise<ProviderModelsCheckResult> {
  const response = await postModelCheck(provider, {}, options);
  const payload = (await response.json().catch(() => null)) as {
    error?: unknown;
    valid?: unknown;
    models?: Array<{ id?: unknown; available?: unknown }>;
    discoveredModels?: Array<{ id?: unknown; name?: unknown }>;
  } | null;
  if (!response.ok) {
    throw new Error(
      typeof payload?.error === "string"
        ? payload.error
        : `Could not verify ${PROVIDER_CATALOG[provider].name} API key.`
    );
  }

  const available = Object.fromEntries(
    (payload?.models ?? [])
      .filter((m) => typeof m.id === "string")
      .map((m) => [m.id as string, m.available === true])
  );
  const discoveredModels: DiscoveredProviderModel[] = (payload?.discoveredModels ?? [])
    .filter((m) => typeof m.id === "string" && m.id.trim().length > 0)
    .map((m) => ({
      id: (m.id as string).trim(),
      name: typeof m.name === "string" && m.name.trim() ? m.name.trim() : (m.id as string).trim(),
    }));

  const scope = discoveryScope(options.userId);
  const prevAvail = availabilityByUser.get(scope) ?? {};
  availabilityByUser.set(scope, { ...prevAvail, [provider]: available });
  const prevDisc = discoveredModelsByUser.get(scope) ?? {};
  discoveredModelsByUser.set(scope, { ...prevDisc, [provider]: discoveredModels });
  if (activeAccountUserId === options.userId && typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(SYNC_EVENT));
  }

  return {
    valid: payload?.valid !== false,
    provider,
    available,
    discoveredModels,
  };
}

export async function verifyProviderModelProbe(
  provider: ProviderId,
  modelId: string,
  options: ModelCheckOptions = {}
): Promise<ProviderModelTestResult> {
  const response = await postModelCheck(provider, { modelId }, options);
  const payload = (await response.json().catch(() => null)) as {
    error?: unknown;
    test?: { ok?: unknown; message?: unknown; modelId?: unknown };
  } | null;
  if (!response.ok) {
    throw new Error(
      typeof payload?.error === "string" ? payload.error : `Could not test ${modelId}.`
    );
  }
  return {
    modelId,
    ok: payload?.test?.ok === true,
    message:
      typeof payload?.test?.message === "string"
        ? payload.test.message
        : "Model connectivity test completed.",
  };
}

export async function fetchAccountProviders(
  userId?: string,
  fetchCredentials: typeof authenticatedChatFetch = authenticatedChatFetch
): Promise<ProviderId[]> {
  if (!userId) return [];
  const cached = cachedAccountProvidersByUser.get(userId) ?? [];
  const pending = pendingCredentialsFetches.get(userId);
  if (pending) return pending;

  const request = (async () => {
    try {
      const accountResponse = await fetchAccountCredentialRequest(
        userId,
        "/api/credentials",
        {},
        fetchCredentials
      );
      if (accountResponse.ok) {
        const accountData = (await accountResponse.json()) as {
          providers: ProviderId[];
          unavailableProviders?: ProviderId[];
          baseUrls?: unknown;
        };
        const valid = (Array.isArray(accountData.providers) ? accountData.providers : []).filter(
          (p) => p in PROVIDER_CATALOG
        );
        cachedAccountProvidersByUser.set(userId, valid);
        providerStatusUnavailableByUser.set(userId, false);
        unavailableProvidersByUser.set(
          userId,
          (Array.isArray(accountData.unavailableProviders)
            ? accountData.unavailableProviders
            : []
          ).filter((provider) => provider in PROVIDER_CATALOG)
        );
        // The account's saved endpoints are authoritative, so another device's change or clear
        // replaces this browser's copy for the signed-in scope.
        const accountBaseUrls = parseAccountBaseUrls(accountData.baseUrls);
        if (accountBaseUrls) saveStoredBaseUrls(accountBaseUrls, userId);
        if (activeAccountUserId === userId && typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent(SYNC_EVENT));
        }
        return valid;
      }
      providerStatusUnavailableByUser.set(userId, true);
      return cached;
    } catch {
      providerStatusUnavailableByUser.set(userId, true);
      return cached;
    } finally {
      pendingCredentialsFetches.delete(userId);
    }
  })();

  pendingCredentialsFetches.set(userId, request);
  return request;
}

export function clearMemoryKeys(): void {
  memoryKeys = {};
  // Discovery verified with the cleared signed-out keys is stale too.
  discoveredModelsByUser.delete(SIGNED_OUT_DISCOVERY_SCOPE);
  availabilityByUser.delete(SIGNED_OUT_DISCOVERY_SCOPE);
  for (const k of Object.keys(legacyKeysToImport)) {
    delete legacyKeysToImport[k as ProviderId];
  }
  notifySync(true);
}

export function getStoredKeys(): StoredKeysMap {
  return { ...memoryKeys };
}

export function getProviderKeyDrafts(): StoredKeysMap {
  return { ...legacyKeysToImport, ...memoryKeys };
}

function readStoredUrlGroups(): StoredUrlGroups {
  if (typeof window === "undefined") return {};
  try {
    const currentRaw = window.localStorage.getItem(URLS_STORAGE_KEY);
    const legacyRaw = window.localStorage.getItem(LEGACY_URLS_STORAGE_KEY);
    const current = currentRaw ? JSON.parse(currentRaw) : undefined;
    const legacy = legacyRaw ? JSON.parse(legacyRaw) : undefined;
    return migrateStoredUrlGroups(current, legacy);
  } catch {
    return {};
  }
}

function writeStoredUrlGroups(groups: StoredUrlGroups): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(URLS_STORAGE_KEY, JSON.stringify(groups));
  window.localStorage.removeItem(LEGACY_URLS_STORAGE_KEY);
}

export function getStoredBaseUrls(
  userId: string | null | undefined = activeAccountUserId
): StoredUrlsMap {
  return getUrlsForUser(readStoredUrlGroups(), userId);
}

function saveStoredBaseUrls(
  urls: StoredUrlsMap,
  userId: string | null | undefined = activeAccountUserId
): void {
  const groups = readStoredUrlGroups();
  const scope = getUrlScope(userId);
  if (Object.keys(urls).length === 0) delete groups[scope];
  else groups[scope] = urls;
  writeStoredUrlGroups(groups);
}

/**
 * Custom model settings belong to the active account. Signed-out settings (including values
 * saved before scoping existed) keep the unscoped key and are never inherited by an account.
 */
function accountScopedKey(baseKey: string, userId: string | null | undefined): string {
  return userId ? `${baseKey}_${userId}` : baseKey;
}

function isCustomModelStorageKey(key: string): boolean {
  return key.startsWith(CUSTOM_MODEL_STORAGE_KEY) || key.startsWith(CUSTOM_PROVIDER_STORAGE_KEY);
}

export function getCustomModelId(userId: string | null | undefined = activeAccountUserId): string {
  if (typeof window === "undefined") return "";
  return (
    window.localStorage.getItem(accountScopedKey(CUSTOM_MODEL_STORAGE_KEY, userId))?.trim() || ""
  );
}

export function saveCustomModelId(
  modelId: string,
  userId: string | null | undefined = activeAccountUserId
): void {
  if (typeof window === "undefined") return;
  const key = accountScopedKey(CUSTOM_MODEL_STORAGE_KEY, userId);
  const trimmed = modelId.trim();
  if (trimmed) window.localStorage.setItem(key, trimmed);
  else window.localStorage.removeItem(key);
  notifySync(true);
}

export function getCustomModelProvider(
  userId: string | null | undefined = activeAccountUserId
): ProviderId {
  if (typeof window === "undefined") return "custom";
  const stored = window.localStorage.getItem(
    accountScopedKey(CUSTOM_PROVIDER_STORAGE_KEY, userId)
  ) as ProviderId | null;
  return stored && stored in PROVIDER_CATALOG ? stored : "custom";
}

export function saveCustomModelProvider(
  provider: ProviderId,
  userId: string | null | undefined = activeAccountUserId
): void {
  if (typeof window === "undefined" || !(provider in PROVIDER_CATALOG)) return;
  window.localStorage.setItem(accountScopedKey(CUSTOM_PROVIDER_STORAGE_KEY, userId), provider);
  notifySync(true);
}

export function saveStoredKey(
  provider: ProviderId,
  apiKey: string,
  baseUrl?: string,
  userId: string | null | undefined = activeAccountUserId
): void {
  if (typeof window === "undefined" || !(provider in PROVIDER_CATALOG)) return;
  const trimmedKey = apiKey.trim();
  const currentKeys = { ...getStoredKeys() };

  if (trimmedKey) {
    currentKeys[provider] = trimmedKey;
    delete legacyKeysToImport[provider];
  } else {
    delete currentKeys[provider];
  }
  memoryKeys = currentKeys;

  if (baseUrl !== undefined) {
    const currentUrls = getStoredBaseUrls(userId);
    const trimmedUrl = baseUrl.trim();
    if (trimmedUrl) {
      currentUrls[provider] = trimmedUrl;
    } else {
      delete currentUrls[provider];
    }
    saveStoredBaseUrls(currentUrls, userId);
  }

  notifySync(true);
}

export function removeStoredKey(
  provider: ProviderId,
  userId: string | null | undefined = activeAccountUserId
): void {
  if (typeof window === "undefined" || !(provider in PROVIDER_CATALOG)) return;
  delete legacyKeysToImport[provider];
  const currentKeys = { ...getStoredKeys() };
  delete currentKeys[provider];
  memoryKeys = currentKeys;

  const currentUrls = getStoredBaseUrls(userId);
  delete currentUrls[provider];
  saveStoredBaseUrls(currentUrls, userId);

  notifySync(true);
}

/**
 * `custom` (Sara's free OpenRouter models and custom IDs) and `openrouter` (the full catalog) both
 * default to OpenRouter, so one OpenRouter key serves both. The backend applies the same rule to
 * saved keys.
 */
const OPENROUTER_KEY_SIBLING: Partial<Record<ProviderId, ProviderId>> = {
  custom: "openrouter",
  openrouter: "custom",
};

function isOpenRouterEndpoint(baseUrl: string | undefined): boolean {
  const trimmed = baseUrl?.trim().replace(/\/+$/, "");
  return !trimmed || trimmed === PROVIDER_CATALOG.openrouter.defaultBaseUrl;
}

/**
 * The provider whose OpenRouter key also serves `provider`. Sharing applies only while neither
 * has its own endpoint, so a key saved for another gateway never reaches OpenRouter.
 */
export function sharedOpenRouterKeyProvider(
  provider: ProviderId,
  baseUrls: StoredUrlsMap
): ProviderId | undefined {
  const sibling = OPENROUTER_KEY_SIBLING[provider];
  return sibling &&
    isOpenRouterEndpoint(baseUrls[provider]) &&
    isOpenRouterEndpoint(baseUrls[sibling])
    ? sibling
    : undefined;
}

function hasOwnKeyForProvider(provider: ProviderId, userId: string | null | undefined): boolean {
  const accountProviders = userId ? (cachedAccountProvidersByUser.get(userId) ?? []) : [];
  return Boolean(getStoredKeys()[provider]?.trim()) || accountProviders.includes(provider);
}

export function hasKeyForProvider(
  providerOrModel: ProviderId | string,
  userId: string | null | undefined = activeAccountUserId
): boolean {
  const provider =
    providerOrModel === "custom-model" ? getCustomModelProvider() : (providerOrModel as ProviderId);
  if (hasOwnKeyForProvider(provider, userId)) return true;
  const sibling = sharedOpenRouterKeyProvider(provider, getStoredBaseUrls(userId));
  return Boolean(sibling && hasOwnKeyForProvider(sibling, userId));
}

export function hasAccountKeyForProvider(provider: ProviderId): boolean {
  const accountProviders = activeAccountUserId
    ? (cachedAccountProvidersByUser.get(activeAccountUserId) ?? [])
    : [];
  return Boolean(getStoredKeys()[provider]?.trim()) || accountProviders.includes(provider);
}

export function hasKeyForModel(
  modelId: string,
  userId: string | null | undefined = activeAccountUserId
): boolean {
  const meta = getModelMeta(modelId);
  if (meta.isFree && modelId !== "custom-model") {
    return (
      hasKeyForProvider("custom", userId) ||
      (userId ? freeModelsAvailableByUser.get(userId) === true : false)
    );
  }
  const { provider } = getKeyForModel(modelId, userId);
  return hasKeyForProvider(provider, userId);
}

export function getKeyForModel(
  modelId: string,
  userId: string | null | undefined = activeAccountUserId
): {
  provider: ProviderId;
  apiKey: string;
  baseUrl: string;
  modelName: string;
  providerName: string;
} {
  // A saved provider/model ID can arrive before its chunk. Display the provider
  // without exposing any credentials until the exact catalog entry is available.
  if (!Object.hasOwn(MODEL_REGISTRY, modelId)) {
    const provider = PROVIDER_IDS.find((id) => modelId.startsWith(id + "/")) ?? "custom";
    return {
      provider,
      apiKey: "",
      baseUrl: "",
      modelName: modelId,
      providerName: PROVIDER_CATALOG[provider].name,
    };
  }
  const provider =
    modelId === "custom-model" ? getCustomModelProvider(userId) : getModelMeta(modelId).provider;
  const storedKeys = getStoredKeys();
  const keys: StoredKeysMap = storedKeys[provider]?.trim() ? storedKeys : userId ? {} : storedKeys;
  const urls = getStoredBaseUrls(userId);
  const providerMeta = PROVIDER_CATALOG[provider] ?? PROVIDER_CATALOG.custom;
  // A sibling OpenRouter key held in memory fills in only when this provider has no key of its own
  // (in memory or in the account vault); otherwise the header would override the saved key.
  const sibling = sharedOpenRouterKeyProvider(provider, urls);
  const accountProviders = userId ? (cachedAccountProvidersByUser.get(userId) ?? []) : [];
  const siblingKey =
    sibling && !accountProviders.includes(provider) ? storedKeys[sibling]?.trim() : undefined;

  return {
    provider,
    apiKey: keys[provider]?.trim() || siblingKey || "",
    baseUrl: urls[provider]?.trim() || providerMeta.defaultBaseUrl,
    modelName:
      modelId === "custom-model"
        ? getCustomModelId(userId) || providerMeta.name
        : getModelMeta(modelId).name,
    providerName: providerMeta.name,
  };
}

export function getProviderChatRequestConfig(
  modelId: string,
  userId: string | null | undefined = activeAccountUserId
): {
  headers: Record<string, string>;
  providerName: string;
  modelName: string;
  customModelFields: { customModel?: string; customProvider?: ProviderId };
} {
  // A restored selection may still be waiting for the generated catalog. Never send
  // the generic Google fallback's credentials for an unresolved catalog model.
  if (!Object.hasOwn(MODEL_REGISTRY, modelId)) {
    throw new Error("Model unavailable. Open the model catalog and select a model.");
  }
  const { apiKey, baseUrl, provider, providerName, modelName } = getKeyForModel(modelId, userId);
  const baseUrls = getStoredBaseUrls(userId);
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (userId) headers["X-Expected-User-Id"] = userId;
  if (apiKey) headers["x-provider-key"] = apiKey;
  // Let the backend apply an account's saved endpoint when no browser override exists.
  if (baseUrls[provider]?.trim()) headers["x-provider-base-url"] = baseUrl;
  if (modelId !== "custom-model")
    return { headers, providerName, modelName, customModelFields: {} };
  return {
    headers,
    providerName,
    modelName,
    customModelFields: {
      ...(getCustomModelId(userId) ? { customModel: getCustomModelId(userId) } : {}),
      customProvider: getCustomModelProvider(userId),
    },
  };
}

export function useProviderKeys() {
  const { user } = useChatAuth();
  const [keys, setKeys] = useState<StoredKeysMap>(() => getProviderKeyDrafts());
  const [keysOwnerId, setKeysOwnerId] = useState<string | undefined>(user?.uid);
  const [baseUrls, setBaseUrls] = useState<StoredUrlsMap>(() =>
    getStoredBaseUrls(user?.uid ?? null)
  );
  const [baseUrlsOwnerId, setBaseUrlsOwnerId] = useState<string | undefined>(user?.uid);
  const [accountProviders, setAccountProviders] = useState<ProviderId[]>(() =>
    user?.uid ? (cachedAccountProvidersByUser.get(user.uid) ?? []) : []
  );
  const [unavailableProviders, setUnavailableProviders] = useState<ProviderId[]>(() =>
    user?.uid ? (unavailableProvidersByUser.get(user.uid) ?? []) : []
  );
  const [providerStatusUnavailable, setProviderStatusUnavailable] = useState(() =>
    Boolean(user?.uid && providerStatusUnavailableByUser.get(user.uid))
  );
  const [accountProvidersOwnerId, setAccountProvidersOwnerId] = useState<string | undefined>(
    user?.uid
  );
  const [customModelId, setCustomModelIdState] = useState(() => getCustomModelId());
  const [customModelProvider, setCustomModelProviderState] = useState(() =>
    getCustomModelProvider()
  );
  const [, setDiscoveryTick] = useState(0);
  const lastUserIdRef = useRef<string | null | undefined>(undefined);
  const currentUserId = user?.uid;
  const currentUserIdRef = useRef<string | undefined>(currentUserId);
  currentUserIdRef.current = currentUserId;
  const visibleAccountProviders = useMemo(
    () => (accountProvidersOwnerId === currentUserId ? accountProviders : []),
    [accountProvidersOwnerId, accountProviders, currentUserId]
  );
  const visibleBaseUrls =
    baseUrlsOwnerId === currentUserId ? baseUrls : getStoredBaseUrls(currentUserId ?? null);
  const visibleKeys = keysOwnerId === currentUserId && !currentUserId ? keys : {};

  const refresh = useCallback(() => {
    setKeys(getProviderKeyDrafts());
    setKeysOwnerId(currentUserId);
    setBaseUrls(getStoredBaseUrls(currentUserId ?? null));
    setBaseUrlsOwnerId(currentUserId);
    setAccountProviders(
      currentUserId ? [...(cachedAccountProvidersByUser.get(currentUserId) ?? [])] : []
    );
    setUnavailableProviders(
      currentUserId ? [...(unavailableProvidersByUser.get(currentUserId) ?? [])] : []
    );
    setProviderStatusUnavailable(
      Boolean(currentUserId && providerStatusUnavailableByUser.get(currentUserId))
    );
    setAccountProvidersOwnerId(currentUserId);
    setCustomModelIdState(getCustomModelId());
    setCustomModelProviderState(getCustomModelProvider());
    setDiscoveryTick((value) => value + 1);
  }, [currentUserId]);

  useEffect(() => {
    let isCurrentAccount = true;
    if (lastUserIdRef.current !== currentUserId) {
      if (lastUserIdRef.current || currentUserId) {
        memoryKeys = {};
        for (const k of Object.keys(legacyKeysToImport)) {
          delete legacyKeysToImport[k as ProviderId];
        }
      }
      activeAccountUserId = currentUserId;
      setKeys(getProviderKeyDrafts());
      setKeysOwnerId(currentUserId);
      setAccountProviders(
        currentUserId ? (cachedAccountProvidersByUser.get(currentUserId) ?? []) : []
      );
      setUnavailableProviders(
        currentUserId ? [...(unavailableProvidersByUser.get(currentUserId) ?? [])] : []
      );
      setProviderStatusUnavailable(
        Boolean(currentUserId && providerStatusUnavailableByUser.get(currentUserId))
      );
      setAccountProvidersOwnerId(currentUserId);
      notifySync(false);
    } else {
      activeAccountUserId = currentUserId;
    }
    setBaseUrls(getStoredBaseUrls(currentUserId ?? null));
    setBaseUrlsOwnerId(currentUserId);
    lastUserIdRef.current = currentUserId;

    if (currentUserId) {
      void fetchAccountProviders(currentUserId).then((providers) => {
        if (isCurrentAccount) {
          setAccountProviders(providers);
          setUnavailableProviders(unavailableProvidersByUser.get(currentUserId) ?? []);
          setProviderStatusUnavailable(Boolean(providerStatusUnavailableByUser.get(currentUserId)));
        }
      });
      void fetchFreeModelsCapability(currentUserId);
    }
    return () => {
      isCurrentAccount = false;
    };
  }, [currentUserId]);

  useEffect(() => {
    const handleSync = () => refresh();

    const handleStorage = (event: StorageEvent) => {
      if (event.key === KEYS_STORAGE_KEY) {
        purgeSensitiveKeysFromPersistentStorage();
        return;
      }

      if (
        event.key === null ||
        event.key === SYNC_BEACON_KEY ||
        event.key === URLS_STORAGE_KEY ||
        isCustomModelStorageKey(event.key)
      ) {
        refresh();
        if (currentUserId) {
          const requestUserId = currentUserId;
          void fetchAccountProviders(requestUserId).then((providers) => {
            if (activeAccountUserId === requestUserId) {
              setAccountProviders(providers);
              setUnavailableProviders(unavailableProvidersByUser.get(requestUserId) ?? []);
              setProviderStatusUnavailable(
                Boolean(providerStatusUnavailableByUser.get(requestUserId))
              );
            }
          });
        }
      }
    };

    window.addEventListener(SYNC_EVENT, handleSync);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(SYNC_EVENT, handleSync);
      window.removeEventListener("storage", handleStorage);
    };
  }, [currentUserId, refresh]);

  const setProviderKey = useCallback(
    async (provider: ProviderId, apiKey: string, baseUrl?: string) => {
      const trimmedKey = apiKey.trim();
      if (user && trimmedKey) {
        const requestUserId = user.uid;
        const response = await fetchAccountCredentialRequest(requestUserId, "/api/credentials", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ provider, apiKey: trimmedKey, baseUrl }),
        });
        if (!response.ok) {
          throw await getCredentialError(response, "Could not save provider key to your account.");
        }
        if (currentUserIdRef.current !== requestUserId) {
          throw new Error("The signed-in account changed. Retry saving the provider key.");
        }
        delete memoryKeys[provider];
        invalidateProviderDiscovery(requestUserId, provider);
        saveStoredKey(provider, "", baseUrl, requestUserId);
        const accountProviders = cachedAccountProvidersByUser.get(requestUserId) ?? [];
        if (!accountProviders.includes(provider)) {
          cachedAccountProvidersByUser.set(requestUserId, [...accountProviders, provider]);
        }
        notifySync(true);
      } else {
        saveStoredKey(provider, trimmedKey, baseUrl, null);
        invalidateProviderDiscovery(null, provider);
      }
      if (trimmedKey) delete legacyKeysToImport[provider];
      refresh();
    },
    [refresh, user]
  );

  const setProviderEndpoint = useCallback(
    async (provider: ProviderId, baseUrl: string) => {
      if (!user) throw new Error("Sign in before saving a provider endpoint.");
      const requestUserId = user.uid;
      const response = await fetchAccountCredentialRequest(requestUserId, "/api/credentials", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, baseUrl }),
      });
      if (!response.ok) {
        throw await getCredentialError(
          response,
          "Could not save provider endpoint to your account."
        );
      }
      if (currentUserIdRef.current !== requestUserId) {
        throw new Error("The signed-in account changed. Retry saving the provider endpoint.");
      }
      saveStoredKey(provider, getStoredKeys()[provider] || "", baseUrl, requestUserId);
      refresh();
    },
    [refresh, user]
  );

  const deleteProviderKey = useCallback(
    async (provider: ProviderId) => {
      if (user) {
        const requestUserId = user.uid;
        const response = await fetchAccountCredentialRequest(
          requestUserId,
          `/api/credentials/${encodeURIComponent(provider)}`,
          {
            method: "DELETE",
          }
        );
        if (!response.ok) {
          throw await getCredentialError(
            response,
            "Could not remove provider key from your account."
          );
        }
        if (currentUserIdRef.current !== requestUserId) {
          throw new Error("The signed-in account changed. Retry removing the provider key.");
        }
        const accountProviders = cachedAccountProvidersByUser.get(requestUserId) ?? [];
        cachedAccountProvidersByUser.set(
          requestUserId,
          accountProviders.filter((item) => item !== provider)
        );
        invalidateProviderDiscovery(requestUserId, provider);
      } else {
        invalidateProviderDiscovery(null, provider);
      }
      removeStoredKey(provider, user?.uid ?? null);
      refresh();
    },
    [refresh, user]
  );

  const setCustomModel = useCallback(
    (modelId: string) => {
      saveCustomModelId(modelId);
      refresh();
    },
    [refresh]
  );

  const setCustomProvider = useCallback((provider: ProviderId) => {
    saveCustomModelProvider(provider);
    setCustomModelProviderState(provider);
  }, []);

  const hasKey = useCallback(
    (providerOrModel: ProviderId | string) => {
      if (currentUserIdRef.current !== currentUserId) return false;
      const provider =
        providerOrModel === "custom-model" ? customModelProvider : (providerOrModel as ProviderId);
      const hasOwn = (id: ProviderId) =>
        Boolean(memoryKeys[id]?.trim()) || visibleAccountProviders.includes(id);
      if (hasOwn(provider)) return true;
      const sibling = sharedOpenRouterKeyProvider(provider, visibleBaseUrls);
      return Boolean(sibling && hasOwn(sibling));
    },
    [currentUserId, customModelProvider, visibleAccountProviders, visibleBaseUrls]
  );

  const hasKeyForModelHook = useCallback(
    (modelId: string) => {
      const meta = getModelMeta(modelId);
      if (meta.isFree && modelId !== "custom-model") {
        return (
          hasKey("custom") ||
          (currentUserId ? freeModelsAvailableByUser.get(currentUserId) === true : false)
        );
      }
      const { provider } = getKeyForModel(modelId, currentUserId ?? null);
      return hasKey(provider);
    },
    [currentUserId, hasKey]
  );

  const freeModelsAvailable = currentUserId
    ? freeModelsAvailableByUser.get(currentUserId) === true
    : false;
  const { discoveredModelsByProvider, providerAvailabilityByProvider } =
    getProviderDiscovery(currentUserId);

  const hasAccountKey = useCallback(
    (provider: ProviderId) =>
      currentUserIdRef.current === currentUserId &&
      (visibleAccountProviders.includes(provider) || Boolean(memoryKeys[provider]?.trim())),
    [currentUserId, visibleAccountProviders]
  );

  const refreshAccountProviders = useCallback(async (): Promise<ProviderId[]> => {
    const requestUserId = currentUserId;
    if (!requestUserId) return [];
    const providers = await fetchAccountProviders(requestUserId);
    if (currentUserIdRef.current !== requestUserId) return [];
    setAccountProviders(providers);
    setUnavailableProviders(unavailableProvidersByUser.get(requestUserId) ?? []);
    setProviderStatusUnavailable(Boolean(providerStatusUnavailableByUser.get(requestUserId)));
    setAccountProvidersOwnerId(requestUserId);
    notifySync(true);
    return providers;
  }, [currentUserId]);

  const allProviderIds = Object.keys(PROVIDER_CATALOG) as ProviderId[];
  const connectedCount = allProviderIds.filter((id) => hasKey(id)).length;

  return {
    keys: visibleKeys,
    baseUrls: visibleBaseUrls,
    customModelId,
    customModelProvider,
    setCustomModel,
    setCustomProvider,
    connectedCount,
    unavailableProviders,
    providerStatusUnavailable,
    freeModelsAvailable,
    hasAccessToFreeModels: hasKey("custom") || freeModelsAvailable,
    discoveredModelsByProvider,
    providerAvailabilityByProvider,
    verifyAndFetchModels: useCallback(
      (provider: ProviderId, opts?: { apiKey?: string; baseUrl?: string }) =>
        verifyAndFetchProviderModels(provider, { userId: currentUserIdRef.current, ...opts }),
      []
    ),
    testProviderModel: useCallback(
      (provider: ProviderId, modelId: string, opts?: { apiKey?: string; baseUrl?: string }) =>
        verifyProviderModelProbe(provider, modelId, { userId: currentUserIdRef.current, ...opts }),
      []
    ),
    setProviderKey,
    setProviderEndpoint,
    deleteProviderKey,
    hasKey,
    hasKeyForModel: hasKeyForModelHook,
    hasAccountKey,
    refreshAccountProviders,
  };
}
