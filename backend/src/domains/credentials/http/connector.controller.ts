import type { Request, Response } from "express";
import {
  MAX_USER_MCP_SERVERS,
  MCP_OAUTH_RETURN_PATH,
  WEB_SEARCH_SERVICES,
  getCatalogConnector,
  getCatalogPlugin,
  normalizeConnectorUrl,
  type InstalledPluginsRequest,
  type McpOAuthCompleteRequest,
  type McpOAuthStartRequest,
  type McpServerRequest,
  type WebSearchConnectorRequest,
} from "@charan-interiors/contracts";
import { normalizeBaseUrl } from "../../../platform/config/index.js";
import {
  closeMcpBindings,
  discoverMcpToolBindings,
  fetchPublicHttpsOnce,
  mcpToolName,
  type McpFetch,
} from "../../chat/application/subagentExternalAdapters.js";
import {
  deleteWebSearchConnector,
  getInstalledPlugins,
  getUserConnectorStatus,
  getUserMcpServers,
  mcpNameKey,
  saveInstalledPlugins,
  saveUserMcpServers,
  saveWebSearchConnector,
  type UserMcpServer,
} from "../application/connectorVault.js";
import { CredentialDecryptionError } from "../application/credentialVault.js";
import {
  McpOAuthError,
  buildAuthorizeUrl,
  clientMetadataDocument,
  createPkcePair,
  discoverMcpOAuth,
  exchangeMcpOAuthCode,
  metadataDocumentClientId,
  openOAuthState,
  registerMcpOAuthClient,
  sealOAuthState,
  type OAuthFetch,
} from "../application/mcpOAuth.js";
import {
  createUserWebSearchFn,
  WebSearchKeyRejectedError,
} from "../application/webSearchClient.js";

/** Test seams: these checks reach real services in production. */
export const connectorNetwork: {
  searchFetch: typeof fetch;
  mcpFetch: McpFetch | undefined;
  oauthFetch: OAuthFetch;
} = {
  searchFetch: (...args) => fetch(...args),
  mcpFetch: undefined,
  oauthFetch: (url, init) => fetchPublicHttpsOnce(url, init),
};

function requireUid(req: Request, res: Response): string | null {
  const uid = req.principal?.uid;
  if (!uid) {
    res.status(401).json({ error: "Sign in to connect your own keys.", requestId: req.id });
    return null;
  }
  return uid;
}

export async function listConnectors(req: Request, res: Response): Promise<void> {
  const uid = requireUid(req, res);
  if (!uid) return;
  res.json(await getUserConnectorStatus(uid));
}

/** Saves the user's search key only after one real search proves the service accepts it. */
export async function putWebSearchConnector(req: Request, res: Response): Promise<void> {
  const uid = requireUid(req, res);
  if (!uid) return;
  const body = req.body as WebSearchConnectorRequest;
  const serviceName = WEB_SEARCH_SERVICES[body.service].name;
  const search = createUserWebSearchFn(body.service, body.apiKey, connectorNetwork.searchFetch);
  try {
    await search("Sara connection check", 1, AbortSignal.timeout(15_000));
  } catch (error) {
    if (error instanceof WebSearchKeyRejectedError) {
      res.status(400).json({ error: `${serviceName} rejected this key.`, requestId: req.id });
    } else {
      res.status(502).json({
        error: `Couldn't reach ${serviceName} to check the key. Try again.`,
        requestId: req.id,
      });
    }
    return;
  }
  await saveWebSearchConnector(uid, { service: body.service, apiKey: body.apiKey });
  res.status(204).end();
}

export async function removeWebSearchConnector(req: Request, res: Response): Promise<void> {
  const uid = requireUid(req, res);
  if (!uid) return;
  await deleteWebSearchConnector(uid);
  res.status(204).end();
}

async function readMcpServersForEdit(uid: string): Promise<UserMcpServer[]> {
  try {
    return await getUserMcpServers(uid);
  } catch (error) {
    // An unreadable list (lost encryption key) is replaced rather than blocking every change.
    if (error instanceof CredentialDecryptionError) return [];
    throw error;
  }
}

type ServerSlot =
  | {
      ok: true;
      url: string;
      name: string;
      servers: UserMcpServer[];
      replacing: boolean;
      existing?: UserMcpServer;
    }
  | { ok: false; status: number; error: string };

