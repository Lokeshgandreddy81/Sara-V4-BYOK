import React, { useEffect, useState } from "react";
import { Check, ExternalLink } from "lucide-react";
import {
  MCP_OAUTH_RETURN_PATH,
  catalogIdForServer,
  getCatalogConnector,
  type ConnectorCardPayload,
} from "@charan-interiors/contracts";
import { useChatAuth } from "../../../app/auth/useChatAuth";
import { CatalogLogo } from "./CatalogLogo";
import {
  addMcpServer,
  fetchConnectors,
  mcpOAuthRedirectUri,
  OAuthClientRequiredError,
  startMcpOAuth,
} from "../services/connectorStore";

/** Where to return after a sign-in started from a card: the chat it was started in. */
export const CONNECTOR_CARD_RETURN_KEY = "sara:connector-card-return";

const primaryButtonClass =
  "shrink-0 cursor-pointer rounded-full border-0 bg-neutral-900 px-4 py-1.5 text-[12px] font-medium text-white transition-colors hover:bg-neutral-800 disabled:cursor-default disabled:opacity-50";
const quietLinkClass =
  "inline-flex items-center gap-1 text-[11.5px] text-neutral-500 hover:text-neutral-900";

type CardState = "checking" | "idle" | "token" | "busy" | "connected";

/**
 * A connector Sara needs for the question, offered in the reply: connect it here (one click for
 * public servers, a pasted token, or the provider's sign-in) and ask again, without leaving the
 * chat. Sign-in round-trips through the Connectors page and comes back to this chat.
 */
