import { defineConfig } from "@playwright/test";

/**
 * End-to-end tests against the real desktop app. Playwright attaches to the app's
 * WebView2 over the Chrome DevTools Protocol, so no browser is downloaded and the
 * tests exercise the real Rust commands and database.
 */
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  workers: 1,
  fullyParallel: false,
  reporter: [["list"]],
  outputDir: "test-results",
  use: { trace: "retain-on-failure", screenshot: "only-on-failure" },
  webServer: {
    // Starts the app with remote debugging, or reuses one already started that way.
    command: "pnpm tauri dev",
    env: { WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=9222" },
    url: "http://127.0.0.1:9222/json/version",
    reuseExistingServer: true,
    timeout: 300_000,
  },
});
