import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CatalogLogo } from "./CatalogLogo";
import { CONNECTOR_CARD_RETURN_KEY } from "./ConnectorCard";
import { DirectoryToolbar } from "./DirectoryToolbar";
import { ExternalLink, Globe, KeyRound, Plug, Plus, RefreshCw, Trash2 } from "lucide-react";
import {
  CONNECTOR_CATALOG,
  CONNECTOR_CATEGORIES,
  MAX_USER_MCP_SERVERS,
  WEB_SEARCH_SERVICE_IDS,
  WEB_SEARCH_SERVICES,
  catalogIdForServer,
  getCatalogConnector,
  type CatalogConnector,
  type ConnectorCategory,
  type UserConnectorStatus,
  type UserMcpServerStatus,
  type WebSearchServiceId,
} from "@charan-interiors/contracts";
import {
  addMcpServer,
  completeMcpOAuth,
  fetchConnectors,
  mcpOAuthRedirectUri,
  OAuthClientRequiredError,
  readOAuthReturn,
  removeMcpServer,
  removeWebSearchKey,
  safeChatReturnUrl,
  saveWebSearchKey,
  startMcpOAuth,
  stripOAuthReturn,
} from "../services/connectorStore";

interface ConnectorsPanelProps {
  userId: string | undefined;
  searchQuery?: string;
  onSignIn: () => void;
}

const inputClass =
  "h-9 w-full rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-3 text-[12.5px] text-[var(--text-strong,#161616)] placeholder:text-[var(--text-muted,#808080)] outline-none focus:border-[var(--border-strong,rgba(0,0,0,0.24))]";
const primaryButtonClass =
  "shrink-0 cursor-pointer rounded-full border-0 bg-[var(--text-strong,#161616)] px-4 py-1.5 text-[11.5px] font-medium text-[var(--surface-base,#ffffff)] transition-opacity hover:opacity-90 disabled:cursor-default disabled:opacity-45";
const quietButtonClass =
  "inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border-0 bg-transparent px-2.5 py-1 text-[11.5px] text-[var(--text-muted,#737373)] hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)] disabled:opacity-50";
const addIconButtonClass =
  "inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[8px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-inset,#ededed)] text-[var(--text-weak,#525252)] opacity-0 transition-opacity duration-150 group-hover/plugin:opacity-100 focus-visible:opacity-100 hover:text-[var(--text-strong,#161616)] disabled:cursor-default disabled:opacity-40 max-sm:opacity-100";

type Filter = "All" | "Connected" | ConnectorCategory;

