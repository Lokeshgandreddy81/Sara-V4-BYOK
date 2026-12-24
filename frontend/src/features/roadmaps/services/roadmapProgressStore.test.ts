import assert from "node:assert/strict";
import test from "node:test";
import {
  checkpointTopicId,
  cycleRoadmapTopicStatus,
  deriveRoadmapProgressKey,
  describeNodeDiagnosis,
  flattenTreeSectionsToTopics,
  loadCatalogRoadmapProgress,
  resolveRoadmapNodeAlias,
  setCatalogTopicNote,
  setCatalogTopicProofUrl,
  setCatalogTopicStatus,
  summarizeRoadmapProgress,
} from "./roadmapProgressStore.js";

function installMemoryStorage() {
  const store = new Map<string, string>();
  const listeners = new Map<string, Set<(event: unknown) => void>>();
  (globalThis as unknown as { window: unknown }).window = {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    },
    addEventListener: (name: string, cb: (event: unknown) => void) => {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name)!.add(cb);
    },
    removeEventListener: (name: string, cb: (event: unknown) => void) => {
      listeners.get(name)?.delete(cb);
    },
    dispatchEvent: (event: { type?: string }) => {
      if (event.type) {
        listeners.get(event.type)?.forEach((cb) => cb(event));
      }
      return true;
    },
  };
  (globalThis as unknown as { CustomEvent: unknown }).CustomEvent = class {
    type: string;
    detail: unknown;
    constructor(type: string, init?: { detail?: unknown }) {
      this.type = type;
      this.detail = init?.detail;
    }
  };
}

test("deriveRoadmapProgressKey prefers roadmapId and slugifies fallback title", () => {
  assert.equal(deriveRoadmapProgressKey("ai-engineer", "AI Engineer"), "ai-engineer");
  assert.equal(deriveRoadmapProgressKey(undefined, "Full Stack Developer"), "full-stack-developer");
  assert.equal(deriveRoadmapProgressKey("  ", "   "), "roadmap");
});

test("setCatalogTopicStatus and setCatalogTopicNote persist per user and roadmap", () => {
  installMemoryStorage();

  setCatalogTopicStatus("backend", "http", "in_progress", "user-a");
  setCatalogTopicNote("backend", "http", "Review status codes", "user-a");

  const loadedA = loadCatalogRoadmapProgress("backend", "user-a");
  assert.equal(loadedA.http?.status, "in_progress");
  assert.equal(loadedA.http?.note, "Review status codes");

  const loadedB = loadCatalogRoadmapProgress("backend", "user-b");
  assert.deepEqual(loadedB, {});

  setCatalogTopicStatus("backend", "http", "completed", "user-a");
  const updatedA = loadCatalogRoadmapProgress("backend", "user-a");
  assert.equal(updatedA.http?.status, "completed");
  assert.equal(updatedA.http?.note, "Review status codes");
});

test("resetting status to todo with empty note removes stale entry", () => {
  installMemoryStorage();

  setCatalogTopicStatus("frontend", "html", "completed", "user-1");
  setCatalogTopicStatus("frontend", "html", "todo", "user-1");
  assert.deepEqual(loadCatalogRoadmapProgress("frontend", "user-1"), {});
});

test("cycleRoadmapTopicStatus steps todo -> in_progress -> completed -> todo", () => {
  assert.equal(cycleRoadmapTopicStatus(undefined), "in_progress");
  assert.equal(cycleRoadmapTopicStatus("todo"), "in_progress");
  assert.equal(cycleRoadmapTopicStatus("in_progress"), "completed");
  assert.equal(cycleRoadmapTopicStatus("completed"), "todo");
  assert.equal(cycleRoadmapTopicStatus("skipped"), "todo");
});

test("summarizeRoadmapProgress excludes skipped nodes from completion denominator", () => {
  const summary = summarizeRoadmapProgress(["a", "b", "c", "d"], {
    a: { status: "completed", updatedAt: 1 },
    b: { status: "in_progress", updatedAt: 2 },
    c: { status: "skipped", updatedAt: 3 },
  });

  assert.deepEqual(summary, {
    total: 4,
    completed: 1,
    inProgress: 1,
    skipped: 1,
    todo: 1,
    percent: 33,
  });
});