/**
 * Validates a server to add. Reconnecting an existing server (same name and URL) replaces it,
 * so an expired OAuth sign-in or rotated token can be renewed in place.
 */
async function prepareServerSlot(
  uid: string,
  rawName: string,
  rawUrl: string
): Promise<ServerSlot> {
  let url: string;
  try {
    // Validates HTTPS and no embedded credentials; the path is kept exactly, trailing slash
    // included, because MCP endpoints are path-sensitive and redirects are refused.
    normalizeBaseUrl(rawUrl);
    url = new URL(rawUrl.trim()).toString();
  } catch {
    return { ok: false, status: 400, error: "Enter the server's public HTTPS URL." };
  }
  const name = rawName.trim();
  const all = await readMcpServersForEdit(uid);
  const existing = all.find((server) => mcpNameKey(server.name) === mcpNameKey(name));
  if (existing && existing.url !== url) {
    return { ok: false, status: 409, error: `A server named "${name}" is already connected.` };
  }
  const servers = all.filter((server) => server !== existing);
  if (servers.length >= MAX_USER_MCP_SERVERS) {
    return {
      ok: false,
      status: 400,
      error: `You can connect up to ${MAX_USER_MCP_SERVERS} MCP servers.`,
    };
  }
  return {
    ok: true,
    url,
    name,
    servers,
    replacing: Boolean(existing),
    ...(existing ? { existing } : {}),
  };
}

/**
 * Connects with the given credentials and counts the server's tools; 0 means unusable. With
 * `checkTool`, that tool must also run without error, for servers that list tools to anyone.
 */
async function countServerTools(
  server: UserMcpServer,
  bearerToken?: string,
  checkTool?: string
): Promise<number> {
  const bindings = await discoverMcpToolBindings(
    [{ name: server.name, url: server.url, ...(bearerToken ? { bearerToken } : {}) }],
    AbortSignal.timeout(15_000),
    ...(connectorNetwork.mcpFetch ? [connectorNetwork.mcpFetch] : [])
  );
  try {
    if (checkTool && bindings.length > 0) {
      const name = mcpToolName(server.name, checkTool, new Set());
      const check = bindings.find((binding) => binding.definition.name === name);
      const result = await check?.execute({}, AbortSignal.timeout(15_000));
      if (!result || result.isError) return 0;
    }
    return bindings.length;
  } finally {
    await closeMcpBindings(bindings);
  }
}

/** Adds a token or no-auth MCP server after connecting to it and listing its tools. */
export async function addMcpServer(req: Request, res: Response): Promise<void> {
  const uid = requireUid(req, res);
  if (!uid) return;
  const body = req.body as McpServerRequest;
  const slot = await prepareServerSlot(uid, body.name, body.url);
  if (!slot.ok) {
    res.status(slot.status).json({ error: slot.error, requestId: req.id });
    return;
  }
  const catalogId = body.catalogId && getCatalogConnector(body.catalogId) ? body.catalogId : null;
  const server: UserMcpServer = {
    name: slot.name,
    url: slot.url,
    ...(body.bearerToken ? { bearerToken: body.bearerToken } : {}),
    ...(catalogId ? { catalogId } : {}),
  };
  const checkTool =
    body.bearerToken && catalogId ? getCatalogConnector(catalogId)?.tokenCheckTool : undefined;
  const toolCount = await countServerTools(server, body.bearerToken, checkTool);
  if (toolCount === 0) {
    res.status(422).json({
      error: body.bearerToken
        ? "Couldn't connect with this token, or the server offers no tools. Check the URL and token."
        : "Couldn't connect, or the server offers no tools. It may need sign-in or a token.",
      requestId: req.id,
    });
    return;
  }
  await saveUserMcpServers(uid, [...slot.servers, server]);
  res.status(201).json({ name: slot.name, url: slot.url, toolCount });
}

/** The redirect target must be this app's exact Connectors OAuth return URL on the requesting origin. */
function validRedirectUri(req: Request, redirectUri: string): string | null {
  const origin = req.get("origin");
  if (!origin) return null;
  try {
    const target = new URL(redirectUri);
    const local = target.hostname === "localhost" || target.hostname === "127.0.0.1";
    if (
      target.origin !== origin ||
      target.pathname + target.search !== MCP_OAUTH_RETURN_PATH ||
      target.hash
    ) {
      return null;
    }
    if (target.protocol !== "https:" && !(local && process.env["NODE_ENV"] !== "production")) {
      return null;
    }
    return target.toString();
  } catch {
    return null;
  }
}

