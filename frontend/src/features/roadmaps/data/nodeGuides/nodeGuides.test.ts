import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { ROADMAP_CATALOG, ROADMAP_CATALOG_BY_CATEGORY } from "../roadmapCatalog";
import { normalizeNodeGuideKey, resolveNodeGuide, type RoleNodeGuideMap } from "./index";

const DATA_DIR = path.resolve(import.meta.dirname, "..");
const GUIDES_DIR = import.meta.dirname;
const conceptIndex = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, "roadmapConceptIndex.json"), "utf8")
) as Record<string, Array<[string, string, string]>>;

const validCatalogIds = new Set(ROADMAP_CATALOG.map((entry) => entry.id));
const validKinds = new Set(["roadmap", "official", "docs", "article", "video", "course"]);

function verifyCategoryGuides(
  entries: typeof ROADMAP_CATALOG,
  expectedRoadmaps: number,
  expectedNodes: number
) {
  assert.equal(entries.length, expectedRoadmaps);
  let totalVerifiedNodes = 0;

  for (const entry of entries) {
    const filePath = path.join(GUIDES_DIR, `${entry.id}.json`);
    assert.ok(fs.existsSync(filePath), `Missing node guide file for roadmap: ${entry.id}`);

    const guideMap = JSON.parse(fs.readFileSync(filePath, "utf8")) as RoleNodeGuideMap;
    const conceptNodes = conceptIndex[entry.id] ?? [];
    assert.ok(conceptNodes.length > 0, `Expected concept nodes for roadmap: ${entry.id}`);

    for (const [nodeId, nodeTitle] of conceptNodes) {
      const guide = resolveNodeGuide(guideMap, nodeId, nodeTitle);
      assert.ok(guide, `Missing guide for ${entry.id}/${nodeId} (${nodeTitle})`);
      assert.ok(
        typeof guide.description === "string" && guide.description.trim().length >= 60,
        `Description too short for ${entry.id}/${nodeId}`
      );
      assert.ok(
        Array.isArray(guide.resources) && guide.resources.length >= 2,
        `Expected at least 2 free resources for ${entry.id}/${nodeId}`
      );

      const seenUrls = new Set<string>();
      for (const res of guide.resources) {
        assert.ok(
          validKinds.has(res.kind),
          `Invalid resource kind "${res.kind}" on ${entry.id}/${nodeId}`
        );
        assert.ok(res.title.trim().length > 0, `Empty resource title on ${entry.id}/${nodeId}`);
        if (res.kind === "roadmap") {
          assert.ok(
            res.roadmapId && validCatalogIds.has(res.roadmapId) && res.roadmapId !== entry.id,
            `Invalid internal roadmapId "${res.roadmapId}" on ${entry.id}/${nodeId}`
          );
        } else {
          assert.ok(
            typeof res.url === "string" && /^https:\/\/\S+$/i.test(res.url),
            `Invalid external URL "${res.url}" on ${entry.id}/${nodeId}`
          );
          assert.ok(!seenUrls.has(res.url), `Duplicate URL ${res.url} on ${entry.id}/${nodeId}`);
          seenUrls.add(res.url);
        }
      }
      totalVerifiedNodes += 1;
    }
  }

  assert.equal(totalVerifiedNodes, expectedNodes);
}

test("all 31 role roadmaps (5,156 nodes) have complete node guides with valid free resources", () => {
  verifyCategoryGuides(ROADMAP_CATALOG_BY_CATEGORY.role, 31, 5156);
});

test("all 59 skill roadmaps (8,464 nodes) have complete node guides with valid free resources", () => {
  verifyCategoryGuides(ROADMAP_CATALOG_BY_CATEGORY.skill, 59, 8464);
});

