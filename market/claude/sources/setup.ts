import { join } from "node:path";
import type { FullConfig } from "@playwright/test";
import start from "../../../e2e/app";

/** The e2e setup finds the repository from its config file: give it the one at the root. */
export default (config: FullConfig) => start({ ...config, configFile: join(import.meta.dirname, "../../../playwright.config.ts") });
