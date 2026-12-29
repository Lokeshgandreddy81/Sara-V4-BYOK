import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import process from "node:process";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const targetedTests = [
  "backend/src/domains/chat/application/comparisonGeneration.test.ts",
  "backend/src/domains/chat/application/intelligentUiCrossStage.test.ts",
  "backend/src/domains/chat/providers/googleComparisonWire.test.ts",
  "packages/contracts/src/schemas/comparisonWorkspace.test.ts",
  "packages/contracts/src/schemas/riskScenario.test.ts",
  "packages/contracts/src/schemas/constraintTracker.test.ts",
  "packages/contracts/src/schemas/decisionBrief.test.ts",
  "packages/contracts/src/schemas/planConsistency.test.ts",
  "packages/contracts/src/schemas/stakeholderImpact.test.ts",
  "packages/contracts/src/schemas/intelligentUi.test.ts",
  "packages/contracts/src/utils/comparisonWorkspaceResolution.test.ts",
  "frontend/src/features/chat/comparison-workspace/ComparisonTableSurface.test.ts",
  "frontend/src/features/chat/comparison-workspace/ComparisonWorkspace.test.ts",
  "frontend/src/features/chat/comparison-workspace/comparisonWorkspaceState.test.ts",
  "frontend/src/features/chat/components/ChatMessages.test.ts",
  "frontend/src/features/chat/components/ThinkingProgressIndicator.test.ts",
  "frontend/src/features/chat/components/thinkingProgress.test.ts",
  "frontend/src/features/chat/intelligentUiVisualPipeline.test.ts",
  "frontend/src/app/api/chatApi.test.ts",
  "frontend/src/features/chat/components/assistantUiMessageAdapter.test.ts",
];
const lintTargets = [
  "backend/src/domains/chat/application/chat.service.ts",
  "backend/src/domains/chat/application/comparisonGeneration.test.ts",
  "backend/src/domains/chat/application/intelligentUiCrossStage.test.ts",
  "backend/src/domains/chat/providers/llm.service.ts",
  "backend/src/domains/chat/providers/llm.service.test.ts",
  "backend/src/domains/chat/application/intelligentUiFullTraceFixture.ts",
  "backend/src/domains/chat/providers/googleComparisonWire.test.ts",
  "frontend/e2e/comparison-workspace.spec.ts",
  "frontend/src/features/chat/comparison-workspace/ComparisonTableSurface.test.ts",
  "frontend/src/features/chat/comparison-workspace/ComparisonWorkspace.test.ts",
  "frontend/src/features/chat/comparison-workspace/comparisonWorkspaceState.test.ts",
  "frontend/src/features/chat/components/ChatMessages.test.ts",
  "frontend/src/features/chat/components/ThinkingProgressIndicator.test.ts",
  "frontend/src/features/chat/components/thinkingProgress.test.ts",
  "frontend/src/features/chat/intelligent-ui-chat-preview.tsx",
  "frontend/src/features/chat/intelligentUiVisualPipeline.test.ts",
  "frontend/src/features/chat/comparison-workspace/ComparisonWorkspace.tsx",
  "frontend/src/app/api/chatApi.ts",
  "frontend/src/app/api/chatApi.test.ts",
  "frontend/src/features/chat/components/assistantUiMessageAdapter.ts",
  "frontend/src/features/chat/components/assistantUiMessageAdapter.test.ts",
  "frontend/src/features/artifacts/utils/artifactFormats.ts",
  "packages/contracts/src/schemas/intelligentUi.ts",
  "packages/contracts/src/schemas/constraintTracker.test.ts",
  "packages/contracts/src/schemas/decisionBrief.test.ts",
  "packages/contracts/src/schemas/planConsistency.test.ts",
  "packages/contracts/src/schemas/riskScenario.test.ts",
  "packages/contracts/src/schemas/stakeholderImpact.test.ts",
  "scripts/verify-intelligent-ui.mjs",
];

const commands = [
  { label: "Typecheck", command: "npm", args: ["run", "typecheck"], cwd: root },
  {
    label: "Lint Intelligent UI files",
    command: "node_modules/.bin/eslint",
    args: lintTargets,
    cwd: root,
  },
  { label: "Build", command: "npm", args: ["run", "build"], cwd: root },
  {
    label: "Intelligent UI unit and contract tests",
    command: "node_modules/.bin/tsx",
    args: ["--test", "--test-concurrency=1", ...targetedTests],
    cwd: root,
  },
  {
    label: "Production loopback opt-in rejection test",
    command: "node_modules/.bin/tsx",
    args: [
      "--test",
      "--test-concurrency=1",
      "--test-name-pattern=local HTTP test opt-in is ignored when NODE_ENV is production",
      "backend/src/domains/chat/providers/llm.service.test.ts",
    ],
    cwd: root,
  },
  {
    label: "Intelligent UI Playwright smoke tests",
    command: "../node_modules/.bin/playwright",
    args: ["test", "--config=playwright.intelligent-ui.config.ts"],
    cwd: path.join(root, "frontend"),
  },
];

for (const step of commands) {
  process.stdout.write(`\n=== ${step.label} ===\n`);
  const result = spawnSync(step.command, step.args, {
    cwd: step.cwd,
    stdio: "inherit",
    env: process.env,
  });
  if (result.error) {
    process.stderr.write(`${step.label} could not start: ${result.error.message}\n`);
    process.exit(1);
  }
  if (result.status !== 0) {
    process.stderr.write(`${step.label} failed with exit code ${result.status ?? "unknown"}.\n`);
    process.exit(result.status || 1);
  }
}

process.stdout.write("\nIntelligent UI verification passed.\n");
