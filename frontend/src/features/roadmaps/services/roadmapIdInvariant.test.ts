/**
 * Roadmap node ids are frozen (specs/roadmaps-fsrs-sync, F3 / T2).
 *
 * Node ids are derived from titles, and saved progress (localStorage today, the
 * `roadmap_node_progress` table next) is keyed by them, so a silent rename orphans
 * every learner's progress on that node. These tests pin three things:
 *
 * 1. The concept index lists exactly the progress keys the roadmap pages produce.
 * 2. No id that was ever published disappears unless `roadmapNodeIdAliases.json`
 *    says where it went (or retires it with `null`).
 * 3. The frozen baseline knows every current id. After adding nodes, extend it with
 *    `UPDATE_ROADMAP_ID_BASELINE=1 npm test -w frontend`; the update only ever adds ids.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { flattenTreeSectionsToTopics, type RoadmapTreeSection } from "./roadmapProgressStore.js";

type IdsByRoadmap = Record<string, string[]>;
type AliasMap = Record<string, Record<string, string | null>>;

const ROADMAPS_DIR = path.resolve(import.meta.dirname, "..");
const DATA_DIR = path.join(ROADMAPS_DIR, "data");
const CATALOG_DIRS = ["roles", "skills", "bestPractices"].map((dir) =>
  path.join(ROADMAPS_DIR, "pages/catalog", dir)
);
const INDEX_PATH = path.join(DATA_DIR, "roadmapConceptIndex.json");
const BASELINE_PATH = path.join(DATA_DIR, "roadmapNodeIdBaseline.json");
const ALIASES_PATH = path.join(DATA_DIR, "roadmapNodeIdAliases.json");

function readJson<T>(filePath: string): T {
  return JSON.parse(fs.readFileSync(filePath, "utf8")) as T;
}

function loadIndexIds(): Map<string, Set<string>> {
  const raw = readJson<Record<string, Array<[string, ...unknown[]]>>>(INDEX_PATH);
  return new Map(
    Object.entries(raw).map(([roadmapId, tuples]) => [
      roadmapId,
      new Set(tuples.map((tuple) => tuple[0])),
    ])
  );
}

function isTreeSections(value: unknown): value is RoadmapTreeSection[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(
      (section) =>
        typeof section === "object" &&
        section !== null &&
        Array.isArray((section as { stages?: unknown }).stages)
    )
  );
}

/** Every `*_SECTIONS` export under the catalog pages, as the progress keys it produces. */
async function loadPageTrees(): Promise<Array<{ source: string; ids: Set<string> }>> {
  const trees: Array<{ source: string; ids: Set<string> }> = [];
  for (const dir of CATALOG_DIRS) {
    const files = fs
      .readdirSync(dir)
      .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"));
    for (const file of files) {
      const mod = (await import(pathToFileURL(path.join(dir, file)).href)) as Record<
        string,
        unknown
      >;
      for (const [exportName, value] of Object.entries(mod)) {
        if (!isTreeSections(value)) continue;
        const ids = flattenTreeSectionsToTopics(value)
          .filter((topic) => topic.kind !== "checkpoint")
          .map((topic) => topic.id);
        trees.push({
          source: `${path.basename(dir)}/${file}#${exportName}`,
          ids: new Set(ids),
        });
      }
    }
  }
  return trees;
}

function difference(left: Iterable<string>, right: Set<string>): string[] {
  return [...left].filter((id) => !right.has(id)).sort();
}

