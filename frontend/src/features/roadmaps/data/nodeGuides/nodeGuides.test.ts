import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { ROADMAP_CATALOG } from "../roadmapCatalog";
import { normalizeNodeGuideKey, resolveNodeGuide, type RoleNodeGuideMap } from "./index";

const DATA_DIR = path.resolve(import.meta.dirname, "..");
const GUIDES_DIR = import.meta.dirname;
const conceptIndex = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, "roadmapConceptIndex.json"), "utf8")
) as Record<string, Array<[string, string, string]>>;

const validCatalogIds = new Set(ROADMAP_CATALOG.map((entry) => entry.id));
const validKinds = new Set(["roadmap", "official", "docs", "article", "video", "course"]);

/** Fill-in-the-blank phrasings that say nothing about the topic itself. */
const TEMPLATE_PATTERNS = [
  /belongs to the .{2,80} area\./i,
  /is a key part of .{2,80}\. Study how/i,
  /Focus on understanding how it works under the hood/i,
  /is a foundational pillar in/i,
  /^As part of .+ in .+, applying /i,
  /is a core competency for/i,
  /is an essential building block of/i,
  /belongs to the Phase 1/i,
  /find the detailed version of this roadmap/i,
];

/** A link this widely reused inside one roadmap is a generic link, not a topic resource. */
const MAX_NODES_PER_URL = 6;

function readGuides(roadmapId: string): RoleNodeGuideMap {
  return JSON.parse(
    fs.readFileSync(path.join(GUIDES_DIR, `${roadmapId}.json`), "utf8")
  ) as RoleNodeGuideMap;
}

const guideFiles = fs
  .readdirSync(GUIDES_DIR)
  .filter((file) => file.endsWith(".json"))
  .map((file) => file.replace(/\.json$/, ""));

test("every guide file belongs to a catalog roadmap and only keys real nodes", () => {
  for (const roadmapId of guideFiles) {
    assert.ok(validCatalogIds.has(roadmapId), `Guide file for unknown roadmap: ${roadmapId}`);
    const nodeKeys = new Set(
      (conceptIndex[roadmapId] ?? []).flatMap(([nodeId, nodeTitle]) => [
        nodeId,
        normalizeNodeGuideKey(nodeId),
        normalizeNodeGuideKey(nodeTitle),
      ])
    );
    for (const key of Object.keys(readGuides(roadmapId))) {
      assert.ok(nodeKeys.has(key), `${roadmapId} has a guide for unknown node "${key}"`);
    }
  }
});

test("guide descriptions are topic-specific: no templates, no paragraph shared between nodes", () => {
  const seenAcrossRoadmaps = new Map<string, string>();
  for (const roadmapId of guideFiles) {
    const seen = new Map<string, string>();
    for (const [nodeId, guide] of Object.entries(readGuides(roadmapId))) {
      const description = guide.description.trim();
      if (!description) {
        assert.ok(guide.resources.length > 0, `${roadmapId}/${nodeId} is an empty guide`);
        continue;
      }
      assert.ok(description.length >= 60, `Description too short for ${roadmapId}/${nodeId}`);
      for (const pattern of TEMPLATE_PATTERNS) {
        assert.ok(!pattern.test(description), `Template text on ${roadmapId}/${nodeId}`);
      }
      const previous = seen.get(description);
      assert.ok(!previous, `${roadmapId}/${nodeId} repeats the description of ${previous}`);
      const otherRoadmap = seenAcrossRoadmaps.get(description);
      assert.ok(!otherRoadmap, `${roadmapId}/${nodeId} repeats the description of ${otherRoadmap}`);
      seen.set(description, nodeId);
      seenAcrossRoadmaps.set(description, `${roadmapId}/${nodeId}`);
    }
  }
});

test("guide resources are valid, deduplicated, and not generic within a roadmap", () => {
  for (const roadmapId of guideFiles) {
    const urlUse = new Map<string, number>();
    for (const [nodeId, guide] of Object.entries(readGuides(roadmapId))) {
      const seenUrls = new Set<string>();
      for (const res of guide.resources) {
        assert.ok(validKinds.has(res.kind), `Invalid kind "${res.kind}" on ${roadmapId}/${nodeId}`);
        assert.ok(res.title.trim().length > 0, `Empty resource title on ${roadmapId}/${nodeId}`);
        if (res.kind === "roadmap") {
          assert.ok(
            res.roadmapId && validCatalogIds.has(res.roadmapId) && res.roadmapId !== roadmapId,
            `Invalid internal roadmapId "${res.roadmapId}" on ${roadmapId}/${nodeId}`
          );
          continue;
        }
        assert.ok(
          typeof res.url === "string" && /^https:\/\/\S+$/i.test(res.url),
          `Invalid external URL "${res.url}" on ${roadmapId}/${nodeId}`
        );
        assert.ok(!seenUrls.has(res.url), `Duplicate URL ${res.url} on ${roadmapId}/${nodeId}`);
        seenUrls.add(res.url);
        urlUse.set(res.url, (urlUse.get(res.url) ?? 0) + 1);
      }
    }
    for (const [url, count] of urlUse) {
      assert.ok(
        count <= MAX_NODES_PER_URL,
        `${url} is attached to ${count} nodes in ${roadmapId}; generic links do not belong on topics`
      );
    }
  }
});

test("resolveNodeGuide matches exact id, normalized id, and normalized title", () => {
  const sample: RoleNodeGuideMap = {
    "what-is-http": {
      description: "HTTP powers data transfer across the web.",
      resources: [
        {
          kind: "docs",
          title: "MDN HTTP Overview",
          url: "https://developer.mozilla.org/en-US/docs/Web/HTTP/Overview",
        },
      ],
    },
  };

  assert.equal(normalizeNodeGuideKey("What is HTTP?"), "what-is-http");
  assert.ok(resolveNodeGuide(sample, "what-is-http"));
  assert.ok(resolveNodeGuide(sample, "WHAT_IS_HTTP"));
  assert.ok(resolveNodeGuide(sample, "unknown-id", "What is HTTP?"));
  assert.equal(resolveNodeGuide(sample, "missing", "Also Missing"), null);
});
