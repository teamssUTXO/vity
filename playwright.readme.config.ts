import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

/** The README's pictures (e2e/readme.shots.ts), on the e2e test app: `pnpm readme:shots`. */
// Mid-morning in the made-up day: a session done, one under way, the rest to come.
process.env.VITY_E2E_STARTS_AT ??= "10:15";

export default defineConfig({ ...base, testMatch: "readme.shots.ts", use: { ...base.use, trace: "off" } });
