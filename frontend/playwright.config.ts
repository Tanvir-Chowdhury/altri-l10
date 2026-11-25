import { defineConfig } from "@playwright/test"

// Runs against a running stack (docker compose up, or the dev servers).
// globalSetup re-seeds the database so the test always starts from seed.json.
export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { timeout: 5_000 },
  retries: 0,
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  globalSetup: "./e2e/global-setup.ts",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    // Full Chromium in new headless mode (no separate headless-shell download needed).
    channel: "chromium",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  outputDir: "test-results",
})