/** Web search lives in the directory as one more entry; it takes a search key, not an MCP URL. */
function WebSearchRow({
  userId,
  status,
  onChanged,
}: {
  userId: string;
  status: UserConnectorStatus | null;
  onChanged: () => Promise<void>;
}) {
  const [service, setService] = useState<WebSearchServiceId>("tavily");
  const [key, setKey] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const connected = status?.webSearch ? WEB_SEARCH_SERVICES[status.webSearch.service] : null;

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      await onChanged();
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      className={`group/plugin w-full rounded-[12px] transition-colors ${
        connected
          ? "px-3 py-2.5 hover:bg-[var(--surface-raised,#fafafa)]"
          : "px-3 py-3 hover:bg-[var(--surface-raised,#fafafa)]"
      }`}
    >
      <div className="flex items-start gap-3.5">
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center text-[var(--text-weak,#5c5c5c)]">
          <Globe size={20} strokeWidth={1.75} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="truncate text-[14px] font-medium leading-5 text-[var(--text-strong,#161616)]">
                Web search
              </div>
              {!connected && (
                <p className="mt-0.5 line-clamp-1 text-[12.5px] leading-[18px] text-[var(--text-weak,#5c5c5c)]">
                  Search the web in chats using your Tavily, Brave, or Serper key
                </p>
              )}
              <div className="mt-0.5 truncate text-[11.5px] leading-4 text-[var(--text-muted,#808080)]">
                {connected
                  ? `Plugin · Connected via ${connected.name}`
                  : "Plugin · API key"}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {connected ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run(() => removeWebSearchKey(userId))}
                  className={`${quietButtonClass} hover:text-rose-600`}
                >
                  <Trash2 size={12} /> Remove
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setOpen((value) => !value)}
                  aria-label={open ? "Cancel Web search setup" : "Add Web search"}
                  title={open ? "Cancel" : "Add Web search"}
                  className={addIconButtonClass}
                >
                  <Plus
                    size={15}
                    strokeWidth={1.85}
                    className={open ? "rotate-45 transition-transform" : "transition-transform"}
                  />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {open && !connected && (
        <form
          className="mt-3 flex flex-col gap-2.5 border-t border-[var(--border-weak,rgba(0,0,0,0.08))] pt-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!key.trim()) return;
            void run(async () => {
              await saveWebSearchKey(userId, service, key);
              setKey("");
            });
          }}
        >
          <div className="flex flex-wrap gap-1">
            {WEB_SEARCH_SERVICE_IDS.map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => setService(id)}
                aria-pressed={service === id}
                className={`cursor-pointer rounded-full border-0 px-3 py-1 text-[11.5px] transition-colors ${
                  service === id
                    ? "bg-[var(--text-strong,#161616)] font-medium text-[var(--surface-base,#ffffff)]"
                    : "bg-transparent text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)]"
                }`}
              >
                {WEB_SEARCH_SERVICES[id].name}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <input
              type="password"
              name="web-search-key"
              autoComplete="off"
              value={key}
              onChange={(event) => setKey(event.target.value)}
              placeholder={`${WEB_SEARCH_SERVICES[service].name} API key`}
              aria-label={`${WEB_SEARCH_SERVICES[service].name} API key`}
              className={`${inputClass} font-mono`}
            />
            <button type="submit" disabled={busy || !key.trim()} className={primaryButtonClass}>
              {busy ? "Checking…" : "Save"}
            </button>
          </div>
          <p className="text-[11px] text-[var(--text-muted,#808080)]">
            <a
              href={WEB_SEARCH_SERVICES[service].keyUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[var(--text-weak,#5c5c5c)] hover:text-[var(--text-strong,#161616)]"
            >
              Get a {WEB_SEARCH_SERVICES[service].name} key <ExternalLink size={10} />
            </a>{" "}
            · Saving runs one test search with your key.
          </p>
        </form>
      )}
      {error && <p className="mt-2 text-[12px] text-rose-500">{error}</p>}
    </section>
  );
}

function CatalogCard({
  connector,
  connected,
  connectedServer,
  busy,
  atLimit,
  onConnect,
  onReconnect,
  onChangeOAuthClient,
  onRemove,
}: {
  connector: CatalogConnector;
  connected: boolean;
  connectedServer?: UserMcpServerStatus | undefined;
  busy: boolean;
  atLimit: boolean;
  onConnect: (token?: string) => void;
  onReconnect?: (() => void) | undefined;
  onChangeOAuthClient?: (() => void) | undefined;
  onRemove?: (() => void) | undefined;
}) {
  const [tokenOpen, setTokenOpen] = useState(false);
  const [token, setToken] = useState("");
  const needsReconnect = Boolean(connectedServer?.needsReconnect);
  return (
    <section
      className={`group/plugin w-full rounded-[12px] transition-colors ${
        connected
          ? "px-3 py-2.5 hover:bg-[var(--surface-raised,#fafafa)]"
          : "px-3 py-3 hover:bg-[var(--surface-raised,#fafafa)]"
      }`}
    >
      <div className="flex items-start gap-3.5">
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center">
          <CatalogLogo
            id={connector.id}
            name={connector.name}
            category={connector.category}
            size={28}
          />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-[14px] font-medium leading-5 text-[var(--text-strong,#161616)]">
                  {connector.name}
                </span>
                {needsReconnect && (
                  <span className="shrink-0 text-[11px] font-medium text-rose-500">
                    Sign-in expired
                  </span>
                )}
              </div>
              {!connected && (
                <p className="mt-0.5 line-clamp-1 text-[12.5px] leading-[18px] text-[var(--text-weak,#5c5c5c)]">
                  {connector.description}
                </p>
              )}
              <div className="mt-0.5 flex items-center gap-1.5 truncate text-[11.5px] leading-4 text-[var(--text-muted,#808080)]">
                <span>
                  {connected
                    ? `Connector · ${connector.category}`
                    : `Connector · ${connector.category}`}
                </span>
                <a
                  href={connector.docsUrl}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="hidden items-center gap-0.5 text-[var(--text-muted,#808080)] hover:text-[var(--text-strong,#161616)] group-hover/plugin:inline-flex"
                >
                  · Docs <ExternalLink size={9} />
                </a>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {connected ? (
                <>
                  {connector.ownOAuthClient && onChangeOAuthClient && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={onChangeOAuthClient}
                      className={quietButtonClass}
                    >
                      Change app
                    </button>
                  )}
                  {(connector.auth === "oauth" || needsReconnect) && onReconnect && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={onReconnect}
                      className={quietButtonClass}
                    >
                      <RefreshCw size={12} /> Reconnect
                    </button>
                  )}
                  {onRemove && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={onRemove}
                      aria-label={`Remove ${connector.name}`}
                      className={`${quietButtonClass} hover:text-rose-600`}
                    >
                      <Trash2 size={12} /> Remove
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  disabled={busy || atLimit}
                  aria-label={`Add ${connector.name}`}
                  title={
                    connector.auth === "oauth"
                      ? `Sign in to ${connector.name}`
                      : `Connect ${connector.name}`
                  }
                  onClick={() =>
                    connector.auth === "token" ? setTokenOpen((open) => !open) : onConnect()
                  }
                  className={addIconButtonClass}
                >
                  <Plus
                    size={15}
                    strokeWidth={1.85}
                    className={tokenOpen ? "rotate-45 transition-transform" : "transition-transform"}
                  />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {tokenOpen && !connected && (
        <form
          className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--border-weak,rgba(0,0,0,0.08))] pt-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (token.trim()) onConnect(token);
          }}
        >
          <input
            type="password"
            autoComplete="off"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            placeholder={connector.tokenLabel ?? "Access token"}
            aria-label={connector.tokenLabel ?? `${connector.name} access token`}
            className={`${inputClass} flex-1 min-w-[180px] font-mono`}
          />
          {connector.tokenUrl && (
            <a
              href={connector.tokenUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[11.5px] text-[var(--text-muted,#808080)] hover:text-[var(--text-strong,#161616)]"
            >
              Create token <ExternalLink size={10} />
            </a>
          )}
          <button type="submit" disabled={busy || !token.trim()} className={primaryButtonClass}>
            {busy ? "Connecting…" : "Connect"}
          </button>
        </form>
      )}
    </section>
  );
}

/**
 * Connectors the user brings with their own credentials: a web search key and MCP servers,
 * chosen from a directory or added by URL, signed in with OAuth or a token.
 */
export function ConnectorsPanel({ userId, searchQuery = "", onSignIn }: ConnectorsPanelProps) {
  const [status, setStatus] = useState<UserConnectorStatus | null>(null);
  const [message, setMessage] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<Filter>("All");
  const [custom, setCustom] = useState({ name: "", url: "", token: "" });
  const [customOpen, setCustomOpen] = useState(false);
  const [clientPrompt, setClientPrompt] = useState<{
    server: { name: string; url: string; catalogId?: string };
    redirectUri: string;
    replacingExisting?: boolean;
  } | null>(null);
  const oauthReturnHandled = useRef(false);

  const reload = useCallback(async () => {
    if (!userId) return;
    try {
      setStatus(await fetchConnectors(userId));
    } catch (error) {
      setMessage({
        tone: "error",
        text: error instanceof Error ? error.message : "Could not load your connectors.",
      });
    }
  }, [userId]);

  useEffect(() => {
    setStatus(null);
    void reload();
  }, [reload]);

  // Finish an OAuth sign-in when the provider sends the user back here.
  useEffect(() => {
    if (!userId || oauthReturnHandled.current) return;
    const returned = readOAuthReturn(window.location.search);
    if (!returned) return;
    oauthReturnHandled.current = true;
    window.history.replaceState(window.history.state, "", stripOAuthReturn(window.location.href));
    // A sign-in started from a connector card in a chat goes back to that chat once it works.
    const chatReturn = window.sessionStorage.getItem(CONNECTOR_CARD_RETURN_KEY);
    window.sessionStorage.removeItem(CONNECTOR_CARD_RETURN_KEY);
    if (returned.error || !returned.code) {
      setMessage({
        tone: "error",
        text: returned.error
          ? `Sign-in was not completed: ${returned.error}`
          : "Sign-in was not completed.",
      });
      return;
    }
    setBusy(true);
    void completeMcpOAuth(userId, returned.code, returned.state)
      .then(({ name, toolCount }) => {
        const safeReturn = safeChatReturnUrl(chatReturn, window.location.origin);
        if (safeReturn) {
          window.location.assign(safeReturn);
          return;
        }
        setMessage({
          tone: "info",
          text: `Connected ${name}: ${toolCount} ${toolCount === 1 ? "tool" : "tools"} available.`,
        });
        return reload();
      })
      .catch((error: unknown) =>
        setMessage({
          tone: "error",
          text: error instanceof Error ? error.message : "Couldn't finish signing in.",
        })
      )
      .finally(() => setBusy(false));
  }, [userId, reload]);

  const servers = useMemo(() => status?.mcpServers ?? [], [status]);
  const connectedServerByCatalogId = useMemo(() => {
    const map = new Map<string, UserMcpServerStatus>();
    for (const server of servers) {
      const id = catalogIdForServer(server);
      if (id) map.set(id, server);
    }
    return map;
  }, [servers]);
  const connectedCatalogIds = useMemo(
    () => new Set(connectedServerByCatalogId.keys()),
    [connectedServerByCatalogId]
  );
  const atLimit = servers.length >= MAX_USER_MCP_SERVERS;

// Keep the default directory focused on the highest-signal real, 1-click/token MCP servers.
// Any server a user already connected remains visible under Connected regardless of this list.
const CORE_CONNECTOR_IDS = new Set<string>([
  "github",
  "notion",
  "linear",
  "vercel",
  "supabase",
  "sentry",
  "stripe",
  "context7",
  "deepwiki",
  "exa",
  "zapier",
  "canva",
]);

  const availableCatalog = useMemo(
    () =>
      CONNECTOR_CATALOG.filter(
        (connector) =>
          connectedCatalogIds.has(connector.id) ||
          (!connector.needsVendorApproval &&
            !connector.ownOAuthClient &&
            CORE_CONNECTOR_IDS.has(connector.id))
      ),
    [connectedCatalogIds]
  );

  const visibleCatalog = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return availableCatalog.filter((connector) => {
      if (filter === "Connected" && !connectedCatalogIds.has(connector.id)) return false;
      if (filter !== "All" && filter !== "Connected" && connector.category !== filter) return false;
      if (!q) return true;
      return `${connector.name} ${connector.description} ${connector.category}`
        .toLowerCase()
        .includes(q);
    });
  }, [availableCatalog, filter, searchQuery, connectedCatalogIds]);

  // Web search is a directory entry too, but takes a search key instead of an MCP server.
  const showWebSearch = useMemo(() => {
    if (filter === "Connected" && !status?.webSearch) return false;
    if (filter !== "All" && filter !== "Connected") return false;
    const q = searchQuery.trim().toLowerCase();
    return (
      !q ||
      "web search tavily brave serper lets sara search the web in chats".includes(q) ||
      q.split(/\s+/).every((word) => "web search tavily brave serper sara chats".includes(word))
    );
  }, [filter, searchQuery, status]);
  const directoryTotal = availableCatalog.length + 1;
  const directoryShown = visibleCatalog.length + (showWebSearch ? 1 : 0);

  const availableCategories = useMemo(
    () =>
      CONNECTOR_CATEGORIES.filter((category) =>
        availableCatalog.some((connector) => connector.category === category)
      ),
    [availableCatalog]
  );

  if (!userId) {
    return (
      <div className="mx-auto mt-8 flex w-full max-w-7xl flex-col items-center justify-center rounded-3xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] p-10 text-center">
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--surface-inset,#ededed)] text-[var(--text-weak,#5c5c5c)]">
          <KeyRound size={22} />
        </div>
        <h2 className="font-serif text-[20px] font-normal text-[var(--text-strong,#161616)]">
          Sign in to connect your plugins
        </h2>
        <p className="mt-1 max-w-md text-[13px] text-[var(--text-muted,#808080)]">
          Plugins use your own accounts and keys, stored encrypted in your vault.
        </p>
        <button type="button" onClick={onSignIn} className={`mt-5 ${primaryButtonClass}`}>
          Sign in
        </button>
      </div>
    );
  }

  const run = async (action: () => Promise<string | void>): Promise<boolean> => {
    setBusy(true);
    setMessage(null);
    try {
      const text = await action();
      if (text) setMessage({ tone: "info", text });
      await reload();
      return true;
    } catch (error) {
      setMessage({
        tone: "error",
        text: error instanceof Error ? error.message : "Something went wrong.",
      });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const signIn = (
    server: { name: string; url: string; catalogId?: string },
    client?: { clientId: string; clientSecret?: string }
  ) =>
    run(async () => {
      try {
        const authorizeUrl = await startMcpOAuth(
          userId,
          { ...server, ...client },
          mcpOAuthRedirectUri()
        );
        setClientPrompt(null);
        window.location.assign(authorizeUrl);
      } catch (error) {
        if (!(error instanceof OAuthClientRequiredError)) throw error;
        setClientPrompt({ server, redirectUri: error.redirectUri });
      }
    });

  const connect = (server: { name: string; url: string; catalogId?: string; token?: string }) =>
    run(async () => {
      const { toolCount } = await addMcpServer(userId, {
        name: server.name,
        url: server.url,
        ...(server.token ? { bearerToken: server.token } : {}),
        ...(server.catalogId ? { catalogId: server.catalogId } : {}),
      });
      return `Connected ${server.name}: ${toolCount} ${toolCount === 1 ? "tool" : "tools"} available.`;
    });

  const filters: Filter[] = ["All", "Connected", ...availableCategories];

  const directoryToolbar = (
    <DirectoryToolbar
      options={filters}
      active={filter}
      onSelect={setFilter}
      count={`${directoryShown} of ${directoryTotal}`}
    />
  );

  return (
    <div className="mx-auto mt-8 flex w-full max-w-7xl flex-col gap-5">
      {directoryToolbar}
      {message && (
        <div
          role={message.tone === "error" ? "alert" : "status"}
          className={`rounded-xl border px-4 py-3 text-[12.5px] ${
            message.tone === "error"
              ? "border-rose-200 bg-rose-50/60 text-rose-700"
              : "border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-raised,#fafafa)] text-[var(--text-strong,#161616)]"
          }`}
        >
          {message.text}
        </div>
      )}

      {clientPrompt && (
        <OAuthClientForm
          key={`${clientPrompt.server.name}|${clientPrompt.server.url}`}
          serverName={clientPrompt.server.name}
          redirectUri={clientPrompt.redirectUri}
          catalogId={clientPrompt.server.catalogId}
          replacingExisting={clientPrompt.replacingExisting ?? false}
          busy={busy}
          onCancel={() => setClientPrompt(null)}
          onSubmit={(client) => void signIn(clientPrompt.server, client)}
        />
      )}

      <section className="flex flex-col gap-6">
        {visibleCatalog.length === 0 && !showWebSearch ? (
          <p className="rounded-2xl bg-[var(--surface-raised,#fafafa)] p-8 text-center text-[12.5px] text-[var(--text-muted,#808080)]">
            No plugins match. Add any MCP server by URL below.
          </p>
        ) : (
          (() => {
            const connectedCatalog = visibleCatalog.filter((c) => connectedCatalogIds.has(c.id));
            const availablePopular = visibleCatalog.filter((c) => !connectedCatalogIds.has(c.id));
            const webSearchConnected = Boolean(status?.webSearch);
            const hasYourPlugins =
              (showWebSearch && webSearchConnected) || connectedCatalog.length > 0;
            const hasPopularPlugins =
              (showWebSearch && !webSearchConnected) || availablePopular.length > 0;

            const renderCatalogItem = (connector: CatalogConnector) => {
              const connectedServer = connectedServerByCatalogId.get(connector.id);
              return (
                <CatalogCard
                  key={connector.id}
                  connector={connector}
                  connected={connectedCatalogIds.has(connector.id)}
                  connectedServer={connectedServer}
                  busy={busy}
                  atLimit={atLimit}
                  onConnect={(token) => {
                    const server = {
                      name: connector.name,
                      url: connector.url,
                      catalogId: connector.id,
                    };
                    if (connector.auth === "oauth") void signIn(server);
                    else void connect({ ...server, ...(token ? { token } : {}) });
                  }}
                  onReconnect={
                    connectedServer
                      ? () =>
                          void signIn({
                            name: connectedServer.name,
                            url: connectedServer.url,
                            ...(connectedServer.catalogId
                              ? { catalogId: connectedServer.catalogId }
                              : {}),
                          })
                      : undefined
                  }
                  onChangeOAuthClient={
                    connectedServer && connector.ownOAuthClient
                      ? () =>
                          setClientPrompt({
                            server: {
                              name: connectedServer.name,
                              url: connectedServer.url,
                              ...(connectedServer.catalogId
                                ? { catalogId: connectedServer.catalogId }
                                : {}),
                            },
                            redirectUri: mcpOAuthRedirectUri(),
                            replacingExisting: true,
                          })
                      : undefined
                  }
                  onRemove={
                    connectedServer
                      ? () =>
                          void run(async () => {
                            await removeMcpServer(userId, connectedServer.name);
                          })
                      : undefined
                  }
                />
              );
            };

            return (
              <>
                {hasYourPlugins && (
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between px-3">
                      <h3 className="text-[13px] font-medium text-[var(--text-weak,#5c5c5c)]">
                        Your plugins
                      </h3>
                      <span className="text-[11.5px] tabular-nums text-[var(--text-muted,#808080)]">
                        {connectedCatalog.length + (showWebSearch && webSearchConnected ? 1 : 0)}
                      </span>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      {showWebSearch && webSearchConnected && (
                        <WebSearchRow userId={userId} status={status} onChanged={reload} />
                      )}
                      {connectedCatalog.map(renderCatalogItem)}
                    </div>
                  </div>
                )}

                {hasPopularPlugins && (
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between px-3">
                      <h3 className="text-[13px] font-medium text-[var(--text-weak,#5c5c5c)]">
                        {filter === "All" ? "Popular plugins" : filter}
                      </h3>
                      {filter !== "All" ? (
                        <button
                          type="button"
                          onClick={() => setFilter("All")}
                          className="cursor-pointer border-0 bg-transparent p-0 text-[12px] text-[var(--text-muted,#808080)] transition-colors hover:text-[var(--text-strong,#161616)]"
                        >
                          Show all →
                        </button>
                      ) : (
                        <span className="text-[11.5px] tabular-nums text-[var(--text-muted,#808080)]">
                          {availablePopular.length + (showWebSearch && !webSearchConnected ? 1 : 0)}
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-1 gap-x-8 gap-y-1 md:grid-cols-2">
                      {showWebSearch && !webSearchConnected && (
                        <WebSearchRow userId={userId} status={status} onChanged={reload} />
                      )}
                      {availablePopular.map(renderCatalogItem)}
                    </div>
                  </div>
                )}

                {availableCategories.length > 0 && (
                  <div className="mt-2 flex flex-col gap-2.5">
                    <div className="flex items-center justify-between px-3">
                      <h3 className="text-[13px] font-medium text-[var(--text-weak,#5c5c5c)]">
                        Categories
                      </h3>
                      {filter !== "All" && (
                        <button
                          type="button"
                          onClick={() => setFilter("All")}
                          className="cursor-pointer border-0 bg-transparent p-0 text-[12px] text-[var(--text-muted,#808080)] transition-colors hover:text-[var(--text-strong,#161616)]"
                        >
                          Show all →
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-x-6 gap-y-1 px-1 sm:grid-cols-3 md:grid-cols-4">
                      {availableCategories.map((category) => {
                        const isSelected = filter === category;
                        return (
                          <button
                            key={category}
                            type="button"
                            onClick={() => setFilter(isSelected ? "All" : category)}
                            aria-pressed={isSelected}
                            className={`flex cursor-pointer items-center gap-2 rounded-[8px] border-0 px-2.5 py-2 text-left text-[13px] transition-colors ${
                              isSelected
                                ? "bg-[var(--surface-inset,#ededed)] font-medium text-[var(--text-strong,#161616)]"
                                : "bg-transparent text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)]"
                            }`}
                          >
                            <Plug size={13} strokeWidth={1.6} className="shrink-0 opacity-70" />
                            <span className="truncate">{category}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            );
          })()
        )}
      </section>

      <section className="rounded-2xl border-0 bg-transparent px-1">
        <button
          type="button"
          aria-expanded={customOpen}
          onClick={() => setCustomOpen((open) => !open)}
          className="inline-flex cursor-pointer items-center gap-2 rounded-[10px] border-0 bg-transparent px-2.5 py-2 text-[13px] font-medium text-[var(--text-muted,#808080)] transition-colors hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)]"
        >
          <Plus
            size={15}
            strokeWidth={1.85}
            className={customOpen ? "rotate-45 transition-transform" : "transition-transform"}
          />
          <span>Add custom MCP server</span>
        </button>
        {customOpen && (
          <form
            className="mt-3 flex flex-col gap-2 rounded-2xl bg-[var(--surface-raised,#fafafa)] p-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (!custom.name.trim() || !custom.url.trim()) return;
              void connect({ name: custom.name, url: custom.url, token: custom.token }).then(
                (ok) => {
                  if (ok) {
                    setCustom({ name: "", url: "", token: "" });
                    setCustomOpen(false);
                  }
                }
              );
            }}
          >
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <input
              type="text"
              name="mcp-name"
              autoComplete="off"
              maxLength={32}
              value={custom.name}
              onChange={(event) => setCustom((prev) => ({ ...prev, name: event.target.value }))}
              placeholder="Name"
              aria-label="MCP server name"
              className={inputClass}
            />
            <input
              type="url"
              name="mcp-url"
              autoComplete="url"
              value={custom.url}
              onChange={(event) => setCustom((prev) => ({ ...prev, url: event.target.value }))}
              placeholder="https://example.com/mcp"
              aria-label="MCP server URL"
              className={`${inputClass} font-mono`}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="password"
              name="mcp-token"
              autoComplete="off"
              value={custom.token}
              onChange={(event) => setCustom((prev) => ({ ...prev, token: event.target.value }))}
              placeholder="Access token (optional)"
              aria-label="MCP server access token"
              className={`${inputClass} min-w-[12rem] flex-1 font-mono`}
            />
            <button
              type="submit"
              disabled={busy || atLimit || !custom.name.trim() || !custom.url.trim()}
              className={primaryButtonClass}
            >
              Connect
            </button>
            <button
              type="button"
              disabled={busy || atLimit || !custom.name.trim() || !custom.url.trim()}
              onClick={() => void signIn({ name: custom.name, url: custom.url })}
              className="shrink-0 cursor-pointer rounded-full border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-base,#ffffff)] px-4 py-1.5 text-[11.5px] font-medium text-[var(--text-strong,#161616)] hover:bg-[var(--surface-inset,#ededed)] disabled:cursor-default disabled:opacity-50"
            >
              Sign in with OAuth
            </button>
          </div>
            {atLimit && (
              <p className="text-[11.5px] text-[var(--text-muted,#808080)]">
                You&rsquo;ve connected the maximum of {MAX_USER_MCP_SERVERS} servers. Remove one to
                add another.
              </p>
            )}
          </form>
        )}
      </section>
      <p className="max-w-2xl px-4 text-[11px] leading-relaxed text-neutral-400 sm:px-5">
        Hosted MCP servers and web search you use with your own accounts and keys. Sara checks each
        server before saving, and asks before any tool runs.
      </p>
    </div>
  );
}

/** Collects the user's own OAuth app for a server that offers no automatic registration. */
function OAuthClientForm({
  serverName,
  redirectUri,
  catalogId,
  replacingExisting,
  busy,
  onCancel,
  onSubmit,
}: {
  serverName: string;
  redirectUri: string;
  catalogId?: string | undefined;
  replacingExisting: boolean;
  busy: boolean;
  onCancel: () => void;
  onSubmit: (client: { clientId: string; clientSecret?: string }) => void;
}): React.ReactElement {
  const catalog = catalogId ? getCatalogConnector(catalogId) : undefined;
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [copied, setCopied] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  const clientIdRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // The prompt opens above the directory card that asked for it, so bring it into view.
    sectionRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    clientIdRef.current?.focus({ preventScroll: true });
  }, [serverName]);
  return (
    <section
      ref={sectionRef}
      aria-label={`OAuth app for ${serverName}`}
      className="scroll-mt-6 rounded-2xl border-0 bg-[var(--surface-raised,#fafafa)] p-5"
    >
      <h3 className="text-[14px] font-semibold text-[var(--text-strong,#161616)]">
        {replacingExisting
          ? `Change OAuth app for ${serverName}`
          : `Use your own OAuth app for ${serverName}`}
      </h3>
      <p className="mt-0.5 text-[12.5px] text-neutral-500">
        {replacingExisting
          ? "Create or select the replacement OAuth app in the service's developer settings with this redirect URL, then enter its client ID. The secret is only needed if the service issued one. Your current connection stays available until sign-in succeeds."
          : "This server doesn’t let apps register themselves. Create an OAuth app in its developer settings with this redirect URL, then enter the app’s client ID. The secret is only needed if the server issued one. Both are stored encrypted in your vault."}
      </p>
      {catalog?.oauthSetup && (
        <p className="mt-2 text-[12.5px] text-neutral-700">
          {catalog.oauthSetup}{" "}
          <a
            href={catalog.docsUrl}
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-2"
          >
            Setup guide
          </a>
        </p>
      )}
      <div className="mt-3 flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-lg bg-[var(--surface-inset,#ededed)] px-3 py-2 font-mono text-[12px] text-[var(--text-strong,#161616)]">
          {redirectUri}
        </code>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard
              ?.writeText(redirectUri)
              .then(() => setCopied(true))
              .catch(() => setCopied(false));
          }}
          className={quietButtonClass}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <form
        className="mt-3 flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const id = clientId.trim();
          if (!id) return;
          const secret = clientSecret.trim();
          onSubmit({ clientId: id, ...(secret ? { clientSecret: secret } : {}) });
        }}
      >
        <div className="grid gap-2 sm:grid-cols-2">
          <input
            ref={clientIdRef}
            name="oauth-client-id"
            autoComplete="off"
            value={clientId}
            onChange={(event) => setClientId(event.target.value)}
            placeholder="Client ID"
            aria-label="OAuth client ID"
            className={`${inputClass} font-mono`}
          />
          <input
            type="password"
            name="oauth-client-secret"
            autoComplete="off"
            value={clientSecret}
            onChange={(event) => setClientSecret(event.target.value)}
            placeholder="Client secret (if issued)"
            aria-label="OAuth client secret"
            className={`${inputClass} font-mono`}
          />
        </div>
        <div className="flex items-center gap-2">
          <button type="submit" disabled={busy || !clientId.trim()} className={primaryButtonClass}>
            Continue to sign in
          </button>
          <button type="button" onClick={onCancel} className={quietButtonClass}>
            Cancel
          </button>
        </div>
      </form>
    </section>
  );
}