test("flattenTreeSectionsToTopics preserves stage, parent group, and items in order", () => {
  const flattened = flattenTreeSectionsToTopics([
    {
      id: "sec-1",
      title: "Foundations",
      stages: [
        {
          id: "st-1",
          node: { id: "stage-node", title: "Internet", status: "personal" },
          noteAfter: "Learn how packets move.",
          left: [
            {
              id: "g-1",
              parent: { id: "group-node", title: "Protocols" },
              items: [
                { id: "dns", title: "DNS", status: "personal" },
                { id: "http", title: "HTTP", roadmapId: "skill-api-design" },
              ],
            },
          ],
        },
      ],
    },
  ]);

  assert.deepEqual(
    flattened.map((item) => ({ id: item.id, kind: item.kind, linked: item.linkedRoadmapId })),
    [
      { id: "stage-node", kind: "stage", linked: undefined },
      { id: "group-node", kind: "group", linked: undefined },
      { id: "dns", kind: "topic", linked: undefined },
      { id: "http", kind: "topic", linked: "skill-api-design" },
    ]
  );
});

test("setCatalogTopicProofUrl persists proof-of-work URLs and flattenTreeSectionsToTopics includes checkpoints", () => {
  installMemoryStorage();

  const cpId = checkpointTopicId("st-1");
  setCatalogTopicProofUrl("devops", cpId, "https://github.com/acme/terraform-lab", "user-1");
  const loaded = loadCatalogRoadmapProgress("devops", "user-1");
  assert.equal(loaded[cpId]?.proofUrl, "https://github.com/acme/terraform-lab");

  const flattened = flattenTreeSectionsToTopics([
    {
      id: "sec-1",
      stages: [
        {
          id: "st-1",
          node: { id: "iac", title: "Infrastructure as Code" },
          projectIdea: "Build a multi-env Terraform module",
        },
      ],
    },
  ]);

  assert.equal(flattened.length, 2);
  assert.equal(flattened[1]?.id, cpId);
  assert.equal(flattened[1]?.kind, "checkpoint");
  assert.equal(flattened[1]?.title, "Build a multi-env Terraform module");
});

test("resolveRoadmapNodeAlias follows renames and retires dropped nodes", () => {
  const aliases = { frontend: { "old-git": "git-v2", "git-v2": "git", gone: null } };
  assert.equal(resolveRoadmapNodeAlias("frontend", "git", aliases), "git");
  assert.equal(resolveRoadmapNodeAlias("frontend", "old-git", aliases), "git");
  assert.equal(resolveRoadmapNodeAlias("frontend", "gone", aliases), null);
  assert.equal(resolveRoadmapNodeAlias("backend", "old-git", aliases), "old-git");
});

test("a status change keeps the server's diagnosis record", () => {
  installMemoryStorage();
  window.localStorage.setItem(
    "roadmap_node_progress_v1:u1:frontend",
    JSON.stringify({
      git: { status: "todo", updatedAt: 1, diagnosedAt: 50, diagnosisGap: "rebase" },
    })
  );
  assert.equal(loadCatalogRoadmapProgress("frontend", "u1")["git"]?.diagnosedAt, 50);
  const next = setCatalogTopicStatus("frontend", "git", "completed", "u1");
  assert.equal(next["git"]?.diagnosisGap, "rebase");
  const reset = setCatalogTopicStatus("frontend", "git", "todo", "u1");
  assert.ok(reset["git"], "a todo entry with a diagnosis is kept");
});

test("describeNodeDiagnosis says 'checked' only for the server's diagnosis record", () => {
  assert.equal(describeNodeDiagnosis(undefined), null);
  assert.equal(describeNodeDiagnosis({}), null);
  const at = Date.UTC(2026, 11, 24, 12);
  assert.equal(
    describeNodeDiagnosis({ diagnosedAt: at, diagnosisGap: "rebasing" }, "en-GB"),
    "Checked 24 Dec 2026 · gap: rebasing"
  );
  assert.equal(describeNodeDiagnosis({ diagnosedAt: at }, "en-GB"), "Checked 24 Dec 2026");
});
