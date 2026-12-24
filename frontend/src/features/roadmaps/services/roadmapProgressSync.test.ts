import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { loadCatalogRoadmapProgress, setCatalogTopicStatus } from "./roadmapProgressStore.js";
import {
  hydrateRoadmapProgress,
  importLocalRoadmapProgressOnce,
  mergeServerRoadmapProgress,
  pushRoadmapNodeStatus,
  resetRoadmapProgressSyncStateForTests,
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

/**
 * A fake server: per-node rows, the T3 guard semantics, a switch to go offline, per-PUT delays
 * (a slow instance stamps its write later), and an override for the import's HTTP status.
 */
function fakeServer() {
  const rows = new Map<string, { status: string; updatedAt: number; diagnosedAt?: number }>();
  const calls: Call[] = [];
  const putDelaysMs: number[] = [];
  let importStatus: number | undefined;
  let getDelayMs = 0;
  let putsInFlight = 0;
  let maxPutsInFlight = 0;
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
      putsInFlight += 1;
      maxPutsInFlight = Math.max(maxPutsInFlight, putsInFlight);
      const delay = putDelaysMs.shift() ?? 0;
      if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
      clock += 1; // The server clock stamps the write when it reaches the database.
      const { status } = body as { status: string };
      rows.set(`${roadmapId}/${nodeId}`, { status, updatedAt: clock });
      putsInFlight -= 1;
      return json({ result: "applied", node: { nodeId, status, updatedAt: clock } });
    }
    const get = /^\/api\/chat\/roadmaps\/([^/]+)\/progress$/.exec(path);
    if (get) {
      const roadmapId = decodeURIComponent(get[1]!);
      const nodes = [...rows.entries()]
        .filter(([key]) => key.startsWith(`${roadmapId}/`))
        .map(([key, row]) => ({ nodeId: key.slice(roadmapId.length + 1), ...row }));
      // The snapshot is taken on arrival; a slow response still carries it.
      if (getDelayMs > 0) await new Promise((resolve) => setTimeout(resolve, getDelayMs));
      return json({ roadmapId, nodes });
    }
    if (path === "/api/chat/roadmaps/progress/import") {
      if (importStatus !== undefined) return json({ error: "refused" }, importStatus);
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
    putDelaysMs,
    maxPutsInFlight: () => maxPutsInFlight,
    setGetDelayMs: (ms: number) => {
      getDelayMs = ms;
    },
    setImportStatus: (status: number | undefined) => {
      importStatus = status;
    },
    setOffline: (value: boolean) => {
      offline = value;
    },
  };
}

