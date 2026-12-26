import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "../",
  testMatch: ["tests/mobile-*.spec.ts", "frontend/e2e/*.spec.ts"],
  // These have a config of their own: playwright.intelligent-ui.config.ts.
  testIgnore: ["**/chart-readability.spec.ts", "**/comparison-*.spec.ts"],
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