test("concept index lists exactly the progress keys of every roadmap page", async () => {
  const index = loadIndexIds();
  const trees = await loadPageTrees();
  const matchedBy = new Map<string, string>();

  for (const tree of trees) {
    let best: { roadmapId: string; overlap: number } | undefined;
    for (const [roadmapId, ids] of index) {
      const overlap = [...tree.ids].filter((id) => ids.has(id)).length;
      if (!best || overlap > best.overlap) best = { roadmapId, overlap };
    }
    assert.ok(best && best.overlap > 0, `${tree.source} matches no roadmap in the concept index`);

    const indexIds = index.get(best.roadmapId)!;
    assert.deepEqual(
      {
        missingFromIndex: difference(tree.ids, indexIds),
        missingFromPage: difference(indexIds, tree.ids),
      },
      { missingFromIndex: [], missingFromPage: [] },
      `${tree.source} and concept index roadmap "${best.roadmapId}" disagree. Ids are frozen: ` +
        "restore the old title, or update roadmapConceptIndex.json to match, record the rename in roadmapNodeIdAliases.json, and run npm run sync:knowledge-grounding."
    );

    const earlier = matchedBy.get(best.roadmapId);
    assert.equal(
      earlier,
      undefined,
      `${tree.source} and ${earlier} both claim "${best.roadmapId}"`
    );
    matchedBy.set(best.roadmapId, tree.source);
  }

  assert.deepEqual(
    difference(index.keys(), new Set(matchedBy.keys())),
    [],
    "Every concept index roadmap needs a page tree"
  );
});

test("no published node id disappears without an alias entry", () => {
  const index = loadIndexIds();
  const baseline = readJson<IdsByRoadmap>(BASELINE_PATH);
  const aliases = readJson<AliasMap>(ALIASES_PATH);

  for (const [roadmapId, renames] of Object.entries(aliases)) {
    const current = index.get(roadmapId);
    assert.ok(current, `Alias entries for unknown roadmap "${roadmapId}"`);
    for (const [oldId, newId] of Object.entries(renames)) {
      assert.ok(!current.has(oldId), `${roadmapId}: aliased id "${oldId}" is still live`);
      assert.ok(
        newId === null || current.has(newId),
        `${roadmapId}: alias "${oldId}" points at missing id "${newId}"`
      );
    }
  }

  const orphaned: string[] = [];
  for (const [roadmapId, ids] of Object.entries(baseline)) {
    const current = index.get(roadmapId) ?? new Set<string>();
    const renames = aliases[roadmapId] ?? {};
    for (const id of ids) {
      if (!current.has(id) && !(id in renames)) orphaned.push(`${roadmapId}/${id}`);
    }
  }
  assert.deepEqual(
    orphaned,
    [],
    "These ids disappeared and saved progress would be orphaned. Restore them, or map each " +
      'to its new id (or null to retire it) in roadmapNodeIdAliases.json: { "<roadmapId>": { "<oldId>": "<newId>" } }.'
  );
});

test("frozen baseline knows every current node id", () => {
  const index = loadIndexIds();
  const baseline = readJson<IdsByRoadmap>(BASELINE_PATH);

  if (process.env.UPDATE_ROADMAP_ID_BASELINE === "1") {
    const merged: IdsByRoadmap = {};
    for (const roadmapId of new Set([...Object.keys(baseline), ...index.keys()])) {
      const ids = new Set([...(baseline[roadmapId] ?? []), ...(index.get(roadmapId) ?? [])]);
      merged[roadmapId] = [...ids].sort();
    }
    const sorted = Object.fromEntries(
      Object.keys(merged)
        .sort()
        .map((roadmapId) => [roadmapId, merged[roadmapId]])
    );
    fs.writeFileSync(BASELINE_PATH, `${JSON.stringify(sorted, null, 2)}\n`);
    return;
  }

  const unfrozen: string[] = [];
  for (const [roadmapId, ids] of index) {
    const frozen = new Set(baseline[roadmapId] ?? []);
    for (const id of difference(ids, frozen)) unfrozen.push(`${roadmapId}/${id}`);
  }
  assert.deepEqual(
    unfrozen,
    [],
    "New node ids are not in roadmapNodeIdBaseline.json yet. Freeze them with " +
      "UPDATE_ROADMAP_ID_BASELINE=1 npm test -w frontend"
  );
});