/** Starts OAuth sign-in: discovers the server's authorization server and returns its URL. */
export async function startMcpOAuth(req: Request, res: Response): Promise<void> {
  const uid = requireUid(req, res);
  if (!uid) return;
  const body = req.body as McpOAuthStartRequest;
  const redirectUri = validRedirectUri(req, body.redirectUri);
  if (!redirectUri) {
    res.status(400).json({ error: "Sign-in must return to this app.", requestId: req.id });
    return;
  }
  const slot = await prepareServerSlot(uid, body.name, body.url);
  if (!slot.ok) {
    res.status(slot.status).json({ error: slot.error, requestId: req.id });
    return;
  }
  try {
    const discovered = await discoverMcpOAuth(slot.url, connectorNetwork.oauthFetch);
    // A catalog connector can narrow the scopes to what its tools need.
    const catalogEntry = body.catalogId ? getCatalogConnector(body.catalogId) : undefined;
    const fromCatalog =
      catalogEntry && normalizeConnectorUrl(catalogEntry.url) === normalizeConnectorUrl(slot.url)
        ? catalogEntry
        : undefined;
    const metadata = {
      ...discovered,
      // An empty list sends no scope at all (Asana refuses one).
      ...(fromCatalog?.oauthScopes ? { scope: fromCatalog.oauthScopes.join(" ") } : {}),
      ...(fromCatalog?.omitResourceIndicator ? { resource: "" } : {}),
    };
    const requiresOwnClient = Boolean(
      fromCatalog?.ownOAuthClient || !metadata.registrationEndpoint
    );
    // Reconnecting a server signed in with the user's own OAuth app reuses that app.
    const savedClient =
      !body.clientId && requiresOwnClient && slot.existing?.oauth
        ? {
            clientId: slot.existing.oauth.clientId,
            ...(slot.existing.oauth.clientSecret
              ? { clientSecret: slot.existing.oauth.clientSecret }
              : {}),
          }
        : undefined;
    // A connector that needs the user's own OAuth app may still advertise metadata documents or
    // a partner-only registration endpoint (PagerDuty, Dropbox): go straight to the user's app.
    const documentClientId =
      body.clientId || savedClient || fromCatalog?.ownOAuthClient
        ? null
        : await metadataDocumentClientId(metadata, redirectUri, connectorNetwork.oauthFetch);
    if (
      !body.clientId &&
      !savedClient &&
      (fromCatalog?.ownOAuthClient || (!documentClientId && !metadata.registrationEndpoint))
    ) {
      // No usable dynamic registration: the user registers their own OAuth app with this redirect URL.
      res.status(422).json({
        error:
          "This server needs your own OAuth app. Create one with the redirect URL shown, then enter its client ID.",
        code: "needs_oauth_client",
        redirectUri,
        requestId: req.id,
      });
      return;
    }
    const client = savedClient
      ? savedClient
      : body.clientId
        ? {
            clientId: body.clientId,
            ...(body.clientSecret ? { clientSecret: body.clientSecret } : {}),
          }
        : documentClientId
          ? { clientId: documentClientId }
          : await registerMcpOAuthClient(metadata, redirectUri, connectorNetwork.oauthFetch);
    const { verifier, challenge } = createPkcePair();
    const catalogId = body.catalogId && getCatalogConnector(body.catalogId) ? body.catalogId : null;
    const state = sealOAuthState({
      uid,
      name: slot.name,
      url: slot.url,
      ...(catalogId ? { catalogId } : {}),
      redirectUri,
      verifier,
      clientId: client.clientId,
      ...(client.clientSecret ? { clientSecret: client.clientSecret } : {}),
      tokenEndpoint: metadata.tokenEndpoint,
      resource: metadata.resource,
    });
    res.json({
      authorizeUrl: buildAuthorizeUrl({
        metadata,
        clientId: client.clientId,
        redirectUri,
        challenge,
        state,
      }),
    });
  } catch (error) {
    res.status(422).json({
      error:
        error instanceof McpOAuthError ? error.message : "Couldn't start sign-in with this server.",
      requestId: req.id,
    });
  }
}

