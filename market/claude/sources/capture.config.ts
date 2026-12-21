import { join } from "node:path";
import { defineConfig } from "@playwright/test";

/** Films the real app for the video, on the e2e test app: see README.md. */
// The film's story starts at 10:00, the hour "later" becomes: the app is ready a little before.
process.env.VITY_E2E_STARTS_AT ??= "09:58";

export default defineConfig({
  testDir: ".",
  testMatch: "capture.shots.ts",
  globalSetup: "./setup.ts",
  timeout: 600_000,
  workers: 1,
  reporter: [["list"]],
  outputDir: join(import.meta.dirname, "../../../test-results"),
});
