import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { loadCatalogRoadmapProgress, setCatalogTopicStatus } from "./roadmapProgressStore.js";
import {
  hydrateRoadmapProgress,
  importLocalRoadmapProgressOnce,
  mergeServerRoadmapProgress,
  pushRoadmapNodeStatus,
  type RoadmapProgressFetcher,
} from "./roadmapProgressSync.js";

function installMemoryStorage(): Map<string, string> {
  const store = new Map<string, string>();
  (globalThis as unknown as { window: unknown }).window = {
    localStorage: {
      get length() {
        return store.size;
      },
      key: (index: number) => [...store.keys()][index] ?? null,
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    },
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => true,
  };
  (globalThis as unknown as { CustomEvent: unknown }).CustomEvent = class {
    constructor(
      public type: string,
      public init?: unknown
    ) {}
  };
  return store;
}

interface Call {
  path: string;
  method: string;
  body?: unknown;
}

/** A fake server: per-node rows, the T3 guard semantics, and a switch to go offline. */
function fakeServer() {
  const rows = new Map<string, { status: string; updatedAt: number; diagnosedAt?: number }>();
  const calls: Call[] = [];
  let offline = false;
  let clock = 1_000;
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  const fetcher: RoadmapProgressFetcher = async (path, init) => {
    const method = init.method ?? "GET";
    const body = typeof init.body === "string" ? (JSON.parse(init.body) as unknown) : undefined;
    calls.push({ path, method, body });
    if (offline) throw new TypeError("Failed to fetch");

    const put = /^\/api\/chat\/roadmaps\/([^/]+)\/nodes\/([^/]+)$/.exec(path);
    if (put && method === "PUT") {
      const [roadmapId, nodeId] = [decodeURIComponent(put[1]!), decodeURIComponent(put[2]!)];
      if (nodeId === "not-a-node") return json({ error: "Unknown roadmap node." }, 404);
      clock += 1;
      const { status } = body as { status: string };
      rows.set(`${roadmapId}/${nodeId}`, { status, updatedAt: clock });
      return json({ result: "applied", node: { nodeId, status, updatedAt: clock } });
    }
    const get = /^\/api\/chat\/roadmaps\/([^/]+)\/progress$/.exec(path);
    if (get) {
      const roadmapId = decodeURIComponent(get[1]!);
      const nodes = [...rows.entries()]
        .filter(([key]) => key.startsWith(`${roadmapId}/`))
        .map(([key, row]) => ({ nodeId: key.slice(roadmapId.length + 1), ...row }));
      return json({ roadmapId, nodes });
    }
    if (path === "/api/chat/roadmaps/progress/import") {
      const { entries } = body as { entries: Array<{ roadmapId: string; nodeId: string }> };
      let imported = 0;
      for (const entry of entries as Array<{ roadmapId: string; nodeId: string; status: string }>) {
        const key = `${entry.roadmapId}/${entry.nodeId}`;
        if (!rows.has(key)) {
          rows.set(key, { status: entry.status, updatedAt: clock });
          imported += 1;
        }
      }
      return json({ imported, skipped: entries.length - imported, rejected: 0 });
    }
    return json({ error: "not found" }, 404);
  };

  return {
    rows,
    calls,
    fetcher,
    setOffline: (value: boolean) => {
      offline = value;
    },
  };
}

let storage: Map<string, string>;
beforeEach(() => {
  storage = installMemoryStorage();
});

test("guests never talk to the server", async () => {
  const server = fakeServer();
  assert.equal(
    await pushRoadmapNodeStatus("frontend", "git", "completed", null, server.fetcher),
    "skipped"
  );
  assert.equal(await hydrateRoadmapProgress("frontend", undefined, server.fetcher), false);
  assert.equal(await importLocalRoadmapProgressOnce(null, server.fetcher), null);
  assert.equal(server.calls.length, 0);
});

test("chapter roadmaps and checkpoints stay local", async () => {
  const server = fakeServer();
  assert.equal(
    await pushRoadmapNodeStatus("my-uploaded-book", "chapter-1", "completed", "u1", server.fetcher),
    "skipped"
  );
  assert.equal(
    await pushRoadmapNodeStatus(
      "frontend",
      "checkpoint:stage-1",
      "completed",
      "u1",
      server.fetcher
    ),
    "skipped"
  );
  assert.equal(server.calls.length, 0);
});

test("a status change is one per-node PUT; an unknown node is dropped, not retried", async () => {
  const server = fakeServer();
  assert.equal(
    await pushRoadmapNodeStatus("frontend", "git", "completed", "u1", server.fetcher),
    "applied"
  );
  assert.deepEqual(
    server.calls.map((call) => [call.method, call.path]),
    [["PUT", "/api/chat/roadmaps/frontend/nodes/git"]]
  );
  assert.equal(
    await pushRoadmapNodeStatus("frontend", "not-a-node", "completed", "u1", server.fetcher),
    "rejected"
  );
  assert.equal(storage.has("roadmap_progress_outbox_v1:u1"), false, "outbox is empty");
});

