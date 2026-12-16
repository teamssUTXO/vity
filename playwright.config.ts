import { defineConfig } from "@playwright/test";

/**
 * End-to-end tests against the real desktop app. Each run starts a dev build of its own
 * on a fresh data folder (e2e/app.ts) and Playwright attaches to its WebView2 over the
 * Chrome DevTools Protocol, so no browser is downloaded and the tests exercise the real
 * Rust commands and database. One app for the whole run: the tests take turns.
 */
export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/app.ts",
  timeout: 60_000,
  workers: 1,
  fullyParallel: false,
  reporter: [["list"]],
  outputDir: "test-results",
  use: { trace: "retain-on-failure", screenshot: "only-on-failure" },
});
