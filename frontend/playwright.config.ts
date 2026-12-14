import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "../",
  testMatch: [
    "tests/mobile-*.spec.ts",
    "frontend/e2e/visual-pipeline.spec.ts",
    "frontend/e2e/evidence-confidence.spec.ts",
    "frontend/e2e/assumption-test-surface.spec.ts",
    "frontend/e2e/decision-history.spec.ts",
    "frontend/e2e/dependency-explorer.spec.ts",
    "frontend/e2e/risk-scenario.spec.ts",
    "frontend/e2e/recommendation-tradeoffs.spec.ts",
    "frontend/e2e/constraint-tracker.spec.ts",
    "frontend/e2e/what-changed.spec.ts",
    "frontend/e2e/stakeholder-impact.spec.ts",
    "frontend/e2e/plan-consistency.spec.ts",
    "frontend/e2e/decision-brief.spec.ts",
    "frontend/e2e/saved-calculator-scenarios.spec.ts",
    "frontend/e2e/agent-swarm-tools.spec.ts",
    "frontend/e2e/multi-chat-concurrency.spec.ts",
    "frontend/e2e/patch-review.spec.ts",
    "frontend/e2e/workspace-navigation.spec.ts",
  ],
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:4173",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
  webServer: {
    command: "npm run dev -- --host 127.0.0.1 --port 4173 --strictPort",
    env: {
      ...process.env,
      VITE_E2E_MOCK_AUTH: "true",
      VITE_SUPABASE_URL: "https://mobile-test.supabase.co",
      VITE_SUPABASE_PUBLISHABLE_KEY: "mobile-test-anon-key",
    },
    url: "http://127.0.0.1:4173/",
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
