import assert from "node:assert/strict";
import { test } from "node:test";
import { PLUGIN_CATALOG, getCatalogConnector } from "@charan-interiors/contracts";
import { fetchInstalledPlugins, saveInstalledPlugins } from "./pluginStore";

type Fetcher = typeof import("../../../app/api/chatApi").authenticatedChatFetch;

test("installed plugins are read from and saved to the signed-in account", async () => {
  const calls: Array<{ input: string; init: RequestInit; userId: string | undefined }> = [];
  const fetcher = (async (input: RequestInfo | URL, init: RequestInit = {}, userId?: string) => {
    calls.push({ input: String(input), init, userId });
    return Response.json({ pluginIds: ["executive-brief", 42] });
  }) as Fetcher;

  assert.deepEqual(await fetchInstalledPlugins("u1", fetcher), ["executive-brief"]);
  await saveInstalledPlugins("u1", ["executive-brief", "github-engineer"], fetcher);
  assert.equal(calls[1]?.input, "/api/plugins");
  assert.equal(calls[1]?.init.method, "PUT");
  assert.equal(calls[1]?.userId, "u1");
  assert.deepEqual(JSON.parse(String(calls[1]?.init.body)), {
    pluginIds: ["executive-brief", "github-engineer"],
  });
});

test("saving surfaces the server's error", async () => {
  const fetcher = (async () =>
    Response.json({ error: "Unknown plugin: nope." }, { status: 400 })) as unknown as Fetcher;
  await assert.rejects(saveInstalledPlugins("u1", ["nope"], fetcher), /Unknown plugin: nope/);
});

test("every plugin only references connectors that exist in the catalog", () => {
  for (const plugin of PLUGIN_CATALOG) {
    for (const id of plugin.connectorIds) {
      assert.ok(getCatalogConnector(id), `${plugin.id} uses unknown connector ${id}`);
    }
    assert.ok(plugin.instructions.length > 40, `${plugin.id} needs real instructions`);
  }
  assert.equal(new Set(PLUGIN_CATALOG.map((plugin) => plugin.id)).size, PLUGIN_CATALOG.length);
});