test("all 5 best-practice roadmaps (261 nodes) have complete node guides with valid free resources", () => {
  verifyCategoryGuides(ROADMAP_CATALOG_BY_CATEGORY["best-practice"], 5, 261);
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

test("strict domain accuracy across all 90 role + skill roadmaps: zero misclassifications and zero boilerplate", () => {
  const readGuide = (roadmapId: string, nodeId: string) => {
    const data = JSON.parse(
      fs.readFileSync(path.join(GUIDES_DIR, `${roadmapId}.json`), "utf8")
    ) as RoleNodeGuideMap;
    const entry = data[nodeId];
    assert.ok(entry, `Expected ${roadmapId}/${nodeId} to exist`);
    return entry;
  };

  const regressionCases: Array<[string, string, string, string]> = [
    ["frontend", "internet", "packet-switching", "foundational pillar"],
    ["android", "jetpack-compose-modern", "Jetpack Compose", "Blockchain"],
    ["android", "composable-functions", "Jetpack Compose", "Blockchain"],
    ["android", "functions-lambdas", "Kotlin", "Cloud platforms"],
    ["android", "fragmentmanager-transactions", "Android", "SQL"],
    [
      "ai-and-data-scientist",
      "vectors-matrices-transformations",
      "Mathematics",
      "Retrieval-Augmented",
    ],
    ["ai-and-data-scientist", "singular-value-decomposition-svd", "Mathematics", "Blockchain"],
    [
      "ai-and-data-scientist",
      "natural-language-processing-nlp",
      "Deep learning",
      "Computer networking",
    ],
    [
      "ai-and-data-scientist",
      "hyperparameter-optimization-optuna-gridsearch",
      "Classical machine learning",
      "Cybersecurity",
    ],
    ["ai-engineer", "posthog", "Product analytics", "Blockchain"],
    ["bi-analyst", "star-schema", "Business Intelligence", "Search Engine Optimization"],
    ["bi-analyst", "snowflake-schema", "Business Intelligence", "Search Engine Optimization"],
    [
      "developer-relations",
      "developer-community-manager",
      "Developer Relations",
      "Game development",
    ],
    ["backend", "oracle", "SQL", "Blockchain"],
    ["qa", "test-oracles", "Software testing", "Blockchain"],
    ["product-manager", "conflict-resolution-consensus-building", "leadership", "Blockchain"],
    // Skill homonym regression guards
    ["skill-aws", "ecs-ecr", "Cloud platforms", "Game development"],
    ["skill-aws", "ecs-architecture", "Cloud platforms", "Game development"],
    ["skill-claude-code", "specialized-delegation", "Claude Code", "Engineering management"],
    [
      "skill-design-architecture",
      "service-discovery-mesh",
      "Design and Architecture",
      "Product management",
    ],
    ["skill-git-github", "conflict-resolution", "Git", "Product management"],
    ["skill-redis", "bitmaps-hyperloglog-geo", "Redis", "Search Engine Optimization"],
    ["skill-redis", "configuration-provider-for-client-discovery", "Redis", "Product management"],
    ["skill-swift", "actor-reentrancy-suspension-points", "Swift", "Blockchain"],
  ];

  for (const [roadmapId, nodeId, mustInclude, mustExclude] of regressionCases) {
    const guide = readGuide(roadmapId, nodeId);
    assert.ok(
      guide.description.toLowerCase().includes(mustInclude.toLowerCase()),
      `Expected ${roadmapId}/${nodeId} description to include "${mustInclude}", got: ${guide.description}`
    );
    assert.ok(
      !guide.description.toLowerCase().includes(mustExclude.toLowerCase()),
      `Expected ${roadmapId}/${nodeId} description NOT to include "${mustExclude}", got: ${guide.description}`
    );
  }

  const allEntries = [...ROADMAP_CATALOG_BY_CATEGORY.role, ...ROADMAP_CATALOG_BY_CATEGORY.skill];
  for (const entry of allEntries) {
    const data = JSON.parse(
      fs.readFileSync(path.join(GUIDES_DIR, `${entry.id}.json`), "utf8")
    ) as RoleNodeGuideMap;
    for (const [nodeId, guide] of Object.entries(data)) {
      assert.ok(
        !guide.description.includes("Focus on understanding how it works under the hood"),
        `Generic boilerplate found on ${entry.id}/${nodeId}`
      );
      assert.ok(
        !guide.description.includes("is a foundational pillar in"),
        `Generic boilerplate found on ${entry.id}/${nodeId}`
      );
    }
  }
});