export function ConnectorCard({
  payload,
  onAskAgain,
}: {
  payload: ConnectorCardPayload;
  /** Sends a follow-up asking Sara to answer the original question now. */
  onAskAgain?: ((prompt: string) => void) | undefined;
}) {
  const connector = getCatalogConnector(payload.id);
  const { user, signIn } = useChatAuth();
  const userId = user?.uid;
  const [state, setState] = useState<CardState>("checking");
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  /** Connected before, but the sign-in expired: the button signs in again. */
  const [reconnect, setReconnect] = useState(false);

  useEffect(() => {
    if (!userId || !connector) {
      setState("idle");
      return;
    }
    let cancelled = false;
    void fetchConnectors(userId)
      .then((status) => {
        if (cancelled) return;
        const mine = status.mcpServers.filter(
          (server) => catalogIdForServer(server) === connector.id
        );
        const working = mine.some((server) => !server.needsReconnect);
        setReconnect(!working && mine.length > 0);
        setState(working ? "connected" : "idle");
      })
      .catch(() => !cancelled && setState("idle"));
    return () => {
      cancelled = true;
    };
  }, [userId, connector]);

  if (!connector) return null;

  const server = { name: connector.name, url: connector.url, catalogId: connector.id };
  const fail = (err: unknown, fallback: string) => {
    setError(err instanceof Error ? err.message : fallback);
    setState(connector.auth === "token" ? "token" : "idle");
  };

  const connect = async (bearerToken?: string) => {
    if (!userId) return;
    setError("");
    setState("busy");
    try {
      await addMcpServer(userId, { ...server, ...(bearerToken ? { bearerToken } : {}) });
      setToken("");
      setState("connected");
    } catch (err) {
      fail(err, `Couldn't connect ${connector.name}.`);
    }
  };

  const startSignIn = async () => {
    if (!userId) return;
    setError("");
    setState("busy");
    try {
      const authorizeUrl = await startMcpOAuth(userId, server, mcpOAuthRedirectUri());
      window.sessionStorage.setItem(CONNECTOR_CARD_RETURN_KEY, window.location.href);
      window.location.assign(authorizeUrl);
    } catch (err) {
      if (err instanceof OAuthClientRequiredError) {
        // Needs the user's own OAuth app: save the chat return URL and walk them through it on Connectors.
        window.sessionStorage.setItem(CONNECTOR_CARD_RETURN_KEY, window.location.href);
        window.location.assign(MCP_OAUTH_RETURN_PATH);
        return;
      }
      fail(err, `Couldn't start signing in to ${connector.name}.`);
    }
  };

  const onPrimary = () => {
    if (!userId) {
      void signIn();
      return;
    }
    if (connector.auth === "oauth") void startSignIn();
    else if (connector.auth === "token") setState((s) => (s === "token" ? "idle" : "token"));
    else void connect();
  };

  const primaryLabel = !userId
    ? "Sign in to connect"
    : state === "busy"
      ? "Connecting…"
      : connector.auth === "oauth"
        ? `${reconnect ? "Reconnect" : "Sign in to"} ${connector.name}`
        : state === "token"
          ? "Cancel"
          : "Connect";

  return (
    <section
      className="my-4 w-full max-w-xl rounded-2xl border-0 bg-neutral-50/90 shadow-sm transition-colors"
      data-testid="connector-card"
      aria-label={`Connect ${connector.name}`}
    >
      <div className="flex items-center gap-3.5 px-4 py-3.5">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white shadow-xs">
          <CatalogLogo
            id={connector.id}
            name={connector.name}
            category={connector.category}
            size={24}
          />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-[14px] font-semibold tracking-[-0.01em] text-neutral-900">
              {connector.name}
            </span>
            <span
              className={`rounded-full border-0 px-2 py-0.5 text-[10.5px] font-medium ${
                reconnect && state !== "connected"
                  ? "bg-rose-500/15 text-rose-600"
                  : "bg-neutral-200/70 text-neutral-500"
              }`}
            >
              {state === "connected" ? "Connected" : reconnect ? "Sign-in expired" : "Connector"}
            </span>
          </div>
          <p className="mt-0.5 text-[12.5px] leading-5 text-neutral-500">
            {connector.needsVendorApproval && state !== "connected"
              ? `${connector.name} hasn't approved Sara for sign-in yet, so it can't be connected.`
              : payload.reason || connector.description}
          </p>
        </div>
        {connector.needsVendorApproval && state !== "connected" ? (
          <span className="shrink-0 rounded-full border-0 bg-neutral-200/70 px-3 py-1 text-[11.5px] text-neutral-500">
            Not available yet
          </span>
        ) : state === "connected" ? (
          <button
            type="button"
            className={`${primaryButtonClass} inline-flex items-center gap-1.5`}
            disabled={!onAskAgain}
            onClick={() =>
              onAskAgain?.(`I've connected ${connector.name}. Please answer my previous question.`)
            }
          >
            <Check size={12} /> Try again
          </button>
        ) : (
          <button
            type="button"
            className={primaryButtonClass}
            disabled={state === "busy" || state === "checking"}
            onClick={onPrimary}
          >
            {primaryLabel}
          </button>
        )}
      </div>

      {state === "token" && (
        <form
          className="flex flex-wrap items-center gap-2 border-t border-neutral-100 px-4 py-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (token.trim()) void connect(token.trim());
          }}
        >
          <input
            type="password"
            autoComplete="off"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            placeholder={connector.tokenLabel ?? "Access token"}
            aria-label={connector.tokenLabel ?? `${connector.name} access token`}
            className="h-9 min-w-[200px] flex-1 rounded-lg border-0 bg-neutral-100 px-3 font-mono text-[12.5px] text-neutral-800 outline-none"
          />
          {connector.tokenUrl && (
            <a
              href={connector.tokenUrl}
              target="_blank"
              rel="noreferrer"
              className={quietLinkClass}
            >
              Create a token <ExternalLink size={10} />
            </a>
          )}
          <button type="submit" disabled={!token.trim()} className={primaryButtonClass}>
            Connect
          </button>
        </form>
      )}

      {error && (
        <p
          role="alert"
          className="border-t border-neutral-100 px-4 py-2.5 text-[12px] text-rose-600"
        >
          {error}
        </p>
      )}
    </section>
  );
}
