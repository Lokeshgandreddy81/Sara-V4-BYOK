import assert from "node:assert/strict";
import test from "node:test";
import {
  CONNECTOR_CATALOG,
  CONNECTOR_CATEGORIES,
  catalogIdForServer,
  getCatalogConnector,
  normalizeConnectorUrl,
  parseConnectorCard,
} from "./connectorCatalog.js";
import { PLUGIN_CATALOG, getCatalogPlugin } from "./pluginCatalog.js";

test("every catalog connector is a well-formed, unique, HTTPS entry", () => {
  const ids = new Set<string>();
  const urls = new Set<string>();
  for (const connector of CONNECTOR_CATALOG) {
    assert.ok(!ids.has(connector.id), `duplicate id ${connector.id}`);
    assert.ok(!urls.has(connector.url), `duplicate url ${connector.url}`);
    ids.add(connector.id);
    urls.add(connector.url);
    assert.match(connector.id, /^[a-z0-9-]+$/);
    assert.ok(CONNECTOR_CATEGORIES.includes(connector.category), connector.id);
    assert.equal(new URL(connector.url).protocol, "https:", connector.id);
    assert.equal(new URL(connector.docsUrl).protocol, "https:", connector.id);
    if (connector.ownOAuthClient) assert.equal(connector.auth, "oauth", connector.id);
    if (connector.oauthSetup) assert.ok(connector.ownOAuthClient, connector.id);
    // A user can't create their own OAuth app without the vendor's steps.
    if (connector.ownOAuthClient) assert.ok(connector.oauthSetup, connector.id);
    // An empty list is allowed: it means the server refuses any scope, so none is sent.
    if (connector.oauthScopes) assert.equal(connector.auth, "oauth", connector.id);
    if (connector.auth === "token") {
      assert.ok(connector.tokenLabel && connector.tokenUrl, `${connector.id} says what to paste`);
    } else {
      assert.equal(connector.tokenLabel, undefined, connector.id);
    }
  }
  for (const category of CONNECTOR_CATEGORIES) {
    assert.ok(
      CONNECTOR_CATALOG.some((connector) => connector.category === category),
      `empty category ${category}`
    );
  }
});

test("plugins reference real connectors, and alternatives only where there is a choice", () => {
  for (const plugin of PLUGIN_CATALOG) {
    assert.equal(getCatalogPlugin(plugin.id), plugin);
    for (const id of plugin.connectorIds) {
      assert.ok(getCatalogConnector(id), `${plugin.id} uses unknown connector ${id}`);
    }
    if (plugin.connectorMode === "any") assert.ok(plugin.connectorIds.length > 1, plugin.id);
  }
});

test("Google Workspace connectors use the full endpoint and narrowed scopes", () => {
  const google = CONNECTOR_CATALOG.filter((connector) => connector.category === "Google Workspace");
  assert.deepEqual(
    google.map((connector) => connector.name),
    [
      "Gmail",
      "Google Drive",
      "Google Calendar",
      "Google Docs",
      "Google Sheets",
      "Google Slides",
      "Google Chat",
      "Google Tasks",
    ]
  );
  for (const connector of google) {
    assert.match(connector.url, /^https:\/\/[a-z]+mcp\.googleapis\.com\/mcp\/v1$/, connector.id);
    assert.ok(connector.ownOAuthClient && connector.oauthSetup, connector.id);
    assert.ok(connector.oauthScopes?.length, connector.id);
    for (const scope of connector.oauthScopes ?? []) {
      assert.match(scope, /^https:\/\/www\.googleapis\.com\/auth\/[a-z.]+$/, connector.id);
      // Never full mailbox or full Drive access: the tools don't need it.
      assert.ok(!/\/auth\/drive$|mail\.google\.com/.test(scope), `${connector.id} ${scope}`);
    }
  }
});

test("a stored server maps to its catalog connector by its address, whatever id it claims", () => {
  assert.equal(
    catalogIdForServer({ catalogId: "sentry", url: "https://elsewhere.example/mcp" }),
    undefined
  );
  assert.equal(
    catalogIdForServer({ catalogId: "sentry", url: "https://mcp.sentry.dev.evil.example/mcp" }),
    undefined
  );
  assert.equal(
    catalogIdForServer({ catalogId: "sentry", url: "https://mcp.linear.app/mcp" }),
    "linear"
  );
  // A vendor may move its server.
  assert.equal(
    catalogIdForServer({ catalogId: "sentry", url: "https://mcp.sentry.dev/v0/mcp" }),
    "sentry"
  );
  assert.equal(catalogIdForServer({ url: "https://mcp.sentry.dev/v0/mcp" }), undefined);
  assert.equal(catalogIdForServer({ url: "https://mcp.sentry.dev/mcp/" }), "sentry");
  assert.equal(catalogIdForServer({ url: "https://MCP.SENTRY.DEV/mcp" }), "sentry");
  assert.equal(
    catalogIdForServer({ catalogId: "gone", url: "https://example.com/mcp" }),
    undefined
  );
  assert.equal(catalogIdForServer({ url: "not a url" }), undefined);
});

test("normalizeConnectorUrl lowercases origin, strips trailing slashes, and preserves unparseable strings", () => {
  const sentryUrl = getCatalogConnector("sentry")!.url;
  assert.equal(normalizeConnectorUrl(`${sentryUrl}///`), sentryUrl);
  assert.equal(
    normalizeConnectorUrl(sentryUrl.replace(/^https:\/\/([^/]+)/, (m) => m.toUpperCase())),
    sentryUrl
  );
  const rootOrigin = new URL(sentryUrl).origin;
  assert.equal(normalizeConnectorUrl(`${rootOrigin}/`), rootOrigin);
  assert.equal(normalizeConnectorUrl("not a url"), "not a url");
});

test("parseConnectorCard accepts eligible catalog entries and rejects blocked or malformed cards", () => {
  assert.deepEqual(parseConnectorCard('{"id":"sentry","reason":"Check recent errors."}'), {
    id: "sentry",
    reason: "Check recent errors.",
  });
  // Blocked connectors (needsVendorApproval) must never render as interactive chat cards.
  assert.equal(parseConnectorCard('{"id":"figma","reason":"Inspect the design file."}'), null);
  assert.equal(parseConnectorCard('{"id":"intercom","reason":"Read support tickets."}'), null);
  assert.equal(parseConnectorCard('{"id":"unknown","reason":"nope"}'), null);
  assert.equal(parseConnectorCard("not json"), null);
});
