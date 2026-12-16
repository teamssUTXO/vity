import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

/** The README's pictures (e2e/readme.shots.ts), on the e2e test app: `pnpm readme:shots`. */
export default defineConfig({ ...base, testMatch: "readme.shots.ts", use: { ...base.use, trace: "off" } });