test("an offline change waits in the outbox, survives hydration, and is sent later", async () => {
  const server = fakeServer();
  server.rows.set("frontend/git", { status: "todo", updatedAt: 500 });

  setCatalogTopicStatus("frontend", "git", "completed", "u1");
  server.setOffline(true);
  assert.equal(
    await pushRoadmapNodeStatus("frontend", "git", "completed", "u1", server.fetcher),
    "retry"
  );
  assert.equal(await hydrateRoadmapProgress("frontend", "u1", server.fetcher), false);
  assert.equal(loadCatalogRoadmapProgress("frontend", "u1")["git"]?.status, "completed");

  server.setOffline(false);
  assert.equal(await hydrateRoadmapProgress("frontend", "u1", server.fetcher), true);
  assert.equal(server.rows.get("frontend/git")?.status, "completed", "outbox flushed first");
  assert.equal(loadCatalogRoadmapProgress("frontend", "u1")["git"]?.status, "completed");
  assert.equal(storage.has("roadmap_progress_outbox_v1:u1"), false);
});

test("hydration takes server status, mirrors the diagnosis record, and keeps local notes", async () => {
  const server = fakeServer();
  storage.set("roadmap_progress_import_v1:u1", "{}");
  server.rows.set("frontend/git", { status: "skipped", updatedAt: 900, diagnosedAt: 800 });
  storage.set(
    "roadmap_node_progress_v1:u1:frontend",
    JSON.stringify({
      git: { status: "completed", note: "my note", updatedAt: 100 },
      "checkpoint:s1": { status: "completed", updatedAt: 100 },
    })
  );

  assert.equal(await hydrateRoadmapProgress("frontend", "u1", server.fetcher), true);
  const progress = loadCatalogRoadmapProgress("frontend", "u1");
  assert.equal(progress["git"]?.status, "skipped", "another device's change wins");
  assert.equal(progress["git"]?.note, "my note");
  assert.equal(progress["git"]?.diagnosedAt, 800);
  assert.equal(progress["checkpoint:s1"]?.status, "completed", "local-only keys are kept");
});

test("the one-time import sends only this user's catalog progress, once", async () => {
  const server = fakeServer();
  server.rows.set("frontend/git", { status: "todo", updatedAt: 500 });
  storage.set(
    "roadmap_node_progress_v1:u1:frontend",
    JSON.stringify({
      git: { status: "completed", updatedAt: 100 },
      html: { status: "in_progress", updatedAt: 100 },
      css: { status: "todo", note: "only a note", updatedAt: 100 },
      "checkpoint:s1": { status: "completed", updatedAt: 100 },
    })
  );
  storage.set(
    "roadmap_node_progress_v1:u1:my-uploaded-book",
    JSON.stringify({ "chapter-1": { status: "completed", updatedAt: 100 } })
  );
  storage.set(
    "roadmap_node_progress_v1:anonymous:frontend",
    JSON.stringify({ javascript: { status: "completed", updatedAt: 100 } })
  );
  storage.set(
    "roadmap_node_progress_v1:u2:frontend",
    JSON.stringify({ react: { status: "completed", updatedAt: 100 } })
  );

  const result = await importLocalRoadmapProgressOnce("u1", server.fetcher);
  assert.deepEqual(result, { imported: 1, skipped: 1, rejected: 0, localOnlyRoadmaps: 1 });
  const sent = server.calls[0]?.body as {
    entries: Array<{ nodeId: string }>;
    localOnlyRoadmapCount: number;
  };
  assert.deepEqual(sent.entries.map((entry) => entry.nodeId).sort(), ["git", "html"]);
  assert.equal(sent.localOnlyRoadmapCount, 1);
  assert.equal(server.rows.get("frontend/git")?.status, "todo", "the server row wins");

  assert.equal(await importLocalRoadmapProgressOnce("u1", server.fetcher), null, "runs once");
  assert.equal(server.calls.length, 1);
});

test("a failed import leaves no marker so it is retried", async () => {
  const server = fakeServer();
  storage.set(
    "roadmap_node_progress_v1:u1:frontend",
    JSON.stringify({ git: { status: "completed", updatedAt: 100 } })
  );
  server.setOffline(true);
  assert.equal(await importLocalRoadmapProgressOnce("u1", server.fetcher), null);
  assert.equal(storage.has("roadmap_progress_import_v1:u1"), false);
});

test("merge keeps a pending local status over the server's", () => {
  const merged = mergeServerRoadmapProgress(
    { git: { status: "completed", updatedAt: 10 } },
    [{ nodeId: "git", status: "todo", updatedAt: 5 }],
    new Set(["git"])
  );
  assert.equal(merged["git"]?.status, "completed");
});
