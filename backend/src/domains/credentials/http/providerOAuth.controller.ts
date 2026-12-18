import type { Request, Response } from "express";
import {
  PROVIDER_OAUTH_RETURN_PATH,
  type ProviderOAuthCompleteRequest,
  type ProviderOAuthStartRequest,
} from "@charan-interiors/contracts";
import { saveProviderCredential } from "../application/credentialVault.js";
import {
  exchangeProviderOAuthCode,
  isPkceProvider,
  openProviderOAuthState,
  ProviderOAuthError,
  startProviderOAuth,
} from "../application/providerOAuth.js";
import { logEvent } from "../../../platform/observability/logger.js";
import { connectorNetwork } from "./connector.controller.js";
import { appRedirectUri } from "./oauthRedirect.js";

/**
 * Provider sign-in endpoints (specs/subscription-oauth-connect). The issued key goes straight to
 * the caller's encrypted vault slot; responses never carry it.
 */

function signedInUid(req: Request, res: Response): string | null {
  const uid = req.principal?.uid;
  if (!uid) {
    res.status(401).json({ error: "Sign in to connect a provider.", requestId: req.id });
    return null;
  }
  return uid;
}

function pkceProvider(req: Request, res: Response) {
  const provider = req.params["provider"] ?? "";
  if (!isPkceProvider(provider)) {
    res.status(404).json({ error: "This provider has no sign-in option.", requestId: req.id });
    return null;
  }
  return provider;
}

function sendOAuthError(req: Request, res: Response, error: unknown): void {
  if (error instanceof ProviderOAuthError) {
    res.status(error.status).json({ error: error.message, requestId: req.id });
    return;
  }
  throw error;
}

/** Starts provider sign-in and returns the provider's authorize URL for a full-page redirect. */
export async function startProviderSignIn(req: Request, res: Response): Promise<void> {
  const uid = signedInUid(req, res);
  if (!uid) return;
  const provider = pkceProvider(req, res);
  if (!provider) return;
  const body = req.body as ProviderOAuthStartRequest;
  const redirectUri = appRedirectUri(req, body.redirectUri, PROVIDER_OAUTH_RETURN_PATH);
  if (!redirectUri) {
    res
      .status(400)
      .json({ error: "Sign-in must return to Sara's Providers page.", requestId: req.id });
    return;
  }
  res.json(startProviderOAuth({ uid, provider, redirectUri }));
}

/** Finishes sign-in: checks the sealed state, exchanges the code and saves the key to the vault. */
export async function completeProviderSignIn(req: Request, res: Response): Promise<void> {
  const uid = signedInUid(req, res);
  if (!uid) return;
  const provider = pkceProvider(req, res);
  if (!provider) return;
  const body = req.body as ProviderOAuthCompleteRequest;
  try {
    const state = openProviderOAuthState(body.state);
    if (state.uid !== uid || state.provider !== provider) {
      res.status(403).json({
        error: "This sign-in was started from a different account. Start it again.",
        requestId: req.id,
      });
      return;
    }
    const { apiKey, accountId } = await exchangeProviderOAuthCode(
      state,
      body.code,
      connectorNetwork.oauthFetch
    );
    await saveProviderCredential(uid, provider, {
      apiKey,
      authKind: "oauth",
      oauth: {
        method: "oauth_pkce",
        connectedAt: Date.now(),
        ...(accountId ? { accountId } : {}),
      },
    });
    logEvent("INFO provider oauth connected", { userId: uid, provider });
    res.json({ connected: true, provider });
  } catch (error) {
    sendOAuthError(req, res, error);
  }
}
