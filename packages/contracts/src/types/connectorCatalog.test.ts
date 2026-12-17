import assert from "node:assert/strict";
import test from "node:test";
import { CONNECTOR_CATALOG, CONNECTOR_CATEGORIES } from "./connectorCatalog.js";
import { PLUGIN_CATALOG, getCatalogPlugin } from "./pluginCatalog.js";
import { getCatalogConnector } from "./connectorCatalog.js";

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
    if (connector.oauthScopes) {
      assert.equal(connector.auth, "oauth", connector.id);
      assert.ok(connector.oauthScopes.length > 0, connector.id);
    }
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
