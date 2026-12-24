/**
 * Snapshots the frontend Roadmaps and Benchmarks data the backend knowledge-grounding tools read
 * (lookup_roadmap_node, lookup_benchmark_data) into one backend directory. The backend build
 * copies that directory next to dist/server.js, so the production image never reads frontend/.
 *
 *   npm run sync:knowledge-grounding    rewrite the snapshot
 *   npm run check:knowledge-grounding   exit 1 when the snapshot differs from the sources
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { ROADMAP_CATALOG } from "../frontend/src/features/roadmaps/data/roadmapCatalog.ts";
import {
  BENCHMARK_MODELS,
  CREATOR_METADATA,
} from "../frontend/src/features/benchmarks/components/data/benchmarkModels.ts";
import { BENCHMARK_EVALUATIONS } from "../frontend/src/features/benchmarks/components/data/benchmarkEvaluations.ts";
import {
  ALL_CODING_AGENT_MODELS,
  ARTIFICIAL_ANALYSIS_CODING_AGENT_RESULTS,
} from "../frontend/src/features/benchmarks/components/data/codingAgentBenchmarks.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");
const ROADMAP_DATA_DIR = path.join(REPO_ROOT, "frontend", "src", "features", "roadmaps", "data");
const SNAPSHOT_DIR = path.join(
  REPO_ROOT,
  "backend",
  "src",
  "domains",
  "chat",
  "application",
  "knowledgeGroundingSnapshot"
);

interface SerializedEvaluationRow {
  modelId: string;
  modelName: string;
  creatorDisplayName: string;
  value: number;
  date?: string;
}

interface SerializedEvaluation {
  id: string;
  name: string;
  category: string;
  subtitle: string;
  unit: "percent" | "elo";
  decimalPlaces?: number;
  badge?: string;
  sourceUrl?: string;
  results: SerializedEvaluationRow[];
}

function buildSerializedEvaluations(): SerializedEvaluation[] {
  return BENCHMARK_EVALUATIONS.map((evaluation) => {
    let rows: SerializedEvaluationRow[];

    if (evaluation.results && evaluation.results.length > 0) {
      rows = evaluation.results
        .filter((row) => evaluation.includeZeroValues || row.value > 0)
        .map((row) => ({
          modelId: row.modelId ?? row.id,
          modelName: row.name,
          creatorDisplayName: CREATOR_METADATA[row.creator]?.shortName ?? row.creator,
          value: row.value,
        }));
    } else {
      rows = BENCHMARK_MODELS.flatMap((model) => {
        const value = evaluation.metric(model);
        if (value === null || Number.isNaN(value)) {
          return [];
        }
        if (!evaluation.includeZeroValues && value <= 0) {
          return [];
        }
        return [
          {
            modelId: model.id,
            modelName: model.name,
            creatorDisplayName: model.creatorDisplayName,
            value,
            date: model.releaseDate,
          },
        ];
      });
    }

    rows.sort((a, b) => b.value - a.value);

    return {
      id: evaluation.id,
      name: evaluation.name,
      category: evaluation.category,
      subtitle: evaluation.subtitle,
      unit: evaluation.unit,
      ...(evaluation.decimalPlaces !== undefined
        ? { decimalPlaces: evaluation.decimalPlaces }
        : {}),
      ...(evaluation.badge ? { badge: evaluation.badge } : {}),
      ...(evaluation.sourceUrl ? { sourceUrl: evaluation.sourceUrl } : {}),
      results: rows,
    };
  });
}

function toJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

/** Every snapshot file, keyed by its path relative to SNAPSHOT_DIR (always "/"-separated). */
function buildSnapshotFiles(): Map<string, Buffer> {
  const files = new Map<string, Buffer>();

  files.set(
    "roadmapCatalog.generated.json",
    Buffer.from(toJson({ catalog: ROADMAP_CATALOG }), "utf8")
  );
  files.set(
    "benchmarkCatalog.generated.json",
    Buffer.from(
      toJson({
        creators: CREATOR_METADATA,
        models: BENCHMARK_MODELS,
        evaluations: buildSerializedEvaluations(),
        codingAgentResults: ARTIFICIAL_ANALYSIS_CODING_AGENT_RESULTS,
        codingAgentModels: ALL_CODING_AGENT_MODELS,
      }),
      "utf8"
    )
  );

  // Copied byte-for-byte: the frontend files are the source of truth.
  files.set(
    "roadmapConceptIndex.generated.json",
    fs.readFileSync(path.join(ROADMAP_DATA_DIR, "roadmapConceptIndex.json"))
  );
  files.set(
    "roadmapNodeIdAliases.generated.json",
    fs.readFileSync(path.join(ROADMAP_DATA_DIR, "roadmapNodeIdAliases.json"))
  );
  const guidesDir = path.join(ROADMAP_DATA_DIR, "nodeGuides");
  for (const name of fs.readdirSync(guidesDir).sort()) {
    if (name.endsWith(".json")) {
      files.set(`nodeGuides/${name}`, fs.readFileSync(path.join(guidesDir, name)));
    }
  }

  return files;
}

function listExistingFiles(dir: string, prefix = ""): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    return entry.isDirectory()
      ? listExistingFiles(path.join(dir, entry.name), relative)
      : [relative];
  });
}

function check(expected: Map<string, Buffer>): number {
  const problems: string[] = [];
  for (const [relative, contents] of expected) {
    const filePath = path.join(SNAPSHOT_DIR, relative);
    if (!fs.existsSync(filePath)) {
      problems.push(`missing  ${relative}`);
    } else if (!fs.readFileSync(filePath).equals(contents)) {
      problems.push(`outdated ${relative}`);
    }
  }
  for (const relative of listExistingFiles(SNAPSHOT_DIR)) {
    if (!expected.has(relative)) {
      problems.push(`stale    ${relative}`);
    }
  }

  const snapshotLabel = path.relative(REPO_ROOT, SNAPSHOT_DIR);
  if (problems.length > 0) {
    console.error(`Knowledge grounding snapshot is out of date (${snapshotLabel}):`);
    for (const problem of problems) console.error(`  ${problem}`);
    console.error("Run `npm run sync:knowledge-grounding` and commit the result.");
    return 1;
  }
  console.log(`Knowledge grounding snapshot is up to date (${expected.size} files).`);
  return 0;
}

function write(expected: Map<string, Buffer>): void {
  fs.rmSync(SNAPSHOT_DIR, { recursive: true, force: true });
  for (const [relative, contents] of expected) {
    const filePath = path.join(SNAPSHOT_DIR, relative);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, contents);
  }
  const guideCount = [...expected.keys()].filter((key) => key.startsWith("nodeGuides/")).length;
  console.log(
    `Synced ${ROADMAP_CATALOG.length} roadmaps, concept index, ${guideCount} node guide files, ` +
      `${BENCHMARK_MODELS.length} models, ${BENCHMARK_EVALUATIONS.length} evaluations, ` +
      `${ARTIFICIAL_ANALYSIS_CODING_AGENT_RESULTS.length} coding-agent rows -> ` +
      path.relative(REPO_ROOT, SNAPSHOT_DIR)
  );
}

const expected = buildSnapshotFiles();
if (process.argv.includes("--check")) {
  process.exitCode = check(expected);
} else {
  write(expected);
}
