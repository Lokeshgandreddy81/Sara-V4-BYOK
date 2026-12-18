import assert from "node:assert/strict";
import { test } from "node:test";
import { PLUGIN_CATALOG, getCatalogConnector } from "@charan-interiors/contracts";
import { fetchInstalledPlugins, saveInstalledPlugins, toggleInstalledPlugin } from "./pluginStore";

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

test("a toggle after a failed initial read reloads and preserves other installed plugins", async () => {
  const calls: Array<{ method: string; body?: string }> = [];
  const fetcher = (async (_input: RequestInfo | URL, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    calls.push({ method, ...(typeof init.body === "string" ? { body: init.body } : {}) });
    return method === "GET"
      ? Response.json({ pluginIds: ["executive-brief", "github-engineer"] })
      : Response.json({ pluginIds: ["executive-brief", "github-engineer", "deep-researcher"] });
  }) as Fetcher;

  assert.deepEqual(await toggleInstalledPlugin("u1", "deep-researcher", true, fetcher), [
    "executive-brief",
    "github-engineer",
    "deep-researcher",
  ]);
  assert.deepEqual(
    calls.map(({ method }) => method),
    ["GET", "PUT"]
  );
  assert.deepEqual(JSON.parse(calls[1]?.body ?? "{}"), {
    pluginIds: ["executive-brief", "github-engineer", "deep-researcher"],
  });
});

test("a toggle never writes when it cannot reload the installed-plugin snapshot", async () => {
  const methods: string[] = [];
  const fetcher = (async (_input: RequestInfo | URL, init: RequestInit = {}) => {
    methods.push(init.method ?? "GET");
    return Response.json({ error: "Temporarily unavailable." }, { status: 503 });
  }) as Fetcher;

  await assert.rejects(toggleInstalledPlugin("u1", "deep-researcher", true, fetcher));
  assert.deepEqual(methods, ["GET"]);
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
