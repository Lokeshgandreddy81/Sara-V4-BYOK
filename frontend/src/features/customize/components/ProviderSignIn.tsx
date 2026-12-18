import React, { useState } from "react";
import { LogIn } from "lucide-react";
import { PROVIDER_CATALOG, type ProviderId } from "@charan-interiors/contracts";
import type { ProviderConnection } from "../services/keyStore";
import { startProviderOAuth } from "../services/providerOAuth";
import type { ProviderSignInNotice } from "../services/useProviderOAuthReturn";

function formatConnectedDate(connectedAt: number): string {
  return new Date(connectedAt).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/**
 * "Connect with <provider>" for providers that offer sign-in, shown above the API-key field.
 * The API-key flow stays available beside it.
 */
export const ProviderSignInRow: React.FC<{
  provider: ProviderId;
  userId: string | undefined;
  connection: ProviderConnection | undefined;
  hasSavedKey: boolean;
  busy?: boolean;
  notice?: ProviderSignInNotice | null;
  onSignIn: () => void;
}> = ({ provider, userId, connection, hasSavedKey, busy = false, notice, onSignIn }) => {
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = PROVIDER_CATALOG[provider].name.replace(/\s*\(.*\)$/, "");

  const start = async () => {
    if (!userId) {
      onSignIn();
      return;
    }
    setStarting(true);
    setError(null);
    try {
      window.location.assign(await startProviderOAuth(userId, provider));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't start signing in.");
      setStarting(false);
    }
  };

  const shown = error ? ({ tone: "error", text: error } as const) : notice;
  const working = starting || busy;

  return (
    <div className="mb-4 flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <button
          type="button"
          onClick={() => void start()}
          disabled={working}
          aria-busy={working}
          className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-full border-0 bg-neutral-700 px-4 text-[12.5px] font-medium text-white transition-colors hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 focus-visible:ring-offset-2 disabled:cursor-default disabled:opacity-60"
        >
          <LogIn size={14} strokeWidth={1.8} aria-hidden="true" />
          {busy
            ? "Finishing sign-in..."
            : starting
              ? "Opening..."
              : connection
                ? `Reconnect ${name}`
                : `Connect with ${name}`}
        </button>
        {connection ? (
          <span className="rounded-full border border-neutral-300 px-2 py-0.5 text-[10.5px] font-medium text-neutral-600 tabular-nums">
            Signed in · {formatConnectedDate(connection.connectedAt)}
          </span>
        ) : (
          <span className="text-[11.5px] text-neutral-500">
            {hasSavedKey ? "Signing in replaces your saved key." : "Or paste an API key below."}
          </span>
        )}
      </div>
      {connection && (
        <p className="text-[11.5px] text-neutral-500">
          {name} issued a key for Sara when you signed in; it stays in your encrypted vault.
          Disconnecting removes Sara&apos;s copy. To revoke it, delete the &ldquo;Sara&rdquo; key in
          your {name} settings.
        </p>
      )}
      {shown && (
        <p
          role={shown.tone === "error" ? "alert" : "status"}
          className={`text-[11.5px] ${shown.tone === "error" ? "text-rose-600" : "text-neutral-700"}`}
        >
          {shown.text}
        </p>
      )}
    </div>
  );
};
