// Copies the knowledge-grounding snapshot next to the bundled entry points in dist/, where
// knowledgeGroundingTools resolves it at runtime (the production image only ships dist/).
// Fails the build when the snapshot is incomplete so a container can never ship without it.
import console from "node:console";
import fs from "node:fs";
import path from "node:path";

const source = "src/domains/chat/application/knowledgeGroundingSnapshot";
const target = "dist/knowledgeGroundingSnapshot";
const requiredFiles = [
  "roadmapCatalog.generated.json",
  "benchmarkCatalog.generated.json",
  "roadmapConceptIndex.generated.json",
];

const missing = requiredFiles.filter((file) => !fs.existsSync(path.join(source, file)));
const guidesDir = path.join(source, "nodeGuides");
if (!fs.existsSync(guidesDir) || fs.readdirSync(guidesDir).length === 0) {
  missing.push("nodeGuides/*.json");
}
if (missing.length > 0) {
  throw new Error(
    `Knowledge grounding snapshot is incomplete (${source}): missing ${missing.join(", ")}. ` +
      "Run `npm run sync:knowledge-grounding` from the repository root."
  );
}

fs.rmSync(target, { recursive: true, force: true });
fs.cpSync(source, target, { recursive: true });
console.log(`Copied knowledge grounding snapshot -> backend/${target}`);
