import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { promisify } from "node:util";
import {
  createSharedArtifactTools,
  SharedArtifactStore,
  type PublishArtifactResult,
} from "./sharedArtifactStore.js";

function fixture(t: TestContext) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sara-artifacts-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, "shared-artifacts.json");
}

const draft = {
  key: "audit/streaming",
  title: "Transport",
  author: "Researcher",
  content: "First finding",
  kind: "finding",
  expectedVersion: 0,
} as const;

test("independent stores see committed heads and preserve each revision", async (t) => {
  const persistPath = fixture(t);
  const a = new SharedArtifactStore({ persistPath });
  const b = new SharedArtifactStore({ persistPath });
  assert.equal(a.read(draft.key), null);
  assert.equal(b.read(draft.key), null);
  assert.equal(a.publish(draft).status, "published");
  assert.deepEqual(b.publish({ ...draft, author: "Reviewer" }), {
    status: "version_conflict",
    key: draft.key,
    expectedVersion: 0,
    currentVersion: 1,
    currentAuthor: draft.author,
  });
  assert.equal(
    b.publish({ ...draft, expectedVersion: 1, content: "Second finding" }).status,
    "published"
  );
  assert.equal(a.read(draft.key)?.content, "Second finding");
  assert.equal(a.read(draft.key, 1)?.content, "First finding");
  assert.equal(a.read(draft.key, 3), null);
  assert.deepEqual(
    a.list().map((item) => item.version),
    [2]
  );
  const [publish, read] = createSharedArtifactTools({ store: b, author: "Reviewer" });
  const context = { signal: new AbortController().signal, runId: "test", slotIndex: 1 };
  assert.deepEqual(await read!.execute({ key: draft.key, version: 1 }, context), {
    status: "ok",
    artifact: a.read(draft.key, 1),
  });
  assert.deepEqual(await publish!.execute({ ...draft, expectedVersion: "invalid" }, context), {
    status: "rejected",
    reason: "invalid_version",
  });
});

test("separate processes race for one revision while preserving unrelated keys", async (t) => {
  const persistPath = fixture(t);
  const script = `
    import { SharedArtifactStore } from ${JSON.stringify(new URL("./sharedArtifactStore.ts", import.meta.url).href)};
    const store = new SharedArtifactStore({persistPath:process.argv[1]});
    const draft = JSON.parse(process.argv[2]);
    const same = store.publish(draft);
    const other = store.publish({...draft,key:draft.author});
    console.log(JSON.stringify([same, other]));
  `;
  const publish = async (author: string) => {
    const result = await promisify(execFile)(process.execPath, [
      "--import",
      "tsx",
      "--input-type=module",
      "--eval",
      script,
      persistPath,
      JSON.stringify({ ...draft, author }),
    ]);
    return JSON.parse(result.stdout) as [PublishArtifactResult, PublishArtifactResult];
  };
  const replies = await Promise.all([publish("first"), publish("second")]);
  assert.deepEqual(replies.map(([same]) => same.status).sort(), ["published", "version_conflict"]);
  assert.ok(replies.every(([, other]) => other.status === "published"));
  const reopened = new SharedArtifactStore({ persistPath });
  assert.deepEqual(
    reopened
      .list()
      .map((item) => item.key)
      .sort(),
    [draft.key, "first", "second"]
  );
  assert.equal(reopened.read(draft.key)?.version, 1);
});

test("legacy snapshot is imported once and remains readable at its original revision", (t) => {
  const persistPath = fixture(t);
  fs.writeFileSync(persistPath, JSON.stringify([{ ...draft, version: 7 }]));
  const store = new SharedArtifactStore({ persistPath });
  assert.equal(
    store.publish({ ...draft, expectedVersion: 7, content: "After import" }).status,
    "published"
  );
  const reopened = new SharedArtifactStore({ persistPath });
  assert.equal(reopened.read(draft.key, 7)?.content, draft.content);
  assert.equal(reopened.read(draft.key)?.version, 8);
});

test("storage failures reject publication without accepting a phantom revision", (t) => {
  const persistPath = fixture(t);
  const store = new SharedArtifactStore({ persistPath });
  fs.mkdirSync(persistPath + ".sqlite");
  assert.deepEqual(store.publish(draft), { status: "rejected", reason: "persistence_failed" });
  fs.rmdirSync(persistPath + ".sqlite");
  assert.equal(store.read(draft.key), null);
  assert.equal(store.publish(draft).status, "published");
});

test("in-memory readers cannot mutate stored revisions", () => {
  const store = new SharedArtifactStore();
  store.publish(draft);
  store.read(draft.key)!.content = "mutated";
  store.publish({ ...draft, expectedVersion: 1, content: "revision two" });
  assert.equal(store.read(draft.key, 1)?.content, draft.content);
});
