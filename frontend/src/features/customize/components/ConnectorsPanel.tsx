import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CatalogLogo } from "./CatalogLogo";
import { CONNECTOR_CARD_RETURN_KEY } from "./ConnectorCard";
import { DirectoryToolbar } from "./DirectoryToolbar";
import { ExternalLink, Globe, KeyRound, Plug, RefreshCw, Trash2 } from "lucide-react";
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
  "h-9 w-full rounded-lg border-0 bg-neutral-100 px-3 text-[12.5px] text-neutral-800 outline-none";
const primaryButtonClass =
  "shrink-0 cursor-pointer rounded-full border-0 bg-neutral-700 px-4 py-1.5 text-[11.5px] font-medium text-white transition-colors hover:bg-neutral-800 disabled:cursor-default disabled:opacity-50";
const quietButtonClass =
  "inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 disabled:opacity-50";
const pillClass =
  "rounded-full border border-neutral-300 px-2 py-0.5 text-[10.5px] font-medium text-neutral-600";

type Filter = "All" | "Connected" | ConnectorCategory;

const AUTH_LABEL: Record<CatalogConnector["auth"], string> = {
  oauth: "Sign in",
  token: "Token",
  none: "No sign-in",
};

function SectionHeading({ title, detail }: { title: string; detail?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <h2 className="font-serif text-[20px] font-normal tracking-tight text-neutral-900">
        {title}
      </h2>
      {detail && <span className="text-[11.5px] tabular-nums text-neutral-500">{detail}</span>}
    </div>
  );
}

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
    <section className="w-full rounded-2xl bg-white transition-colors hover:bg-neutral-50/50">
      <div className="provider-row-header grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 py-3 sm:gap-x-6 sm:px-5 sm:py-3.5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-neutral-200 bg-white text-neutral-700">
            <Globe size={14} strokeWidth={1.8} />
          </span>
          <div className="min-w-0">
            <div className="truncate text-[14px] font-medium text-neutral-900 sm:text-[14.5px]">
              Web search
            </div>
            <div className="truncate text-[11.5px] text-neutral-400">
              Web search · Lets Sara search the web in chats with your own key (Tavily, Brave or
              Serper).
            </div>
          </div>
        </div>

        <span className="provider-row-status flex items-center justify-self-end gap-2 whitespace-nowrap text-[12px] text-neutral-600 select-none sm:text-[12.5px]">
          {connected ? `Connected · ${connected.name}` : "Not connected"}
        </span>

        <div className="provider-row-actions col-span-2 flex shrink-0 items-center justify-end gap-4 whitespace-nowrap sm:col-span-1">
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
            <>
              <span className="hidden text-[12px] text-neutral-500 sm:inline sm:text-[12.5px]">
                API key
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => setOpen((value) => !value)}
                className={primaryButtonClass}
              >
                {open ? "Cancel" : "Add key"}
              </button>
            </>
          )}
        </div>
      </div>

      {open && !connected && (
        <form
          className="flex flex-col gap-2.5 border-t border-neutral-100 px-4 py-3 sm:px-5"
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
                    ? "bg-neutral-700 font-medium text-white"
                    : "text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900"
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
          <p className="text-[11px] text-neutral-400">
            <a
              href={WEB_SEARCH_SERVICES[service].keyUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-neutral-500 hover:text-neutral-900"
            >
              Get a {WEB_SEARCH_SERVICES[service].name} key <ExternalLink size={10} />
            </a>{" "}
            · Saving runs one test search with your key. Searches are billed to your account with
            that service.
          </p>
        </form>
      )}
      {error && <p className="px-4 pb-3 text-[12px] text-rose-600 sm:px-5">{error}</p>}
    </section>
  );
}