let storage: Map<string, string>;
beforeEach(() => {
  storage = installMemoryStorage();
  resetRoadmapProgressSyncStateForTests();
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

test("quick changes to one node reach the server in click order, even when a send is slow", async () => {
  const server = fakeServer();
  server.putDelaysMs.push(30, 0); // The first send lands on a slow instance.
  const first = pushRoadmapNodeStatus("frontend", "git", "completed", "u1", server.fetcher);
  const second = pushRoadmapNodeStatus("frontend", "git", "todo", "u1", server.fetcher);
  await Promise.all([first, second]);

  assert.equal(server.maxPutsInFlight(), 1, "one node never has two sends in flight");
  assert.equal(server.rows.get("frontend/git")?.status, "todo", "the last click wins");
  assert.equal(storage.has("roadmap_progress_outbox_v1:u1"), false);
});

test("changes made while a send is in flight collapse into one send of the latest", async () => {
  const server = fakeServer();
  server.putDelaysMs.push(20);
  await Promise.all([
    pushRoadmapNodeStatus("frontend", "git", "in_progress", "u1", server.fetcher),
    pushRoadmapNodeStatus("frontend", "git", "completed", "u1", server.fetcher),
    pushRoadmapNodeStatus("frontend", "git", "skipped", "u1", server.fetcher),
  ]);
  const puts = server.calls.filter((call) => call.method === "PUT");
  assert.ok(puts.length <= 2, `expected at most 2 sends, got ${puts.length}`);
  assert.deepEqual(puts.at(-1)?.body, {
    status: "skipped",
    clientUpdatedAt: (puts.at(-1)?.body as { clientUpdatedAt: number }).clientUpdatedAt,
  });
  assert.equal(server.rows.get("frontend/git")?.status, "skipped");
});

test("different nodes still send in parallel", async () => {
  const server = fakeServer();
  server.putDelaysMs.push(20, 20);
  await Promise.all([
    pushRoadmapNodeStatus("frontend", "git", "completed", "u1", server.fetcher),
    pushRoadmapNodeStatus("frontend", "html", "completed", "u1", server.fetcher),
  ]);
  assert.equal(server.maxPutsInFlight(), 2);
});

test("an import the server refuses as invalid is closed, not resent", async () => {
  const server = fakeServer();
  storage.set(
    "roadmap_node_progress_v1:u1:frontend",
    JSON.stringify({
      git: { status: "completed", updatedAt: 100 },
      html: { status: "completed", updatedAt: 100 },
    })
  );
  server.setImportStatus(400);
  const result = await importLocalRoadmapProgressOnce("u1", server.fetcher);
  assert.deepEqual(result, { imported: 0, skipped: 0, rejected: 2, localOnlyRoadmaps: 0 });
  const marker = JSON.parse(storage.get("roadmap_progress_import_v1:u1") ?? "{}") as Record<
    string,
    unknown
  >;
  assert.equal(marker["refusedByServer"], true);

  resetRoadmapProgressSyncStateForTests(); // Even after a reload it stays closed.
  assert.equal(await importLocalRoadmapProgressOnce("u1", server.fetcher), null);
  assert.equal(server.calls.length, 1);
});

test("a server error is retried once per page load, not on every roadmap open", async () => {
  const server = fakeServer();
  storage.set(
    "roadmap_node_progress_v1:u1:frontend",
    JSON.stringify({ git: { status: "completed", updatedAt: 100 } })
  );
  server.setImportStatus(500);
  assert.equal(await importLocalRoadmapProgressOnce("u1", server.fetcher), null);
  assert.equal(await importLocalRoadmapProgressOnce("u1", server.fetcher), null);
  assert.equal(server.calls.length, 1, "no resend in the same page load");
  assert.equal(storage.has("roadmap_progress_import_v1:u1"), false);

  resetRoadmapProgressSyncStateForTests(); // The next page load tries again and succeeds.
  server.setImportStatus(undefined);
  const result = await importLocalRoadmapProgressOnce("u1", server.fetcher);
  assert.equal(result?.imported, 1);
  assert.equal(server.calls.length, 2);
});

test("a corrupt local entry is dropped and counted; the rest still import", async () => {
  const server = fakeServer();
  storage.set(
    "roadmap_node_progress_v1:u1:frontend",
    JSON.stringify({
      git: { status: "completed", updatedAt: 100 },
      ["x".repeat(400)]: { status: "completed", updatedAt: 100 },
    })
  );
  const result = await importLocalRoadmapProgressOnce("u1", server.fetcher);
  assert.deepEqual(result, { imported: 1, skipped: 0, rejected: 1, localOnlyRoadmaps: 0 });
  const sent = server.calls[0]?.body as { entries: Array<{ nodeId: string }> };
  assert.deepEqual(
    sent.entries.map((entry) => entry.nodeId),
    ["git"]
  );
});

test("a click made while a roadmap is loading is not reverted by the older server copy", async () => {
  const server = fakeServer();
  storage.set("roadmap_progress_import_v1:u1", "{}");
  server.rows.set("frontend/git", { status: "todo", updatedAt: 500 });
  server.setGetDelayMs(30);

  const hydrating = hydrateRoadmapProgress("frontend", "u1", server.fetcher);
  while (!server.calls.some((call) => call.method === "GET")) {
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  // The learner clicks while the GET is in flight; the PUT is acknowledged before it returns.
  setCatalogTopicStatus("frontend", "git", "completed", "u1");
  assert.equal(
    await pushRoadmapNodeStatus("frontend", "git", "completed", "u1", server.fetcher),
    "applied"
  );
  assert.equal(await hydrating, true);

  assert.equal(loadCatalogRoadmapProgress("frontend", "u1")["git"]?.status, "completed");
  assert.equal(server.rows.get("frontend/git")?.status, "completed");
});

test("changes made before the load started still take the server's copy", async () => {
  const server = fakeServer();
  storage.set("roadmap_progress_import_v1:u1", "{}");
  setCatalogTopicStatus("frontend", "git", "completed", "u1");
  await pushRoadmapNodeStatus("frontend", "git", "completed", "u1", server.fetcher);
  server.rows.set("frontend/git", { status: "skipped", updatedAt: 9_999 }); // Another device.

  assert.equal(await hydrateRoadmapProgress("frontend", "u1", server.fetcher), true);
  assert.equal(loadCatalogRoadmapProgress("frontend", "u1")["git"]?.status, "skipped");
});

test("opening a roadmap that is already in sync saves nothing", async () => {
  const server = fakeServer();
  storage.set("roadmap_progress_import_v1:u1", "{}");
  server.rows.set("frontend/git", { status: "todo", updatedAt: 500 }); // A reset from another device.
  server.rows.set("frontend/html", { status: "completed", updatedAt: 600 });
  server.rows.set("frontend/css", { status: "todo", updatedAt: 700, diagnosedAt: 650 });

  assert.equal(await hydrateRoadmapProgress("frontend", "u1", server.fetcher), true);
  const progressKey = "roadmap_node_progress_v1:u1:frontend";
  const afterFirstOpen = storage.get(progressKey);
  assert.ok(afterFirstOpen, "the first open stores the server's progress");

  let writes = 0;
  const setItem = window.localStorage.setItem.bind(window.localStorage);
  window.localStorage.setItem = (key: string, value: string) => {
    if (key === progressKey) writes += 1;
    setItem(key, value);
  };
  assert.equal(await hydrateRoadmapProgress("frontend", "u1", server.fetcher), true);
  assert.equal(await hydrateRoadmapProgress("frontend", "u1", server.fetcher), true);
  assert.equal(writes, 0, "nothing changed, so nothing is saved or broadcast to other tabs");
  assert.equal(storage.get(progressKey), afterFirstOpen);

  const progress = loadCatalogRoadmapProgress("frontend", "u1");
  assert.equal(progress["git"], undefined, "a bare todo is the same as no entry");
  assert.equal(progress["css"]?.diagnosedAt, 650, "a todo with a diagnosis is kept");
});