/** Finishes OAuth sign-in for the same signed-in user and saves the server once it works. */
export async function completeMcpOAuth(req: Request, res: Response): Promise<void> {
  const uid = requireUid(req, res);
  if (!uid) return;
  const body = req.body as McpOAuthCompleteRequest;
  try {
    const state = openOAuthState(body.state);
    if (state.uid !== uid) {
      res
        .status(403)
        .json({ error: "This sign-in belongs to another account.", requestId: req.id });
      return;
    }
    const grant = await exchangeMcpOAuthCode(state, body.code, connectorNetwork.oauthFetch);
    const slot = await prepareServerSlot(uid, state.name, state.url);
    if (!slot.ok) {
      res.status(slot.status).json({ error: slot.error, requestId: req.id });
      return;
    }
    const server: UserMcpServer = {
      name: slot.name,
      url: slot.url,
      oauth: grant,
      ...(state.catalogId ? { catalogId: state.catalogId } : {}),
    };
    const checkTool = state.catalogId
      ? getCatalogConnector(state.catalogId)?.tokenCheckTool
      : undefined;
    const toolCount = await countServerTools(server, grant.accessToken, checkTool);
    if (toolCount === 0) {
      res.status(422).json({
        error: "Signed in, but the server offers no tools to this account.",
        requestId: req.id,
      });
      return;
    }
    await saveUserMcpServers(uid, [...slot.servers, server]);
    res.status(201).json({ name: slot.name, url: slot.url, toolCount });
  } catch (error) {
    res.status(422).json({
      error: error instanceof McpOAuthError ? error.message : "Couldn't finish signing in.",
      requestId: req.id,
    });
  }
}

function parseAllowedMetadataOrigin(raw: string): string | null {
  try {
    const parsed = new URL(raw);
    const local = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
    if (
      parsed.pathname !== "/" ||
      parsed.search ||
      parsed.hash ||
      parsed.username ||
      parsed.password
    ) {
      return null;
    }
    if (parsed.protocol !== "https:" && !(local && process.env["NODE_ENV"] !== "production")) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

function resolveMetadataOrigin(req: Request): { origin: string; fromRequest: boolean } | null {
  const configured = process.env["PUBLIC_APP_ORIGIN"]?.trim();
  if (configured) {
    const origin = parseAllowedMetadataOrigin(configured);
    return origin ? { origin, fromRequest: false } : null;
  }
  const host = req.get("host")?.trim() ?? "";
  if (!host || /[\s/@]/.test(host)) return null;
  const origin = parseAllowedMetadataOrigin(`${req.protocol}://${host}`);
  return origin ? { origin, fromRequest: true } : null;
}

/** Serves Sara's OAuth Client ID Metadata Document; public, since sign-in servers fetch it. */
export function getOAuthClientMetadata(req: Request, res: Response): void {
  const resolved = resolveMetadataOrigin(req);
  if (!resolved) {
    res.setHeader("Cache-Control", "no-store");
    res.status(400).json({ error: "Invalid request origin." });
    return;
  }
  if (resolved.fromRequest) {
    res.setHeader("Vary", "Host, X-Forwarded-Proto");
  }
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.json(clientMetadataDocument(resolved.origin));
}

export async function removeMcpServer(req: Request, res: Response): Promise<void> {
  const uid = requireUid(req, res);
  if (!uid) return;
  const key = mcpNameKey(String(req.params["name"] ?? ""));
  const servers = await readMcpServersForEdit(uid);
  await saveUserMcpServers(
    uid,
    servers.filter((server) => mcpNameKey(server.name) !== key)
  );
  res.status(204).end();
}

export async function listInstalledPlugins(req: Request, res: Response): Promise<void> {
  const uid = requireUid(req, res);
  if (!uid) return;
  let pluginIds: string[] = [];
  try {
    pluginIds = await getInstalledPlugins(uid);
  } catch (error) {
    if (!(error instanceof CredentialDecryptionError)) throw error;
  }
  res.json({ pluginIds });
}

export async function putInstalledPlugins(req: Request, res: Response): Promise<void> {
  const uid = requireUid(req, res);
  if (!uid) return;
  const body = req.body as InstalledPluginsRequest;
  const unknown = body.pluginIds.filter((id) => !getCatalogPlugin(id));
  if (unknown.length > 0) {
    res.status(400).json({ error: `Unknown plugin: ${unknown[0]}.`, requestId: req.id });
    return;
  }
  await saveInstalledPlugins(uid, body.pluginIds);
  res.json({ pluginIds: body.pluginIds });
}