function ConnectedServerRow({
  server,
  busy,
  onReconnect,
  onChangeOAuthApp,
  onRemove,
}: {
  server: UserMcpServerStatus;
  busy: boolean;
  onReconnect: () => void;
  onChangeOAuthApp?: (() => void) | undefined;
  onRemove: () => void;
}) {
  const catalog = server.catalogId ? getCatalogConnector(server.catalogId) : undefined;
  return (
    <li className="provider-row-header grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 py-3 sm:gap-x-6 sm:px-5">
      <div className="flex min-w-0 items-center gap-3">
        <CatalogLogo
          id={catalog?.id ?? "custom-mcp"}
          name={server.name}
          category={catalog?.category ?? "Developer tools"}
          size={24}
        />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] font-medium text-neutral-900">{server.name}</span>
            {!server.needsReconnect && (
              <span className={pillClass}>
                {server.auth === "oauth"
                  ? "Signed in"
                  : server.auth === "token"
                    ? "Token"
                    : "Public"}
              </span>
            )}
            {catalog && <span className="text-[11px] text-neutral-400">{catalog.category}</span>}
          </div>
          <div className="truncate font-mono text-[11.5px] text-neutral-500">{server.url}</div>
        </div>
      </div>
      <span
        className={`provider-row-status flex items-center justify-self-end gap-2 whitespace-nowrap text-[12px] select-none sm:text-[12.5px] ${
          server.needsReconnect ? "text-rose-600" : "text-neutral-600"
        }`}
      >
        {server.needsReconnect ? "Sign-in expired" : "Connected"}
      </span>
      <div className="provider-row-actions col-span-2 flex shrink-0 items-center justify-end gap-1 sm:col-span-1">
        {server.auth === "oauth" && (
          <button type="button" disabled={busy} onClick={onReconnect} className={quietButtonClass}>
            <RefreshCw size={12} /> Reconnect
          </button>
        )}
        {server.auth === "oauth" && catalog?.ownOAuthClient && onChangeOAuthApp && (
          <button
            type="button"
            disabled={busy}
            onClick={onChangeOAuthApp}
            className={quietButtonClass}
          >
            <KeyRound size={12} /> Change app
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={onRemove}
          aria-label={`Remove ${server.name}`}
          className={`${quietButtonClass} hover:text-rose-600`}
        >
          <Trash2 size={12} /> Remove
        </button>
      </div>
    </li>
  );
}

function CatalogCard({
  connector,
  connected,
  busy,
  atLimit,
  onConnect,
}: {
  connector: CatalogConnector;
  connected: boolean;
  busy: boolean;
  atLimit: boolean;
  onConnect: (token?: string) => void;
}) {
  const [tokenOpen, setTokenOpen] = useState(false);
  const [token, setToken] = useState("");
  return (
    <section className="w-full rounded-2xl bg-white transition-colors hover:bg-neutral-50/50">
      <div className="provider-row-header grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 py-3 sm:gap-x-6 sm:px-5 sm:py-3.5">
        <div className="flex min-w-0 items-center gap-3">
          <CatalogLogo
            id={connector.id}
            name={connector.name}
            category={connector.category}
            size={24}
          />
          <div className="min-w-0">
            <div className="truncate text-[14px] font-medium text-neutral-900 sm:text-[14.5px]">
              {connector.name}
            </div>
            <div className="truncate text-[11.5px] text-neutral-400">
              {connector.category} · {connector.description}
            </div>
          </div>
        </div>

        <span className="provider-row-status flex items-center justify-self-end gap-2 whitespace-nowrap text-[12px] text-neutral-600 select-none sm:text-[12.5px]">
          {connected ? "Connected" : "Not connected"}
        </span>

        <div className="provider-row-actions col-span-2 flex shrink-0 items-center justify-end gap-4 whitespace-nowrap sm:col-span-1">
          <a
            href={connector.docsUrl}
            target="_blank"
            rel="noreferrer"
            className="hidden items-center gap-1 text-[12px] text-neutral-500 hover:text-neutral-900 sm:inline-flex sm:text-[12.5px]"
          >
            Docs <ExternalLink size={11} />
          </a>
          {!connected && (
            <>
              <span className="hidden text-[12px] text-neutral-500 sm:inline sm:text-[12.5px]">
                {connector.ownOAuthClient ? "Your OAuth app" : AUTH_LABEL[connector.auth]}
              </span>
              <button
                type="button"
                disabled={busy || atLimit}
                onClick={() =>
                  connector.auth === "token" ? setTokenOpen((open) => !open) : onConnect()
                }
                className={primaryButtonClass}
              >
                {connector.auth === "oauth" ? "Sign in" : tokenOpen ? "Cancel" : "Connect"}
              </button>
            </>
          )}
        </div>
      </div>

      {tokenOpen && !connected && (
        <form
          className="flex flex-wrap items-center gap-2 border-t border-neutral-100 px-4 py-3 sm:px-5"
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
            className={`${inputClass} flex-1 min-w-[200px] font-mono`}
          />
          {connector.tokenUrl && (
            <a
              href={connector.tokenUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[11.5px] text-neutral-500 hover:text-neutral-900"
            >
              Create a token <ExternalLink size={10} />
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
  const [clientPrompt, setClientPrompt] = useState<{
    server: { name: string; url: string; catalogId?: string };
    redirectUri: string;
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
  const connectedCatalogIds = useMemo(
    () => new Set(servers.map((server) => catalogIdForServer(server)).filter(Boolean)),
    [servers]
  );
  const atLimit = servers.length >= MAX_USER_MCP_SERVERS;

  const visibleCatalog = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return CONNECTOR_CATALOG.filter((connector) => {
      if (filter === "Connected" && !connectedCatalogIds.has(connector.id)) return false;
      if (filter !== "All" && filter !== "Connected" && connector.category !== filter) return false;
      if (!q) return true;
      return `${connector.name} ${connector.description} ${connector.category}`
        .toLowerCase()
        .includes(q);
    });
  }, [filter, searchQuery, connectedCatalogIds]);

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
  const directoryTotal = CONNECTOR_CATALOG.length + 1;
  const directoryShown = visibleCatalog.length + (showWebSearch ? 1 : 0);

  if (!userId) {
    return (
      <div className="mx-auto mt-8 flex w-full max-w-7xl flex-col items-center justify-center rounded-3xl border-0 bg-neutral-50/60 p-10 text-center">
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-neutral-100 text-neutral-600">
          <KeyRound size={22} />
        </div>
        <h2 className="font-serif text-[20px] font-normal text-neutral-900">
          Sign in to connect your own tools
        </h2>
        <p className="mt-1 max-w-md text-[13px] text-neutral-500">
          Connectors use your own accounts and keys, stored encrypted in your vault.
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

  const filters: Filter[] = ["All", "Connected", ...CONNECTOR_CATEGORIES];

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
      {servers.length === 0 && directoryToolbar}
      {message && (
        <div
          role={message.tone === "error" ? "alert" : "status"}
          className={`rounded-xl border px-4 py-3 text-[12.5px] ${
            message.tone === "error"
              ? "border-rose-200 bg-rose-50/60 text-rose-700"
              : "border-neutral-200 bg-neutral-50 text-neutral-700"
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
          busy={busy}
          onCancel={() => setClientPrompt(null)}
          onSubmit={(client) => void signIn(clientPrompt.server, client)}
        />
      )}

      {servers.length > 0 && (
        <section className="flex flex-col gap-3">
          <SectionHeading
            title="Your MCP servers"
            detail={`${servers.length}/${MAX_USER_MCP_SERVERS} connected`}
          />
          <ul className="flex flex-col divide-y divide-neutral-100 rounded-2xl border-0 bg-white">
            {servers.map((server) => (
              <ConnectedServerRow
                key={server.name}
                server={server}
                busy={busy}
                onReconnect={() =>
                  void signIn({
                    name: server.name,
                    url: server.url,
                    ...(server.catalogId ? { catalogId: server.catalogId } : {}),
                  })
                }
                onChangeOAuthApp={() =>
                  setClientPrompt({
                    server: {
                      name: server.name,
                      url: server.url,
                      ...(server.catalogId ? { catalogId: server.catalogId } : {}),
                    },
                    redirectUri: mcpOAuthRedirectUri(),
                  })
                }
                onRemove={() =>
                  void run(async () => {
                    await removeMcpServer(userId, server.name);
                  })
                }
              />
            ))}
          </ul>
        </section>
      )}

      {servers.length > 0 && (
        <>
          <SectionHeading title="Directory" />
          {directoryToolbar}
        </>
      )}

      <section className="flex flex-col gap-3">
        {visibleCatalog.length === 0 && !showWebSearch ? (
          <p className="rounded-2xl bg-neutral-50/60 p-8 text-center text-[12.5px] text-neutral-500">
            No connectors match. Add any MCP server by URL below.
          </p>
        ) : (
          <div className="flex w-full flex-col gap-3.5">
            {showWebSearch && <WebSearchRow userId={userId} status={status} onChanged={reload} />}
            {visibleCatalog.map((connector) => (
              <CatalogCard
                key={connector.id}
                connector={connector}
                connected={connectedCatalogIds.has(connector.id)}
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
              />
            ))}
          </div>
        )}
      </section>

      <section className="rounded-2xl border-0 bg-white p-5">
        <div className="flex items-start gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-neutral-100 text-neutral-700">
            <Plug size={17} />
          </div>
          <div>
            <h3 className="text-[14px] font-semibold text-neutral-900">Add any MCP server</h3>
            <p className="mt-0.5 text-[12.5px] text-neutral-500">
              Any public HTTPS MCP server, including older SSE ones. Use a token, or sign in with
              OAuth (with your own OAuth app if the server asks for one).
            </p>
          </div>
        </div>
        <form
          className="mt-4 flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!custom.name.trim() || !custom.url.trim()) return;
            void connect({ name: custom.name, url: custom.url, token: custom.token }).then((ok) => {
              if (ok) setCustom({ name: "", url: "", token: "" });
            });
          }}
        >
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <input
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
              className="shrink-0 cursor-pointer rounded-full border border-neutral-300 bg-white px-4 py-1.5 text-[11.5px] font-medium text-neutral-900 hover:bg-neutral-50 disabled:cursor-default disabled:opacity-50"
            >
              Sign in with OAuth
            </button>
          </div>
          {atLimit && (
            <p className="text-[11.5px] text-neutral-500">
              You&rsquo;ve connected the maximum of {MAX_USER_MCP_SERVERS} servers. Remove one to
              add another.
            </p>
          )}
        </form>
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
  busy,
  onCancel,
  onSubmit,
}: {
  serverName: string;
  redirectUri: string;
  catalogId?: string | undefined;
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
      className="scroll-mt-6 rounded-2xl border-0 bg-white p-5"
    >
      <h3 className="text-[14px] font-semibold text-neutral-900">
        Use your own OAuth app for {serverName}
      </h3>
      <p className="mt-0.5 text-[12.5px] text-neutral-500">
        This server doesn&rsquo;t let apps register themselves. Create an OAuth app in its developer
        settings with this redirect URL, then enter the app&rsquo;s client ID. The secret is only
        needed if the server issued one. Both are stored encrypted in your vault.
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
        <code className="min-w-0 flex-1 truncate rounded-lg bg-neutral-100 px-3 py-2 font-mono text-[12px] text-neutral-800">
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
